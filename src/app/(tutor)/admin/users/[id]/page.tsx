"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { DataTable, type Column } from "@/components/data-table";
import { lessonStatusColors, getLessonDisplayStatus, getLessonStatusLabel, roleColors, userStatusColors } from "@/lib/status-colors";
import { createClient } from "@/lib/supabase/client";
import { formatPhone } from "@/lib/phone";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArrowLeft } from "lucide-react";
import { CARRIER_OPTIONS } from "@/lib/carriers";
import { formatShortDate, formatCurrency } from "@/lib/format";
import { LessonDetailModal } from "@/components/lesson-detail-modal";
import { Label } from "@/components/ui/label";
import { TimeZonePicker } from "@/components/timezone-picker";
import { ChangePasswordForm } from "@/components/change-password-form";
import { ManageLearners } from "@/components/manage-learners";
import { CollapsibleCard } from "@/components/collapsible-card";
import { TutorProfileContent } from "@/app/(tutor)/profile/page";
import { SectionNav } from "@/components/section-nav";
import { AvatarUpload } from "@/components/avatar-upload";

interface Profile {
  id: string;
  user_id: string;
  role: string;
  full_name: string;
  email: string;
  phone: string | null;
  phone_carrier: string | null;
  time_zone: string;
  status: string;
  created_at: string;
  updated_at: string;
}

interface Learner {
  id: string;
  full_name: string;
  is_self: boolean;
  grade_level: string | null;
  school: string | null;
}

interface LessonNote {
  id: string;
  covered: string | null;
  homework: string | null;
  next_steps: string | null;
  status: string;
  published_at: string | null;
}

interface Lesson {
  id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  format: string;
  focus_notes: string | null;
  cancel_reason: string | null;
  subjects: { name: string } | null;
  learners: { full_name: string } | null;
  tutors: { id: string; profile_id: string; profiles: { full_name: string } } | null;
  lesson_notes: LessonNote[] | null;
  payments: { amount_cents: number; status: string; refunds?: { amount_cents: number }[] }[] | null;
}

interface Payment {
  id: string;
  amount_cents: number;
  status: string;
  created_at: string;
  lessons: { id: string; starts_at: string; subjects: { name: string } | null } | null;
}

interface Refund {
  id: string;
  payment_id: string;
  amount_cents: number;
  reason: string | null;
  created_at: string;
}

interface Conversation {
  id: string;
  created_at: string;
  tutors: { profile_id: string; profiles: { full_name: string } } | null;
  messages: Array<{
    id: string;
    sender_id: string;
    content: string;
    created_at: string;
    read_at: string | null;
  }>;
}

interface Financial {
  total_paid_cents: number;
  total_refunded_cents: number;
  net_revenue_cents: number;
  lesson_count: number;
}

interface TutorInfo {
  id: string;
  full_name: string;
  profile_id: string;
}

interface TutorRecord {
  id: string;
  commission_rate: number | null;
}


type LessonFilter = "" | "confirmed" | "completed" | "canceled" | "late_cancel" | "no_show";

