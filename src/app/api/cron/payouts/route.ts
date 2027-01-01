import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe";

/**
 * Cron job to issue tutor payouts on the 1st and 15th of each month.
 * Transfers accumulated lesson earnings to each tutor's connected Stripe account.
 *
 * Schedule: runs daily, but only processes on the 1st and 15th.
 * Trigger via Netlify scheduled functions or external cron.
 */
export async function POST(req: NextRequest) {
  // Verify cron secret
  const secret = req.headers.get("x-cron-secret") || new URL(req.url).searchParams.get("secret");
  if (secret !== process.env.NOTIFY_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const today = new Date();
  const dayOfMonth = today.getDate();

  // Only run on 1st and 15th
  if (dayOfMonth !== 1 && dayOfMonth !== 15) {
    return NextResponse.json({ message: "Not a payout day", skipped: true });
  }

  const supabase = createServiceClient();

  // Calculate the payout period
  let periodStart: Date;
  let periodEnd: Date;

  if (dayOfMonth === 1) {
    // Paying for 16th–end of previous month
    const prevMonth = new Date(today.getFullYear(), today.getMonth() - 1, 16);
    const lastDay = new Date(today.getFullYear(), today.getMonth(), 0);
    periodStart = prevMonth;
    periodEnd = lastDay;
  } else {
    // Paying for 1st–15th of current month
    periodStart = new Date(today.getFullYear(), today.getMonth(), 1);
    periodEnd = new Date(today.getFullYear(), today.getMonth(), 15);
  }

  const periodStartStr = periodStart.toISOString().slice(0, 10);
  const periodEndStr = periodEnd.toISOString().slice(0, 10);

  // Find all completed lessons with succeeded payments in this period
  // that haven't been paid out yet
  const { data: payments, error: payErr } = await supabase
    .from("payments")
    .select("id, tutor_id, amount_cents, lesson_id")
    .eq("status", "succeeded")
    .gte("created_at", `${periodStartStr}T00:00:00Z`)
    .lte("created_at", `${periodEndStr}T23:59:59Z`);

  if (payErr) {
    console.error("Failed to fetch payments:", payErr);
    return NextResponse.json({ error: payErr.message }, { status: 500 });
  }

  if (!payments || payments.length === 0) {
    return NextResponse.json({ message: "No payments to process", payouts: 0 });
  }

  // Group payments by tutor
  const tutorTotals = new Map<string, number>();
  for (const p of payments) {
    const current = tutorTotals.get(p.tutor_id) || 0;
    tutorTotals.set(p.tutor_id, current + p.amount_cents);
  }

  const results: Array<{ tutor_id: string; amount_cents: number; status: string; error?: string }> = [];

  for (const [tutorId, totalCents] of tutorTotals) {
    // Get tutor's Stripe Connect account
    const { data: tutor } = await supabase
      .from("tutors")
      .select("stripe_account_id, stripe_onboarding_complete")
      .eq("id", tutorId)
      .single();

    if (!tutor?.stripe_account_id || !tutor.stripe_onboarding_complete) {
      // Record a pending payout — will be processed when tutor completes onboarding
      await supabase.from("tutor_payouts").insert({
        tutor_id: tutorId,
        amount_cents: totalCents,
        period_start: periodStartStr,
        period_end: periodEndStr,
        status: "pending",
      });

      results.push({ tutor_id: tutorId, amount_cents: totalCents, status: "pending", error: "No connected account" });
      continue;
    }

    try {
      // Create a transfer to the tutor's connected account
      const stripe = await getStripe();
      const transfer = await stripe.transfers.create({
        amount: totalCents,
        currency: "usd",
        destination: tutor.stripe_account_id,
        description: `Tutor payout for ${periodStartStr} to ${periodEndStr}`,
      });

      await supabase.from("tutor_payouts").insert({
        tutor_id: tutorId,
        stripe_transfer_id: transfer.id,
        amount_cents: totalCents,
        period_start: periodStartStr,
        period_end: periodEndStr,
        status: "paid",
        paid_at: new Date().toISOString(),
      });

      results.push({ tutor_id: tutorId, amount_cents: totalCents, status: "paid" });
    } catch (err) {
      console.error(`Payout failed for tutor ${tutorId}:`, err);

      await supabase.from("tutor_payouts").insert({
        tutor_id: tutorId,
        amount_cents: totalCents,
        period_start: periodStartStr,
        period_end: periodEndStr,
        status: "failed",
      });

      results.push({
        tutor_id: tutorId,
        amount_cents: totalCents,
        status: "failed",
        error: err instanceof Error ? err.message : "Transfer failed",
      });
    }
  }

  return NextResponse.json({
    message: `Processed payouts for period ${periodStartStr} to ${periodEndStr}`,
    results,
  });
}
