import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { BillingContent } from "./billing-content";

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
  const paymentQuery = supabase
    .from("payments")
    .select(`
      id, lesson_id, amount_cents, currency, status, created_at,
      lessons(starts_at, ends_at, format, status, subjects(name), learners(full_name), tutors(profiles(full_name))),
      refunds(amount_cents, created_at)
    `)
    .order("created_at", { ascending: false })
    .limit(50);

  if (isTutor && tutorId) {
    paymentQuery.eq("tutor_id", tutorId);
  } else if (!isSuperadmin) {
    paymentQuery.eq("payer_id", profile.id);
  }
  // Superadmins see all payments (no filter)

  const { data: payments } = await paymentQuery;

  // Flatten payment data for the client component
  const paymentRows = (payments ?? []).map((p) => {
    const lesson = p.lessons as unknown as {
      starts_at: string;
      ends_at: string;
      format: string;
      status: string;
      subjects: { name: string };
      learners: { full_name: string };
      tutors: { profiles: { full_name: string } };
    } | null;
    const refunds = p.refunds as unknown as { amount_cents: number; created_at: string }[] | null;
    const refund_amount_cents = (refunds ?? []).reduce((sum, r) => sum + r.amount_cents, 0);
    const refund_created_at = (refunds ?? []).length > 0 ? (refunds as { amount_cents: number; created_at: string }[])[0].created_at : null;
    return {
      id: p.id,
      lesson_id: (p as unknown as { lesson_id: string }).lesson_id,
      amount_cents: p.amount_cents,
      currency: p.currency,
      status: p.status,
      created_at: p.created_at,
      refund_amount_cents,
      refund_created_at,
      subject_name: lesson?.subjects?.name || "Lesson",
      learner_name: lesson?.learners?.full_name || "—",
      lesson_starts_at: lesson?.starts_at || null,
      lesson_ends_at: lesson?.ends_at || null,
      lesson_format: lesson?.format || null,
      lesson_status: lesson?.status || null,
      tutor_name: lesson?.tutors?.profiles?.full_name || null,
    };
  });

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
  // Superadmins see all credits (no filter)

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
      payments={paymentRows}
      credits={creditRows}
    />
  );
}
