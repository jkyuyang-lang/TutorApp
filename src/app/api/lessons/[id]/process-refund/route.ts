import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getStripe } from "@/lib/stripe";
import { calculateRefund, type CancellationPolicy } from "@/lib/refund-policy";

/**
 * POST /api/lessons/[id]/process-refund
 * Processes refund for a lesson based on its current status and the tutor's cancellation policy.
 * Called when an admin changes lesson status to canceled/late_cancel/no_show via the dashboard.
 * Skips if a refund already exists for the payment.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Verify caller is tutor or superadmin
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, role")
    .eq("user_id", user.id)
    .single();

  if (!profile || !["tutor", "superadmin"].includes(profile.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Fetch lesson with tutor's cancellation policy
  const { data: lesson } = await supabase
    .from("lessons")
    .select("*, tutors(cancellation_policy)")
    .eq("id", id)
    .single();

  if (!lesson) {
    return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
  }

  if (!["canceled", "late_cancel", "no_show"].includes(lesson.status)) {
    return NextResponse.json({ error: "Lesson is not in a refundable status" }, { status: 400 });
  }

  // Check for existing payment
  const { data: payment } = await supabase
    .from("payments")
    .select("*")
    .eq("lesson_id", id)
    .in("status", ["succeeded", "partially_refunded"])
    .single();

  if (!payment) {
    return NextResponse.json({ success: true, message: "No payment to refund" });
  }

  // Check if refund already exists
  const { data: existingRefunds } = await supabase
    .from("refunds")
    .select("id")
    .eq("payment_id", payment.id)
    .limit(1);

  if (existingRefunds && existingRefunds.length > 0) {
    return NextResponse.json({ success: true, message: "Refund already exists" });
  }

  const policy = (lesson.tutors as unknown as { cancellation_policy: CancellationPolicy })
    ?.cancellation_policy;

  if (!policy) {
    return NextResponse.json({ error: "No cancellation policy found" }, { status: 400 });
  }

  const isNoShow = lesson.status === "no_show";
  const refund = calculateRefund(
    policy,
    new Date(lesson.starts_at),
    payment.amount_cents,
    undefined,
    isNoShow
  );

  if (refund.refund_amount_cents > 0 && payment.stripe_payment_intent_id) {
    try {
      const stripe = await getStripe();
      const stripeRefund = await stripe.refunds.create({
        payment_intent: payment.stripe_payment_intent_id,
        amount: refund.refund_amount_cents,
      });

      await supabase.from("refunds").insert({
        payment_id: payment.id,
        stripe_refund_id: stripeRefund.id,
        amount_cents: refund.refund_amount_cents,
        reason: refund.reason,
        policy_applied: policy,
      });

      const newPaymentStatus =
        refund.refund_amount_cents >= payment.amount_cents
          ? "refunded"
          : "partially_refunded";
      await supabase
        .from("payments")
        .update({ status: newPaymentStatus })
        .eq("id", payment.id);
    } catch (err) {
      console.error("Stripe refund error:", err);
      // Still record the refund intent
      await supabase.from("refunds").insert({
        payment_id: payment.id,
        amount_cents: refund.refund_amount_cents,
        reason: `${refund.reason} (Stripe refund failed)`,
        policy_applied: policy,
      });
    }
  } else if (refund.refund_amount_cents > 0) {
    // No Stripe payment intent — record refund locally
    await supabase.from("refunds").insert({
      payment_id: payment.id,
      amount_cents: refund.refund_amount_cents,
      reason: refund.reason,
      policy_applied: policy,
    });
  }

  return NextResponse.json({ success: true, refund });
}
