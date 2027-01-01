import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { getStripe, getStripeCustomerIdField } from "@/lib/stripe";

export async function POST(req: NextRequest) {
  const stripe = await getStripe();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { lesson_id, payment_method_id } = await req.json();
  if (!lesson_id) {
    return NextResponse.json({ error: "Missing lesson_id" }, { status: 400 });
  }

  const customerIdField = await getStripeCustomerIdField();

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, stripe_customer_id, stripe_live_customer_id, full_name")
    .eq("user_id", user.id)
    .single();

  if (!profile) {
    return NextResponse.json({ error: "Profile not found" }, { status: 400 });
  }

  // Fetch the held lesson
  const { data: lesson } = await supabase
    .from("lessons")
    .select(`
      id, tutor_id, subject_id, tutor_subject_id, starts_at, ends_at, status, booked_by,
      subjects(name),
      learners(full_name)
    `)
    .eq("id", lesson_id)
    .eq("booked_by", profile.id)
    .single();

  if (!lesson || lesson.status !== "held") {
    return NextResponse.json({ error: "Lesson not found or not in held status" }, { status: 400 });
  }

  // Calculate price
  const adminClient = createServiceClient();
  const durationMin = Math.round(
    (new Date(lesson.ends_at).getTime() - new Date(lesson.starts_at).getTime()) / 60000
  );
  let price = 0;

  if (lesson.tutor_subject_id) {
    const { data: ts } = await adminClient
      .from("tutor_subjects")
      .select("prices")
      .eq("id", lesson.tutor_subject_id)
      .single();
    price = (ts?.prices as Record<string, number>)?.[String(durationMin)] ?? 0;
  }

  if (!price) {
    const { data: tutor } = await adminClient
      .from("tutors")
      .select("hourly_rate")
      .eq("id", lesson.tutor_id)
      .single();
    const hourly = parseFloat(tutor?.hourly_rate) || 0;
    if (hourly > 0) {
      price = Math.round((hourly * durationMin) / 60 * 100) / 100;
    }
  }

  if (!price || price <= 0) {
    return NextResponse.json({ free: true, lesson_id });
  }

  const amountCents = Math.round(price * 100);
  const subjectName = (lesson.subjects as unknown as { name: string })?.name || "Tutoring";
  const learnerName = (lesson.learners as unknown as { full_name: string })?.full_name || "Student";
  const startDate = new Date(lesson.starts_at);

  try {
    // Check if tutor has a connected Stripe account for direct deposit
    const { data: tutor } = await adminClient
      .from("tutors")
      .select("stripe_account_id, stripe_onboarding_complete")
      .eq("id", lesson.tutor_id)
      .single();

    // Ensure Stripe customer exists (needed for saving payment methods)
    let customerId = profile[customerIdField] as string | null;
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email,
        name: profile.full_name || undefined,
        metadata: { profile_id: profile.id },
      });
      customerId = customer.id;
      await adminClient
        .from("profiles")
        .update({ [customerIdField]: customerId })
        .eq("id", profile.id);
    }

    const paymentIntentParams: Parameters<typeof stripe.paymentIntents.create>[0] = {
      amount: amountCents,
      currency: "usd",
      description: `${subjectName} — ${durationMin} min lesson for ${learnerName} on ${startDate.toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
      })}`,
      metadata: {
        lesson_id,
        payer_id: profile.id,
        tutor_id: lesson.tutor_id,
        amount_cents: String(amountCents),
      },
      receipt_email: user.email ?? undefined,
      automatic_payment_methods: { enabled: true },
      ...(process.env.STRIPE_PAYMENT_METHOD_CONFIG ? { payment_method_configuration: process.env.STRIPE_PAYMENT_METHOD_CONFIG } : {}),
      customer: customerId,
      setup_future_usage: "off_session" as const,
    };

    // If tutor has completed Stripe Connect onboarding, set up for later transfer
    // Funds are collected by platform and transferred on 1st/15th via cron
    if (tutor?.stripe_account_id && tutor.stripe_onboarding_complete) {
      paymentIntentParams.transfer_group = `lesson_${lesson_id}`;
    }

    // If a saved payment method was provided, attach it and confirm immediately
    if (payment_method_id) {
      paymentIntentParams.payment_method = payment_method_id;
      paymentIntentParams.confirm = true;
      paymentIntentParams.off_session = true;
      // Remove incompatible options when confirming with a saved card
      delete paymentIntentParams.automatic_payment_methods;
      delete (paymentIntentParams as Record<string, unknown>).payment_method_configuration;
      delete paymentIntentParams.setup_future_usage;
    }

    const paymentIntent = await stripe.paymentIntents.create(paymentIntentParams);

    if (payment_method_id && paymentIntent.status === "succeeded") {
      return NextResponse.json({
        confirmed: true,
        payment_intent_id: paymentIntent.id,
        amount: amountCents,
      });
    }

    return NextResponse.json({
      clientSecret: paymentIntent.client_secret,
      amount: amountCents,
    });
  } catch (err) {
    console.error("Stripe PaymentIntent error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create payment" },
      { status: 500 }
    );
  }
}
