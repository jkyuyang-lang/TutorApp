"use client";

import { Suspense, useEffect, useState, useCallback, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { lessonStatusColors as statusColors, getLessonDisplayStatus, getLessonStatusLabel } from "@/lib/status-colors";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Trash2, Search, X } from "lucide-react";
import { LoadingPlaceholder } from "@/components/loading-placeholder";
import { LessonDetailModal } from "@/components/lesson-detail-modal";
import { DataTable, type Column } from "@/components/data-table";
import { formatShortDate, formatTimeRange, formatCurrency } from "@/lib/format";

interface Lesson {
  id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  format: string;
  booked_by: string;
  meeting_link: string | null;
  focus_notes: string | null;
  cancel_reason: string | null;
  subjects: { name: string } | null;
  learners: { full_name: string } | null;
  tutors: { profile_id: string; meeting_link: string | null; profiles: { full_name: string } } | null;
  payments: { amount_cents: number; status: string; created_at: string; refunds?: { amount_cents: number; created_at: string }[] }[] | null;
  lesson_notes: { id: string; covered: string | null; homework: string | null; next_steps: string | null; status: string }[] | null;
}

interface TutorOption {
  id: string;
  name: string;
}

type Filter = "upcoming" | "pending" | "past" | "notes_due" | "all";

