"use client";

import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { calculateRefund, type CancellationPolicy } from "@/lib/refund-policy";
import { MessageCircle, Paperclip, Trash2, X, Calendar, List } from "lucide-react";
import Link from "next/link";
import { LoadingPlaceholder } from "@/components/loading-placeholder";
import { LessonDetailModal } from "@/components/lesson-detail-modal";
import { DataTable, type Column } from "@/components/data-table";
import { lessonStatusColors, getLessonDisplayStatus, getLessonStatusLabel } from "@/lib/status-colors";
import { formatCurrency, formatTimeRange } from "@/lib/format";

type View = "today" | "upcoming" | "inquiries" | "notes" | "earnings" | null;
type LessonDisplayMode = "list" | "calendar";

interface Lesson {
  id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  format: string;
  focus_notes: string | null;
  meeting_link: string | null;
  cancel_reason: string | null;
  booked_by: string;
  subjects: { name: string } | null;
  learners: { full_name: string } | null;
  tutors: { profile_id: string; meeting_link: string | null; profiles: { full_name: string } } | null;
  payments: { amount_cents: number; status: string; created_at: string; refunds?: { amount_cents: number; created_at: string }[] }[] | null;
  lesson_notes: { id: string; covered: string | null; homework: string | null; next_steps: string | null; status: string }[] | null;
}

interface ChatMessage {
  id: string;
  sender_id: string;
  content: string;
  attachments: { name: string; url: string; type: string }[];
  created_at: string;
  read_at: string | null;
}

type ModalTab = "details" | "messages";

interface Inquiry {
  id: string;
  name: string;
  email: string;
  subject: string | null;
  learner_grade: string | null;
  message: string;
  status: string;
  created_at: string;
}

interface NoteItem {
  id: string;
  lesson_id: string;
  covered: string | null;
  homework: string | null;
  next_steps: string | null;
  status: string;
  lessons: { starts_at: string; ends_at: string; booked_by: string; subjects: { name: string } | null; learners: { full_name: string } | null; tutors: { profile_id: string; profiles: { full_name: string } } | null } | null;
}

interface Payment {
  id: string;
  amount_cents: number;
  status: string;
  created_at: string;
  lessons: { starts_at: string; ends_at: string; status: string; cancel_reason: string | null; rescheduled_to: string | null; booked_by: string; subjects: { name: string } | null; learners: { full_name: string } | null; tutors: { profile_id: string; profiles: { full_name: string } } | null } | null;
  refunds?: { amount_cents: number; created_at: string }[];
}

interface TutorOption {
  id: string;
  name: string;
}

