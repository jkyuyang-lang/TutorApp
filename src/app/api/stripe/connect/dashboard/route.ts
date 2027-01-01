import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe";
import { resolveTutorProfile } from "@/lib/stripe-connect";

export async function POST(req: NextRequest) {
  try {
    const stripe = await getStripe();
    const profileIdParam = new URL(req.url).searchParams.get("profileId");
    const { profileId, error, status } = await resolveTutorProfile(profileIdParam);

    if (!profileId) {
      return NextResponse.json({ error }, { status });
    }

    const adminClient = createServiceClient();
    const { data: tutor } = await adminClient
      .from("tutors")
      .select("stripe_account_id")
      .eq("profile_id", profileId)
      .single();

    if (!tutor?.stripe_account_id) {
      return NextResponse.json({ error: "No Stripe account connected" }, { status: 400 });
    }

    const loginLink = await stripe.accounts.createLoginLink(tutor.stripe_account_id);

    return NextResponse.json({ url: loginLink.url });
  } catch (err) {
    console.error("Stripe Connect dashboard error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to open dashboard" },
      { status: 500 }
    );
  }
}
