"use client";

import { useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { DataTable, type Column } from "@/components/data-table";
import { lessonStatusColors, getLessonDisplayStatus, getLessonStatusLabel } from "@/lib/status-colors";
import { formatCurrency, formatShortDate, formatLongDate, formatTimeRange, formatTimeWithZone } from "@/lib/format";
import { RescheduleChain, type ChainEntry } from "@/components/reschedule-chain";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Trash2, Archive, ArchiveRestore } from "lucide-react";
import Link from "next/link";
import { formatPhone } from "@/lib/phone";
import { LoadingPlaceholder } from "@/components/loading-placeholder";
import { createClient } from "@/lib/supabase/client";

interface PaymentRow {
  id: string;
  lesson_id: string;
  amount_cents: number;
  currency: string;
  status: string;
  created_at: string;
  archived: boolean;
  refund_amount_cents: number;
  refund_created_at: string | null;
  subject_name: string;
  learner_name: string;
  lesson_starts_at: string | null;
  lesson_ends_at: string | null;
  lesson_format: string | null;
  lesson_status: string | null;
  cancel_reason: string | null;
  rescheduled_to: string | null;
  reschedule_chain: {
    id: string;
    starts_at: string;
    ends_at: string;
    status: string;
    cancel_reason: string | null;
    amount_cents: number;
    payment_created_at: string | null;
    refund_amount_cents: number;
    refund_created_at: string | null;
  }[];
  tutor_name: string | null;
  tutor_href: string | null;
  client_profile_id: string | null;
}


interface CreditRow {
  id: string;
  amount_cents: number;
  reason: string | null;
  expires_at: string | null;
}

interface BillingContentProps {
  isTutor: boolean;
  isSuperadmin: boolean;
  totalPaid: number;
  totalRefunded: number;
  totalCredits: number;
  payments: PaymentRow[];
  credits: CreditRow[];
}

