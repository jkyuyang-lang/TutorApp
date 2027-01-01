"use client";

import { useState } from "react";
import { ChevronRight, ChevronDown } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatLongDate, formatTimeRange, formatCurrency } from "@/lib/format";
import { getLessonDisplayStatus, getLessonStatusLabel, lessonStatusColors } from "@/lib/status-colors";

export interface ChainEntry {
  id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  cancel_reason: string | null;
  amount_cents: number;
  refund_amount_cents: number;
  refund_reason?: string | null;
  /** Reason provided when this lesson was rescheduled */
  reschedule_reason?: string | null;
}

interface RescheduleChainProps {
  /** Ordered list of chain entries (oldest first) */
  entries: ChainEntry[];
  /** Whether rescheduled/cancelled cards are collapsible (default true) */
  collapsible?: boolean;
  /** Render extra content inside the active/completed card */
  activeCardChildren?: React.ReactNode;
  /** Background color for cancelled/rescheduled cards (default "bg-yellow-50") */
  cancelledBg?: string;
  /** Background color for completed cards (default "bg-white") */
  completedBg?: string;
}

function getEntryBadge(entry: ChainEntry) {
  const isRescheduled = entry.cancel_reason === "Rescheduled";
  const ds = getLessonDisplayStatus(entry.status, entry.starts_at, entry.ends_at);
  const isLateReschedule = isRescheduled && entry.refund_amount_cents < entry.amount_cents && entry.refund_amount_cents > 0;

  const label = isRescheduled
    ? (isLateReschedule ? "Late reschedule" : "Rescheduled")
    : getLessonStatusLabel(ds);

  const color = isRescheduled
    ? "bg-orange-100 text-orange-800"
    : (lessonStatusColors[ds] || "bg-secondary text-secondary-foreground");

  return { label, color };
}

function PaymentRow({ entry }: { entry: ChainEntry }) {
  if (entry.amount_cents <= 0 && entry.refund_amount_cents <= 0) return null;
  const isRescheduled = entry.cancel_reason === "Rescheduled";

  return (
    <div className="flex items-center gap-4 text-sm">
      {entry.amount_cents > 0 && (
        <span className="font-bold">{formatCurrency(entry.amount_cents)}</span>
      )}
      {entry.refund_amount_cents > 0 && (
        <span className="font-medium text-green-600">
          +{formatCurrency(entry.refund_amount_cents)} {isRescheduled ? "credit" : "refund"}
          {entry.refund_reason && <span className="text-muted-foreground font-normal"> ({entry.refund_reason})</span>}
        </span>
      )}
    </div>
  );
}

function CardHeader({ entry, alignWithCollapsible }: { entry: ChainEntry; alignWithCollapsible?: boolean }) {
  const badge = getEntryBadge(entry);
  return (
    <div className="flex items-center justify-between">
      <span className="text-xs">
        <span className="text-muted-foreground">Booking ID</span>{" "}
        <span className="font-mono font-semibold">{entry.id.slice(0, 8)}</span>
      </span>
      <Badge className={`text-xs border-0 ${badge.color} ${alignWithCollapsible ? "mr-6" : ""}`}>
        {badge.label}
      </Badge>
    </div>
  );
}

function DateTimeRow({ entry }: { entry: ChainEntry }) {
  return (
    <div className="text-sm text-muted-foreground">
      {formatLongDate(entry.starts_at)} · {formatTimeRange(entry.starts_at, entry.ends_at)}
    </div>
  );
}

function CancelReasonRow({ entry }: { entry: ChainEntry }) {
  const isRescheduled = entry.cancel_reason === "Rescheduled";
  const isCancelled = ["canceled", "late_cancel"].includes(entry.status);
  if (!isRescheduled && !isCancelled) return null;

  const label = isRescheduled ? "Reason for reschedule" : "Reason for cancellation";
  const reason = isRescheduled
    ? (entry.reschedule_reason || "(Reason not given)")
    : (entry.cancel_reason || "(Reason not given)");

  return (
    <div className="text-sm">
      <span className="font-medium text-muted-foreground">{label}: </span>
      <span>{reason}</span>
    </div>
  );
}


export function RescheduleChain({
  entries,
  collapsible = true,
  activeCardChildren,
  cancelledBg = "bg-yellow-50",
  completedBg = "bg-white",
}: RescheduleChainProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="space-y-3">
      {entries.map((entry, idx) => {
        const isRescheduled = entry.cancel_reason === "Rescheduled";
        const isCancelledOrRescheduled = isRescheduled || ["canceled", "late_cancel"].includes(entry.status);
        const isLast = idx === entries.length - 1;
        const isCompleted = entry.status === "completed";
        const bgColor = isCancelledOrRescheduled ? cancelledBg : isCompleted ? completedBg : "bg-white";

        // Last entry always renders fully expanded with children (no caret)
        if (isLast) {
          return (
            <div key={entry.id} className={`rounded-lg border border-border/50 ${bgColor} p-4 space-y-2`}>
              <CardHeader entry={entry} alignWithCollapsible={collapsible && entries.length > 1} />
              <DateTimeRow entry={entry} />
              <PaymentRow entry={entry} />
              <CancelReasonRow entry={entry} />
              {activeCardChildren}
            </div>
          );
        }

        // In multi-entry chains, non-last cancelled/rescheduled entries are collapsible
        if (isCancelledOrRescheduled && entries.length > 1) {
          if (collapsible) {
            const isExpanded = expandedIds.has(entry.id);
            return (
              <div key={entry.id} className={`rounded-lg border border-border/50 ${cancelledBg}`}>
                <button
                  type="button"
                  onClick={() => toggleExpanded(entry.id)}
                  className="flex w-full items-center gap-2 p-4 text-left"
                >
                  <span className="flex-1 text-xs">
                    <span className="text-muted-foreground">Booking ID</span>{" "}
                    <span className="font-mono font-semibold">{entry.id.slice(0, 8)}</span>
                  </span>
                  {(() => {
                    const badge = getEntryBadge(entry);
                    return (
                      <Badge className={`text-xs border-0 ${badge.color}`}>
                        {badge.label}
                      </Badge>
                    );
                  })()}
                  {isExpanded ? (
                    <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  )}
                </button>
                {isExpanded && (
                  <div className="px-4 pb-4 pt-0 space-y-2">
                    <DateTimeRow entry={entry} />
                    <PaymentRow entry={entry} />
                    <CancelReasonRow entry={entry} />
                  </div>
                )}
              </div>
            );
          }

          // Non-collapsible (billing style) — always expanded
          return (
            <div key={entry.id} className={`rounded-lg border border-border/50 ${cancelledBg} p-4 space-y-2`}>
              <CardHeader entry={entry} />
              <DateTimeRow entry={entry} />
              <PaymentRow entry={entry} />
              <CancelReasonRow entry={entry} />
            </div>
          );
        }

        // Non-last active/completed card — no children
        return (
          <div key={entry.id} className={`rounded-lg border border-border/50 ${bgColor} p-4 space-y-2`}>
            <CardHeader entry={entry} />
            <DateTimeRow entry={entry} />
            <PaymentRow entry={entry} />
          </div>
        );
      })}
    </div>
  );
}
