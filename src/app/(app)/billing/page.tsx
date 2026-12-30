import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { BillingContent } from "./billing-content";
import { calculateRefund, calculateReschedule, type CancellationPolicy } from "@/lib/refund-policy";

export default async function BillingPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, role")
    .eq("user_id", user.id)
    .single();
  if (!profile) redirect("/onboarding");

  const isTutor = profile.role === "tutor";
  const isSuperadmin = profile.role === "superadmin";
  let tutorId: string | null = null;
  if (isTutor) {
    const { data: tutor } = await supabase
      .from("tutors").select("id").eq("profile_id", profile.id).single();
    tutorId = tutor?.id ?? null;
  }

  // Fetch payments with lesson + tutor details + refunds
  let paymentQuery = supabase
    .from("payments")
    .select(`
      id, lesson_id, payer_id, amount_cents, currency, status, created_at,
      lessons(starts_at, ends_at, format, status, subjects(name), learners(full_name), tutors(id, slug, profiles(full_name))),
      refunds(amount_cents, created_at)
    `)
    .order("created_at", { ascending: false })
    .limit(isSuperadmin ? 200 : 50);

  if (isTutor && tutorId) {
    paymentQuery = paymentQuery.eq("tutor_id", tutorId);
  } else if (!isSuperadmin) {
    paymentQuery = paymentQuery.eq("payer_id", profile.id);
  }

  const { data: payments } = await paymentQuery;

  // Fetch extra lesson fields (cancel_reason) and tutor policy separately
  // since adding them to the nested select breaks the Supabase type parser
  const lessonIds = (payments ?? []).map((p) => p.lesson_id).filter(Boolean) as string[];
  let lessonExtras: Record<string, { cancel_reason: string | null; cancellation_policy: CancellationPolicy | null }> = {};
  if (lessonIds.length > 0) {
    const { data: extras } = await supabase
      .from("lessons")
      .select("id, cancel_reason, tutors(cancellation_policy)")
      .in("id", lessonIds);
    if (extras) {
      lessonExtras = Object.fromEntries(extras.map((e) => [
        e.id,
        {
          cancel_reason: e.cancel_reason,
          cancellation_policy: (e.tutors as unknown as { cancellation_policy: CancellationPolicy | null })?.cancellation_policy ?? null,
        },
      ]));
    }
  }

  // Flatten payment data for the client component
  const paymentRows = (payments ?? []).map((p) => {
    const lesson = p.lessons as unknown as {
      starts_at: string;
      ends_at: string;
      format: string;
      status: string;
      subjects: { name: string };
      learners: { full_name: string };
      tutors: { id: string; slug: string | null; profiles: { full_name: string } };
    } | null;
    const extra = lessonExtras[p.lesson_id] ?? null;
    const refunds = p.refunds as unknown as { amount_cents: number; created_at: string }[] | null;
    let refund_amount_cents = (refunds ?? []).reduce((sum, r) => sum + r.amount_cents, 0);
    let refund_created_at = (refunds ?? []).length > 0 ? (refunds as { amount_cents: number; created_at: string }[])[0].created_at : null;

    // Reconstruct refund from policy when no refund records exist but lesson is canceled
    const isCanceled = lesson && ["canceled", "late_cancel"].includes(lesson.status);
    const policy = extra?.cancellation_policy;
    if (isCanceled && refund_amount_cents === 0 && p.amount_cents > 0 && policy) {
      const start = new Date(lesson.starts_at);
      const isRescheduled = extra?.cancel_reason === "Rescheduled";
      const calc = isRescheduled
        ? calculateReschedule(policy, start, p.amount_cents)
        : calculateRefund(policy, start, p.amount_cents);
      refund_amount_cents = calc.refund_amount_cents;
      refund_created_at = lesson.starts_at; // approximate
    }

    return {
      id: p.id,
      lesson_id: (p as unknown as { lesson_id: string }).lesson_id,
      amount_cents: p.amount_cents,
      currency: p.currency,
      status: p.status,
      created_at: p.created_at,
      archived: (p as unknown as { archived: boolean }).archived ?? false,
      refund_amount_cents,
      refund_created_at,
      subject_name: lesson?.subjects?.name || "Lesson",
      learner_name: lesson?.learners?.full_name || "—",
      lesson_starts_at: lesson?.starts_at || null,
      lesson_ends_at: lesson?.ends_at || null,
      lesson_format: lesson?.format || null,
      lesson_status: lesson?.status || null,
      cancel_reason: extra?.cancel_reason || null,
      rescheduled_to: null as string | null,
      tutor_name: lesson?.tutors?.profiles?.full_name || null,
      tutor_href: lesson?.tutors ? `/tutor/${lesson.tutors.slug || lesson.tutors.id}` : null,
      client_profile_id: (p as unknown as { payer_id: string }).payer_id || null,
    };
  });

  // Build reschedule chains: each original rescheduled lesson gets a chain of all
  // subsequent lessons stacked on a single row.
  // E.g., A→B→C shows as one row with chain: [B details, C details]

  // 1. Fetch all reschedule links
  const { data: allRescheduleLinks } = await supabase
    .from("lessons")
    .select("id, rescheduled_to")
    .not("rescheduled_to", "is", null);

  const directMap: Record<string, string> = {};
  const isTarget = new Set<string>();
  if (allRescheduleLinks) {
    for (const l of allRescheduleLinks) {
      directMap[l.id] = l.rescheduled_to as string;
      isTarget.add(l.rescheduled_to as string);
    }
  }

  // 2. Find chain origins (lessons that start a chain but are not themselves a target)
  const chainOrigins = new Set<string>();
  for (const id of Object.keys(directMap)) {
    if (!isTarget.has(id)) chainOrigins.add(id);
  }

  // 3. Walk each chain and collect all subsequent lesson IDs
  const chains: Record<string, string[]> = {}; // origin → [next1, next2, ...]
  const allChainMemberIds = new Set<string>();
  for (const origin of chainOrigins) {
    const chain: string[] = [];
    let current = directMap[origin];
    const visited = new Set<string>();
    while (current && !visited.has(current)) {
      visited.add(current);
      chain.push(current);
      allChainMemberIds.add(current);
      current = directMap[current];
    }
    if (chain.length > 0) {
      chains[origin] = chain;
    }
  }

  // 4. Fetch lesson + payment details for all chain members
  const chainLessonIds = [...allChainMemberIds];
  type ChainEntry = {
    id: string;
    starts_at: string;
    ends_at: string;
    status: string;
    cancel_reason: string | null;
    amount_cents: number;
    payment_created_at: string | null;
    refund_amount_cents: number;
    refund_created_at: string | null;
  };
  const chainLessonMap: Record<string, ChainEntry> = {};

  if (chainLessonIds.length > 0) {
    const { data: chainLessons } = await supabase
      .from("lessons")
      .select("id, starts_at, ends_at, status, cancel_reason")
      .in("id", chainLessonIds);

    // Build a map of payment rows by lesson_id for quick lookup
    const paymentByLessonId: Record<string, typeof paymentRows[0]> = {};
    for (const p of paymentRows) {
      paymentByLessonId[p.lesson_id] = p;
    }

    if (chainLessons) {
      for (const cl of chainLessons) {
        const pmt = paymentByLessonId[cl.id];
        const extra = lessonExtras[cl.id];
        let refundCents = pmt?.refund_amount_cents ?? 0;
        let refundDate = pmt?.refund_created_at ?? null;

        // Reconstruct refund from policy if needed
        if (["canceled", "late_cancel"].includes(cl.status) && refundCents === 0 && pmt && pmt.amount_cents > 0) {
          const policy = extra?.cancellation_policy;
          if (policy) {
            const isRescheduled = cl.cancel_reason === "Rescheduled";
            const calc = isRescheduled
              ? calculateReschedule(policy, new Date(cl.starts_at), pmt.amount_cents)
              : calculateRefund(policy, new Date(cl.starts_at), pmt.amount_cents);
            refundCents = calc.refund_amount_cents;
            refundDate = cl.starts_at;
          }
        }

        chainLessonMap[cl.id] = {
          id: cl.id,
          starts_at: cl.starts_at,
          ends_at: cl.ends_at,
          status: cl.status,
          cancel_reason: cl.cancel_reason,
          amount_cents: pmt?.amount_cents ?? 0,
          payment_created_at: pmt?.created_at ?? null,
          refund_amount_cents: refundCents,
          refund_created_at: refundDate,
        };
      }
    }
  }

  // 5. Build enriched rows: filter out all chain members, attach chain to origin
  const enrichedPaymentRows = paymentRows
    .filter((p) => !allChainMemberIds.has(p.lesson_id))
    .map((p) => ({
      ...p,
      reschedule_chain: chains[p.lesson_id]
        ? chains[p.lesson_id].map((id) => chainLessonMap[id]).filter(Boolean)
        : [],
    }));

  // Fetch credits
  const creditQuery = supabase
    .from("credits")
    .select("id, amount_cents, reason, expires_at")
    .is("used_at", null)
    .order("created_at", { ascending: false });

  if (isTutor && tutorId) {
    creditQuery.eq("tutor_id", tutorId);
  } else if (!isSuperadmin) {
    creditQuery.eq("account_holder_id", profile.id);
  }

  const { data: credits } = await creditQuery;

  const creditRows = (credits ?? []).map((c) => ({
    id: c.id,
    amount_cents: c.amount_cents,
    reason: c.reason,
    expires_at: c.expires_at,
  }));

  // Calculate totals
  const totalPaid = paymentRows
    .filter((p) => p.status === "succeeded" || p.status === "partially_refunded")
    .reduce((sum, p) => sum + p.amount_cents, 0);

  const totalRefunded = paymentRows.reduce((sum, p) => sum + p.refund_amount_cents, 0);
  const totalCredits = creditRows.reduce((sum, c) => sum + c.amount_cents, 0);

  return (
    <BillingContent
      isTutor={isTutor}
      isSuperadmin={isSuperadmin}
      totalPaid={totalPaid}
      totalRefunded={totalRefunded}
      totalCredits={totalCredits}
      payments={enrichedPaymentRows}
      credits={creditRows}
    />
  );
}
