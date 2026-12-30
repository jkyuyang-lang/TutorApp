"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LessonDetailsContent } from "@/components/lesson-details-content";
import { LoadingPlaceholder } from "@/components/loading-placeholder";
import { calculateRefund, calculateReschedule, type CancellationPolicy } from "@/lib/refund-policy";

interface LessonNote {
  covered: string | null;
  homework: string | null;
  next_steps: string | null;
  status: string;
}

export default function LessonDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const justCanceled = searchParams.get("canceled") === "1";

  const [lesson, setLesson] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);


  const loadLesson = useCallback(async () => {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { router.push("/login"); return; }

    const { data: profile } = await supabase
      .from("profiles")
      .select("id, role")
      .eq("user_id", user.id)
      .single();

    if (!profile) { router.push("/onboarding"); return; }

    const { data: lessonData } = await supabase
      .from("lessons")
      .select(`
        *,
        subjects(name),
        learners(full_name),
        tutors(id, profile_id, meeting_link, cancellation_policy, profiles(full_name)),
        lesson_notes(covered, homework, next_steps, status),
        payments(amount_cents, status, refunds(amount_cents, reason))
      `)
      .eq("id", id)
      .single();

    if (!lessonData) { router.push("/lessons"); return; }

    const isTutor = profile.role === "tutor";
    const isSuperadmin = profile.role === "superadmin";
    if (!isTutor && !isSuperadmin && lessonData.booked_by !== profile.id) {
      router.push("/lessons");
      return;
    }

    setLesson(lessonData as Record<string, unknown>);

    setLoading(false);
  }, [id, router]);

  useEffect(() => {
    loadLesson();
  }, [loadLesson]);

  if (loading || !lesson) {
    return <LoadingPlaceholder />;
  }

  const start = new Date(lesson.starts_at as string);
  const now = new Date();
  const isUpcoming = start > now && !["canceled", "late_cancel"].includes(lesson.status as string);
  const meetingLink = (lesson.meeting_link as string) || (lesson.tutors as { meeting_link: string | null })?.meeting_link;
  const canJoin = isUpcoming && lesson.status === "confirmed" && start.getTime() - now.getTime() < 15 * 60 * 1000;
  const tutorData = lesson.tutors as { profile_id: string; profiles: { full_name: string } } | null;
  const tutorProfile = tutorData?.profiles;
  const rawNotes = lesson.lesson_notes;
  const notes = Array.isArray(rawNotes) ? rawNotes as LessonNote[] : rawNotes ? [rawNotes as LessonNote] : [];
  const payments = lesson.payments as { amount_cents: number; status: string; refunds?: { amount_cents: number; reason: string | null }[] }[] | null;
  const rawPayment = payments?.[0];
  const refundTotal = rawPayment?.refunds?.reduce((sum, r) => sum + r.amount_cents, 0) || 0;
  const isCanceled = ["canceled", "late_cancel"].includes(lesson.status as string);
  const cancellationPolicy = (lesson.tutors as { cancellation_policy?: CancellationPolicy })?.cancellation_policy;

  let paymentRefundReason: string | null = rawPayment?.refunds?.[0]?.reason ?? null;
  let paymentRefundCents = refundTotal;
  let paymentChargeCents = refundTotal > 0 ? (rawPayment?.amount_cents ?? 0) - refundTotal : 0;

  if (isCanceled && rawPayment && rawPayment.amount_cents > 0 && refundTotal === 0 && cancellationPolicy) {
    const isRescheduled = lesson.cancel_reason === "Rescheduled";
    const refundCalc = isRescheduled
      ? calculateReschedule(cancellationPolicy, start, rawPayment.amount_cents)
      : calculateRefund(cancellationPolicy, start, rawPayment.amount_cents);
    paymentRefundReason = refundCalc.reason;
    paymentRefundCents = refundCalc.refund_amount_cents;
    paymentChargeCents = refundCalc.charge_amount_cents;
  }

  const payment = rawPayment ? {
    amount_cents: rawPayment.amount_cents,
    status: rawPayment.status,
    refund_amount_cents: paymentRefundCents,
    refund_reason: paymentRefundReason,
    charge_amount_cents: paymentChargeCents,
  } : undefined;


  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {justCanceled && (
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-green-100 text-green-600">
            <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
          </div>
          <h1 className="text-2xl font-bold">Lesson canceled</h1>
          <p className="text-muted-foreground">Your cancellation request has been processed.</p>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle><span className="font-normal">Booking ID: <span className="font-mono font-semibold">{(lesson.id as string).slice(0, 8)}</span></span></CardTitle>
        </CardHeader>
        <CardContent>
          <LessonDetailsContent
            subjectName={(lesson.subjects as { name: string })?.name}
            learnerName={(lesson.learners as { full_name: string })?.full_name}
            tutorName={tutorProfile?.full_name}
            startsAt={lesson.starts_at as string}
            endsAt={lesson.ends_at as string}
            format={lesson.format as string}
            meetingLink={meetingLink}
            focusNotes={isCanceled ? undefined : (lesson.focus_notes as string | null)}
            status={lesson.status as string}
            payment={payment}
            lessonNotes={notes}
            cancelReason={lesson.cancel_reason as string | null}
          >
            {isUpcoming && meetingLink && lesson.status === "confirmed" && (
              canJoin ? (
                <Button className="w-full mt-1 bg-black text-gold-400 hover:bg-black/90" size="md" render={<a href={meetingLink} target="_blank" rel="noopener noreferrer" />}>
                  Join lesson
                </Button>
              ) : (
                <p className="rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground text-center">
                  Join button will appear 15 minutes before the lesson starts.
                </p>
              )
            )}
          </LessonDetailsContent>
        </CardContent>
      </Card>

      <div className="flex gap-3">
        <Button variant="outline" size="md" render={<Link href="/lessons" />}>
          Back to lessons
        </Button>
        {isUpcoming && lesson.status === "confirmed" && (
          <>
            <Button size="md" render={<Link href={`/lessons/${id}/reschedule`} />}>
              Reschedule
            </Button>
            <Button variant="destructive" size="md" render={<Link href={`/lessons/${id}/cancel`} />}>
              Cancel lesson
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