export default function TutorDashboardPage() {
  const router = useRouter();
  const [tutorId, setTutorId] = useState<string | null>(null);
  const [cancellationPolicy, setCancellationPolicy] = useState<CancellationPolicy | null>(null);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<string>("");
  const [loading, setLoading] = useState(true);

  // Superadmin: all tutors list + selected filter
  const [allTutors, setAllTutors] = useState<TutorOption[]>([]);
  const [selectedTutorFilter, setSelectedTutorFilter] = useState<string>("all");

  // Stats
  const [todayCount, setTodayCount] = useState(0);
  const [weekCount, setWeekCount] = useState(0);
  const [inquiryCount, setInquiryCount] = useState(0);
  const [notesDueCount, setNotesDueCount] = useState(0);
  const [monthEarnings, setMonthEarnings] = useState(0);
  const [tutorAppsCount, setTutorAppsCount] = useState(0);

  // Active view
  const [activeView, setActiveView] = useState<View>("today");
  const [lessonDisplayMode, setLessonDisplayMode] = useState<LessonDisplayMode>("list");

  // List data
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [rescheduledDates, setRescheduledDates] = useState<Map<string, { starts_at: string; ends_at: string }>>(new Map());
  const [listLoading, setListLoading] = useState(false);

  // Lesson status filter
  const [statusFilter, setStatusFilter] = useState<string>("all");

  // Earnings date filter
  const [earningsFilter, setEarningsFilter] = useState<string>("month");
  const [earningsFrom, setEarningsFrom] = useState<string>("");
  const [earningsTo, setEarningsTo] = useState<string>("");

  // Edit modal (for non-lesson types: inquiries, notes, payments)
  const [editItem, setEditItem] = useState<Record<string, unknown> | null>(null);
  const [editType, setEditType] = useState<View>(null);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [modalTab, setModalTab] = useState<ModalTab>("details");

  // Lesson detail modal (uses shared LessonDetailModal component)
  const [dashboardLessonId, setDashboardLessonId] = useState<string | null>(null);

  // Bulk selection & delete
  const [selectedLessons, setSelectedLessons] = useState<Set<string>>(new Set());
  const [selectedEarnings, setSelectedEarnings] = useState<Set<string>>(new Set());
  const [selectedInquiries, setSelectedInquiries] = useState<Set<string>>(new Set());
  const [selectedNotes, setSelectedNotes] = useState<Set<string>>(new Set());
  const [showBulkDelete, setShowBulkDelete] = useState(false);
  const [bulkDeleteType, setBulkDeleteType] = useState<"lessons" | "earnings" | "inquiries" | "notes">("lessons");
  const [bulkDeleting, setBulkDeleting] = useState(false);

  // Chat state
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatText, setChatText] = useState("");
  const [chatSending, setChatSending] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [chatAttachments, setChatAttachments] = useState<File[]>([]);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Lesson notes state for lesson detail modal
  const [noteText, setNoteText] = useState("");
  const [noteHomework, setNoteHomework] = useState("");
  const [noteNextSteps, setNoteNextSteps] = useState("");
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteMessage, setNoteMessage] = useState<string | null>(null);

  // Unread message counts per lesson_id
  const [unreadCounts, setUnreadCounts] = useState<Map<string, number>>(new Map());
  const [chatLessonId, setChatLessonId] = useState<string | null>(null);

  const loadStats = useCallback(async (tutorFilter?: string) => {
    // Auto-complete any past confirmed lessons (fire-and-forget)
    fetch("/api/lessons/complete-past", { method: "POST" }).catch(() => {});

    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const { data: profile } = await supabase
      .from("profiles")
      .select("id, role")
      .eq("user_id", user.id)
      .single();
    if (!profile) return;

    setProfileId(profile.id);
    setUserRole(profile.role);
    const isSuperadmin = profile.role === "superadmin";

    // For superadmin, load all tutors for the filter dropdown (only once)
    if (isSuperadmin && allTutors.length === 0) {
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

    // Get this user's own tutor record (if any)
    const { data: tutor } = await supabase
      .from("tutors")
      .select("id, cancellation_policy")
      .eq("profile_id", profile.id)
      .single();

    if (!isSuperadmin && !tutor) return;

    const ownTutorId = tutor?.id ?? null;
    setTutorId(ownTutorId);
    if (tutor?.cancellation_policy) setCancellationPolicy(tutor.cancellation_policy as unknown as CancellationPolicy);

    const effectiveFilter = tutorFilter ?? selectedTutorFilter;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);

    // Build queries with optional tutor filter
    let todayQ = supabase.from("lessons").select("id", { count: "exact", head: true })
      .gte("starts_at", today.toISOString()).lt("starts_at", tomorrow.toISOString()).neq("status", "held");
    let upcomingQ = supabase.from("lessons").select("id", { count: "exact", head: true })
      .gte("starts_at", today.toISOString()).eq("status", "confirmed");
    let inqQ = supabase.from("inquiries").select("id", { count: "exact", head: true }).eq("status", "new");
    let notesDraftQ = supabase.from("lesson_notes").select("id", { count: "exact", head: true }).eq("status", "draft");
    let noNotesQ = supabase.from("lessons").select("id", { count: "exact", head: true }).eq("status", "completed");
    let paymentsQ = supabase.from("payments").select("amount_cents, lessons!inner(status, cancel_reason)")
      .in("status", ["succeeded", "partially_refunded"]).gte("created_at", monthStart.toISOString());

    if (isSuperadmin) {
      if (effectiveFilter !== "all") {
        todayQ = todayQ.eq("tutor_id", effectiveFilter);
        upcomingQ = upcomingQ.eq("tutor_id", effectiveFilter);
        inqQ = inqQ.eq("tutor_id", effectiveFilter);
        notesDraftQ = notesDraftQ.eq("tutor_id", effectiveFilter);
        noNotesQ = noNotesQ.eq("tutor_id", effectiveFilter);
        paymentsQ = paymentsQ.eq("tutor_id", effectiveFilter);
      }
    } else {
      todayQ = todayQ.eq("tutor_id", ownTutorId!);
      upcomingQ = upcomingQ.eq("tutor_id", ownTutorId!);
      inqQ = inqQ.eq("tutor_id", ownTutorId!);
      notesDraftQ = notesDraftQ.eq("tutor_id", ownTutorId!);
      noNotesQ = noNotesQ.eq("tutor_id", ownTutorId!);
      paymentsQ = paymentsQ.eq("tutor_id", ownTutorId!);
    }

    const [todayRes, upcomingRes, inqRes, notesDraftRes, noNotesRes, paymentsRes] = await Promise.all([
      todayQ, upcomingQ, inqQ, notesDraftQ, noNotesQ, paymentsQ,
    ]);

    setTodayCount(todayRes.count ?? 0);
    setWeekCount(upcomingRes.count ?? 0);
    setInquiryCount(inqRes.count ?? 0);
    setNotesDueCount((notesDraftRes.count ?? 0) + (noNotesRes.count ?? 0));
    setMonthEarnings((paymentsRes.data ?? []).filter((p: { amount_cents: number; lessons: { status: string; cancel_reason: string | null } }) => {
      const ls = p.lessons;
      // Exclude canceled/late_cancel UNLESS it was a reschedule
      if (["canceled", "late_cancel"].includes(ls.status) && ls.cancel_reason !== "Rescheduled") return false;
      return true;
    }).reduce((sum: number, p: { amount_cents: number }) => sum + p.amount_cents, 0));

    // Tutor applications count (superadmin only)
    if (isSuperadmin) {
      try {
        const appsRes = await fetch("/api/admin/tutor-applications");
        if (appsRes.ok) {
          const appsData = await appsRes.json();
          const pending = (appsData.applications ?? []).filter((a: { status: string }) => a.status === "pending");
          setTutorAppsCount(pending.length);
        }
      } catch { /* ignore */ }
    }

    setLoading(false);

    // Load unread message counts per lesson_id only
    const { data: unreadMsgs } = await supabase
      .from("messages")
      .select("lesson_id")
      .neq("sender_id", profile.id)
      .is("read_at", null)
      .not("lesson_id", "is", null);

    if (unreadMsgs && unreadMsgs.length > 0) {
      const counts = new Map<string, number>();
      for (const msg of unreadMsgs) {
        if (msg.lesson_id) {
          counts.set(msg.lesson_id, (counts.get(msg.lesson_id) ?? 0) + 1);
        }
      }
      setUnreadCounts(counts);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTutorFilter]);

  const initialLoadDone = useRef(false);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  // Auto-load "today" on initial mount
  useEffect(() => {
    if ((tutorId || userRole === "superadmin") && !initialLoadDone.current) {
      initialLoadDone.current = true;
      loadList("today");
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tutorId, userRole]);

  // Reload stats + list when tutor filter changes (superadmin)
  useEffect(() => {
    if (userRole !== "superadmin") return;
    loadStats(selectedTutorFilter);
    if (activeView) loadList(activeView);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTutorFilter]);

  // Helper to get the effective tutor ID for queries
  function getEffectiveTutorId(): string | null {
    if (userRole === "superadmin") {
      return selectedTutorFilter === "all" ? null : selectedTutorFilter;
    }
    return tutorId;
  }

  async function loadList(view: View) {
    if (!view) return;
    if (userRole !== "superadmin" && !tutorId) return;
    setListLoading(true);
    setActiveView(view);
    setStatusFilter("all");

    const supabase = createClient();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const effectiveTutor = getEffectiveTutorId();
    const lessonSelect = "id, starts_at, ends_at, status, format, focus_notes, meeting_link, cancel_reason, booked_by, subjects(name), learners(full_name), tutors(profile_id, meeting_link, profiles(full_name)), payments(amount_cents, status, created_at, refunds(amount_cents, created_at)), lesson_notes(id, covered, homework, next_steps, status)";

    if (view === "today") {
      let q = supabase.from("lessons").select(lessonSelect)
        .gte("starts_at", today.toISOString()).lt("starts_at", tomorrow.toISOString()).neq("status", "held").order("starts_at");
      if (effectiveTutor) q = q.eq("tutor_id", effectiveTutor);
      const { data } = await q;
      setLessons((data as unknown as Lesson[]) ?? []);
    } else if (view === "upcoming") {
      let q = supabase.from("lessons").select(lessonSelect)
        .gte("starts_at", today.toISOString()).in("status", ["confirmed", "completed", "canceled", "late_cancel", "no_show"]).order("starts_at");
      if (effectiveTutor) q = q.eq("tutor_id", effectiveTutor);
      const { data } = await q;
      setLessons((data as unknown as Lesson[]) ?? []);
    } else if (view === "inquiries") {
      let q = supabase.from("inquiries").select("*").eq("status", "new").order("created_at", { ascending: false });
      if (effectiveTutor) q = q.eq("tutor_id", effectiveTutor);
      const { data } = await q;
      setInquiries((data as Inquiry[]) ?? []);
    } else if (view === "notes") {
      let q = supabase.from("lesson_notes")
        .select("id, lesson_id, covered, homework, next_steps, status, lessons(starts_at, ends_at, booked_by, subjects(name), learners(full_name), tutors(profile_id, profiles(full_name)))")
        .eq("status", "draft");
      if (effectiveTutor) q = q.eq("tutor_id", effectiveTutor);
      const { data } = await q;
      setNotes((data as unknown as NoteItem[]) ?? []);
    } else if (view === "earnings") {
      await loadEarnings("month");
    }
    setListLoading(false);
  }

  async function loadEarnings(filter?: string) {
    if (userRole !== "superadmin" && !tutorId) return;
    const f = filter ?? earningsFilter;
    if (filter) {
      setEarningsFilter(f);
    }

    const supabase = createClient();
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let fromDate: string;
    let toDate: string | null = null;

    if (f === "month") {
      fromDate = new Date(today.getFullYear(), today.getMonth(), 1).toISOString();
    } else if (f === "year") {
      fromDate = new Date(today.getFullYear(), 0, 1).toISOString();
    } else {
      fromDate = earningsFrom ? new Date(earningsFrom).toISOString() : new Date(today.getFullYear(), today.getMonth(), 1).toISOString();
      toDate = earningsTo ? new Date(earningsTo + "T23:59:59").toISOString() : null;
    }

    const effectiveTutor = getEffectiveTutorId();
    let query = supabase
      .from("payments")
      .select("id, amount_cents, status, created_at, lessons(starts_at, ends_at, status, cancel_reason, rescheduled_to, booked_by, subjects(name), learners(full_name), tutors(profile_id, profiles(full_name))), refunds(amount_cents, created_at)")
      .in("status", ["succeeded", "partially_refunded", "refunded"])
      .gte("created_at", fromDate)
      .order("created_at", { ascending: false });

    if (effectiveTutor) query = query.eq("tutor_id", effectiveTutor);

    if (toDate) {
      query = query.lte("created_at", toDate);
    }

    const { data } = await query;
    const pmts = (data as unknown as Payment[]) ?? [];
    setPayments(pmts);

    // Fetch rescheduled lesson dates
    const rescheduledIds = pmts
      .filter((p) => p.lessons?.rescheduled_to)
      .map((p) => p.lessons!.rescheduled_to!);
    if (rescheduledIds.length > 0) {
      const { data: rescheduledLessons } = await supabase
        .from("lessons")
        .select("id, starts_at, ends_at")
        .in("id", rescheduledIds);
      const dateMap = new Map<string, { starts_at: string; ends_at: string }>();
      for (const rl of rescheduledLessons ?? []) {
        dateMap.set(rl.id, { starts_at: rl.starts_at, ends_at: rl.ends_at });
      }
      setRescheduledDates(dateMap);
    } else {
      setRescheduledDates(new Map());
    }
  }

  function filteredLessons() {
    if (statusFilter === "all") return lessons;
    if (statusFilter === "canceled") return lessons.filter((l) => l.status === "canceled" || l.status === "late_cancel");
    return lessons.filter((l) => l.status === statusFilter);
  }

  function toggleLessonSelect(id: string) {
    setSelectedLessons((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllLessons() {
    const visible = filteredLessons();
    if (selectedLessons.size === visible.length) {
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

  // Earnings selection
  function toggleEarningSelect(id: string) {
    setSelectedEarnings((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function toggleAllEarnings() {
    if (selectedEarnings.size === payments.length && payments.length > 0) {
      setSelectedEarnings(new Set());
    } else {
      setSelectedEarnings(new Set(payments.map((e) => e.id)));
    }
  }
  async function handleBulkDeleteEarnings() {
    if (selectedEarnings.size === 0) return;
    setBulkDeleting(true);
    const supabase = createClient();
    await supabase.from("payments").delete().in("id", Array.from(selectedEarnings));
    setPayments((prev) => prev.filter((e) => !selectedEarnings.has(e.id)));
    setSelectedEarnings(new Set());
    setBulkDeleting(false);
    setShowBulkDelete(false);
  }

  // Inquiry selection
  function toggleInquirySelect(id: string) {
    setSelectedInquiries((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function toggleAllInquiries() {
    if (selectedInquiries.size === inquiries.length && inquiries.length > 0) {
      setSelectedInquiries(new Set());
    } else {
      setSelectedInquiries(new Set(inquiries.map((i) => i.id)));
    }
  }
  async function handleBulkDeleteInquiries() {
    if (selectedInquiries.size === 0) return;
    setBulkDeleting(true);
    const supabase = createClient();
    await supabase.from("inquiries").delete().in("id", Array.from(selectedInquiries));
    setInquiries((prev) => prev.filter((i) => !selectedInquiries.has(i.id)));
    setSelectedInquiries(new Set());
    setBulkDeleting(false);
    setShowBulkDelete(false);
  }

  // Notes selection
  function toggleNoteSelect(id: string) {
    setSelectedNotes((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function toggleAllNotes() {
    if (selectedNotes.size === notes.length && notes.length > 0) {
      setSelectedNotes(new Set());
    } else {
      setSelectedNotes(new Set(notes.map((n) => n.id)));
    }
  }
  async function handleBulkDeleteNotes() {
    if (selectedNotes.size === 0) return;
    setBulkDeleting(true);
    const supabase = createClient();
    await supabase.from("lesson_notes").delete().in("id", Array.from(selectedNotes));
    setNotes((prev) => prev.filter((n) => !selectedNotes.has(n.id)));
    setSelectedNotes(new Set());
    setBulkDeleting(false);
    setShowBulkDelete(false);
  }

  function handleBulkDelete() {
    if (bulkDeleteType === "lessons") return handleBulkDeleteLessons();
    if (bulkDeleteType === "earnings") return handleBulkDeleteEarnings();
    if (bulkDeleteType === "inquiries") return handleBulkDeleteInquiries();
    if (bulkDeleteType === "notes") return handleBulkDeleteNotes();
  }

  function selectedCount() {
    if (bulkDeleteType === "lessons") return selectedLessons.size;
    if (bulkDeleteType === "earnings") return selectedEarnings.size;
    if (bulkDeleteType === "inquiries") return selectedInquiries.size;
    if (bulkDeleteType === "notes") return selectedNotes.size;
    return 0;
  }

  function openEdit(item: Record<string, unknown>, type: View) {
    // For lessons, use the shared LessonDetailModal
    if (type === "today" || type === "upcoming") {
      setDashboardLessonId(item.id as string);
      return;
    }
    setEditItem({ ...item });
    setEditType(type);
    setSaveMessage(null);
    setModalTab("details");
    setChatMessages([]);
    setConversationId(null);
    setChatLessonId(null);
    setChatText("");
    setChatAttachments([]);
  }

  async function handleNoteSave(publish: boolean) {
    if (!editItem) return;
    setNoteSaving(true);
    setNoteMessage(null);

    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setNoteSaving(false); return; }

    const { data: prof } = await supabase
      .from("profiles").select("id").eq("user_id", user.id).single();
    if (!prof) { setNoteSaving(false); return; }

    const { data: tutor } = await supabase
      .from("tutors").select("id").eq("profile_id", prof.id).single();
    if (!tutor) { setNoteSaving(false); return; }

    const noteData = {
      covered: noteText || null,
      homework: noteHomework || null,
      next_steps: noteNextSteps || null,
      status: publish ? "published" : "draft",
      published_at: publish ? new Date().toISOString() : null,
    };

    const existingNoteId = (editItem.lesson_notes as Lesson["lesson_notes"])?.[0]?.id;

    if (existingNoteId) {
      const { error } = await supabase
        .from("lesson_notes").update(noteData).eq("id", existingNoteId);
      if (error) { setNoteMessage(`Error: ${error.message}`); }
      else { setNoteMessage(publish ? "Notes published!" : "Draft saved."); }
    } else {
      const { error } = await supabase.from("lesson_notes").insert({
        lesson_id: editItem.id as string,
        tutor_id: tutor.id,
        ...noteData,
      });
      if (error) { setNoteMessage(`Error: ${error.message}`); }
      else { setNoteMessage(publish ? "Notes published!" : "Draft saved."); }
    }

    if (publish) {
      await supabase
        .from("lessons")
        .update({ status: "completed" })
        .eq("id", editItem.id as string)
        .in("status", ["confirmed"]);
    }

    setNoteSaving(false);
    loadStats();
  }

  async function handleSave() {
    if (!editItem || !editType) return;
    setSaving(true);
    setSaveMessage(null);
    const supabase = createClient();

    if (editType === "today" || editType === "upcoming") {
      const { error } = await supabase
        .from("lessons")
        .update({
          status: editItem.status as string,
          format: editItem.format as string,
          focus_notes: editItem.focus_notes as string || null,
          meeting_link: editItem.meeting_link as string || null,
          cancel_reason: editItem.cancel_reason as string || null,
        })
        .eq("id", editItem.id as string);

      if (error) { setSaveMessage(`Error: ${error.message}`); setSaving(false); return; }

      // Process refund if status changed to canceled/late_cancel/no_show
      const newStatus = editItem.status as string;
      if (["canceled", "late_cancel", "no_show"].includes(newStatus)) {
        fetch(`/api/lessons/${editItem.id}/process-refund`, { method: "POST" }).catch(() => {});
      }

      // Notify client of lesson changes (fire-and-forget)
      if (profileId) {
        fetch("/api/notify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "lesson_changed",
            payload: {
              lesson_id: editItem.id,
              changed_by_profile_id: profileId,
              change_description: `Status updated to ${editItem.status}`,
            },
          }),
        }).catch(() => {});
      }
    } else if (editType === "inquiries") {
      const { error } = await supabase
        .from("inquiries")
        .update({
          status: editItem.status as string,
        })
        .eq("id", editItem.id as string);

      if (error) { setSaveMessage(`Error: ${error.message}`); setSaving(false); return; }
    } else if (editType === "notes") {
      const { error } = await supabase
        .from("lesson_notes")
        .update({
          covered: editItem.covered as string || null,
          homework: editItem.homework as string || null,
          next_steps: editItem.next_steps as string || null,
          status: editItem.status as string,
          published_at: (editItem.status as string) === "published" ? new Date().toISOString() : null,
        })
        .eq("id", editItem.id as string);

      if (error) { setSaveMessage(`Error: ${error.message}`); setSaving(false); return; }
    } else if (editType === "earnings") {
      const { error } = await supabase
        .from("payments")
        .update({
          status: editItem.status as string,
        })
        .eq("id", editItem.id as string);

      if (error) { setSaveMessage(`Error: ${error.message}`); setSaving(false); return; }
    }

    setSaveMessage("Saved successfully.");
    setSaving(false);
    await loadList(activeView);
    await loadStats();
  }

  function updateEditField(field: string, value: string | null) {
    setEditItem((prev) => prev ? { ...prev, [field]: value } : null);
  }

  async function loadChat(accountHolderId: string, lessonId: string) {
    if (!tutorId || !profileId) return;
    setChatLoading(true);
    setChatLessonId(lessonId);
    const supabase = createClient();

    // Get or create conversation
    const { data: existing } = await supabase
      .from("conversations")
      .select("id")
      .eq("tutor_id", tutorId)
      .eq("account_holder_id", accountHolderId)
      .single();

    let convId = existing?.id;
    if (!convId) {
      const { data: created } = await supabase
        .from("conversations")
        .insert({ tutor_id: tutorId, account_holder_id: accountHolderId })
        .select("id")
        .single();
      convId = created?.id;
    }

    if (!convId) { setChatLoading(false); return; }
    setConversationId(convId);

    // Fetch messages for this lesson + general (null lesson_id) messages
    const { data: msgs } = await supabase
      .from("messages")
      .select("id, sender_id, content, attachments, created_at, read_at, lesson_id")
      .eq("conversation_id", convId)
      .or(`lesson_id.eq.${lessonId},lesson_id.is.null`)
      .order("created_at", { ascending: true });

    setChatMessages((msgs ?? []).map((m) => ({
      ...m,
      attachments: (m.attachments as ChatMessage["attachments"]) ?? [],
    })));

    // Mark unread as read (lesson-specific + general)
    await supabase
      .from("messages")
      .update({ read_at: new Date().toISOString() })
      .eq("conversation_id", convId)
      .or(`lesson_id.eq.${lessonId},lesson_id.is.null`)
      .neq("sender_id", profileId)
      .is("read_at", null);

    // Update local unread counts
    setUnreadCounts((prev) => {
      const next = new Map(prev);
      next.delete(lessonId);
      return next;
    });

    setChatLoading(false);
  }

  // Subscribe to realtime messages when conversation is open
  useEffect(() => {
    if (!conversationId || !profileId || !chatLessonId) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`dash-messages:${conversationId}:${chatLessonId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` },
        (payload) => {
          const newMsg = payload.new as ChatMessage & { lesson_id?: string | null };
          // Show messages for this lesson OR general (null lesson_id)
          if (newMsg.lesson_id !== null && newMsg.lesson_id !== chatLessonId) return;
          setChatMessages((prev) => {
            if (prev.some((m) => m.id === newMsg.id)) return prev;
            return [...prev, { ...newMsg, attachments: (newMsg.attachments as unknown as ChatMessage["attachments"]) ?? [] }];
          });
          // Auto-mark as read
          if (newMsg.sender_id !== profileId) {
            supabase.from("messages").update({ read_at: new Date().toISOString() }).eq("id", newMsg.id);
          }
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [conversationId, profileId, chatLessonId]);

  // Scroll to bottom on new messages
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages]);

  async function handleChatSend() {
    if ((!chatText.trim() && chatAttachments.length === 0) || !conversationId || !profileId) return;
    setChatSending(true);

    const supabase = createClient();
    let attachmentData: { name: string; url: string; type: string }[] = [];

    // Upload attachments
    if (chatAttachments.length > 0) {
      for (const file of chatAttachments) {
        const filePath = `${conversationId}/${Date.now()}-${file.name}`;
        const { error } = await supabase.storage
          .from("message-attachments")
          .upload(filePath, file);

        if (!error) {
          const { data: urlData } = supabase.storage
            .from("message-attachments")
            .getPublicUrl(filePath);

          attachmentData.push({
            name: file.name,
            url: urlData.publicUrl,
            type: file.type,
          });
        }
      }
    }

    const { error } = await supabase.from("messages").insert({
      conversation_id: conversationId,
      sender_id: profileId,
      content: chatText.trim() || (attachmentData.length > 0 ? `Sent ${attachmentData.length} attachment(s)` : ""),
      attachments: attachmentData.length > 0 ? attachmentData : [],
      lesson_id: chatLessonId,
    });

    if (!error) {
      const sentContent = chatText.trim() || (attachmentData.length > 0 ? `Sent ${attachmentData.length} attachment(s)` : "");
      setChatText("");
      setChatAttachments([]);
      await supabase
        .from("conversations")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", conversationId);
      fetch("/api/messages/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation_id: conversationId, content: sentContent }),
      }).catch(() => {});
    }
    setChatSending(false);
  }

  function handleChatKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleChatSend();
    }
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    setChatAttachments((prev) => [...prev, ...files]);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function removeAttachment(index: number) {
    setChatAttachments((prev) => prev.filter((_, i) => i !== index));
  }

  // Column definitions for DataTable (must be before early returns to satisfy Rules of Hooks)
  const lessonColumns = useMemo<Column<Lesson>[]>(() => [
    {
      key: "checkbox",
      label: "",
      header: (
        <input
          type="checkbox"
          checked={selectedLessons.size === filteredLessons().length && filteredLessons().length > 0}
          onChange={toggleAllLessons}
          className="size-4 rounded border-gray-300"
        />
      ),
      render: (row) => (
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
      sortValue: (row) => row.id,
      cellClassName: "text-muted-foreground font-mono text-xs",
      render: (row) => row.id.slice(0, 8),
    },
    {
      key: "lesson_date",
      label: "Lesson Date",
      sortable: true,
      sortValue: (row) => row.starts_at,
      cellClassName: "text-muted-foreground",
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
      key: "learner",
      label: "Learner",
      sortable: true,
      sortValue: (row) => row.learners?.full_name ?? "",
      render: (row) => (
        <span onClick={(e) => e.stopPropagation()}>
          {userRole === "superadmin" && row.booked_by ? (
            <Link href={`/admin/users/${row.booked_by}`} className="text-primary underline-offset-2 hover:underline">
              {row.learners?.full_name ?? "\u2014"}
            </Link>
          ) : userRole === "tutor" && row.booked_by ? (
            <Link href={`/clients/${row.booked_by}`} className="text-primary underline-offset-2 hover:underline">
              {row.learners?.full_name ?? "\u2014"}
            </Link>
          ) : (row.learners?.full_name ?? "\u2014")}
        </span>
      ),
    },
    ...(userRole === "superadmin" ? [{
      key: "tutor",
      label: "Tutor",
      sortable: true,
      sortValue: (row: Lesson) => row.tutors?.profiles?.full_name ?? "",
      render: (row: Lesson) => (
        <span onClick={(e: React.MouseEvent) => e.stopPropagation()}>
          {row.tutors?.profile_id ? (
            <Link href={`/admin/users/${row.tutors.profile_id}`} className="text-primary underline-offset-2 hover:underline">
              {row.tutors.profiles?.full_name ?? "\u2014"}
            </Link>
          ) : "\u2014"}
        </span>
      ),
    } as Column<Lesson>] : []),
    {
      key: "subject",
      label: "Subject",
      sortable: true,
      sortValue: (row) => row.subjects?.name ?? "",
      render: (row) => row.subjects?.name ?? "\u2014",
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      sortValue: (row) => row.status,
      render: (row) => <StatusBadge status={row.status} startsAt={row.starts_at} endsAt={row.ends_at} />,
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
      sortValue: (row) => {
        const payment = row.payments?.[0];
        return payment?.refunds?.reduce((s, r) => s + r.amount_cents, 0) || 0;
      },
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
    {
      key: "msg",
      label: "Msg",
      render: (row) => {
        const unread = unreadCounts.get(row.id) ?? 0;
        return (
          <div className="relative inline-flex">
            <MessageCircle className={`size-5 ${unread > 0 ? "text-primary" : "text-muted-foreground/50"}`} />
            {unread > 0 && (
              <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
                {unread}
              </span>
            )}
          </div>
        );
      },
    },
  ], [userRole, selectedLessons, unreadCounts, lessons, statusFilter]);

  const inquiryColumns = useMemo<Column<Inquiry>[]>(() => [
    {
      key: "checkbox",
      label: "",
      header: (
        <input
          type="checkbox"
          checked={selectedInquiries.size === inquiries.length && inquiries.length > 0}
          onChange={toggleAllInquiries}
          className="size-4 rounded border-gray-300"
        />
      ),
      render: (row) => (
        <span onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={selectedInquiries.has(row.id)}
            onChange={() => toggleInquirySelect(row.id)}
            className="size-4 rounded border-gray-300"
          />
        </span>
      ),
    },
    {
      key: "name",
      label: "Name",
      sortable: true,
      sortValue: (row) => row.name,
      render: (row) => row.name,
    },
    {
      key: "email",
      label: "Email",
      sortable: true,
      sortValue: (row) => row.email,
      render: (row) => row.email,
    },
    {
      key: "subject",
      label: "Subject",
      sortable: true,
      sortValue: (row) => row.subject ?? "",
      render: (row) => row.subject ?? "\u2014",
    },
    {
      key: "date",
      label: "Date",
      sortable: true,
      sortValue: (row) => row.created_at,
      render: (row) => new Date(row.created_at).toLocaleDateString(),
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      sortValue: (row) => row.status,
      render: (row) => <StatusBadge status={row.status} />,
    },
  ], [selectedInquiries, inquiries]);

  const noteColumns = useMemo<Column<NoteItem>[]>(() => [
    {
      key: "checkbox",
      label: "",
      header: (
        <input
          type="checkbox"
          checked={selectedNotes.size === notes.length && notes.length > 0}
          onChange={toggleAllNotes}
          className="size-4 rounded border-gray-300"
        />
      ),
      render: (row) => (
        <span onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={selectedNotes.has(row.id)}
            onChange={() => toggleNoteSelect(row.id)}
            className="size-4 rounded border-gray-300"
          />
        </span>
      ),
    },
    {
      key: "date",
      label: "Date",
      sortable: true,
      sortValue: (row) => row.lessons?.starts_at ?? "",
      render: (row) => row.lessons ? new Date(row.lessons.starts_at).toLocaleDateString() : "\u2014",
    },
    {
      key: "learner",
      label: "Learner",
      sortable: true,
      sortValue: (row) => row.lessons?.learners?.full_name ?? "",
      render: (row) => (
        <span onClick={(e) => e.stopPropagation()}>
          {userRole === "superadmin" && row.lessons?.booked_by ? (
            <Link href={`/admin/users/${row.lessons.booked_by}`} className="text-primary underline-offset-2 hover:underline">
              {row.lessons?.learners?.full_name ?? "\u2014"}
            </Link>
          ) : userRole === "tutor" && row.lessons?.booked_by ? (
            <Link href={`/clients/${row.lessons.booked_by}`} className="text-primary underline-offset-2 hover:underline">
              {row.lessons?.learners?.full_name ?? "\u2014"}
            </Link>
          ) : (row.lessons?.learners?.full_name ?? "\u2014")}
        </span>
      ),
    },
    ...(userRole === "superadmin" ? [{
      key: "tutor",
      label: "Tutor",
      sortable: true,
      sortValue: (row: NoteItem) => row.lessons?.tutors?.profiles?.full_name ?? "",
      render: (row: NoteItem) => (
        <span onClick={(e: React.MouseEvent) => e.stopPropagation()}>
          {row.lessons?.tutors?.profile_id ? (
            <Link href={`/admin/users/${row.lessons.tutors.profile_id}`} className="text-primary underline-offset-2 hover:underline">
              {row.lessons.tutors.profiles?.full_name ?? "\u2014"}
            </Link>
          ) : "\u2014"}
        </span>
      ),
    } as Column<NoteItem>] : []),
    {
      key: "subject",
      label: "Subject",
      sortable: true,
      sortValue: (row) => row.lessons?.subjects?.name ?? "",
      render: (row) => row.lessons?.subjects?.name ?? "\u2014",
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      sortValue: (row) => row.status,
      render: (row) => <StatusBadge status={row.status} />,
    },
  ], [userRole, selectedNotes, notes]);

  const earningsColumns = useMemo<Column<Payment>[]>(() => [
    {
      key: "checkbox",
      label: "",
      header: (
        <input
          type="checkbox"
          checked={selectedEarnings.size === payments.length && payments.length > 0}
          onChange={toggleAllEarnings}
          className="size-4 rounded border-gray-300"
        />
      ),
      render: (row) => (
        <span onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={selectedEarnings.has(row.id)}
            onChange={() => toggleEarningSelect(row.id)}
            className="size-4 rounded border-gray-300"
          />
        </span>
      ),
    },
    {
      key: "lesson_date",
      label: "Lesson Date",
      sortable: true,
      sortValue: (row) => row.lessons?.starts_at ?? row.created_at,
      cellClassName: "text-muted-foreground",
      render: (row) => {
        const isRescheduled = row.lessons?.cancel_reason === "Rescheduled";
        const rescheduledLesson = row.lessons?.rescheduled_to ? rescheduledDates.get(row.lessons.rescheduled_to) : null;
        const dateStr = row.lessons
          ? new Date(row.lessons.starts_at).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })
          : new Date(row.created_at).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
        return (
          <div>
            <div>{dateStr}</div>
            {row.lessons && (
              <div className="text-xs">{formatTimeRange(row.lessons.starts_at, row.lessons.ends_at)}</div>
            )}
            {isRescheduled && rescheduledLesson && (
              <div className="text-xs">
                → {new Date(rescheduledLesson.starts_at).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: "learner",
      label: "Learner",
      sortable: true,
      sortValue: (row) => row.lessons?.learners?.full_name ?? "",
      render: (row) => (
        <span onClick={(e) => e.stopPropagation()}>
          {userRole === "superadmin" && row.lessons?.booked_by ? (
            <Link href={`/admin/users/${row.lessons.booked_by}`} className="text-primary underline-offset-2 hover:underline">
              {row.lessons?.learners?.full_name ?? "\u2014"}
            </Link>
          ) : userRole === "tutor" && row.lessons?.booked_by ? (
            <Link href={`/clients/${row.lessons.booked_by}`} className="text-primary underline-offset-2 hover:underline">
              {row.lessons?.learners?.full_name ?? "\u2014"}
            </Link>
          ) : (row.lessons?.learners?.full_name ?? "\u2014")}
        </span>
      ),
    },
    ...(userRole === "superadmin" ? [{
      key: "tutor",
      label: "Tutor",
      sortable: true,
      sortValue: (row: Payment) => row.lessons?.tutors?.profiles?.full_name ?? "",
      render: (row: Payment) => (
        <span onClick={(e: React.MouseEvent) => e.stopPropagation()}>
          {row.lessons?.tutors?.profile_id ? (
            <Link href={`/admin/users/${row.lessons.tutors.profile_id}`} className="text-primary underline-offset-2 hover:underline">
              {row.lessons.tutors.profiles?.full_name ?? "\u2014"}
            </Link>
          ) : "\u2014"}
        </span>
      ),
    } as Column<Payment>] : []),
    {
      key: "subject",
      label: "Subject",
      sortable: true,
      sortValue: (row) => row.lessons?.subjects?.name ?? "",
      render: (row) => row.lessons?.subjects?.name ?? "\u2014",
    },
    {
      key: "charge",
      label: "Charge",
      sortable: true,
      align: "right" as const,
      sortValue: (row) => row.amount_cents,
      render: (row) => (
        <div>
          <div className="font-bold">{formatCurrency(row.amount_cents)}</div>
          <div className="text-xs text-muted-foreground">{shortDate(row.created_at)}</div>
        </div>
      ),
    },
    {
      key: "refund",
      label: "Refund",
      sortable: true,
      align: "right" as const,
      sortValue: (row) => row.refunds?.reduce((s, r) => s + r.amount_cents, 0) || 0,
      render: (row) => {
        const refundedCents = row.refunds?.reduce((s, r) => s + r.amount_cents, 0) || 0;
        if (refundedCents <= 0) return <span className="text-muted-foreground">—</span>;
        const refundDate = row.refunds?.[0]?.created_at;
        return (
          <div>
            <div className="font-bold text-green-600">+{formatCurrency(refundedCents)}</div>
            {refundDate && <div className="text-xs text-muted-foreground">{shortDate(refundDate)}</div>}
          </div>
        );
      },
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      sortValue: (row) => row.lessons?.cancel_reason === "Rescheduled" ? "rescheduled" : (row.lessons?.status ?? row.status),
      render: (row) => <StatusBadge status={row.lessons?.cancel_reason === "Rescheduled" ? "rescheduled" : (row.lessons?.status ?? row.status)} startsAt={row.lessons?.starts_at} endsAt={row.lessons?.ends_at} />,
    },
  ], [userRole, rescheduledDates, selectedEarnings, payments]);

  if (loading) {
    return <LoadingPlaceholder />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Dashboard</h1>
        {userRole === "superadmin" && allTutors.length > 0 && (
          <Select value={selectedTutorFilter} onValueChange={(v) => setSelectedTutorFilter(v ?? "all")}>
            <SelectTrigger className="w-48">
              <SelectValue placeholder="All Tutors">
                {selectedTutorFilter === "all"
                  ? "All Tutors"
                  : allTutors.find((t) => t.id === selectedTutorFilter)?.name ?? "All Tutors"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Tutors</SelectItem>
              {allTutors.map((t) => (
                <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {/* Stats grid */}
      <div className={`grid gap-4 sm:grid-cols-2 ${userRole === "superadmin" ? "lg:grid-cols-6" : "lg:grid-cols-5"}`}>
        <DashCard
          title="Today"
          value={todayCount}
          label="lessons"
          active={activeView === "today"}
          onClick={() => loadList("today")}
        />
        <DashCard
          title="Upcoming"
          value={weekCount}
          label="lessons"
          active={activeView === "upcoming"}
          onClick={() => loadList("upcoming")}
        />
        <DashCard
          title="Inquiries"
          value={inquiryCount}
          label="new"
          active={activeView === "inquiries"}
          onClick={() => loadList("inquiries")}
        />
        <DashCard
          title="Notes due"
          value={notesDueCount}
          label="unpublished"
          active={activeView === "notes"}
          onClick={() => router.push("/tutor-lessons?tab=notes_due")}
        />
        <DashCard
          title="This month"
          value={`$${(monthEarnings / 100).toFixed(0)}`}
          label="earned"
          active={activeView === "earnings"}
          onClick={() => loadList("earnings")}
        />
        {userRole === "superadmin" && (
          <Link href="/admin/tutor-applications">
            <DashCard
              title="Tutor apps"
              value={tutorAppsCount}
              label="pending"
              active={false}
              onClick={() => {}}
            />
          </Link>
        )}
      </div>

      {/* List table */}
      {activeView && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <h2 className="text-lg font-semibold">
                {activeView === "today" ? "Today's Lessons" : activeView === "upcoming" ? "Upcoming Lessons" : activeView === "inquiries" ? "New Inquiries" : activeView === "notes" ? "Notes Due" : "Earnings"}
              </h2>
              {(activeView === "today" || activeView === "upcoming") && selectedLessons.size > 0 && (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => { setBulkDeleteType("lessons"); setShowBulkDelete(true); }}
                >
                  <Trash2 className="mr-1 size-4" />
                  Delete {selectedLessons.size}
                </Button>
              )}
            </div>
            {(activeView === "today" || activeView === "upcoming") ? (
              <div className="flex items-center rounded-md border">
                <button
                  type="button"
                  onClick={() => setLessonDisplayMode("calendar")}
                  className={`p-1.5 rounded-l-md transition-colors ${lessonDisplayMode === "calendar" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                  title="Calendar view"
                >
                  <Calendar className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setLessonDisplayMode("list")}
                  className={`p-1.5 rounded-r-md transition-colors ${lessonDisplayMode === "list" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                  title="List view"
                >
                  <List className="size-4" />
                </button>
              </div>
            ) : null}
          </div>
            {listLoading ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Loading...</p>
            ) : (activeView === "today" || activeView === "upcoming") ? (
              <>
              {/* Mobile: top dropdown for status filter — only in list mode */}
              {lessonDisplayMode === "list" && (() => {
                const statusTabs = [
                  { key: "all", label: "All", count: lessons.length },
                  { key: "confirmed", label: "Confirmed", count: lessons.filter((l) => l.status === "confirmed").length },
                  { key: "completed", label: "Completed", count: lessons.filter((l) => l.status === "completed").length },
                  { key: "canceled", label: "Canceled", count: lessons.filter((l) => l.status === "canceled" || l.status === "late_cancel").length },
                ];
                return (
                  <div className="lg:hidden mb-3">
                    <Select value={statusFilter} onValueChange={setStatusFilter}>
                      <SelectTrigger className="w-full">
                        <SelectValue>{statusTabs.find((t) => t.key === statusFilter)?.label} ({statusTabs.find((t) => t.key === statusFilter)?.count})</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {statusTabs.map((t) => (
                          <SelectItem key={t.key} value={t.key}>
                            {t.label} ({t.count})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                );
              })()}
              <div className="flex gap-8">
                {/* Desktop: left sidebar status filter — only in list mode */}
                {lessonDisplayMode === "list" && (
                  <nav className="hidden lg:block sticky top-20 w-44 shrink-0 self-start space-y-1">
                    {[
                      { key: "all", label: "All", count: lessons.length },
                      { key: "confirmed", label: "Confirmed", count: lessons.filter((l) => l.status === "confirmed").length },
                      { key: "completed", label: "Completed", count: lessons.filter((l) => l.status === "completed").length },
                      { key: "canceled", label: "Canceled", count: lessons.filter((l) => l.status === "canceled" || l.status === "late_cancel").length },
                    ].map((t) => (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() => setStatusFilter(t.key)}
                        className={`flex w-full items-center justify-between rounded-md px-3 py-1.5 text-sm transition-colors ${
                          statusFilter === t.key
                            ? "text-foreground font-medium"
                            : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                        }`}
                      >
                        <span>{t.label}</span>
                        <span className={`ml-2 rounded-full px-1.5 py-0.5 text-xs ${
                          statusFilter === t.key
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground"
                        }`}>
                          {t.count}
                        </span>
                      </button>
                    ))}
                  </nav>
                )}

                <div className="flex-1 min-w-0">
                {lessonDisplayMode === "calendar" ? (
                  <LessonCalendar lessons={lessons} onSelect={(lesson) => openEdit(lesson as unknown as Record<string, unknown>, activeView)} />
                ) : (
                  <DataTable<Lesson>
                    columns={lessonColumns}
                    data={filteredLessons()}
                    rowKey={(row) => row.id}
                    onRowClick={(row) => openEdit(row as unknown as Record<string, unknown>, activeView)}
                    rowClassName={(row) => selectedLessons.has(row.id) ? "bg-yellow-50" : ""}
                    emptyMessage="No lessons found."
                    defaultSort={{ key: "date", direction: "desc" }}
                  />
                )}
                </div>
              </div>
              </>
            ) : activeView === "inquiries" ? (
              <>
                {selectedInquiries.size > 0 && (
                  <div className="mb-2">
                    <Button variant="destructive" size="sm" onClick={() => { setBulkDeleteType("inquiries"); setShowBulkDelete(true); }}>
                      <Trash2 className="mr-1 size-4" />Delete {selectedInquiries.size}
                    </Button>
                  </div>
                )}
                <DataTable<Inquiry>
                  columns={inquiryColumns}
                  data={inquiries}
                  rowKey={(row) => row.id}
                  onRowClick={(row) => openEdit(row as unknown as Record<string, unknown>, "inquiries")}
                  rowClassName={(row) => selectedInquiries.has(row.id) ? "bg-yellow-50" : ""}
                  emptyMessage="No new inquiries."
                />
              </>
            ) : activeView === "notes" ? (
              <>
                {selectedNotes.size > 0 && (
                  <div className="mb-2">
                    <Button variant="destructive" size="sm" onClick={() => { setBulkDeleteType("notes"); setShowBulkDelete(true); }}>
                      <Trash2 className="mr-1 size-4" />Delete {selectedNotes.size}
                    </Button>
                  </div>
                )}
                <DataTable<NoteItem>
                  columns={noteColumns}
                  data={notes}
                  rowKey={(row) => row.id}
                  onRowClick={(row) => openEdit(row as unknown as Record<string, unknown>, "notes")}
                  rowClassName={(row) => selectedNotes.has(row.id) ? "bg-yellow-50" : ""}
                  emptyMessage="No notes due."
                />
              </>
            ) : activeView === "earnings" ? (
              <>
              {/* Mobile: top dropdown for earnings filter */}
              <div className="lg:hidden mb-3">
                <Select value={earningsFilter} onValueChange={(v) => { if (v !== "custom") { loadEarnings(v); } else { setEarningsFilter("custom"); } }}>
                  <SelectTrigger className="w-full">
                    <SelectValue>{earningsFilter === "month" ? "This month" : earningsFilter === "year" ? "This year" : "Custom range"}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="month">This month</SelectItem>
                    <SelectItem value="year">This year</SelectItem>
                    <SelectItem value="custom">Custom range</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex gap-8">
                {/* Desktop: left sidebar earnings filter */}
                <nav className="hidden lg:block sticky top-20 w-44 shrink-0 self-start space-y-1">
                  {[
                    { key: "month", label: "This month", count: earningsFilter === "month" ? payments.length : undefined },
                    { key: "year", label: "This year", count: earningsFilter === "year" ? payments.length : undefined },
                    { key: "custom", label: "Custom range", count: earningsFilter === "custom" ? payments.length : undefined },
                  ].map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => {
                        if (t.key !== "custom") {
                          loadEarnings(t.key);
                        } else {
                          setEarningsFilter("custom");
                        }
                      }}
                      className={`flex w-full items-center justify-between rounded-md px-3 py-1.5 text-sm transition-colors ${
                        earningsFilter === t.key
                          ? "text-foreground font-medium"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                      }`}
                    >
                      <span>{t.label}</span>
                      {t.count !== undefined && (
                        <span className={`ml-2 rounded-full px-1.5 py-0.5 text-xs ${
                          earningsFilter === t.key
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground"
                        }`}>
                          {t.count}
                        </span>
                      )}
                    </button>
                  ))}
                </nav>

                <div className="flex-1 min-w-0 space-y-3">
                  {earningsFilter === "custom" && (
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="space-y-1">
                        <Label className="text-xs">From</Label>
                        <Input
                          type="date"
                          value={earningsFrom}
                          onChange={(e) => setEarningsFrom(e.target.value)}
                          className="h-8 text-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">To</Label>
                        <Input
                          type="date"
                          value={earningsTo}
                          onChange={(e) => setEarningsTo(e.target.value)}
                          className="h-8 text-xs"
                        />
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8"
                        onClick={() => loadEarnings("custom")}
                        disabled={!earningsFrom}
                      >
                        Apply
                      </Button>
                    </div>
                  )}

                  {/* Earnings total */}
                  <div className="rounded-md bg-muted/50 px-3 py-2 text-sm">
                    {(() => {
                      const activePayments = payments.filter((p) => {
                        const ls = p.lessons;
                        if (["canceled", "late_cancel"].includes(ls?.status ?? "") && ls?.cancel_reason !== "Rescheduled") return false;
                        if (p.status === "refunded") return false;
                        return true;
                      });
                      return (<>Total: <span className="font-bold">${(activePayments.reduce((sum, p) => sum + p.amount_cents, 0) / 100).toFixed(2)}</span>
                    <span className="text-muted-foreground"> ({payments.length} payment{payments.length !== 1 ? "s" : ""})</span></>);
                    })()}
                  </div>

                  {selectedEarnings.size > 0 && (
                    <div className="mb-2">
                      <Button variant="destructive" size="sm" onClick={() => { setBulkDeleteType("earnings"); setShowBulkDelete(true); }}>
                        <Trash2 className="mr-1 size-4" />Delete {selectedEarnings.size}
                      </Button>
                    </div>
                  )}
                  <DataTable<Payment>
                    columns={earningsColumns}
                    data={payments}
                    rowKey={(row) => row.id}
                    onRowClick={(row) => openEdit(row as unknown as Record<string, unknown>, "earnings")}
                    rowClassName={(row) => selectedEarnings.has(row.id) ? "bg-yellow-50" : ""}
                    emptyMessage="No earnings found for this period."
                  />
                </div>
              </div>
              </>
            ) : null}
        </div>
      )}

      {/* Lesson Detail Modal (shared component) */}
      <LessonDetailModal
        lessonId={dashboardLessonId}
        onClose={() => setDashboardLessonId(null)}
        userRole={userRole as "tutor" | "superadmin"}
        onNoteSaved={loadStats}
      />

      {/* Edit Modal (non-lesson types) */}
      <Dialog open={!!editItem} onOpenChange={(open) => { if (!open) { setEditItem(null); setEditType(null); setConversationId(null); } }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editType === "inquiries"
                  ? "Edit Inquiry"
                  : editType === "notes"
                    ? "Edit Notes"
                    : "Edit Payment"}
            </DialogTitle>
          </DialogHeader>

          {editItem && (
            <div className="flex-1 overflow-hidden flex flex-col">
              {saveMessage && (
                <div className={`rounded-md p-2 text-xs mb-2 ${saveMessage.startsWith("Error") ? "bg-destructive/10 text-destructive" : "bg-green-500/10 text-green-700"}`}>
                  {saveMessage}
                </div>
              )}

              <div className="space-y-4 py-2 overflow-y-auto">
              {/* Non-lesson edit forms */}

              {/* Inquiry edit form */}
              {editType === "inquiries" && (
                <>
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <span className="text-muted-foreground">Name</span>
                      <p className="font-medium">{editItem.name as string}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Email</span>
                      <p className="font-medium">{editItem.email as string}</p>
                    </div>
                    {editItem.subject ? (
                      <div>
                        <span className="text-muted-foreground">Subject</span>
                        <p className="font-medium">{String(editItem.subject)}</p>
                      </div>
                    ) : null}
                    {editItem.learner_grade ? (
                      <div>
                        <span className="text-muted-foreground">Grade</span>
                        <p className="font-medium">{String(editItem.learner_grade)}</p>
                      </div>
                    ) : null}
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs">Message</Label>
                    <div className="rounded-md bg-muted/50 p-3 text-sm">{editItem.message as string}</div>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs" required>Status</Label>
                    <Select value={(editItem.status as string) ?? ""} onValueChange={(v) => updateEditField("status", v)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="new">New</SelectItem>
                        <SelectItem value="replied">Replied</SelectItem>
                        <SelectItem value="converted">Converted</SelectItem>
                        <SelectItem value="closed">Closed</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </>
              )}

              {/* Notes edit form */}
              {editType === "notes" && (
                <>
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <span className="text-muted-foreground">Learner</span>
                      <p className="font-medium">{(editItem.lessons as NoteItem["lessons"])?.learners?.full_name ?? "—"}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Subject</span>
                      <p className="font-medium">{(editItem.lessons as NoteItem["lessons"])?.subjects?.name ?? "—"}</p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs">Covered</Label>
                    <Textarea
                      value={(editItem.covered as string) ?? ""}
                      onChange={(e) => updateEditField("covered", e.target.value)}
                      rows={2}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs">Homework</Label>
                    <Textarea
                      value={(editItem.homework as string) ?? ""}
                      onChange={(e) => updateEditField("homework", e.target.value)}
                      rows={2}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs">Next Steps</Label>
                    <Textarea
                      value={(editItem.next_steps as string) ?? ""}
                      onChange={(e) => updateEditField("next_steps", e.target.value)}
                      rows={2}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs" required>Status</Label>
                    <Select value={(editItem.status as string) ?? ""} onValueChange={(v) => updateEditField("status", v)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="draft">Draft</SelectItem>
                        <SelectItem value="published">Published</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </>
              )}

              {/* Payment edit form */}
              {editType === "earnings" && (
                <>
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <span className="text-muted-foreground">Learner</span>
                      <p className="font-medium">{(editItem.lessons as Payment["lessons"])?.learners?.full_name ?? "—"}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Subject</span>
                      <p className="font-medium">{(editItem.lessons as Payment["lessons"])?.subjects?.name ?? "—"}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Amount</span>
                      <p className="font-medium">${((editItem.amount_cents as number) / 100).toFixed(2)}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Date</span>
                      <p className="font-medium">{new Date(editItem.created_at as string).toLocaleDateString()}</p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs" required>Status</Label>
                    <Select value={(editItem.status as string) ?? ""} onValueChange={(v) => updateEditField("status", v)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="pending">Pending</SelectItem>
                        <SelectItem value="succeeded">Lesson completed</SelectItem>
                        <SelectItem value="failed">Failed</SelectItem>
                        <SelectItem value="refunded">Canceled</SelectItem>
                        <SelectItem value="partially_refunded">Partial refunded</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </>
              )}
              </div>
            </div>
          )}

        </DialogContent>
      </Dialog>

      {/* Bulk Delete Dialog */}
      <Dialog open={showBulkDelete} onOpenChange={(open) => { if (!open) setShowBulkDelete(false); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {selectedCount()} item{selectedCount() !== 1 ? "s" : ""}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Are you sure you want to permanently delete {selectedCount() === 1 ? "this item" : `these ${selectedCount()} items`}? This action cannot be undone.
          </p>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" size="sm" />}>
              Cancel
            </DialogClose>
            <Button
              size="sm"
              variant="destructive"
              onClick={handleBulkDelete}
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

function LessonCalendar({ lessons, onSelect }: { lessons: Lesson[]; onSelect: (lesson: Lesson) => void }) {
  const [currentMonth, setCurrentMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayOfWeek = new Date(year, month, 1).getDay();

  // Group lessons by date string (YYYY-MM-DD local)
  const lessonsByDate = new Map<string, Lesson[]>();
  for (const l of lessons) {
    const d = new Date(l.starts_at);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (!lessonsByDate.has(key)) lessonsByDate.set(key, []);
    lessonsByDate.get(key)!.push(l);
  }

  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  const cells: (number | null)[] = [];
  for (let i = 0; i < firstDayOfWeek; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const statusColor: Record<string, string> = {
    confirmed: "bg-green-500",
    held: "bg-yellow-500",
    completed: "bg-blue-500",
    canceled: "bg-red-400",
    late_cancel: "bg-orange-400",
    no_show: "bg-gray-400",
  };

  const legendItems = [
    { label: "Confirmed", color: "bg-green-500" },
    { label: "Pending", color: "bg-yellow-500" },
    { label: "Completed", color: "bg-blue-500" },
    { label: "Canceled", color: "bg-red-400" },
    { label: "Late cancel", color: "bg-orange-400" },
    { label: "No show", color: "bg-gray-400" },
  ];

  return (
    <div>
      {/* Legend */}
      <div className="flex flex-wrap gap-3 mb-3">
        {legendItems.map((item) => (
          <div key={item.label} className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className={`inline-block size-2.5 rounded-sm ${item.color}`} />
            {item.label}
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between mb-3">
        <button
          type="button"
          onClick={() => setCurrentMonth(new Date(year, month - 1, 1))}
          className="rounded-md border px-2 py-1 text-xs hover:bg-muted"
        >
          &larr;
        </button>
        <span className="text-sm font-medium">
          {currentMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
        </span>
        <button
          type="button"
          onClick={() => setCurrentMonth(new Date(year, month + 1, 1))}
          className="rounded-md border px-2 py-1 text-xs hover:bg-muted"
        >
          &rarr;
        </button>
      </div>
      <div className="grid grid-cols-7 gap-px text-center text-xs">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <div key={d} className="py-1 font-medium text-muted-foreground">{d}</div>
        ))}
        {cells.map((day, i) => {
          if (day === null) return <div key={`e-${i}`} />;
          const dateKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const dayLessons = lessonsByDate.get(dateKey) ?? [];
          const isToday = dateKey === todayKey;

          return (
            <div
              key={dateKey}
              className={`min-h-[72px] rounded-md border p-1 ${isToday ? "border-primary bg-primary/5" : "border-transparent hover:bg-muted/50"}`}
            >
              <div className={`text-xs mb-0.5 ${isToday ? "font-bold text-primary" : "text-muted-foreground"}`}>{day}</div>
              <div className="space-y-0.5">
                {dayLessons.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => onSelect(l)}
                    className={`w-full truncate rounded px-1 py-0.5 text-[10px] text-white text-left ${statusColor[l.status] ?? "bg-gray-400"}`}
                    title={`${l.subjects?.name ?? "Lesson"} — ${l.learners?.full_name ?? ""} ${new Date(l.starts_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`}
                  >
                    {new Date(l.starts_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })} {l.subjects?.name ?? ""}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DashCard({
  title,
  value,
  label,
  active,
  onClick,
}: {
  title: string;
  value: number | string;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="text-left">
      <Card className={`transition-colors hover:bg-yellow-50 ${active ? "ring-2 ring-primary" : ""}`}>
        <CardContent className="pt-6">
          <p className="text-sm text-muted-foreground">{title}</p>
          <p className="text-3xl font-bold">{value}</p>
          <p className="text-xs text-muted-foreground">{label}</p>
        </CardContent>
      </Card>
    </button>
  );
}

function shortDate(d: string) {
  return new Date(d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

function StatusBadge({ status, startsAt, endsAt }: { status: string; startsAt?: string; endsAt?: string }) {
  const displayStatus = startsAt && endsAt ? getLessonDisplayStatus(status, startsAt, endsAt) : status;
  const lessonColor = lessonStatusColors[displayStatus];

  if (lessonColor) {
    return <Badge className={`text-xs ${lessonColor}`}>{getLessonStatusLabel(displayStatus)}</Badge>;
  }

  // Non-lesson statuses (notes, payments, etc.)
  const variant = displayStatus === "succeeded"
    ? "default"
    : displayStatus === "published" || displayStatus === "converted"
      ? "secondary"
      : displayStatus === "failed" || displayStatus === "refunded"
        ? "destructive"
        : displayStatus === "rescheduled"
          ? "outline"
          : "outline";

  return <Badge variant={variant} className="text-xs capitalize">{displayStatus.replace(/_/g, " ")}</Badge>;
}