export default function AdminUserDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);
  const [loading, setLoading] = useState(true);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [learners, setLearners] = useState<Learner[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [tutors, setTutors] = useState<TutorInfo[]>([]);
  const [financial, setFinancial] = useState<Financial | null>(null);
  const [tutorRecord, setTutorRecord] = useState<TutorRecord | null>(null);

  // Commission rate
  const [useDefaultCommission, setUseDefaultCommission] = useState(true);
  const [commissionRate, setCommissionRate] = useState("");
  const [platformCommissionRate, setPlatformCommissionRate] = useState<number>(20);

  // Editable account fields
  const [editFirstName, setEditFirstName] = useState("");
  const [editLastName, setEditLastName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editPhoneCarrier, setEditPhoneCarrier] = useState("");
  const [editTimeZone, setEditTimeZone] = useState("");
  const [accountSaving, setAccountSaving] = useState(false);
  const [accountMessage, setAccountMessage] = useState<string | null>(null);

  // Lesson table controls
  const [lessonFilter, setLessonFilter] = useState<LessonFilter>("");
  const [lessonSearch, setLessonSearch] = useState("");
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);

  useEffect(() => {
    async function check() {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.push("/login"); return; }
      const { data: p } = await supabase
        .from("profiles")
        .select("role")
        .eq("user_id", user.id)
        .single();
      if (p?.role !== "superadmin") { router.push("/dashboard"); return; }
      setAuthorized(true);
    }
    check();
  }, [router]);

  const loadData = useCallback(async () => {
    setLoading(true);
    // Load platform default commission rate
    const supabaseClient = createClient();
    const { data: commSetting } = await supabaseClient
      .from("app_settings")
      .select("value")
      .eq("key", "tutor_commission_rate")
      .single();
    if (commSetting?.value != null) setPlatformCommissionRate(Number(commSetting.value));

    const res = await fetch(`/api/admin/users/${id}`);
    const data = await res.json();
    if (res.ok) {
      setProfile(data.profile);
      setLearners(data.learners);
      setLessons(data.lessons);
      setPayments(data.payments);
      setRefunds(data.refunds);
      setConversations(data.conversations);
      setTutors(data.tutors);
      setFinancial(data.financial);
      setTutorRecord(data.tutorRecord ?? null);
      // Commission rate
      if (data.tutorRecord) {
        const hasCustom = data.tutorRecord.commission_rate !== null;
        setUseDefaultCommission(!hasCustom);
        setCommissionRate(hasCustom ? String(data.tutorRecord.commission_rate) : "");
      }
      // Populate editable fields
      const parts = (data.profile.full_name ?? "").split(" ");
      setEditFirstName(parts[0] ?? "");
      setEditLastName(parts.slice(1).join(" "));
      setEditPhone(data.profile.phone ?? "");
      setEditPhoneCarrier(data.profile.phone_carrier ?? "");
      setEditTimeZone(data.profile.time_zone ?? "");
    }
    setLoading(false);
  }, [id]);

  useEffect(() => {
    if (authorized) loadData();
  }, [authorized, loadData]);

  async function saveAccountInfo() {
    setAccountSaving(true);
    setAccountMessage(null);
    const full_name = `${editFirstName.trim()} ${editLastName.trim()}`.trim();
    const res = await fetch("/api/admin/users", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        profile_id: id,
        full_name,
        phone: editPhone || null,
        phone_carrier: editPhoneCarrier || null,
        time_zone: editTimeZone,
        ...(tutorRecord ? {
          commission_rate: useDefaultCommission ? null : (parseFloat(commissionRate) || null),
        } : {}),
      }),
    });
    setAccountSaving(false);
    if (res.ok) {
      setProfile((prev) => prev ? { ...prev, full_name, phone: editPhone || null, phone_carrier: editPhoneCarrier || null, time_zone: editTimeZone } : prev);
      setAccountMessage("Changes saved.");
      setTimeout(() => setAccountMessage(null), 3000);
    } else {
      setAccountMessage("Failed to save. Please try again.");
      setTimeout(() => setAccountMessage(null), 5000);
    }
  }

  const lessonColumns: Column<Lesson>[] = useMemo(() => [
    {
      key: "booking_id",
      label: "Booking ID",
      sortable: true,
      sortValue: (row) => row.id,
      cellClassName: "text-muted-foreground font-mono text-xs",
      render: (row) => row.id.slice(0, 8),
    },
    {
      key: "date",
      label: "Date",
      sortable: true,
      sortValue: (row) => new Date(row.starts_at).getTime(),
      render: (row) => {
        const d = new Date(row.starts_at);
        return (
          <div>
            <div>{d.toLocaleDateString(undefined, { weekday: "short" })}</div>
            <div className="text-muted-foreground">{d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}</div>
          </div>
        );
      },
    },
    {
      key: "time",
      label: "Time",
      sortable: true,
      sortValue: (row) => new Date(row.starts_at).getTime(),
      cellClassName: "text-muted-foreground",
      render: (row) => {
        const start = new Date(row.starts_at);
        const end = new Date(row.ends_at);
        return (
          <>
            {start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
            {" – "}
            {end.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}
          </>
        );
      },
    },
    {
      key: "subject",
      label: "Subject",
      sortable: true,
      sortValue: (row) => (row.subjects as { name: string } | null)?.name ?? "",
      render: (row) => (row.subjects as { name: string } | null)?.name ?? "—",
    },
    {
      key: "learner",
      label: "Learner",
      sortable: true,
      sortValue: (row) => (row.learners as { full_name: string } | null)?.full_name ?? "",
      render: (row) => (row.learners as { full_name: string } | null)?.full_name ?? "—",
    },
    {
      key: "tutor",
      label: "Tutor",
      sortable: true,
      sortValue: (row) => (row.tutors as { profiles: { full_name: string } } | null)?.profiles?.full_name ?? "",
      render: (row) => {
        const t = row.tutors as { profile_id: string; profiles: { full_name: string } } | null;
        return t?.profile_id ? (
          <Link href={`/admin/users/${t.profile_id}`} className="text-primary underline-offset-2 hover:underline">
            {t.profiles?.full_name ?? "—"}
          </Link>
        ) : "—";
      },
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      sortValue: (row) => row.status,
      render: (row) => {
        const ds = getLessonDisplayStatus(row.status, row.starts_at, row.ends_at);
        return (
          <Badge className={`text-xs ${lessonStatusColors[ds] || ""}`}>
            {getLessonStatusLabel(ds)}
          </Badge>
        );
      },
    },
    {
      key: "amount",
      label: "Amount",
      sortable: true,
      align: "right" as const,
      sortValue: (row) => row.payments?.[0]?.amount_cents ?? 0,
      render: (row) => {
        const payment = row.payments?.[0];
        if (!payment) return "—";
        const isCancelled = ["canceled", "late_cancel"].includes(row.status);
        const refundedCents = payment.refunds?.reduce((s, r) => s + r.amount_cents, 0) || 0;
        return (
          <div className="text-right">
            <span className="font-bold">{formatCurrency(payment.amount_cents)}</span>
            {isCancelled && refundedCents > 0 && (
              <div className="text-xs font-semibold text-green-600">
                +{formatCurrency(refundedCents)} — {refundedCents >= payment.amount_cents ? "Full refund" : "Partial refund"}
              </div>
            )}
          </div>
        );
      },
    },
  ], []);

  const paymentColumns: Column<Payment>[] = useMemo(() => [
    {
      key: "date",
      label: "Date",
      sortable: true,
      sortValue: (row) => new Date(row.created_at).getTime(),
      cellClassName: "text-muted-foreground",
      render: (row) =>
        new Date(row.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }),
    },
    {
      key: "subject",
      label: "Subject",
      sortable: true,
      sortValue: (row) => (row.lessons as { subjects: { name: string } | null } | null)?.subjects?.name ?? "",
      render: (row) =>
        (row.lessons as { subjects: { name: string } | null } | null)?.subjects?.name ?? "—",
    },
    {
      key: "amount",
      label: "Amount",
      sortable: true,
      align: "right" as const,
      cellClassName: "font-bold",
      sortValue: (row) => row.amount_cents,
      render: (row) => `$${(row.amount_cents / 100).toFixed(2)}`,
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      sortValue: (row) => row.status,
      render: (row) => (
        <Badge variant="secondary" className="text-xs">{row.status.replace("_", " ")}</Badge>
      ),
    },
    {
      key: "refunded",
      label: "Refunded",
      sortable: true,
      align: "right" as const,
      cellClassName: "text-muted-foreground",
      sortValue: (row) => refunds.filter((r) => r.payment_id === row.id).reduce((s, r) => s + r.amount_cents, 0),
      render: (row) => {
        const totalRefunded = refunds.filter((r) => r.payment_id === row.id).reduce((s, r) => s + r.amount_cents, 0);
        return totalRefunded > 0 ? `$${(totalRefunded / 100).toFixed(2)}` : "—";
      },
    },
  ], [refunds]);

  const isTutor = profile?.role === "tutor" || profile?.role === "superadmin";
  const isClient = profile?.role === "client";

  const sections = useMemo(() => {
    const s: { id: string; label: string; children?: { id: string; label: string }[] }[] = [
      { id: "account", label: "Personal info" },
      ...(isTutor ? [
        { id: "public-profile", label: "Public profile" },
        { id: "pricing", label: "Pricing" },
        { id: "booking-rules", label: "Booking rules" },
        { id: "subjects", label: "Subjects" },
        { id: "calendar", label: "Calendar" },
        { id: "availability", label: "Availability" },
        { id: "time-off", label: "Time off" },
        { id: "direct-deposit", label: "Direct deposit" },
      ] : []),
      ...(isClient ? [{ id: "learners", label: "Learners" }] : []),
      { id: "lessons", label: "Lessons" },
      { id: "payments", label: "Payments" },
      { id: "notes", label: "Lesson notes" },
      { id: "messages", label: "Messages" },
      { id: "password", label: "Password" },
    ];
    return s;
  }, [isTutor, isClient]);

  if (!authorized || loading) {
    return <p className="py-12 text-center text-muted-foreground">Loading...</p>;
  }

  if (!profile) {
    return <p className="py-12 text-center text-muted-foreground">User not found.</p>;
  }

  const memberSince = new Date(profile.created_at);
  const now = new Date();
  const diffMs = now.getTime() - memberSince.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const diffMonths = Math.floor(diffDays / 30);
  const durationLabel = diffMonths >= 12
    ? `${Math.floor(diffMonths / 12)}y ${diffMonths % 12}m`
    : diffMonths > 0
      ? `${diffMonths} month${diffMonths !== 1 ? "s" : ""}`
      : `${diffDays} day${diffDays !== 1 ? "s" : ""}`;

  // Sort & filter lessons
  let filteredLessons = [...lessons];
  if (lessonFilter) {
    filteredLessons = filteredLessons.filter((l) => l.status === lessonFilter);
  }
  if (lessonSearch) {
    const s = lessonSearch.toLowerCase();
    filteredLessons = filteredLessons.filter((l) =>
      (l.subjects as { name: string } | null)?.name?.toLowerCase().includes(s) ||
      (l.learners as { full_name: string } | null)?.full_name?.toLowerCase().includes(s) ||
      (l.tutors as { profiles: { full_name: string } } | null)?.profiles?.full_name?.toLowerCase().includes(s)
    );
  }

  const allNotes = lessons
    .filter((l) => l.lesson_notes && l.lesson_notes.length > 0)
    .map((l) => ({
      lessonId: l.id,
      subject: (l.subjects as { name: string } | null)?.name ?? "—",
      learner: (l.learners as { full_name: string } | null)?.full_name ?? "—",
      date: l.starts_at,
      note: l.lesson_notes![0],
    }))
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return (
    <div className="space-y-6">
      {/* Back button */}
      <Button variant="ghost" size="sm" className="gap-1.5" render={<Link href="/admin/users" />}>
        <ArrowLeft className="h-4 w-4" />
        Back to users
      </Button>

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{profile.full_name}</h1>
          <p className="text-muted-foreground">{profile.email}</p>
        </div>
        <Badge variant="secondary" className={`text-xs ${roleColors[profile.role] || "bg-gray-100 text-gray-800"}`}>
          {profile.role}
        </Badge>
      </div>

      <div className="flex gap-8">
        <SectionNav sections={sections} />
        <div className="flex-1 min-w-0 space-y-6">

          {/* Account Info */}
          <CollapsibleCard id="account" title="Personal info">
            <CardContent className="space-y-4">
              <AvatarUpload
                profileId={profile.id}
                fullName={profile.full_name}
                targetProfileId={profile.id}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="edit-fname" required>First name</Label>
                  <Input id="edit-fname" value={editFirstName} onChange={(e) => setEditFirstName(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-lname" required>Last name</Label>
                  <Input id="edit-lname" value={editLastName} onChange={(e) => setEditLastName(e.target.value)} />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Email</Label>
                  <Input value={profile.email} readOnly disabled />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-tz">Time zone</Label>
                  <TimeZonePicker value={editTimeZone} onChange={setEditTimeZone} />
                </div>
              </div>

              {isTutor ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="edit-phone">Phone (optional)</Label>
                    <Input id="edit-phone" type="tel" value={editPhone} onChange={(e) => setEditPhone(formatPhone(e.target.value))} />
                  </div>
                  <div className="space-y-2">
                    <Label>Phone carrier</Label>
                    <Select value={editPhoneCarrier} onValueChange={(v) => setEditPhoneCarrier(v ?? "")}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select carrier..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="">Select carrier</SelectItem>
                        {CARRIER_OPTIONS.map((c) => (
                          <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      Required for text notifications when lessons are booked.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="edit-phone">Phone (optional)</Label>
                    <Input id="edit-phone" type="tel" value={editPhone} onChange={(e) => setEditPhone(formatPhone(e.target.value))} />
                  </div>
                </div>
              )}

              {isTutor && editPhone && !editPhoneCarrier && (
                <div className="rounded-md border border-orange-400 bg-orange-50 px-4 py-3 text-sm text-orange-800">
                  <strong>Text notifications disabled:</strong> Select a phone carrier above to receive SMS alerts when lessons are booked.
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Status</Label>
                  <Select
                    value={profile.status}
                    onValueChange={async (val) => {
                      await fetch("/api/admin/users", {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ profile_id: profile.id, status: val }),
                      });
                      setProfile((prev) => prev ? { ...prev, status: val } : prev);
                      setAccountMessage("Status updated.");
                      setTimeout(() => setAccountMessage(null), 3000);
                    }}
                  >
                    <SelectTrigger>
                      <Badge variant="secondary" className={`text-xs ${userStatusColors[profile.status] || ""}`}>
                        {profile.status}
                      </Badge>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Active</SelectItem>
                      <SelectItem value="inactive">Inactive</SelectItem>
                      <SelectItem value="suspended">Suspended</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {tutorRecord && (
                <>
                  <Separator />
                  <div className="space-y-3">
                    <Label className="text-sm font-medium">Commission rate</Label>
                    <label className="flex items-center gap-2 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useDefaultCommission}
                        onChange={(e) => {
                          setUseDefaultCommission(e.target.checked);
                          if (e.target.checked) setCommissionRate("");
                        }}
                        className="size-4 rounded border-input accent-primary cursor-pointer"
                      />
                      <span className="text-muted-foreground">
                        Use default commission rate ({platformCommissionRate}%)
                      </span>
                    </label>
                    {!useDefaultCommission && (
                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          min="0"
                          max="100"
                          step="1"
                          value={commissionRate}
                          onChange={(e) => setCommissionRate(e.target.value)}
                          placeholder={String(platformCommissionRate)}
                          className="w-24"
                        />
                        <span className="text-sm text-muted-foreground">%</span>
                      </div>
                    )}
                  </div>
                </>
              )}

              <Separator />

              <div className="grid gap-4 md:grid-cols-2 text-sm">
                <div className="space-y-2">
                  <AccountInfoRow label="Account ID" value={profile.id} mono />
                  <AccountInfoRow label="Member since" value={`${memberSince.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })} (${durationLabel})`} />
                  <AccountInfoRow label="Role" value={profile.role} />
                  {tutors.length === 0 ? (
                    <AccountInfoRow label="Tutors" value="No tutors yet." />
                  ) : (
                    tutors.map((t, i) => (
                      <div key={t.id} className="flex gap-4 items-center">
                        <span className="w-28 shrink-0 text-muted-foreground">{i === 0 ? "Tutors" : ""}</span>
                        <span className="flex items-center gap-2 font-semibold">
                          <span className="h-2 w-2 rounded-full bg-green-500" />
                          <Link href={`/admin/users/${t.profile_id}`} className="text-primary underline-offset-2 hover:underline">
                            {t.full_name}
                          </Link>
                        </span>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-2">
                  <InfoRow label="Total lessons" value={String(financial?.lesson_count ?? 0)} />
                  <InfoRow label="Total paid" value={`$${((financial?.total_paid_cents ?? 0) / 100).toFixed(2)}`} bold />
                  <InfoRow label="Total refunded" value={`$${((financial?.total_refunded_cents ?? 0) / 100).toFixed(2)}`} bold />
                  <Separator />
                  <InfoRow label="Net revenue" value={`$${((financial?.net_revenue_cents ?? 0) / 100).toFixed(2)}`} bold />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                {accountMessage && (
                  <span className={`text-sm ${accountMessage.startsWith("Failed") ? "text-destructive" : "text-green-600"}`}>
                    {accountMessage}
                  </span>
                )}
                <Button variant="outline" size="sm" onClick={() => loadData()}>Cancel</Button>
                <Button size="sm" onClick={saveAccountInfo} disabled={accountSaving}>
                  {accountSaving ? "Saving..." : "Save"}
                </Button>
              </div>
            </CardContent>
          </CollapsibleCard>

          {/* Public profile (tutor) */}
          {isTutor && (
            <TutorProfileContent targetProfileId={profile.id} hideNav hidePassword hidePersonalInfo />
          )}

          {/* Learners */}
          {isClient && (
            <CollapsibleCard id="learners" title="Learners" description="Manage learners for this account.">
              <CardContent>
                <ManageLearners profileId={profile.id} />
              </CardContent>
            </CollapsibleCard>
          )}

          {/* Lessons */}
          <CollapsibleCard id="lessons" title={`Lessons (${filteredLessons.length})`}>
            <CardContent className="space-y-3">
              <div className="flex items-center justify-end gap-2">
                <Input
                  placeholder="Search lessons..."
                  value={lessonSearch}
                  onChange={(e) => setLessonSearch(e.target.value)}
                  className="w-48"
                />
                <Select value={lessonFilter || "all"} onValueChange={(val) => setLessonFilter(val === "all" ? "" : (val ?? "") as LessonFilter)}>
                  <SelectTrigger className="w-36">
                    <SelectValue placeholder="All statuses">
                      {lessonFilter ? lessonFilter.replace("_", " ") : "All statuses"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All statuses</SelectItem>
                    <SelectItem value="confirmed">Confirmed</SelectItem>
                    <SelectItem value="completed">Completed</SelectItem>
                    <SelectItem value="canceled">Canceled</SelectItem>
                    <SelectItem value="late_cancel">Late Cancel</SelectItem>
                    <SelectItem value="no_show">No Show</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <DataTable
                columns={lessonColumns}
                data={filteredLessons}
                rowKey={(row) => row.id}
                onRowClick={(row) => setSelectedLessonId(row.id)}
                defaultSort={{ key: "date", direction: "desc" }}
                emptyMessage="No lessons found."
              />
            </CardContent>
          </CollapsibleCard>

          <LessonDetailModal
            lessonId={selectedLessonId}
            onClose={() => setSelectedLessonId(null)}
            userRole="superadmin"
          />

          {/* Payments */}
          <CollapsibleCard id="payments" title={`Payments (${payments.length})`}>
            <CardContent>
              <DataTable
                columns={paymentColumns}
                data={payments}
                rowKey={(row) => row.id}
                onRowClick={(row) => {
                  if (row.lessons?.id) setSelectedLessonId(row.lessons.id);
                }}
                defaultSort={{ key: "date", direction: "desc" }}
                emptyMessage="No payments found."
              />
            </CardContent>
          </CollapsibleCard>

          {/* Lesson Notes */}
          <CollapsibleCard id="notes" title={`Lesson Notes (${allNotes.length})`}>
            <CardContent className="space-y-4">
              {allNotes.length === 0 ? (
                <p className="text-sm text-muted-foreground">No lesson notes yet.</p>
              ) : (
                allNotes.map((item) => (
                  <div
                    key={item.lessonId}
                    className="rounded-lg border p-4 hover:bg-yellow-50 transition-colors cursor-pointer"
                    onClick={() => setSelectedLessonId(item.lessonId)}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <p className="text-sm font-medium">
                        {item.subject} &middot; {item.learner}
                      </p>
                      <div className="flex items-center gap-2">
                        <Badge variant="secondary" className={`text-xs ${item.note.status === "published" ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-600"}`}>
                          {item.note.status}
                        </Badge>
                        <span className="text-xs text-muted-foreground">{formatShortDate(item.date)}</span>
                      </div>
                    </div>
                    <div className="space-y-1 text-sm">
                      {item.note.covered && (
                        <div>
                          <span className="text-xs font-medium text-muted-foreground">Covered: </span>
                          <span className="text-muted-foreground">{item.note.covered}</span>
                        </div>
                      )}
                      {item.note.homework && (
                        <div>
                          <span className="text-xs font-medium text-muted-foreground">Homework: </span>
                          <span className="text-muted-foreground">{item.note.homework}</span>
                        </div>
                      )}
                      {item.note.next_steps && (
                        <div>
                          <span className="text-xs font-medium text-muted-foreground">Next steps: </span>
                          <span className="text-muted-foreground">{item.note.next_steps}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </CollapsibleCard>

          {/* Messages */}
          <CollapsibleCard id="messages" title={`Messages (${conversations.reduce((sum, c) => sum + (c.messages?.length ?? 0), 0)})`}>
            <CardContent className="space-y-4">
              {conversations.length === 0 ? (
                <p className="text-sm text-muted-foreground">No conversations yet.</p>
              ) : (
                conversations.map((convo) => {
                  const tutorData = convo.tutors as { profile_id: string; profiles: { full_name: string } } | null;
                  const tutorName = tutorData?.profiles?.full_name ?? "Tutor";
                  const msgs = convo.messages || [];
                  const recentMsgs = msgs
                    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                    .slice(0, 5);

                  return (
                    <div key={convo.id} className="rounded-lg border p-4">
                      <div className="mb-2 flex items-center justify-between">
                        <p className="text-sm font-medium">Conversation with{" "}
                          {tutorData?.profile_id ? (
                            <Link href={`/admin/users/${tutorData.profile_id}`} className="text-primary underline-offset-2 hover:underline">
                              {tutorName}
                            </Link>
                          ) : tutorName}
                        </p>
                        <span className="text-xs text-muted-foreground">{msgs.length} messages</span>
                      </div>
                      {recentMsgs.length > 0 ? (
                        <div className="space-y-2">
                          {recentMsgs.map((msg) => {
                            const isSender = msg.sender_id === profile.id;
                            return (
                              <div key={msg.id} className="flex gap-2 text-sm">
                                <span className={`shrink-0 font-medium ${isSender ? "text-foreground" : "text-primary"}`}>
                                  {isSender ? profile.full_name.split(" ")[0] : tutorName.split(" ")[0]}:
                                </span>
                                <span className="text-muted-foreground line-clamp-1">{msg.content}</span>
                                <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                                  {new Date(msg.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                                </span>
                              </div>
                            );
                          })}
                          {msgs.length > 5 && (
                            <p className="text-xs text-muted-foreground">...and {msgs.length - 5} more messages</p>
                          )}
                        </div>
                      ) : (
                        <p className="text-sm text-muted-foreground">No messages yet.</p>
                      )}
                    </div>
                  );
                })
              )}
            </CardContent>
          </CollapsibleCard>

          <ChangePasswordForm profileId={profile.id} email={profile.email} sectionId="password" />
        </div>
      </div>
    </div>
  );
}

function AccountInfoRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex gap-4">
      <span className="w-28 shrink-0 text-muted-foreground">{label}</span>
      <span className={`font-semibold ${mono ? "font-mono text-xs" : ""}`}>{value}</span>
    </div>
  );
}

function InfoRow({ label, value, mono, bold }: { label: string; value: string; mono?: boolean; bold?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className={`text-right ${mono ? "font-mono text-xs" : ""} ${bold ? "font-bold" : ""}`}>{value}</span>
    </div>
  );
}
