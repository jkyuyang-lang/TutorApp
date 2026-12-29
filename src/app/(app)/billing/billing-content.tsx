"use client";

import { useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { DataTable, type Column } from "@/components/data-table";
import { lessonStatusColors, getLessonDisplayStatus, getLessonStatusLabel } from "@/lib/status-colors";
import { formatCurrency, formatShortDate, formatLongDate, formatTimeRange, formatTimeWithZone } from "@/lib/format";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

interface PaymentRow {
  id: string;
  lesson_id: string;
  amount_cents: number;
  currency: string;
  status: string;
  created_at: string;
  refund_amount_cents: number;
  refund_created_at: string | null;
  subject_name: string;
  learner_name: string;
  lesson_starts_at: string | null;
  lesson_ends_at: string | null;
  lesson_format: string | null;
  lesson_status: string | null;
  tutor_name: string | null;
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

  const filteredPayments = useMemo(() => {
    if (!statusFilter) return payments;
    if (statusFilter === "paid") return payments.filter((p) => p.status === "succeeded" || p.status === "partially_refunded");
    if (statusFilter === "refunded") return payments.filter((p) => p.refund_amount_cents > 0);
    return payments;
  }, [payments, statusFilter]);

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

  const paymentColumns: Column<PaymentRow>[] = useMemo(() => [
    {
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
      render: (p) => (
        <span onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={selectedPayments.has(p.id)}
            onChange={() => togglePaymentSelect(p.id)}
            className="size-4 rounded border-gray-300"
          />
        </span>
      ),
    },
    {
      key: "booking_id",
      label: "Booking ID",
      sortable: true,
      sortValue: (p) => p.lesson_id,
      cellClassName: "font-mono text-xs",
      render: (p) => p.lesson_id?.slice(0, 8) ?? "—",
    },
    {
      key: "subject",
      label: "Subject",
      sortable: true,
      sortValue: (p) => p.subject_name,
      render: (p) => p.subject_name,
    },
    ...(isSuperadmin ? [{
      key: "tutor",
      label: "Tutor",
      sortable: true,
      sortValue: (p: PaymentRow) => p.tutor_name || "",
      render: (p: PaymentRow) => p.tutor_name || "—",
    }] : []),
    {
      key: "learner",
      label: "Learner",
      sortable: true,
      sortValue: (p) => p.learner_name,
      cellClassName: "text-muted-foreground",
      render: (p) => p.learner_name,
    },
    {
      key: "lesson_date",
      label: "Lesson Date",
      sortable: true,
      sortValue: (p) => p.lesson_starts_at ? new Date(p.lesson_starts_at).getTime() : 0,
      cellClassName: "text-muted-foreground",
      render: (p) => p.lesson_starts_at && p.lesson_ends_at ? (
        <div>
          <div>{formatDateWithYear(p.lesson_starts_at)}</div>
          <div className="text-xs">{formatTimeRange(p.lesson_starts_at, p.lesson_ends_at)}</div>
        </div>
      ) : "—",
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      sortValue: (p) => p.lesson_status || p.status,
      render: (p) => {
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
      render: (p) => (
        <div>
          <div className="font-bold">{formatCurrency(p.amount_cents)}</div>
          <div className="text-xs text-muted-foreground">{formatDateWithYear(p.created_at)}</div>
        </div>
      ),
    },
    {
      key: "refund",
      label: "Refund",
      sortable: true,
      align: "right" as const,
      sortValue: (p) => p.refund_amount_cents,
      render: (p) => p.refund_amount_cents > 0 ? (
        <div>
          <div className="font-bold text-green-600">+{formatCurrency(p.refund_amount_cents)}</div>
          <div className="text-xs text-muted-foreground">{p.refund_created_at ? formatDateWithYear(p.refund_created_at) : "—"}</div>
        </div>
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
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
          <h2 className="text-lg font-semibold">
            {isTutor ? "Payment History" : "Ledger"}
          </h2>
          {selectedPayments.size > 0 && (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setShowBulkDelete(true)}
            >
              <Trash2 className="mr-1.5 size-4" />
              Delete {selectedPayments.size} Payment{selectedPayments.size !== 1 ? "s" : ""}
            </Button>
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

      {/* Credits (client only) */}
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
                {selectedPayment.lesson_id && (
                  <DetailRow label="Booking ID" value={<span className="font-mono text-sm font-bold">{selectedPayment.lesson_id.slice(0, 8)}</span>} />
                )}
                <DetailRow label="Subject" value={selectedPayment.subject_name} />
                <DetailRow label="Learner" value={selectedPayment.learner_name} />
                {selectedPayment.tutor_name && (
                  <DetailRow label="Tutor" value={selectedPayment.tutor_name} />
                )}
                {selectedPayment.lesson_starts_at && (
                  <DetailRow
                    label="Lesson Date"
                    value={formatLongDate(selectedPayment.lesson_starts_at)}
                  />
                )}
                {selectedPayment.lesson_starts_at && selectedPayment.lesson_ends_at && (
                  <DetailRow
                    label="Lesson Time"
                    value={formatTimeRange(selectedPayment.lesson_starts_at, selectedPayment.lesson_ends_at)}
                  />
                )}
                {selectedPayment.lesson_format && (
                  <DetailRow
                    label="Format"
                    value={selectedPayment.lesson_format.charAt(0).toUpperCase() + selectedPayment.lesson_format.slice(1)}
                  />
                )}
                <DetailRow
                  label="Status"
                  value={(() => {
                    const displayStatus = selectedPayment.lesson_status && selectedPayment.lesson_starts_at && selectedPayment.lesson_ends_at
                      ? getLessonDisplayStatus(selectedPayment.lesson_status, selectedPayment.lesson_starts_at, selectedPayment.lesson_ends_at)
                      : selectedPayment.lesson_status || selectedPayment.status;
                    return (
                      <Badge className={`text-xs border-0 ${lessonStatusColors[displayStatus] || "bg-secondary text-secondary-foreground"}`}>
                        {getLessonStatusLabel(displayStatus)}
                      </Badge>
                    );
                  })()}
                />
                <DetailRow
                  label="Payment Date"
                  value={formatLongDate(selectedPayment.created_at)}
                />
                <Separator />
                <DetailRow
                  label="Amount"
                  value={
                    <span className="text-base font-bold">
                      {formatCurrency(selectedPayment.amount_cents)}
                    </span>
                  }
                />
                {selectedPayment.refund_amount_cents > 0 && (
                  <DetailRow
                    label="Credit"
                    value={
                      <span className="text-base font-medium text-green-600">
                        +{formatCurrency(selectedPayment.refund_amount_cents)}
                      </span>
                    }
                  />
                )}
              </div>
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

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}
