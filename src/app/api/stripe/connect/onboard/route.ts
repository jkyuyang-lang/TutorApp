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
      .select("id, stripe_account_id")
      .eq("profile_id", profileId)
      .single();

    if (!tutor) {
      return NextResponse.json({ error: "Tutor record not found" }, { status: 404 });
    }

    // Get the tutor's email for the Stripe account
    const { data: profile } = await adminClient
      .from("profiles")
      .select("user_id, full_name")
      .eq("id", profileId)
      .single();

    let tutorEmail: string | undefined;
    if (profile?.user_id) {
      const { data: authUser } = await adminClient.auth.admin.getUserById(profile.user_id);
      tutorEmail = authUser?.user?.email ?? undefined;
    }

    let accountId = tutor.stripe_account_id;

    // Create a connected account using v2 API if one doesn't exist
    if (!accountId) {
      const account = await stripe.v2.core.accounts.create({
        contact_email: tutorEmail,
        display_name: profile?.full_name ?? undefined,
        dashboard: "express",
        identity: {
          country: "US",
        },
        defaults: {
          responsibilities: {
            fees_collector: "application",
            losses_collector: "application",
          },
        },
        configuration: {
          recipient: {
            capabilities: {
              stripe_balance: {
                stripe_transfers: { requested: true },
              },
            },
          },
        },
      });

      accountId = account.id;
      await adminClient
        .from("tutors")
        .update({ stripe_account_id: accountId })
        .eq("id", tutor.id);
    }

    // Create an onboarding link using v2 API
    const origin = req.headers.get("origin") || process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
    const returnPath = profileIdParam ? `/admin/users/${profileIdParam}` : "/profile";
    const accountLink = await stripe.v2.core.accountLinks.create({
      account: accountId,
      use_case: {
        type: "account_onboarding",
        account_onboarding: {
          refresh_url: `${origin}${returnPath}?stripe=refresh`,
          return_url: `${origin}${returnPath}?stripe=complete`,
        },
      },
    });

    return NextResponse.json({ url: accountLink.url });
  } catch (err) {
    console.error("Stripe Connect onboard error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to start onboarding" },
      { status: 500 }
    );
  }
}
