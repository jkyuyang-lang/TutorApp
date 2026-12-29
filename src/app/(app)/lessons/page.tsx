"use client";

import { Suspense, useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { lessonStatusColors as statusColors, getLessonDisplayStatus, getLessonStatusLabel } from "@/lib/status-colors";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { MessageCircle, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SubjectSearch, type SearchableSubject } from "@/components/subject-search";
import { LessonDetailModal } from "@/components/lesson-detail-modal";
import { DataTable, type Column } from "@/components/data-table";
import { formatShortDate, formatTimeRange, formatCurrency } from "@/lib/format";
import { LoadingPlaceholder } from "@/components/loading-placeholder";
import { EmptyState } from "@/components/empty-state";

interface Lesson {
  id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  format: string;
  tutor_id: string;
  subjects: { name: string } | null;
  learners: { full_name: string } | null;
  tutors: { meeting_link: string | null; profiles: { full_name: string } | null } | null;
  payments: { amount_cents: number; status: string; created_at: string; refunds?: { amount_cents: number; created_at: string }[] }[] | null;
}

const HISTORY_STATUSES = ["completed", "canceled", "late_cancel", "no_show"];
const UPCOMING_STATUSES = ["confirmed"];

function shortDate(d: string) {
  return new Date(d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

export default function LessonsPage() {
  return (
    <Suspense fallback={<LoadingPlaceholder />}>
      <LessonsContent />
    </Suspense>
  );
}

function LessonsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [loading, setLoading] = useState(true);
  const [unreadCounts, setUnreadCounts] = useState<Map<string, number>>(new Map());
  const [subjects, setSubjects] = useState<SearchableSubject[]>([]);
  const [detailLessonId, setDetailLessonId] = useState<string | null>(null);
  const tabParam = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState(() => {
    if (tabParam && ["upcoming", "history", "all"].includes(tabParam)) return tabParam;
    return "upcoming";
  });
  const [profileId, setProfileId] = useState<string | null>(null);
  const [selectedLessons, setSelectedLessons] = useState<Set<string>>(new Set());
  const [showBulkDelete, setShowBulkDelete] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const loadData = useCallback(async () => {
    // Auto-complete any past confirmed lessons before loading
    await fetch("/api/lessons/complete-past", { method: "POST" }).catch(() => {});

    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { router.push("/login"); return; }

    const { data: profile } = await supabase
      .from("profiles")
      .select("id, role")
      .eq("user_id", user.id)
      .single();

    if (!profile) { router.push("/onboarding"); return; }
    if (profile.role === "tutor") { router.push("/dashboard"); return; }
    setProfileId(profile.id);

    // Fetch ALL lessons (upcoming + history), excluding temporary holds
    const { data: lessonData } = await supabase
      .from("lessons")
      .select(`
        id, starts_at, ends_at, status, format, tutor_id,
        subjects(name),
        learners(full_name),
        tutors(meeting_link, profiles(full_name)),
        payments(amount_cents, status, created_at, refunds(amount_cents, created_at))
      `)
      .eq("booked_by", profile.id)
      .neq("status", "held")
      .order("starts_at", { ascending: false })
      .limit(200);

    setLessons((lessonData as unknown as Lesson[]) ?? []);

    // Fetch subjects for search bar
    const { data: subjectData } = await supabase
      .from("subjects")
      .select("id, name, category")
      .order("category")
      .order("name");
    setSubjects(
      (subjectData ?? []).map((s) => ({
        id: s.id,
        name: s.name,
        category: s.category ?? "Other",
      }))
    );

    // Get unread message counts per lesson_id
    const { data: convos } = await supabase
      .from("conversations")
      .select("id, tutor_id")
      .eq("account_holder_id", profile.id);

    if (convos && convos.length > 0) {
      const counts = new Map<string, number>();
      const allConvIds = convos.map((c) => c.id);
      const { data: unreadMsgs } = await supabase
        .from("messages")
        .select("lesson_id")
        .in("conversation_id", allConvIds)
        .neq("sender_id", profile.id)
        .is("read_at", null)
        .not("lesson_id", "is", null);

      if (unreadMsgs) {
        for (const msg of unreadMsgs) {
          if (msg.lesson_id) {
            counts.set(msg.lesson_id, (counts.get(msg.lesson_id) ?? 0) + 1);
          }
        }
      }
      setUnreadCounts(counts);
    }

    setLoading(false);
  }, [router]);

  useEffect(() => {
    const tab = searchParams.get("tab");
    if (tab && ["upcoming", "history", "all"].includes(tab)) {
      setActiveTab(tab);
    }
  }, [searchParams]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Realtime: refresh when lessons change
  useEffect(() => {
    if (!profileId) return;
    const supabase = createClient();

    const channel = supabase
      .channel("client-lessons")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "lessons" },
        () => { loadData(); }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [profileId, loadData]);

  const now = new Date().toISOString();

  const upcomingLessons = useMemo(
    () => lessons.filter((l) => UPCOMING_STATUSES.includes(l.status) && l.ends_at >= now),
    [lessons, now]
  );

  const historyLessons = useMemo(
    () => lessons.filter((l) => HISTORY_STATUSES.includes(l.status) || l.ends_at < now),
    [lessons, now]
  );

  const displayedLessons = useMemo(() => {
    if (activeTab === "upcoming") {
      return [...upcomingLessons].sort((a, b) => b.starts_at.localeCompare(a.starts_at));
    }
    if (activeTab === "history") {
      return [...historyLessons].sort((a, b) => b.starts_at.localeCompare(a.starts_at));
    }
    // all — newest first
    return [...lessons].sort((a, b) => b.starts_at.localeCompare(a.starts_at));
  }, [activeTab, upcomingLessons, historyLessons, lessons]);

  const tabs = useMemo(() => [
    { key: "upcoming", label: "Upcoming", count: upcomingLessons.length },
    { key: "history", label: "History", count: historyLessons.length },
    { key: "all", label: "All lessons", count: lessons.length },
  ], [upcomingLessons.length, historyLessons.length, lessons.length]);

  function toggleLessonSelect(id: string) {
    setSelectedLessons((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllLessons() {
    const visible = displayedLessons;
    if (selectedLessons.size === visible.length && visible.length > 0) {
      setSelectedLessons(new Set());
    } else {
      setSelectedLessons(new Set(visible.map((l) => l.id)));
    }
  }

  async function handleBulkDeleteLessons() {
    if (selectedLessons.size === 0) return;
    setBulkDeleting(true);
    const supabase = createClient();

    await supabase
      .from("lessons")
      .delete()
      .in("id", Array.from(selectedLessons));

    setLessons((prev) => prev.filter((l) => !selectedLessons.has(l.id)));
    setSelectedLessons(new Set());
    setBulkDeleting(false);
    setShowBulkDelete(false);
  }

  const columns: Column<Lesson>[] = useMemo(() => [
    {
      key: "checkbox",
      label: "",
      header: (
        <input
          type="checkbox"
          checked={selectedLessons.size === displayedLessons.length && displayedLessons.length > 0}
          onChange={toggleAllLessons}
          className="size-4 rounded border-gray-300"
        />
      ),
      render: (row: Lesson) => (
        <span onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={selectedLessons.has(row.id)}
            onChange={() => toggleLessonSelect(row.id)}
            className="size-4 rounded border-gray-300"
          />
        </span>
      ),
    },
    {
      key: "booking_id",
      label: "Booking ID",
      sortable: true,
      sortValue: (l) => l.id,
      cellClassName: "text-muted-foreground font-mono text-xs",
      render: (l) => l.id.slice(0, 8),
    },
    {
      key: "lesson_date",
      label: "Lesson Date",
      sortable: true,
      cellClassName: "text-muted-foreground",
      sortValue: (l) => new Date(l.starts_at).getTime(),
      render: (l) => {
        const d = new Date(l.starts_at);
        return (
          <div>
            <div>{d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</div>
            <div className="text-xs">{formatTimeRange(l.starts_at, l.ends_at)}</div>
          </div>
        );
      },
    },
    {
      key: "subject",
      label: "Subject",
      sortable: true,
      sortValue: (l) => l.subjects?.name ?? "",
      render: (l) => l.subjects?.name ?? "—",
    },
    {
      key: "learner",
      label: "Learner",
      sortable: true,
      sortValue: (l) => l.learners?.full_name ?? "",
      render: (l) => l.learners?.full_name ?? "—",
    },
    {
      key: "tutor",
      label: "Tutor",
      sortable: true,
      sortValue: (l) => (l.tutors as unknown as { profiles: { full_name: string } })?.profiles?.full_name ?? "",
      render: (l) => (l.tutors as unknown as { profiles: { full_name: string } })?.profiles?.full_name ?? "—",
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      sortValue: (l) => l.status,
      render: (l) => {
        const unread = unreadCounts.get(l.id) ?? 0;
        return (
          <div className="flex items-center gap-2">
            {(() => { const ds = getLessonDisplayStatus(l.status, l.starts_at, l.ends_at); return (
            <Badge className={`text-xs ${statusColors[ds] || ""}`}>
              {getLessonStatusLabel(ds)}
            </Badge>
            ); })()}
            {unread > 0 && (
              <div className="relative">
                <MessageCircle className="size-4 text-primary" />
                <span className="absolute -top-1.5 -right-1.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-destructive px-0.5 text-[9px] font-bold text-destructive-foreground">
                  {unread}
                </span>
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: "charge",
      label: "Charge",
      sortable: true,
      align: "right" as const,
      sortValue: (l) => l.payments?.[0]?.amount_cents ?? 0,
      render: (l) => {
        const payment = l.payments?.[0];
        if (!payment) return "—";
        return (
          <div>
            <div className="font-bold">{formatCurrency(payment.amount_cents)}</div>
            <div className="text-xs text-muted-foreground">{shortDate(payment.created_at)}</div>
          </div>
        );
      },
    },
    {
      key: "refund",
      label: "Refund",
      sortable: true,
      align: "right" as const,
      sortValue: (l) => l.payments?.[0]?.refunds?.reduce((s, r) => s + r.amount_cents, 0) || 0,
      render: (l) => {
        const payment = l.payments?.[0];
        const refundedCents = payment?.refunds?.reduce((s, r) => s + r.amount_cents, 0) || 0;
        if (refundedCents <= 0) return <span className="text-muted-foreground">—</span>;
        const refundDate = payment?.refunds?.[0]?.created_at;
        return (
          <div>
            <div className="font-bold text-green-600">+{formatCurrency(refundedCents)}</div>
            {refundDate && <div className="text-xs text-muted-foreground">{shortDate(refundDate)}</div>}
          </div>
        );
      },
    },
  ], [unreadCounts, selectedLessons, displayedLessons]);

  if (loading) {
    return <LoadingPlaceholder />;
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Lessons</h1>

      {/* Mobile: top dropdown + book button */}
      <div className="lg:hidden flex items-center gap-3">
        <Select value={activeTab} onValueChange={setActiveTab}>
          <SelectTrigger className="flex-1">
            <SelectValue>{tabs.find((t) => t.key === activeTab)?.label} ({tabs.find((t) => t.key === activeTab)?.count})</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {tabs.map((t) => (
              <SelectItem key={t.key} value={t.key}>
                {t.label} ({t.count})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button size="sm" render={<Link href="/book" />}>
          Book a lesson
        </Button>
      </div>

      <div className="flex gap-8">
        {/* Desktop: left sidebar filter nav */}
        <nav className="hidden lg:block sticky top-20 w-44 shrink-0 self-start space-y-1">
          <Button size="sm" className="w-full" render={<Link href="/book" />}>
            Book a lesson
          </Button>
          <div className="my-2 border-t border-border/30" />
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`flex w-full items-center justify-between rounded-md px-3 py-1.5 text-sm transition-colors ${
                activeTab === t.key
                  ? "text-foreground font-medium"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
              }`}
            >
              <span>{t.label}</span>
              <span className={`ml-2 rounded-full px-1.5 py-0.5 text-xs ${
                activeTab === t.key
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground"
              }`}>
                {t.count}
              </span>
            </button>
          ))}
        </nav>

        <div className="flex-1 min-w-0 space-y-6">
      {displayedLessons.length === 0 ? (
        <Card className="overflow-visible">
          <CardContent className="py-6 space-y-4">
            {activeTab === "upcoming" && subjects.length > 0 && (
              <SubjectSearch
                subjects={subjects}
                dropdownDirection="down"
                variant="inline"
              />
            )}
            <EmptyState
              message={
                activeTab === "upcoming"
                  ? "No upcoming lessons"
                  : activeTab === "history"
                    ? "No past lessons yet"
                    : "No lessons yet"
              }
              className="py-6"
            />
          </CardContent>
        </Card>
      ) : (
        <>
          {selectedLessons.size > 0 && (
            <div className="flex items-center gap-3">
              <Button
                variant="destructive"
                size="sm"
                onClick={() => setShowBulkDelete(true)}
              >
                <Trash2 className="mr-1 size-4" />
                Delete {selectedLessons.size}
              </Button>
            </div>
          )}
          <DataTable
            columns={columns}
            data={displayedLessons}
            rowKey={(l) => l.id}
            onRowClick={(l) => setDetailLessonId(l.id)}
            rowClassName={(l) => selectedLessons.has(l.id) ? "bg-yellow-50" : ""}
            defaultSort={{ key: "date", direction: "desc" }}
            emptyMessage="No lessons found."
          />
        </>
      )}
        </div>
      </div>

      <LessonDetailModal lessonId={detailLessonId} onClose={() => setDetailLessonId(null)} />

      {/* Bulk Delete Lessons Dialog */}
      <Dialog open={showBulkDelete} onOpenChange={(open) => { if (!open) setShowBulkDelete(false); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {selectedLessons.size} {selectedLessons.size === 1 ? "Lesson" : "Lessons"}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Are you sure you want to permanently delete {selectedLessons.size === 1 ? "this lesson" : `these ${selectedLessons.size} lessons`}? This action cannot be undone.
          </p>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" size="sm" />}>
              Cancel
            </DialogClose>
            <Button
              size="sm"
              variant="destructive"
              onClick={handleBulkDeleteLessons}
              disabled={bulkDeleting}
            >
              {bulkDeleting ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
