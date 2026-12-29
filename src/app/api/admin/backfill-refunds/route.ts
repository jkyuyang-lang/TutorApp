import { NextResponse } from "next/server";
import { requireSuperadmin } from "@/lib/admin";
import { createServiceClient } from "@/lib/supabase/admin";
import { type CancellationPolicy } from "@/lib/refund-policy";

/**
 * POST /api/admin/backfill-refunds
 * Creates refund records for all canceled/late_cancel/no_show lessons
 * that have a payment but no refund record.
 * Uses the lesson status to determine refund amount:
 *   - canceled → full refund (100%)
 *   - late_cancel → partial refund based on cancellation policy
 *   - no_show → refund based on no_show_charge_pct
 * Does NOT touch Stripe — only creates local refund records.
 */
export async function POST() {
  const auth = await requireSuperadmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const supabase = createServiceClient();

  // Get all lessons that are canceled/late_cancel/no_show
  const { data: lessons, error: fetchError } = await supabase
    .from("lessons")
    .select(`
      id, starts_at, status,
      tutors(cancellation_policy),
      payments(id, amount_cents, status, refunds(id))
    `)
    .in("status", ["canceled", "late_cancel", "no_show"]);

  if (fetchError) {
    return NextResponse.json({ error: fetchError.message }, { status: 500 });
  }

  if (!lessons || lessons.length === 0) {
    return NextResponse.json({ success: true, created: 0, skipped: 0, total: 0 });
  }

  let created = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (const lesson of lessons) {
    const payments = lesson.payments as { id: string; amount_cents: number; status: string; refunds: { id: string }[] }[];
    const payment = payments?.[0];
    if (!payment) { skipped++; continue; }

    // Skip if refund already exists
    if (payment.refunds && payment.refunds.length > 0) { skipped++; continue; }

    const policy = (lesson.tutors as unknown as { cancellation_policy: CancellationPolicy })
      ?.cancellation_policy;
    if (!policy) { skipped++; continue; }

    // Determine refund amount based on lesson status
    let refundAmountCents: number;
    let reason: string;

    if (lesson.status === "canceled") {
      // Regular cancel → full refund
      refundAmountCents = payment.amount_cents;
      reason = "Cancelled — full refund (backfill)";
    } else if (lesson.status === "late_cancel") {
      // Late cancel → partial refund based on policy
      const refundPct = policy.partial_refund_pct ?? 50;
      refundAmountCents = Math.round((payment.amount_cents * refundPct) / 100);
      reason = `Late cancellation — ${refundPct}% refund (backfill)`;
    } else {
      // No-show → refund = 100% - charge%
      const chargePct = policy.no_show_charge_pct ?? 100;
      refundAmountCents = Math.round((payment.amount_cents * (100 - chargePct)) / 100);
      reason = `No-show — ${chargePct}% charged (backfill)`;
    }

    if (refundAmountCents > 0) {
      const { error: insertError } = await supabase.from("refunds").insert({
        payment_id: payment.id,
        amount_cents: refundAmountCents,
        reason,
        policy_applied: policy,
      });
      if (insertError) {
        errors.push(`Lesson ${lesson.id}: ${insertError.message}`);
      } else {
        created++;
      }
    } else {
      skipped++;
    }
  }

  return NextResponse.json({ success: true, created, skipped, total: lessons.length, errors });
}
