import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/admin";
import { notify } from "@/lib/notify";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LessonDetailsContent } from "@/components/lesson-details-content";
import { formatCurrency, formatLongDate, formatTimeRange } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { lessonStatusColors, getLessonStatusLabel } from "@/lib/status-colors";
import { calculateReschedule, type CancellationPolicy } from "@/lib/refund-policy";

export default async function ConfirmationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("id")
    .eq("user_id", user.id)
    .single();

  if (!profile) redirect("/onboarding");

  const { data: lesson } = await supabase
    .from("lessons")
    .select(`
      *,
      subjects(name),
      learners(full_name),
      tutors(
        id, slug, meeting_link,
        profiles(full_name)
      )
    `)
    .eq("id", id)
    .eq("booked_by", profile.id)
    .single();

  if (!lesson) redirect("/lessons");

  const adminClient = createServiceClient();

  // If lesson is still held (e.g. webhook hasn't arrived yet), confirm it now.
  // This handles the case where Stripe payment succeeded but the webhook
  // can't reach the server (e.g. localhost development).
  if (lesson.status === "held") {
    await adminClient
      .from("lessons")
      .update({ status: "confirmed", hold_expires_at: null })
      .eq("id", id);
    lesson.status = "confirmed";

    // Send notifications (email + SMS to tutor)
    notify("lesson_booked", { lesson_id: id });

    // Create payment record if pricing exists
    if (lesson.tutor_subject_id) {
      const { data: ts } = await adminClient
        .from("tutor_subjects")
        .select("prices")
        .eq("id", lesson.tutor_subject_id)
        .single();

      if (ts) {
        const durationMin = Math.round(
          (new Date(lesson.ends_at).getTime() - new Date(lesson.starts_at).getTime()) / 60000
        );
        const price = (ts.prices as Record<string, number>)?.[String(durationMin)];
        if (price) {
          const { count } = await adminClient
            .from("payments")
            .select("id", { count: "exact", head: true })
            .eq("lesson_id", id);

          if (!count) {
            await adminClient.from("payments").insert({
              lesson_id: id,
              payer_id: profile.id,
              tutor_id: lesson.tutor_id,
              amount_cents: Math.round(price * 100),
              status: "succeeded",
            });
          }
        }
      }
    }
  }

  // Fetch price for display
  let priceDollars: number | null = null;
  if (lesson.tutor_subject_id) {
    const { data: ts } = await adminClient
      .from("tutor_subjects")
      .select("prices")
      .eq("id", lesson.tutor_subject_id)
      .single();
    if (ts) {
      const durationMin = Math.round(
        (new Date(lesson.ends_at).getTime() - new Date(lesson.starts_at).getTime()) / 60000
      );
      priceDollars = (ts.prices as Record<string, number>)?.[String(durationMin)] ?? null;
    }
  }

  const tutorData = lesson.tutors as { id: string; slug: string | null; profiles: { full_name: string }; meeting_link: string | null } | null;
  const meetingLink = (lesson.meeting_link as string) || tutorData?.meeting_link;

  // Detect if this is a rescheduled lesson
  const { data: rescheduledFrom } = await adminClient
    .from("lessons")
    .select(`
      id, starts_at, ends_at, format, canceled_by, status,
      subjects(name), learners(full_name),
      tutors(cancellation_policy, profiles(full_name)),
      payments(amount_cents, status, refunds(amount_cents))
    `)
    .eq("rescheduled_to", id)
    .single();

  const isReschedule = !!rescheduledFrom;
  let rescheduleFee: number | null = null;
  let rescheduleCredit: number | null = null;
  let oldAmountCents: number | null = null;
  let rescheduleReason: string | null = null;

  if (isReschedule) {
    const oldPayment = (rescheduledFrom.payments as unknown as { amount_cents: number; status: string; refunds?: { amount_cents: number }[] }[])?.[0];
    const policy = (rescheduledFrom.tutors as unknown as { cancellation_policy: CancellationPolicy; profiles: { full_name: string } })?.cancellation_policy;

    if (oldPayment && oldPayment.amount_cents > 0) {
      oldAmountCents = oldPayment.amount_cents;
      const refundTotal = oldPayment.refunds?.reduce((s, r) => s + r.amount_cents, 0) ?? 0;
      if (refundTotal > 0) {
        rescheduleFee = oldPayment.amount_cents - refundTotal;
        rescheduleCredit = refundTotal;
      } else if (policy) {
        const oldStart = new Date(rescheduledFrom.starts_at);
        const result = calculateReschedule(policy, oldStart, oldPayment.amount_cents);
        rescheduleFee = result.charge_amount_cents;
        rescheduleCredit = result.refund_amount_cents;
        rescheduleReason = result.reason;
      }
    } else if (policy && priceDollars && priceDollars > 0) {
      const oldStart = new Date(rescheduledFrom.starts_at);
      const amountCents = Math.round(priceDollars * 100);
      oldAmountCents = amountCents;
      const result = calculateReschedule(policy, oldStart, amountCents);
      rescheduleFee = result.charge_amount_cents;
      rescheduleCredit = result.refund_amount_cents;
      rescheduleReason = result.reason;
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 py-8">
      <div className="text-center space-y-2">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-green-100 text-green-600">
          <CheckIcon />
        </div>
        <h1 className="text-2xl font-bold">
          {isReschedule ? "Lesson rescheduled!" : "Booking confirmed!"}
        </h1>
        <p className="text-muted-foreground">
          {isReschedule ? "Your lesson has been rescheduled." : "Your lesson has been scheduled."}
        </p>
      </div>

      {/* Old canceled lesson + refund (reschedule only) */}
      {isReschedule && rescheduledFrom && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Canceled Booking</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 text-sm">
              <div className="flex gap-4">
                <span className="text-muted-foreground w-28 shrink-0">Booking ID</span>
                <span className="font-mono font-bold">{rescheduledFrom.id.slice(0, 8)}</span>
              </div>
              <div className="flex gap-4">
                <span className="text-muted-foreground w-28 shrink-0">Subject</span>
                <span className="font-medium">{(rescheduledFrom.subjects as { name: string })?.name}</span>
              </div>
              <div className="flex gap-4">
                <span className="text-muted-foreground w-28 shrink-0">Date</span>
                <span className="font-medium">{formatLongDate(rescheduledFrom.starts_at)}</span>
              </div>
              <div className="flex gap-4">
                <span className="text-muted-foreground w-28 shrink-0">Time</span>
                <span className="font-medium">{formatTimeRange(rescheduledFrom.starts_at, rescheduledFrom.ends_at)}</span>
              </div>
              <div className="flex gap-4">
                <span className="text-muted-foreground w-28 shrink-0">Status</span>
                <Badge className={`text-xs border-0 ${lessonStatusColors[rescheduledFrom.status] || ""}`}>
                  {getLessonStatusLabel(rescheduledFrom.status)}
                </Badge>
              </div>
            </div>

            {lesson.focus_notes && (
              <div className="text-sm">
                <span className="font-medium text-muted-foreground">Reason for reschedule: </span>
                <span>{lesson.focus_notes}</span>
              </div>
            )}

            {/* Refund confirmation */}
            {oldAmountCents && oldAmountCents > 0 && (
              <div className="rounded-lg border border-yellow-200 bg-yellow-50 p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-6 w-6 items-center justify-center rounded-full bg-green-100 text-green-600 shrink-0">
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                  </div>
                  <p className="text-base font-bold">Refund Confirmation</p>
                </div>
                {rescheduleReason && (
                  <p className="text-sm text-muted-foreground">{rescheduleReason}</p>
                )}
                <div className="border-t border-black/10 pt-3 space-y-2">
                  <div className="flex justify-between text-sm">
                    <span>Original payment</span>
                    <span className="font-bold">{formatCurrency(oldAmountCents)}</span>
                  </div>
                  {rescheduleCredit !== null && rescheduleCredit > 0 && (
                    <div className="flex justify-between text-sm">
                      <span>Credit applied ({Math.round((rescheduleCredit / oldAmountCents) * 100)}%)</span>
                      <span className="font-bold text-green-600">+{formatCurrency(rescheduleCredit)}</span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* New lesson details */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{isReschedule ? "New Booking" : "Lesson Details"}</CardTitle>
        </CardHeader>
        <CardContent>
          <LessonDetailsContent
            bookingId={lesson.id}
            subjectName={(lesson.subjects as { name: string })?.name}
            learnerName={(lesson.learners as { full_name: string })?.full_name}
            tutorName={tutorData?.profiles?.full_name}
            tutorHref={tutorData ? `/tutor/${tutorData.slug || tutorData.id}` : null}
            startsAt={lesson.starts_at}
            endsAt={lesson.ends_at}
            format={lesson.format}
            meetingLink={meetingLink}
            showMeetingHelp
            focusNotes={isReschedule ? undefined : lesson.focus_notes}
            priceDollars={priceDollars}
          />
        </CardContent>
      </Card>

      <div className="text-center">
        <Link href="/lessons" className="text-base font-medium text-primary underline-offset-4 hover:underline">
          ← Go to lessons
        </Link>
      </div>
    </div>
  );
}

function CheckIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="32"
      height="32"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