export function BillingContent({
  isTutor,
  isSuperadmin,
  totalPaid,
  totalRefunded,
  totalCredits,
  payments,
  credits,
}: BillingContentProps) {
  const [selectedPayment, setSelectedPayment] = useState<PaymentRow | null>(null);
  const [statusFilter, setStatusFilter] = useState<"paid" | "refunded" | "credits" | null>(null);
  const [selectedPayments, setSelectedPayments] = useState<Set<string>>(new Set());
  const [showBulkDelete, setShowBulkDelete] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [viewTab, setViewTab] = useState<"active" | "archived">("active");
  const [archiving, setArchiving] = useState(false);

  // Client detail modal (for tutors)
  const [clientModal, setClientModal] = useState<{ name: string; profileId: string } | null>(null);
  const [clientDetails, setClientDetails] = useState<{
    role: string;
    phone: string | null;
    member_since: string | null;
    total_lessons: number;
    notes: string | null;
  } | null>(null);
  const [clientLoading, setClientLoading] = useState(false);

  async function openClientModal(name: string, profileId: string) {
    setClientModal({ name, profileId });
    setClientDetails(null);
    setClientLoading(true);
    try {
      const supabase = createClient();
      const { data: profile } = await supabase
        .from("profiles")
        .select("role, phone")
        .eq("id", profileId)
        .single();
      const { data: tc } = await supabase
        .from("tutor_clients")
        .select("notes, created_at")
        .eq("account_holder_id", profileId)
        .limit(1)
        .single();
      const { count } = await supabase
        .from("lessons")
        .select("id", { count: "exact", head: true })
        .eq("booked_by", profileId)
        .in("status", ["confirmed", "completed"]);
      setClientDetails({
        role: profile?.role ?? "—",
        phone: profile?.phone ?? null,
        member_since: tc?.created_at ?? null,
        total_lessons: count ?? 0,
        notes: tc?.notes ?? null,
      });
    } catch {
      // ignore
    } finally {
      setClientLoading(false);
    }
  }

  const activePayments = useMemo(() => payments.filter((p) => !p.archived), [payments]);
  const archivedPayments = useMemo(() => payments.filter((p) => p.archived), [payments]);

  const basePayments = isSuperadmin ? (viewTab === "active" ? activePayments : archivedPayments) : payments;

  const filteredPayments = useMemo(() => {
    if (!statusFilter) return basePayments;
    if (statusFilter === "paid") return basePayments.filter((p) => p.status === "succeeded" || p.status === "partially_refunded");
    if (statusFilter === "refunded") return basePayments.filter((p) => p.refund_amount_cents > 0);
    return basePayments;
  }, [basePayments, statusFilter]);

  function togglePaymentSelect(id: string) {
    setSelectedPayments((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllPayments() {
    if (selectedPayments.size === filteredPayments.length && filteredPayments.length > 0) {
      setSelectedPayments(new Set());
    } else {
      setSelectedPayments(new Set(filteredPayments.map((p) => p.id)));
    }
  }

  async function handleBulkDeletePayments() {
    setBulkDeleting(true);
    try {
      const supabase = createClient();
      const ids = Array.from(selectedPayments);
      const { error } = await supabase.from("payments").delete().in("id", ids);
      if (error) throw error;
      setSelectedPayments(new Set());
      setShowBulkDelete(false);
      window.location.reload();
    } catch (err) {
      console.error("Failed to delete payments:", err);
      alert("Failed to delete payments. Please try again.");
    } finally {
      setBulkDeleting(false);
    }
  }

  async function handleBulkArchive(archive: boolean) {
    setArchiving(true);
    try {
      const supabase = createClient();
      const ids = Array.from(selectedPayments);
      const { error } = await supabase.from("payments").update({ archived: archive }).in("id", ids);
      if (error) throw error;
      setSelectedPayments(new Set());
      window.location.reload();
    } catch (err) {
      console.error("Failed to update payments:", err);
      alert("Failed to update payments. Please try again.");
    } finally {
      setArchiving(false);
    }
  }

  const paymentColumns: Column<PaymentRow>[] = useMemo(() => [
    ...(isSuperadmin ? [{
      key: "checkbox",
      label: "",
      header: (
        <input
          type="checkbox"
          checked={selectedPayments.size === filteredPayments.length && filteredPayments.length > 0}
          onChange={toggleAllPayments}
          className="size-4 rounded border-gray-300"
        />
      ),
      render: (p: PaymentRow) => (
        <span onClick={(e: React.MouseEvent) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={selectedPayments.has(p.id)}
            onChange={() => togglePaymentSelect(p.id)}
            className="size-4 rounded border-gray-300"
          />
        </span>
      ),
    }] : []),
    {
      key: "booking_id",
      label: "Booking ID",
      sortable: true,
      sortValue: (p) => p.lesson_id,
      cellClassName: "font-mono text-xs",
      render: (p) => {
        const chain = p.reschedule_chain;
        if (chain.length > 0) {
          const last = chain[chain.length - 1];
          const isFinalActive = !["canceled", "late_cancel"].includes(last.status);
          return (
            <div className="space-y-3">
              <div className="min-h-[2.5rem] flex items-start line-through text-muted-foreground">{p.lesson_id?.slice(0, 8)}</div>
              {chain.map((c, i) => (
                <div key={c.id} className={`min-h-[2.5rem] flex items-start ${i === chain.length - 1 && isFinalActive ? "text-green-700 font-medium" : "line-through text-muted-foreground"}`}>
                  {c.id.slice(0, 8)}
                </div>
              ))}
            </div>
          );
        }
        return p.lesson_id?.slice(0, 8) ?? "—";
      },
    },
    {
      key: "subject",
      label: "Subject",
      sortable: true,
      sortValue: (p) => p.subject_name,
      render: (p) => p.subject_name,
    },
    ...(!isTutor ? [{
      key: "tutor",
      label: "Tutor",
      sortable: true,
      sortValue: (p: PaymentRow) => p.tutor_name || "",
      render: (p: PaymentRow) => p.tutor_href ? (
        <span onClick={(e: React.MouseEvent) => e.stopPropagation()}>
          <Link href={p.tutor_href} className="font-medium capitalize text-primary underline underline-offset-4 hover:text-blue-600">
            {p.tutor_name || "—"}
          </Link>
        </span>
      ) : (p.tutor_name || "—"),
    }] : []),
    ...(isTutor || isSuperadmin ? [{
      key: "learner",
      label: isTutor ? "Client" : "Learner",
      sortable: true,
      sortValue: (p: PaymentRow) => p.learner_name,
      render: (p: PaymentRow) => isTutor && p.client_profile_id ? (
        <span onClick={(e: React.MouseEvent) => e.stopPropagation()}>
          <button
            type="button"
            className="font-medium capitalize text-primary underline underline-offset-4 hover:text-blue-600"
            onClick={() => openClientModal(p.learner_name, p.client_profile_id!)}
          >
            {p.learner_name}
          </button>
        </span>
      ) : (
        <span className="text-muted-foreground">{p.learner_name}</span>
      ),
    }] : []),
    {
      key: "lesson_date",
      label: "Lesson Date",
      sortable: true,
      sortValue: (p) => {
        const chain = p.reschedule_chain;
        if (chain.length > 0) return new Date(chain[chain.length - 1].starts_at).getTime();
        return p.lesson_starts_at ? new Date(p.lesson_starts_at).getTime() : 0;
      },
      cellClassName: "text-muted-foreground",
      render: (p) => {
        const chain = p.reschedule_chain;
        if (chain.length > 0) {
          const last = chain[chain.length - 1];
          const isFinalActive = !["canceled", "late_cancel"].includes(last.status);
          return (
            <div className="space-y-3">
              <div className="min-h-[2.5rem] line-through text-muted-foreground whitespace-nowrap">
                {p.lesson_starts_at && p.lesson_ends_at ? (
                  <><div>{formatDateWithYear(p.lesson_starts_at)}</div><div className="text-xs">{formatTimeRange(p.lesson_starts_at, p.lesson_ends_at)}</div></>
                ) : "—"}
              </div>
              {chain.map((c, i) => (
                <div key={c.id} className={`min-h-[2.5rem] whitespace-nowrap ${i === chain.length - 1 && isFinalActive ? "text-green-700" : "line-through text-muted-foreground"}`}>
                  <div>{formatDateWithYear(c.starts_at)}</div>
                  <div className="text-xs">{formatTimeRange(c.starts_at, c.ends_at)}</div>
                </div>
              ))}
            </div>
          );
        }
        return p.lesson_starts_at && p.lesson_ends_at ? (
          <div className="whitespace-nowrap">
            <div>{formatDateWithYear(p.lesson_starts_at)}</div>
            <div className="text-xs">{formatTimeRange(p.lesson_starts_at, p.lesson_ends_at)}</div>
          </div>
        ) : "—";
      },
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      sortValue: (p) => p.lesson_status || p.status,
      render: (p) => {
        const chain = p.reschedule_chain;
        if (chain.length > 0) {
          const isLate = p.refund_amount_cents < p.amount_cents && p.refund_amount_cents > 0;
          const label = isLate ? "Late reschedule" : "Rescheduled";
          return (
            <div className="space-y-3">
              <div className="min-h-[2.5rem] flex items-start">
                <Badge className={`text-xs border-0 ${"bg-orange-100 text-orange-800"}`}>
                  {label}
                </Badge>
              </div>
              {chain.map((c, i) => {
                const isChainLate = c.cancel_reason === "Rescheduled" && c.refund_amount_cents < c.amount_cents && c.refund_amount_cents > 0;
                const isChainReschedule = c.cancel_reason === "Rescheduled";
                const isFinal = i === chain.length - 1 && !["canceled", "late_cancel"].includes(c.status);
                if (isFinal) {
                  const ds = getLessonDisplayStatus(c.status, c.starts_at, c.ends_at);
                  return (
                    <div key={c.id} className="min-h-[2.5rem] flex items-start">
                      <Badge className={`text-xs border-0 ${lessonStatusColors[ds] || "bg-secondary text-secondary-foreground"}`}>
                        {getLessonStatusLabel(ds)}
                      </Badge>
                    </div>
                  );
                }
                const rLabel = isChainReschedule ? (isChainLate ? "Late reschedule" : "Rescheduled") : getLessonStatusLabel(c.status);
                const rColor = isChainReschedule ? ("bg-orange-100 text-orange-800") : (lessonStatusColors[c.status] || "bg-secondary text-secondary-foreground");
                return (
                  <div key={c.id} className="min-h-[2.5rem] flex items-start">
                    <Badge className={`text-xs border-0 ${rColor}`}>{rLabel}</Badge>
                  </div>
                );
              })}
            </div>
          );
        }
        if (p.cancel_reason === "Rescheduled") {
          const isLate = p.refund_amount_cents < p.amount_cents && p.refund_amount_cents > 0;
          return (
            <Badge className={`text-xs border-0 ${"bg-orange-100 text-orange-800"}`}>
              {isLate ? "Late reschedule" : "Rescheduled"}
            </Badge>
          );
        }
        const displayStatus = p.lesson_status && p.lesson_starts_at && p.lesson_ends_at
          ? getLessonDisplayStatus(p.lesson_status, p.lesson_starts_at, p.lesson_ends_at)
          : p.lesson_status || p.status;
        return (
          <Badge className={`text-xs border-0 ${lessonStatusColors[displayStatus] || "bg-secondary text-secondary-foreground"}`}>
            {getLessonStatusLabel(displayStatus)}
          </Badge>
        );
      },
    },
    {
      key: "charge",
      label: "Charge",
      sortable: true,
      align: "right" as const,
      sortValue: (p) => p.amount_cents,
      render: (p) => {
        const chain = p.reschedule_chain;
        if (chain.length > 0) {
          return (
            <div className="space-y-3">
              <div className="min-h-[2.5rem] whitespace-nowrap">
                <div className="font-bold">{formatCurrency(p.amount_cents)}</div>
                <div className="text-xs text-muted-foreground">{formatDateNoWeekday(p.created_at)}, {formatTimeWithZone(p.created_at)}</div>
              </div>
              {chain.map((c) => (
                <div key={c.id} className="min-h-[2.5rem] whitespace-nowrap">
                  {c.amount_cents > 0 ? (
                    <>
                      <div className="font-bold">{formatCurrency(c.amount_cents)}</div>
                      {c.payment_created_at && (
                        <div className="text-xs text-muted-foreground">{formatDateNoWeekday(c.payment_created_at)}, {formatTimeWithZone(c.payment_created_at)}</div>
                      )}
                    </>
                  ) : <span className="text-muted-foreground">—</span>}
                </div>
              ))}
            </div>
          );
        }
        return (
          <div className="whitespace-nowrap">
            <div className="font-bold">{formatCurrency(p.amount_cents)}</div>
            <div className="text-xs text-muted-foreground">{formatDateNoWeekday(p.created_at)}, {formatTimeWithZone(p.created_at)}</div>
          </div>
        );
      },
    },
    {
      key: "refund",
      label: "Refund / Credit",
      sortable: true,
      align: "right" as const,
      sortValue: (p) => p.refund_amount_cents,
      render: (p) => {
        const chain = p.reschedule_chain;
        if (chain.length > 0) {
          return (
            <div className="space-y-3">
              <div className="min-h-[2.5rem] whitespace-nowrap">
                {p.refund_amount_cents > 0 ? (
                  <div>
                    <div className="font-bold text-green-600">+{formatCurrency(p.refund_amount_cents)}</div>
                    {p.refund_created_at && (
                      <div className="text-xs text-muted-foreground">{formatDateNoWeekday(p.refund_created_at)}, {formatTimeWithZone(p.refund_created_at)}</div>
                    )}
                  </div>
                ) : <span className="text-muted-foreground">—</span>}
              </div>
              {chain.map((c) => (
                <div key={c.id} className="min-h-[2.5rem] whitespace-nowrap">
                  {c.refund_amount_cents > 0 ? (
                    <div>
                      <div className="font-bold text-green-600">+{formatCurrency(c.refund_amount_cents)}</div>
                      {c.refund_created_at && (
                        <div className="text-xs text-muted-foreground">{formatDateNoWeekday(c.refund_created_at)}, {formatTimeWithZone(c.refund_created_at)}</div>
                      )}
                    </div>
                  ) : <span className="text-muted-foreground">&nbsp;</span>}
                </div>
              ))}
            </div>
          );
        }
        if (p.refund_amount_cents > 0) {
          return (
            <div className="whitespace-nowrap">
              <div className="font-bold text-green-600">+{formatCurrency(p.refund_amount_cents)}</div>
              {p.refund_created_at && (
                <div className="text-xs text-muted-foreground">{formatDateNoWeekday(p.refund_created_at)}, {formatTimeWithZone(p.refund_created_at)}</div>
              )}
            </div>
          );
        }
        return <span className="text-muted-foreground">—</span>;
      },
    },
  ], [isSuperadmin, selectedPayments, filteredPayments]);

  const creditColumns: Column<CreditRow>[] = useMemo(() => [
    {
      key: "reason",
      label: "Reason",
      sortable: true,
      sortValue: (c) => c.reason || "",
      render: (c) => c.reason || "Account credit",
    },
    {
      key: "expires",
      label: "Expires",
      sortable: true,
      sortValue: (c) => c.expires_at ? new Date(c.expires_at).getTime() : 0,
      cellClassName: "text-muted-foreground",
      render: (c) => c.expires_at ? formatShortDate(c.expires_at) : "—",
    },
    {
      key: "amount",
      label: "Amount",
      sortable: true,
      align: "right" as const,
      sortValue: (c) => c.amount_cents,
      cellClassName: "font-bold",
      render: (c) => formatCurrency(c.amount_cents),
    },
  ], []);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">
        {isTutor ? "Earnings & Billing" : "Billing & Receipts"}
      </h1>

      {/* Summary cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card
          className={`cursor-pointer hover:bg-yellow-50 transition-colors ${statusFilter === "paid" ? "border-gold-400 bg-yellow-50" : ""}`}
          onClick={() => setStatusFilter(statusFilter === "paid" ? null : "paid")}
        >
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">
              {isTutor ? "Total Earned" : "Total Paid"}
            </p>
            <p className="text-2xl font-bold">{formatCurrency(totalPaid)}</p>
          </CardContent>
        </Card>
        <Card
          className={`cursor-pointer hover:bg-yellow-50 transition-colors ${statusFilter === "refunded" ? "border-gold-400 bg-yellow-50" : ""}`}
          onClick={() => setStatusFilter(statusFilter === "refunded" ? null : "refunded")}
        >
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Total Refunded</p>
            <p className="text-2xl font-bold text-green-600">
              {formatCurrency(totalRefunded)}
            </p>
          </CardContent>
        </Card>
        <Card
          className={`cursor-pointer hover:bg-yellow-50 transition-colors ${statusFilter === "credits" ? "border-gold-400 bg-yellow-50" : ""}`}
          onClick={() => setStatusFilter(statusFilter === "credits" ? null : "credits")}
        >
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">
              {isTutor || isSuperadmin ? "Net Earnings" : "Credits Available"}
            </p>
            <p className="text-2xl font-bold">
              {formatCurrency(isTutor || isSuperadmin ? totalPaid - totalRefunded : totalCredits)}
            </p>
          </CardContent>
        </Card>
      </div>

      <Separator />

      {/* Payment history */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <h2 className="text-lg font-semibold">
              {isTutor ? "Payment History" : "Ledger"}
            </h2>
            {isSuperadmin && (
              <div className="flex rounded-lg border overflow-hidden">
                <button
                  type="button"
                  onClick={() => { setViewTab("active"); setSelectedPayments(new Set()); setStatusFilter(null); }}
                  className={`px-3 py-1 text-sm transition-colors ${viewTab === "active" ? "bg-primary text-primary-foreground font-medium" : "bg-white text-muted-foreground hover:bg-muted/50"}`}
                >
                  Active ({activePayments.length})
                </button>
                <button
                  type="button"
                  onClick={() => { setViewTab("archived"); setSelectedPayments(new Set()); setStatusFilter(null); }}
                  className={`px-3 py-1 text-sm transition-colors ${viewTab === "archived" ? "bg-primary text-primary-foreground font-medium" : "bg-white text-muted-foreground hover:bg-muted/50"}`}
                >
                  Archived ({archivedPayments.length})
                </button>
              </div>
            )}
          </div>
          {isSuperadmin && selectedPayments.size > 0 && (
            <div className="flex items-center gap-2">
              {viewTab === "active" && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleBulkArchive(true)}
                    disabled={archiving}
                  >
                    <Archive className="mr-1.5 size-4" />
                    Archive {selectedPayments.size}
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => setShowBulkDelete(true)}
                  >
                    <Trash2 className="mr-1.5 size-4" />
                    Delete {selectedPayments.size}
                  </Button>
                </>
              )}
              {viewTab === "archived" && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleBulkArchive(false)}
                  disabled={archiving}
                >
                  <ArchiveRestore className="mr-1.5 size-4" />
                  Restore {selectedPayments.size}
                </Button>
              )}
            </div>
          )}
        </div>
        <DataTable
          columns={paymentColumns}
          data={filteredPayments}
          rowKey={(p) => p.id}
          onRowClick={(p) => setSelectedPayment(p)}
          rowClassName={(p) => selectedPayments.has(p.id) ? "bg-yellow-50" : ""}
          defaultSort={{ key: "lesson_date", direction: "desc" }}
          emptyMessage="No payments yet."
        />
      </section>

      {/* Credits (client/superadmin only) */}
      {!isTutor && credits.length > 0 && (
        <>
          <Separator />
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Credits</h2>
            <DataTable
              columns={creditColumns}
              data={credits}
              rowKey={(c) => c.id}
              defaultSort={{ key: "expires", direction: "desc" }}
              emptyMessage="No credits."
            />
          </section>
        </>
      )}

      {/* Payment detail modal */}
      <Dialog open={!!selectedPayment} onOpenChange={(open) => { if (!open) setSelectedPayment(null); }}>
        <DialogContent>
          {selectedPayment && (
            <>
              <DialogHeader>
                <DialogTitle>Payment Details</DialogTitle>
              </DialogHeader>
              <div className="space-y-3 text-sm">
                <DetailRow label="Subject" value={selectedPayment.subject_name} />
                {selectedPayment.lesson_starts_at && selectedPayment.lesson_ends_at && (
                  <DetailRow label="Duration" value={`${Math.round((new Date(selectedPayment.lesson_ends_at).getTime() - new Date(selectedPayment.lesson_starts_at).getTime()) / 60000)} min`} />
                )}
                <DetailRow label="Learner" value={selectedPayment.learner_name} />
                {selectedPayment.tutor_name && (
                  <DetailRow label="Tutor" value={selectedPayment.tutor_name} />
                )}
                {selectedPayment.lesson_format && (
                  <DetailRow
                    label="Format"
                    value={selectedPayment.lesson_format.charAt(0).toUpperCase() + selectedPayment.lesson_format.slice(1)}
                  />
                )}

                {/* All bookings as equal cards */}
                {(() => {
                  const hasChain = selectedPayment.reschedule_chain.length > 0;

                  if (!hasChain) {
                    // Single booking — show as detail rows
                    const isRescheduled = selectedPayment.cancel_reason === "Rescheduled";
                    return (
                      <>
                        {selectedPayment.lesson_id && (
                          <DetailRow label="Booking ID" value={
                            <span className="font-mono text-sm font-bold">{selectedPayment.lesson_id.slice(0, 8)}</span>
                          } />
                        )}
                        {selectedPayment.lesson_starts_at && (
                          <DetailRow label="Lesson Date" value={formatLongDate(selectedPayment.lesson_starts_at)} />
                        )}
                        {selectedPayment.lesson_starts_at && selectedPayment.lesson_ends_at && (
                          <DetailRow label="Lesson Time" value={formatTimeRange(selectedPayment.lesson_starts_at, selectedPayment.lesson_ends_at)} />
                        )}
                        <DetailRow label="Payment Date" value={formatLongDate(selectedPayment.created_at)} />
                        <DetailRow
                          label="Amount"
                          value={<span className="text-base font-bold">{formatCurrency(selectedPayment.amount_cents)}</span>}
                        />
                        {selectedPayment.refund_amount_cents > 0 && (
                          <DetailRow
                            label={isRescheduled ? "Credit" : "Refund"}
                            value={<span className="text-base font-medium text-green-600">+{formatCurrency(selectedPayment.refund_amount_cents)}</span>}
                          />
                        )}
                      </>
                    );
                  }

                  // Chain — render all bookings as equal cards
                  const chainEntries: ChainEntry[] = [
                    {
                      id: selectedPayment.lesson_id,
                      starts_at: selectedPayment.lesson_starts_at!,
                      ends_at: selectedPayment.lesson_ends_at!,
                      status: selectedPayment.lesson_status || selectedPayment.status,
                      cancel_reason: selectedPayment.cancel_reason,
                      amount_cents: selectedPayment.amount_cents,
                      refund_amount_cents: selectedPayment.refund_amount_cents,
                    },
                    ...selectedPayment.reschedule_chain.map((c) => ({
                      id: c.id,
                      starts_at: c.starts_at,
                      ends_at: c.ends_at,
                      status: c.status,
                      cancel_reason: c.cancel_reason,
                      amount_cents: c.amount_cents,
                      refund_amount_cents: c.refund_amount_cents,
                    })),
                  ];

                  return (
                    <RescheduleChain
                      entries={chainEntries}
                      collapsible={false}
                    />
                  );
                })()}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Client detail modal (tutor view) */}
      <Dialog open={!!clientModal} onOpenChange={(open) => { if (!open) setClientModal(null); }}>
        <DialogContent>
          {clientModal && (
            <>
              <DialogHeader>
                <DialogTitle>
                  Client —{" "}
                  <Link href={`/clients/${clientModal.profileId}`} className="text-primary underline-offset-2 hover:underline">
                    {clientModal.name}
                  </Link>
                </DialogTitle>
              </DialogHeader>
              {clientLoading ? (
                <LoadingPlaceholder />
              ) : clientDetails ? (
                <div className="space-y-4 py-2">
                  {clientDetails.notes && (
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground">Client Notes</p>
                      <p className="text-sm">{clientDetails.notes}</p>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <span className="text-muted-foreground">Type</span>
                      <p className="font-medium capitalize">{clientDetails.role}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Total Lessons</span>
                      <p className="font-medium">{clientDetails.total_lessons}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Member Since</span>
                      <p className="font-medium">
                        {clientDetails.member_since
                          ? new Date(clientDetails.member_since).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
                          : "—"}
                      </p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Phone</span>
                      <p className="font-medium">{clientDetails.phone ? formatPhone(clientDetails.phone) : "—"}</p>
                    </div>
                  </div>
                </div>
              ) : null}
              <DialogFooter>
                <DialogClose render={<Button variant="outline" size="sm" />}>
                  Close
                </DialogClose>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Bulk delete confirmation dialog */}
      <Dialog open={showBulkDelete} onOpenChange={setShowBulkDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {selectedPayments.size} Payment{selectedPayments.size !== 1 ? "s" : ""}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Are you sure you want to delete {selectedPayments.size} payment{selectedPayments.size !== 1 ? "s" : ""}? This action cannot be undone.
          </p>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" size="sm" />}>
              Cancel
            </DialogClose>
            <Button
              variant="destructive"
              size="sm"
              onClick={handleBulkDeletePayments}
              disabled={bulkDeleting}
            >
              {bulkDeleting ? "Deleting…" : `Delete ${selectedPayments.size} Payment${selectedPayments.size !== 1 ? "s" : ""}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function formatDateWithYear(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatDateNoWeekday(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}
