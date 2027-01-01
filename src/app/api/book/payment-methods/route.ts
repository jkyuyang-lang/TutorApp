import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getStripe, getStripeCustomerIdField } from "@/lib/stripe";

export async function GET() {
  const stripe = await getStripe();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const customerIdField = await getStripeCustomerIdField();
  const { data: profile } = await supabase
    .from("profiles")
    .select("stripe_customer_id, stripe_live_customer_id")
    .eq("user_id", user.id)
    .single();

  const customerId = profile?.[customerIdField];
  if (!customerId) {
    return NextResponse.json({ payment_methods: [] });
  }

  try {
    const methods = await stripe.paymentMethods.list({
      customer: customerId,
      type: "card",
    });

    // Deduplicate by fingerprint (exact same card) or brand+last4+expiry
    const seen = new Set<string>();
    const duplicateIds: string[] = [];
    const cards: { id: string; brand: string; last4: string; exp_month: number; exp_year: number }[] = [];

    for (const pm of methods.data) {
      const key = pm.card?.fingerprint
        ?? `${pm.card?.brand}-${pm.card?.last4}-${pm.card?.exp_month}-${pm.card?.exp_year}`;
      if (seen.has(key)) {
        duplicateIds.push(pm.id);
        continue;
      }
      seen.add(key);
      cards.push({
        id: pm.id,
        brand: pm.card?.brand ?? "unknown",
        last4: pm.card?.last4 ?? "****",
        exp_month: pm.card?.exp_month ?? 0,
        exp_year: pm.card?.exp_year ?? 0,
      });
    }

    // Detach duplicates from the customer in the background
    for (const dupId of duplicateIds) {
      stripe.paymentMethods.detach(dupId).catch(() => {});
    }

    return NextResponse.json({ payment_methods: cards });
  } catch (err) {
    console.error("Failed to list payment methods:", err);
    return NextResponse.json({ payment_methods: [] });
  }
}
