import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getStripe, getStripeCustomerIdField } from "@/lib/stripe";

// GET — list saved payment methods for the current user
export async function GET() {
  const stripe = await getStripe();
  const supabase = await createClient();
  const customerIdField = await getStripeCustomerIdField();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: profile } = await supabase
    .from("profiles")
    .select("stripe_customer_id, stripe_live_customer_id")
    .eq("user_id", user.id)
    .single();

  const customerId = profile?.[customerIdField];
  if (!customerId) {
    return NextResponse.json({ paymentMethods: [] });
  }

  const methods = await stripe.paymentMethods.list({
    customer: customerId,
    type: "card",
  });

  // Deduplicate by fingerprint (exact same card) or brand+last4+expiry
  const seen = new Set<string>();
  const duplicateIds: string[] = [];
  const paymentMethods: { id: string; brand: string; last4: string; exp_month: number | undefined; exp_year: number | undefined }[] = [];

  for (const pm of methods.data) {
    const key = pm.card?.fingerprint
      ?? `${pm.card?.brand}-${pm.card?.last4}-${pm.card?.exp_month}-${pm.card?.exp_year}`;
    if (seen.has(key)) {
      duplicateIds.push(pm.id);
      continue;
    }
    seen.add(key);
    paymentMethods.push({
      id: pm.id,
      brand: pm.card?.brand ?? "unknown",
      last4: pm.card?.last4 ?? "****",
      exp_month: pm.card?.exp_month,
      exp_year: pm.card?.exp_year,
    });
  }

  // Detach duplicates in the background
  for (const dupId of duplicateIds) {
    stripe.paymentMethods.detach(dupId).catch(() => {});
  }

  return NextResponse.json({ paymentMethods });
}

// POST — create a SetupIntent for saving a new payment method
export async function POST() {
  const stripe = await getStripe();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, stripe_customer_id, stripe_live_customer_id, full_name")
    .eq("user_id", user.id)
    .single();
  if (!profile) return NextResponse.json({ error: "Profile not found" }, { status: 404 });

  let customerId = profile[customerIdField] as string | null;

  // Create Stripe customer if one doesn't exist
  if (!customerId) {
    const customer = await stripe.customers.create({
      email: user.email,
      name: profile.full_name || undefined,
      metadata: { profile_id: profile.id },
    });
    customerId = customer.id;
    await supabase
      .from("profiles")
      .update({ [customerIdField]: customerId })
      .eq("id", profile.id);
  }

  try {
    const setupIntent = await stripe.setupIntents.create({
      customer: customerId,
      automatic_payment_methods: { enabled: true },
      ...(process.env.STRIPE_PAYMENT_METHOD_CONFIG ? { payment_method_configuration: process.env.STRIPE_PAYMENT_METHOD_CONFIG } : {}),
    });

    return NextResponse.json({ clientSecret: setupIntent.client_secret });
  } catch (err) {
    console.error("SetupIntent creation error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create setup intent" },
      { status: 500 }
    );
  }
}

// DELETE — remove a saved payment method
export async function DELETE(req: NextRequest) {
  const stripe = await getStripe();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { paymentMethodId } = await req.json();
  if (!paymentMethodId) {
    return NextResponse.json({ error: "Missing paymentMethodId" }, { status: 400 });
  }

  // Verify the payment method belongs to this user
  const customerIdField2 = await getStripeCustomerIdField();
  const { data: profile } = await supabase
    .from("profiles")
    .select("stripe_customer_id, stripe_live_customer_id")
    .eq("user_id", user.id)
    .single();

  const customerId2 = profile?.[customerIdField2];
  if (!customerId2) {
    return NextResponse.json({ error: "No customer found" }, { status: 404 });
  }

  const pm = await stripe.paymentMethods.retrieve(paymentMethodId);
  if (pm.customer !== customerId2) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await stripe.paymentMethods.detach(paymentMethodId);
  return NextResponse.json({ success: true });
}
