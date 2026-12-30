"use client";

import Link from "next/link";
import { Separator } from "@/components/ui/separator";
import { formatLongDate, formatTimeRange, formatCurrency } from "@/lib/format";
import { getLessonDisplayStatus, getLessonStatusLabel, lessonStatusColors } from "@/lib/status-colors";
import { Badge } from "@/components/ui/badge";

interface LessonNote {
  covered: string | null;
  homework: string | null;
  next_steps: string | null;
  status: string;
}

interface Payment {
  amount_cents: number;
  status: string;
  refund_amount_cents?: number;
  refund_reason?: string | null;
  charge_amount_cents?: number;
}

export interface LessonDetailsData {
  bookingId?: string;
  subjectName?: string;
  learnerName?: string;
  tutorName?: string;
  startsAt: string;
  endsAt: string;
  format?: string;
  meetingLink?: string | null;
  focusNotes?: string | null;
  status?: string;
  payment?: Payment | null;
  lessonNotes?: LessonNote[];
  /** For confirmation page — shows price in large text with border-top */
  priceDollars?: number | null;
  /** Show the join help text for confirmation pages */
  showMeetingHelp?: boolean;
  /** Link to tutor's profile page */
  tutorHref?: string | null;
  /** User-provided reason for cancellation */
  cancelReason?: string | null;
  /** Content rendered right after the payment/credit rows (e.g., join button) */
  children?: React.ReactNode;
}

export function LessonDetailsContent({
  bookingId,
  subjectName,
  learnerName,
  tutorName,
  startsAt,
  endsAt,
  format,
  focusNotes,
  status,
  payment,
  lessonNotes,
  priceDollars,
  cancelReason,
  tutorHref,
  children,
}: LessonDetailsData) {
  const publishedNote = lessonNotes?.find((n) => n.status === "published");

  return (
    <div className="space-y-3 text-sm">
      {bookingId && <DetailRow label="Booking ID" value={<span className="font-mono font-semibold">{bookingId.slice(0, 8)}</span>} />}
      {subjectName && <DetailRow label="Subject" value={subjectName} />}
      {learnerName !== undefined && <DetailRow label="Learner" value={learnerName} />}
      {tutorName !== undefined && (
        tutorHref ? (
          <div className="flex gap-4 text-sm">
            <span className="text-muted-foreground w-28 shrink-0">Tutor</span>
            <Link href={tutorHref} className="font-medium capitalize text-primary underline underline-offset-4 hover:text-blue-600">
              {tutorName || "—"}
            </Link>
          </div>
        ) : (
          <DetailRow label="Tutor" value={tutorName} />
        )
      )}
      <DetailRow
        label="Date"
        value={formatLongDate(startsAt)}
      />
      <DetailRow
        label="Time"
        value={formatTimeRange(startsAt, endsAt)}
      />
      {status && (() => {
        const displayStatus = getLessonDisplayStatus(status, startsAt, endsAt);
        const label = getLessonStatusLabel(displayStatus);
        return (
          <div className="flex items-start gap-4 text-sm">
            <span className="text-muted-foreground w-28 shrink-0">Status</span>
            <Badge variant="secondary" className={`text-xs ${lessonStatusColors[displayStatus] || ""}`}>
              {label}
            </Badge>
          </div>
        );
      })()}
      {cancelReason && ["canceled", "late_cancel"].includes(status ?? "") && (
        <DetailRow label="Cancel reason" value={cancelReason} />
      )}
      <DetailRow
        label="Duration"
        value={`${Math.round((new Date(endsAt).getTime() - new Date(startsAt).getTime()) / 60000)} min`}
      />
      {format && <DetailRow label="Format" value={format} />}


      {payment && (
        <>
          <div className="flex gap-4 text-sm">
            <span className="text-muted-foreground w-28 shrink-0">Amount</span>
            <span className="font-bold">
              {formatCurrency(payment.amount_cents)}
            </span>
          </div>
          {status &&
            ["canceled", "late_cancel"].includes(status) &&
            (payment.refund_amount_cents ?? 0) > 0 && (
              <div className="rounded-lg border border-yellow-200 bg-yellow-50 p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-6 w-6 items-center justify-center rounded-full bg-green-100 text-green-600 shrink-0">
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                  </div>
                  <p className="text-base font-bold">Refund Confirmation</p>
                </div>
                {payment.refund_reason && (
                  <p className="text-sm text-muted-foreground">{payment.refund_reason}</p>
                )}
                <div className="border-t border-black/10 pt-3 space-y-2">
                  <div className="flex justify-between text-sm">
                    <span>Original payment</span>
                    <span className="font-bold">{formatCurrency(payment.amount_cents)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span>Refund amount ({Math.round((payment.refund_amount_cents! / payment.amount_cents) * 100)}%)</span>
                    <span className="font-bold text-green-600">
                      +{formatCurrency(payment.refund_amount_cents!)}
                    </span>
                  </div>
                </div>
              </div>
            )}
        </>
      )}

      {children}

      {focusNotes && (
        <>
          <Separator />
          <div className="text-sm">
            <span className="font-medium text-muted-foreground">Notes for tutor: </span>
            <span>{focusNotes}</span>
          </div>
        </>
      )}

      {publishedNote && (
        <>
          <Separator />
          <div className="space-y-2">
            <p className="font-medium">Lesson Notes</p>
            {publishedNote.covered && (
              <div>
                <p className="text-xs font-medium text-muted-foreground">
                  What we covered
                </p>
                <p>{publishedNote.covered}</p>
              </div>
            )}
            {publishedNote.homework && (
              <div>
                <p className="text-xs font-medium text-muted-foreground">
                  Homework
                </p>
                <p>{publishedNote.homework}</p>
              </div>
            )}
            {publishedNote.next_steps && (
              <div>
                <p className="text-xs font-medium text-muted-foreground">
                  Next steps
                </p>
                <p>{publishedNote.next_steps}</p>
              </div>
            )}
          </div>
        </>
      )}

      {priceDollars != null && priceDollars > 0 && (
        <div className="flex items-center gap-4 border-t pt-3 mt-1">
          <span className="font-medium w-28 shrink-0">Total</span>
          <span className="text-xl font-bold">${priceDollars.toFixed(2)}</span>
        </div>
      )}
    </div>
  );
}

function DetailRow({
  label,
  value,
}: {
  label: string;
  value?: string | null | React.ReactNode;
}) {
  return (
    <div className="flex gap-4 text-sm">
      <span className="text-muted-foreground w-28 shrink-0">{label}</span>
      <span className="font-medium capitalize">{value || "—"}</span>
    </div>
  );
}
