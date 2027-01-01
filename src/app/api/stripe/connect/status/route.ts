import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe";
import { resolveTutorProfile } from "@/lib/stripe-connect";

export async function GET(req: NextRequest) {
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
      .select("id, stripe_account_id")
      .eq("profile_id", profileId)
      .single();

    if (!tutor) {
      return NextResponse.json({ error: "Tutor not found" }, { status: 404 });
    }

    if (!tutor.stripe_account_id) {
      return NextResponse.json({
        connected: false,
        onboarding_complete: false,
        payouts_enabled: false,
      });
    }

    // Fetch live status from Stripe v2 API
    const account = await stripe.v2.core.accounts.retrieve(tutor.stripe_account_id);

    // Check if the recipient configuration is active and has required capabilities
    const recipientConfig = account.configuration?.recipient;
    const stripeBalance = recipientConfig?.capabilities?.stripe_balance;
    const transfersStatus = stripeBalance?.stripe_transfers?.status;
    const payoutsStatus = stripeBalance?.payouts?.status;

    const onboardingComplete = transfersStatus === "active";
    const payoutsEnabled = payoutsStatus === "active";

    return NextResponse.json({
      connected: true,
      onboarding_complete: onboardingComplete,
      payouts_enabled: payoutsEnabled,
      transfers_enabled: transfersStatus === "active",
    });
  } catch (err) {
    console.error("Stripe Connect status error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to check status" },
      { status: 500 }
    );
  }
}