function shortDate(d: string) {
  return new Date(d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

export default function TutorLessonsPage() {
  return (
    <Suspense fallback={<LoadingPlaceholder />}>
      <TutorLessonsContent />
    </Suspense>
  );
}

function TutorLessonsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [allLessons, setAllLessons] = useState<Lesson[]>([]);
  const [loading, setLoading] = useState(true);
  const initialTab = (searchParams.get("tab") as Filter) || "upcoming";
  const [filter, setFilter] = useState<Filter>(initialTab);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [detailLessonId, setDetailLessonId] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  // Superadmin state
  const [isSuperadmin, setIsSuperadmin] = useState(false);
  const [allTutors, setAllTutors] = useState<TutorOption[]>([]);
  const [tutorFilter, setTutorFilter] = useState("all");

  const loadLessons = useCallback(async () => {
    // Auto-complete any past confirmed lessons (fire-and-forget)
    fetch("/api/lessons/complete-past", { method: "POST" }).catch(() => {});

    setLoading(true);
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { router.push("/login"); return; }

    const { data: profile } = await supabase
      .from("profiles")
      .select("id, role")
      .eq("user_id", user.id)
      .single();
    if (!profile) return;

    const superadmin = profile.role === "superadmin";
    setIsSuperadmin(superadmin);

    // For superadmin, load tutor list for filter (once)
    if (superadmin && allTutors.length === 0) {
      const { data: tutorsData } = await supabase
        .from("tutors")
        .select("id, profile_id, profiles(full_name)");
      if (tutorsData) {
        const mapped = tutorsData
          .filter((t) => t.profile_id !== profile.id)
          .map((t) => ({
            id: t.id,
            name: (t.profiles as unknown as { full_name: string })?.full_name ?? "Unknown",
          }));
        mapped.sort((a, b) => a.name.localeCompare(b.name));
        setAllTutors(mapped);
      }
    }

    let ownTutorId: string | null = null;
    if (!superadmin) {
      const { data: tutor } = await supabase
        .from("tutors")
        .select("id")
        .eq("profile_id", profile.id)
        .single();
      if (!tutor) return;
      ownTutorId = tutor.id;
    }

    let query = supabase
      .from("lessons")
      .select("id, starts_at, ends_at, status, format, booked_by, meeting_link, focus_notes, cancel_reason, subjects(name), learners(full_name), tutors(profile_id, meeting_link, profiles(full_name)), payments(amount_cents, status, created_at, refunds(amount_cents, created_at)), lesson_notes(id, covered, homework, next_steps, status)");

    if (superadmin) {
      if (tutorFilter !== "all") {
        query = query.eq("tutor_id", tutorFilter);
      }
    } else {
      query = query.eq("tutor_id", ownTutorId!);
    }

    query = query.order("starts_at", { ascending: false }).limit(200);

    const { data } = await query;
    setAllLessons((data as unknown as Lesson[]) ?? []);
    setSelected(new Set());
    setLoading(false);
  }, [tutorFilter, router, allTutors.length]);

  useEffect(() => {
    const tab = searchParams.get("tab") as Filter | null;
    if (tab && ["upcoming", "pending", "notes_due", "past", "all"].includes(tab)) {
      setFilter(tab);
    }
  }, [searchParams]);

  useEffect(() => {
    loadLessons();
  }, [loadLessons]);

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const now = new Date().toISOString();
  const UPCOMING_STATUSES = ["confirmed"];
  const HISTORY_STATUSES = ["completed", "canceled", "late_cancel", "no_show"];

  const upcomingLessons = useMemo(
    () => allLessons.filter((l) => UPCOMING_STATUSES.includes(l.status) && l.ends_at >= now),
    [allLessons, now]
  );

  const pendingLessons = useMemo(
    () => allLessons.filter((l) => l.status === "held"),
    [allLessons]
  );

  const historyLessons = useMemo(
    () => allLessons.filter((l) => HISTORY_STATUSES.includes(l.status) || (l.status !== "held" && l.ends_at < now)),
    [allLessons, now]
  );

  const notesDueLessons = useMemo(
    () => allLessons.filter((l) => {
      if (l.status !== "completed") return false;
      const notes = Array.isArray(l.lesson_notes) ? l.lesson_notes : l.lesson_notes ? [l.lesson_notes] : [];
      return notes.length === 0 || notes.every((n) => n.status === "draft");
    }),
    [allLessons]
  );

  const isSearching = search.trim().length > 0;

  const lessons = useMemo(() => {
    let list: Lesson[];
    if (isSearching) {
      list = [...allLessons];
    } else if (filter === "upcoming") {
      list = [...upcomingLessons];
    } else if (filter === "pending") {
      list = [...pendingLessons];
    } else if (filter === "notes_due") {
      list = [...notesDueLessons];
    } else if (filter === "past") {
      list = [...historyLessons];
    } else {
      list = [...allLessons];
    }
    if (isSearching) {
      const q = search.trim().toLowerCase();
      list = list.filter((l) => {
        const date = new Date(l.starts_at);
        const dateStr = date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" }).toLowerCase();
        const amount = l.payments?.[0] ? `$${(l.payments[0].amount_cents / 100).toFixed(2)}` : "";
        return (
          l.id.toLowerCase().includes(q) ||
          (l.learners?.full_name ?? "").toLowerCase().includes(q) ||
          (l.subjects?.name ?? "").toLowerCase().includes(q) ||
          (l.tutors?.profiles?.full_name ?? "").toLowerCase().includes(q) ||
          l.status.toLowerCase().includes(q) ||
          l.format.toLowerCase().includes(q) ||
          dateStr.includes(q) ||
          amount.includes(q)
        );
      });
    }
    return list.sort((a, b) => b.starts_at.localeCompare(a.starts_at));
  }, [filter, upcomingLessons, historyLessons, notesDueLessons, allLessons, search, isSearching]);

  const tabs = useMemo(() => [
    { key: "upcoming", label: "Upcoming", count: upcomingLessons.length },
    { key: "pending", label: "Held", count: pendingLessons.length },
    { key: "notes_due", label: "Notes due", count: notesDueLessons.length },
    { key: "past", label: "History", count: historyLessons.length },
    { key: "all", label: "All lessons", count: allLessons.length },
  ], [upcomingLessons.length, pendingLessons.length, notesDueLessons.length, historyLessons.length, allLessons.length]);

  function toggleAll() {
    if (selected.size === lessons.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(lessons.map((l) => l.id)));
    }
  }

  const lessonColumns = useMemo<Column<Lesson>[]>(() => {
    const cols: Column<Lesson>[] = [
      {
        key: "checkbox",
        label: "",
        header: (
          <input
            type="checkbox"
            checked={selected.size === lessons.length && lessons.length > 0}
            onChange={toggleAll}
            className="size-4 rounded border-gray-300"
          />
        ),
        render: (row) => (
          <span onClick={(e) => e.stopPropagation()}>
            <input
              type="checkbox"
              checked={selected.has(row.id)}
              onChange={() => toggleSelect(row.id)}
              className="size-4 rounded border-gray-300"
            />
          </span>
        ),
      },
      {
        key: "booking_id",
        label: "Booking ID",
        sortable: true,
        sortValue: (row) => row.id,
        cellClassName: "text-muted-foreground font-mono text-xs",
        render: (row) => row.id.slice(0, 8),
      },
      {
        key: "lesson_date",
        label: "Lesson Date",
        sortable: true,
        cellClassName: "text-muted-foreground",
        sortValue: (row) => new Date(row.starts_at).getTime(),
        render: (row) => {
          const d = new Date(row.starts_at);
          return (
            <div>
              <div>{d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</div>
              <div className="text-xs">{formatTimeRange(row.starts_at, row.ends_at)}</div>
            </div>
          );
        },
      },
      {
        key: "subject",
        label: "Subject",
        sortable: true,
        sortValue: (row) => row.subjects?.name ?? "",
        render: (row) => row.subjects?.name ?? "—",
      },
      {
        key: "learner",
        label: "Learner",
        sortable: true,
        sortValue: (row) => row.learners?.full_name ?? "",
        render: (row) => (
          <span onClick={(e) => e.stopPropagation()}>
            {isSuperadmin && row.booked_by ? (
              <Link href={`/admin/users/${row.booked_by}`} className="text-primary underline-offset-2 hover:underline">
                {row.learners?.full_name ?? "—"}
              </Link>
            ) : row.booked_by ? (
              <Link href={`/clients/${row.booked_by}`} className="text-primary underline-offset-2 hover:underline">
                {row.learners?.full_name ?? "—"}
              </Link>
            ) : (row.learners?.full_name ?? "—")}
          </span>
        ),
      },
      {
        key: "tutor",
        label: "Tutor",
        sortable: true,
        sortValue: (row) => row.tutors?.profiles?.full_name ?? "",
        render: (row) => {
          if (isSuperadmin && row.tutors?.profile_id) {
            return (
              <span onClick={(e) => e.stopPropagation()}>
                <Link href={`/admin/users/${row.tutors.profile_id}`} className="text-primary underline-offset-2 hover:underline">
                  {row.tutors.profiles?.full_name ?? "—"}
                </Link>
              </span>
            );
          }
          return row.tutors?.profiles?.full_name ?? "—";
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
            <Badge className={`text-xs ${statusColors[ds] || ""}`}>
              {getLessonStatusLabel(ds)}
            </Badge>
          );
        },
      },
      {
        key: "charge",
        label: "Charge",
        sortable: true,
        align: "right" as const,
        sortValue: (row) => row.payments?.[0]?.amount_cents ?? 0,
        render: (row) => {
          const payment = row.payments?.[0];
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
        sortValue: (row) => row.payments?.[0]?.refunds?.reduce((s, r) => s + r.amount_cents, 0) || 0,
        render: (row) => {
          const payment = row.payments?.[0];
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
    ];

    return cols;
  }, [isSuperadmin, selected, lessons.length]);

  async function handleDeleteSelected() {
    if (selected.size === 0) return;
    setDeleting(true);
    const supabase = createClient();

    const ids = Array.from(selected);
    await supabase
      .from("lessons")
      .delete()
      .in("id", ids);

    setAllLessons((prev) => prev.filter((l) => !selected.has(l.id)));
    setSelected(new Set());
    setDeleting(false);
    setShowDeleteDialog(false);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold">Lessons</h1>
          {selected.size > 0 && (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setShowDeleteDialog(true)}
            >
              <Trash2 className="mr-1 size-4" />
              Delete {selected.size} {selected.size === 1 ? "lesson" : "lessons"}
            </Button>
          )}
        </div>
        <div className="flex items-center gap-3">
          {isSearching && (
            <span className="text-sm text-muted-foreground whitespace-nowrap">
              {lessons.length} {lessons.length === 1 ? "result" : "results"}
            </span>
          )}
          <div className="relative w-64">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
            <Input
              placeholder="Search lessons..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 pr-9"
            />
            {isSearching && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
          {isSuperadmin && allTutors.length > 0 && (
            <Select value={tutorFilter} onValueChange={(val) => setTutorFilter(val ?? "all")}>
              <SelectTrigger className="w-48">
                <SelectValue placeholder="All tutors">
                  {tutorFilter === "all"
                    ? "All tutors"
                    : allTutors.find((t) => t.id === tutorFilter)?.name ?? "All tutors"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All tutors</SelectItem>
                {allTutors.map((t) => (
                  <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      {/* Mobile: top dropdown */}
      <div className={`lg:hidden transition-opacity ${isSearching ? "opacity-40 pointer-events-none" : ""}`}>
        <Select value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <SelectTrigger className="w-full">
            <SelectValue>{tabs.find((t) => t.key === filter)?.label} ({tabs.find((t) => t.key === filter)?.count})</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {tabs.map((t) => (
              <SelectItem key={t.key} value={t.key}>
                {t.label} ({t.count})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex gap-8">
        {/* Desktop: left sidebar filter nav */}
        <nav className={`hidden lg:block sticky top-20 w-44 shrink-0 self-start space-y-1 transition-opacity ${isSearching ? "opacity-40 pointer-events-none" : ""}`}>
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setFilter(t.key as Filter)}
              className={`flex w-full items-center justify-between rounded-md px-3 py-1.5 text-sm transition-colors ${
                filter === t.key
                  ? "text-foreground font-medium"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
              }`}
            >
              <span>{t.label}</span>
              <span className={`ml-2 rounded-full px-1.5 py-0.5 text-xs ${
                filter === t.key
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground"
              }`}>
                {t.count}
              </span>
            </button>
          ))}
        </nav>

        <div className="flex-1 min-w-0 space-y-6">
      {loading ? (
        <LoadingPlaceholder />
      ) : (
        <DataTable
          columns={lessonColumns}
          data={lessons}
          rowKey={(l) => l.id}
          onRowClick={(l) => setDetailLessonId(l.id)}
          rowClassName={(l) => selected.has(l.id) ? "bg-yellow-50" : ""}
          defaultSort={{ key: "date", direction: "desc" }}
          emptyMessage={`No ${filter === "all" ? "" : filter === "pending" ? "held " : filter === "notes_due" ? "lessons with notes due" : filter === "past" ? "past " : "upcoming "}lessons found.`}
        />
      )}
        </div>
      </div>

      {/* Delete Confirmation Dialog */}
      <Dialog open={showDeleteDialog} onOpenChange={(open) => { if (!open) setShowDeleteDialog(false); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {selected.size} {selected.size === 1 ? "Lesson" : "Lessons"}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Are you sure you want to permanently delete {selected.size === 1 ? "this lesson" : `these ${selected.size} lessons`}? This action cannot be undone.
          </p>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" size="sm" />}>
              Cancel
            </DialogClose>
            <Button
              size="sm"
              variant="destructive"
              onClick={handleDeleteSelected}
              disabled={deleting}
            >
              {deleting ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <LessonDetailModal
        lessonId={detailLessonId}
        onClose={() => setDetailLessonId(null)}
        userRole={isSuperadmin ? "superadmin" : "tutor"}
        onNoteSaved={loadLessons}
      />
    </div>
  );
}
