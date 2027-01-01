"use client";

import { useEffect, useState } from "react";
import { lessonStatusColors as statusColors, getLessonDisplayStatus, getLessonStatusLabel } from "@/lib/status-colors";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MessageCircle, CheckCircle, MinusCircle, Clock } from "lucide-react";
import { formatTime, formatTimeWithZone, formatCurrency } from "@/lib/format";

export interface LessonTileData {
  id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  format: string;
  tutor_id: string;
  meeting_link: string | null;
  subjects: { name: string } | null;
  learners: { full_name: string } | null;
  tutors: { meeting_link: string | null; profiles: { full_name: string } | null } | null;
  payments: { amount_cents: number; status: string; created_at: string; refunds?: { amount_cents: number; created_at: string }[] }[] | null;
}

export function LessonTile({
  lesson,
  unreadCount = 0,
  isUpcoming,
  onClick,
}: {
  lesson: LessonTileData;
  unreadCount?: number;
  isUpcoming: boolean;
  onClick: () => void;
}) {
  const start = new Date(lesson.starts_at);
  const end = new Date(lesson.ends_at);
  const durationMin = Math.round((end.getTime() - start.getTime()) / 60000);
  const displayStatus = getLessonDisplayStatus(lesson.status, lesson.starts_at, lesson.ends_at);
  const statusLabel = getLessonStatusLabel(displayStatus);
  const tutorName = (lesson.tutors as unknown as { profiles: { full_name: string } })?.profiles?.full_name ?? "\u2014";
  const subjectName = lesson.subjects?.name ?? "Tutoring";
  const learnerName = lesson.learners?.full_name ?? "\u2014";
  const payment = lesson.payments?.[0];

  const dayName = start.toLocaleDateString(undefined, { weekday: "short" }).toUpperCase();
  const monthDay = start.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const year = start.getFullYear();

  const meetingLink = lesson.meeting_link || (lesson.tutors as unknown as { meeting_link: string | null })?.meeting_link;

  // Live countdown + join window for upcoming lessons
  const [countdown, setCountdown] = useState("");
  const [canJoin, setCanJoin] = useState(false);
  const [tileActive, setTileActive] = useState(false);
  useEffect(() => {
    if (!isUpcoming) return;
    function update() {
      const now = Date.now();
      const diff = start.getTime() - now;
      const isActive = now >= start.getTime() && now <= end.getTime();
      setTileActive(isActive);
      setCanJoin(isActive || (diff > 0 && diff < 15 * 60 * 1000));
      if (diff <= 0) { setCountdown("Now"); return; }
      const days = Math.floor(diff / 86400000);
      const hours = Math.floor((diff % 86400000) / 3600000);
      const minutes = Math.floor((diff % 3600000) / 60000);
      const seconds = Math.floor((diff % 60000) / 1000);
      if (days > 0) setCountdown(`${days}d ${hours}h ${minutes}m`);
      else if (hours > 0) setCountdown(`${hours}h ${minutes}m ${seconds}s`);
      else setCountdown(`${minutes}m ${seconds}s`);
    }
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isUpcoming, lesson.starts_at]);

  return (
    <div
      className={`rounded-xl overflow-hidden border shadow-sm hover:shadow-md hover:border-gold-400/50 transition-all flex flex-col ${
        isUpcoming
          ? "bg-white border-gray-200"
          : "bg-gray-50 border-gray-200/70 opacity-75"
      }`}
    >
      {/* Header */}
      <div className="px-4 pt-3 pb-2 flex items-center justify-between">
        <span className="font-semibold text-sm truncate">{subjectName}</span>
        <div className="flex items-center gap-2 shrink-0">
          {unreadCount > 0 && (
            <div className="relative">
              <MessageCircle className="size-4 text-primary" />
              <span className="absolute -top-1.5 -right-1.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-red-500 px-0.5 text-[9px] font-bold text-white">
                {unreadCount}
              </span>
            </div>
          )}
          <Badge className={`text-[10px] px-1.5 py-0 leading-5 ${tileActive ? statusColors["in_progress"] : statusColors[displayStatus] || ""}`}>
            {tileActive ? getLessonStatusLabel("in_progress") : statusLabel}
          </Badge>
        </div>
      </div>

      {/* Countdown + Join (upcoming) */}
      {isUpcoming && countdown && (
        <div className={`mx-4 mt-1 mb-2 rounded-lg px-4 py-3 text-center space-y-2 flex flex-col items-center justify-center ${tileActive ? "bg-purple-700" : "bg-green-700"}`} style={{ minHeight: "10rem" }}>
          <p className={`text-[10px] font-semibold uppercase tracking-widest mb-0.5 ${tileActive ? "text-purple-200" : "text-green-200"}`}>
            {tileActive ? "In progress" : "Starts in"}
          </p>
          <p className="text-3xl font-extrabold tracking-tight text-white">{tileActive ? "Lesson time!" : countdown}</p>
          {lesson.status === "confirmed" && (
            canJoin ? (
              meetingLink ? (
                <Button
                  className="w-full bg-black text-gold-400 hover:bg-black/90"
                  size="md"
                  onClick={(e) => { e.stopPropagation(); window.open(meetingLink, "_blank", "noopener,noreferrer"); }}
                >
                  Join lesson
                </Button>
              ) : (
                <p className={`text-xs ${tileActive ? "text-purple-200" : "text-green-200"}`}>
                  No meeting link set. Contact your tutor.
                </p>
              )
            ) : (
              <p className={`text-xs ${tileActive ? "text-purple-200" : "text-green-200"}`}>
                Join button will appear 15 minutes before the lesson starts.
              </p>
            )
          )}
        </div>
      )}

      {/* Status indicator box (completed / cancelled / late cancel / no-show) */}
      {!isUpcoming && ["completed", "canceled", "late_cancel", "no_show"].includes(lesson.status) && (
        <div className="mx-4 mt-1 mb-2 rounded-lg px-4 py-3 flex items-center justify-center" style={{ minHeight: "10rem", backgroundColor: "#d5d0c8" }}>
          {lesson.status === "completed" ? (
            <CheckCircle className="size-12 text-white" />
          ) : lesson.status === "no_show" ? (
            <Clock className="size-12 text-white" />
          ) : (
            <MinusCircle className="size-12 text-white" />
          )}
        </div>
      )}

      {/* Date + time row */}
      <div className="px-4 pb-3 flex items-start justify-between">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Date</p>
          <p className="text-lg font-bold leading-tight">{dayName}, {monthDay}</p>
          <p className="text-xs text-muted-foreground">{year}</p>
        </div>
        <div className="text-right">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Time</p>
          <p className="text-lg font-bold leading-tight">{formatTime(start)}</p>
          <p className="text-xs text-muted-foreground">{durationMin} min · {formatTimeWithZone(end)}</p>
        </div>
      </div>

      {/* Details row */}
      <div className="px-4 pb-3 flex justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Learner</p>
          <p className="text-sm font-medium truncate">{learnerName}</p>
        </div>
        <div className="text-right shrink-0">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Tutor</p>
          <p className="text-sm font-medium">{tutorName}</p>
        </div>
      </div>

      {/* Footer */}
      <div className="px-4 py-2 space-y-2 mt-auto">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="capitalize">{lesson.format}</span>
            <span className="text-gray-300">&middot;</span>
            <span className="font-mono">{lesson.id.slice(0, 8)}</span>
          </div>
          {payment ? (
            <div className="text-right">
              <span className="text-sm font-bold">{formatCurrency(payment.amount_cents)}</span>
              {payment.refunds && payment.refunds.reduce((s, r) => s + r.amount_cents, 0) > 0 && (
                <p className="text-[10px] text-green-600 font-medium">
                  +{formatCurrency(payment.refunds.reduce((s, r) => s + r.amount_cents, 0))} refund
                </p>
              )}
            </div>
          ) : (
            <span className="text-xs text-muted-foreground">No charge</span>
          )}
        </div>
        <Button
          variant="outline"
          size="sm"
          className="w-full mt-4"
          onClick={onClick}
        >
          View Details
        </Button>
      </div>
    </div>
  );
}
