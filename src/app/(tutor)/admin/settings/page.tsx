"use client";

import { useEffect, useMemo, useState, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CardContent, CardFooter } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Trash2, Pencil, Check, X, Plus, GripVertical } from "lucide-react";
import Link from "next/link";
import { CollapsibleCard } from "@/components/collapsible-card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SectionNav } from "@/components/section-nav";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

interface SubjectRow {
  id: string;
  name: string;
  category: string | null;
  sort_order: number;
  category_sort_order: number;
  tutors: { name: string }[];
}

/* ------------------------------------------------------------------ */
/*  Sortable category wrapper                                          */
/* ------------------------------------------------------------------ */
function SortableCategoryCard({
  category,
  children,
}: {
  category: string;
  children: (props: { listeners: Record<string, unknown>; attributes: Record<string, unknown> }) => React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: `cat::${category}` });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : undefined,
  };

  return (
    <div ref={setNodeRef} style={style} className="rounded-lg border bg-white">
      {children({ listeners: listeners as unknown as Record<string, unknown>, attributes: attributes as unknown as Record<string, unknown> })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Sortable subject row                                               */
/* ------------------------------------------------------------------ */
function SortableSubjectRow({
  subject,
  editingSubjectId,
  editingSubjectName,
  setEditingSubjectId,
  setEditingSubjectName,
  handleRenameSubject,
  deletingId,
  handleDeleteSubject,
}: {
  subject: SubjectRow;
  editingSubjectId: string | null;
  editingSubjectName: string;
  setEditingSubjectId: (id: string | null) => void;
  setEditingSubjectName: (name: string) => void;
  handleRenameSubject: (id: string) => void;
  deletingId: string | null;
  handleDeleteSubject: (id: string, name: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: subject.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex items-center justify-between px-4 py-2.5 bg-white"
    >
      {editingSubjectId === subject.id ? (
        <form
          className="flex items-center gap-2 flex-1"
          onSubmit={(e) => { e.preventDefault(); handleRenameSubject(subject.id); }}
        >
          <Input
            value={editingSubjectName}
            onChange={(e) => setEditingSubjectName(e.target.value)}
            className="h-8 max-w-64 text-sm"
            autoFocus
          />
          <Button type="submit" variant="ghost" size="sm" className="text-green-600 shrink-0">
            <Check className="size-4" />
          </Button>
          <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => setEditingSubjectId(null)}>
            <X className="size-4" />
          </Button>
        </form>
      ) : (
        <>
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <button
              type="button"
              className="cursor-grab text-muted-foreground hover:text-foreground shrink-0 touch-none"
              {...attributes}
              {...listeners}
            >
              <GripVertical className="size-4" />
            </button>
            <span className="text-sm font-medium">{subject.name}</span>
            {subject.tutors.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {subject.tutors.map((t, i) => (
                  <Badge key={i} variant="secondary" className="text-xs">
                    {t.name}
                  </Badge>
                ))}
              </div>
            )}
            {subject.tutors.length === 0 && (
              <span className="text-xs text-muted-foreground">No tutors</span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => { setEditingSubjectId(subject.id); setEditingSubjectName(subject.name); }}
            >
              <Pencil className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-destructive"
              disabled={deletingId === subject.id}
              onClick={() => handleDeleteSubject(subject.id, subject.name)}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Main page                                                          */
/* ------------------------------------------------------------------ */
export default function AdminSettingsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [authorized, setAuthorized] = useState(false);
  const [loading, setLoading] = useState(true);

  // Policies state
  const [policySettings, setPolicySettings] = useState<{
    buffer_minutes: number;
    min_notice_hours: number;
    booking_window_days: number;
    max_lessons_per_day: number | null;
    cancellation_policy: { full_refund_hours: number; full_refund_pct?: number; partial_refund_hours?: number; partial_refund_pct: number; no_show_charge_pct: number; reschedule_full_hours?: number; reschedule_full_pct?: number; reschedule_partial_hours?: number; reschedule_partial_pct?: number };
  } | null>(null);
  const [policySaving, setPolicySaving] = useState(false);
  const [policyMessage, setPolicyMessage] = useState<string | null>(null);

  // Booking mode state
  const [bookingMode, setBookingMode] = useState<"single" | "multi">("multi");
  const [singleTutorId, setSingleTutorId] = useState<string>("");
  const [activeTutors, setActiveTutors] = useState<{ id: string; name: string }[]>([]);
  const [bookingModeSaving, setBookingModeSaving] = useState(false);
  const [bookingModeMessage, setBookingModeMessage] = useState<string | null>(null);

  // Commission rate state
  const [commissionRate, setCommissionRate] = useState(20);
  const [commissionSaving, setCommissionSaving] = useState(false);
  const [commissionMessage, setCommissionMessage] = useState<string | null>(null);

  // Stripe mode state
  const [stripeMode, setStripeMode] = useState<"test" | "live">("test");
  const [stripeModeSaving, setStripeModeSaving] = useState(false);
  const [stripeModeMessage, setStripeModeMessage] = useState<string | null>(null);

  // Payment methods state (Zelle / Venmo / PayPal)
  const [pmForm, setPmForm] = useState({ zelle: "", venmo: "", paypal: "" });
  const [pmSaving, setPmSaving] = useState(false);
  const [pmMessage, setPmMessage] = useState<string | null>(null);

  // Meeting platforms state
  const [meetingPlatforms, setMeetingPlatforms] = useState<string[]>([]);
  const [googleMeetEmail, setGoogleMeetEmail] = useState<string | null>(null);
  const [zoomLink, setZoomLink] = useState("");
  const [zoomConfigured, setZoomConfigured] = useState(false);
  const [meetingSaving, setMeetingSaving] = useState(false);
  const [meetingMessage, setMeetingMessage] = useState<string | null>(null);

  // Subjects state
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [subjectsLoading, setSubjectsLoading] = useState(true);
  const [newSubjectName, setNewSubjectName] = useState("");
  const [newSubjectCategory, setNewSubjectCategory] = useState("");
  const [subjectSaving, setSubjectSaving] = useState(false);
  const [subjectMessage, setSubjectMessage] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Inline editing state
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [editingSubjectName, setEditingSubjectName] = useState("");
  const [editingCategory, setEditingCategory] = useState<string | null>(null);
  const [editingCategoryName, setEditingCategoryName] = useState("");

  // Inline add subject to category
  const [addingToCategory, setAddingToCategory] = useState<string | null>(null);
  const [addingSubjectName, setAddingSubjectName] = useState("");

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useEffect(() => {
    async function check() {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.push("/login"); return; }
      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("user_id", user.id)
        .single();
      if (profile?.role !== "superadmin") { router.push("/dashboard"); return; }
      setAuthorized(true);
    }
    check();
  }, [router]);

  // Handle OAuth callback params
  useEffect(() => {
    if (searchParams.get("meet") === "connected") {
      setMeetingMessage("Google Meet connected successfully.");
      router.replace("/admin/settings", { scroll: false });
    } else if (searchParams.get("error") === "oauth_failed") {
      setMeetingMessage("Error: Failed to connect Google account. Please try again.");
      router.replace("/admin/settings", { scroll: false });
    }
  }, [searchParams, router]);

  useEffect(() => {
    if (!authorized) return;
    async function load() {
      const [settingsRes, policiesRes] = await Promise.all([
        fetch("/api/admin/settings"),
        fetch("/api/admin/policies"),
      ]);
      const data = await settingsRes.json();
      if (settingsRes.ok && data.settings) {
        setMeetingPlatforms((data.settings.meeting_platforms as string[]) ?? []);
        setZoomLink((data.settings.zoom_meeting_link as string) ?? "");
        setZoomConfigured(!!data.zoom_api_configured);
        const gmCreds = data.settings.google_meet_credentials as { email?: string } | null;
        setGoogleMeetEmail(gmCreds?.email ?? null);
        const pm = data.settings.payment_methods as Record<string, string> | null;
        if (pm) setPmForm({ zelle: pm.zelle || "", venmo: pm.venmo || "", paypal: pm.paypal || "" });
        if (data.settings.tutor_commission_rate != null) setCommissionRate(data.settings.tutor_commission_rate as number);
        if (data.settings.booking_mode) setBookingMode(data.settings.booking_mode as "single" | "multi");
        if (data.settings.single_tutor_id) setSingleTutorId(data.settings.single_tutor_id as string);
        if (data.settings.stripe_mode) setStripeMode(data.settings.stripe_mode as "test" | "live");
      }
      const policyData = await policiesRes.json();
      if (policiesRes.ok && policyData.policies) {
        setPolicySettings(policyData.policies);
      }

      // Load active tutors for single-tutor dropdown
      const supabase = createClient();
      const { data: tutorsData } = await supabase
        .from("tutors")
        .select("id, profile_id, profiles!inner(full_name, role)")
        .eq("profiles.role", "tutor");
      if (tutorsData) {
        const list = tutorsData.map((t) => ({
          id: t.id,
          name: (t.profiles as unknown as { full_name: string }).full_name,
        })).sort((a, b) => a.name.localeCompare(b.name));
        setActiveTutors(list);
      }

      setLoading(false);
    }
    load();
  }, [authorized]);

  const loadSubjects = useCallback(async () => {
    const supabase = createClient();

    const { data: subjectsData } = await supabase
      .from("subjects")
      .select("id, name, category, sort_order, category_sort_order")
      .order("category_sort_order")
      .order("sort_order");

    const { data: tutorSubjectsData } = await supabase
      .from("tutor_subjects")
      .select("subject_id, tutors(profile_id, profiles(full_name))")
      .eq("active", true);

    const tutorsBySubject: Record<string, { name: string }[]> = {};
    for (const ts of tutorSubjectsData ?? []) {
      const tutorData = ts.tutors as unknown as { profile_id: string; profiles: { full_name: string } } | null;
      const name = tutorData?.profiles?.full_name ?? "Unknown";
      if (!tutorsBySubject[ts.subject_id]) tutorsBySubject[ts.subject_id] = [];
      tutorsBySubject[ts.subject_id].push({ name });
    }

    setSubjects(
      (subjectsData ?? []).map((s) => ({
        id: s.id,
        name: s.name,
        category: s.category,
        sort_order: s.sort_order ?? 0,
        category_sort_order: s.category_sort_order ?? 0,
        tutors: tutorsBySubject[s.id] ?? [],
      }))
    );
    setSubjectsLoading(false);
  }, []);

  useEffect(() => {
    if (!authorized) return;
    loadSubjects();
  }, [authorized, loadSubjects]);

  // Save booking rules only (buffer, notice, window, max lessons)
  const [bookingRulesSaving, setBookingRulesSaving] = useState(false);
  const [bookingRulesMessage, setBookingRulesMessage] = useState<string | null>(null);

  async function handleBookingRulesSave() {
    if (!policySettings) return;
    setBookingRulesSaving(true);
    setBookingRulesMessage(null);

    const res = await fetch("/api/admin/policies", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        buffer_minutes: policySettings.buffer_minutes,
        min_notice_hours: policySettings.min_notice_hours,
        booking_window_days: policySettings.booking_window_days,
        max_lessons_per_day: policySettings.max_lessons_per_day,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      setBookingRulesMessage(`Error: ${data.error || "Failed to save."}`);
    } else {
      setBookingRulesMessage("Booking rules saved and applied to all tutors.");
    }
    setBookingRulesSaving(false);
  }

  // Save cancellation policy only
  async function handlePolicySave() {
    if (!policySettings) return;
    setPolicySaving(true);
    setPolicyMessage(null);

    const res = await fetch("/api/admin/policies", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cancellation_policy: policySettings.cancellation_policy,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      setPolicyMessage(`Error: ${data.error || "Failed to save policies."}`);
    } else {
      // Also backfill refund records for existing canceled lessons
      const backfillRes = await fetch("/api/admin/backfill-refunds", { method: "POST" });
      const backfillData = await backfillRes.json();
      const backfillInfo = backfillData.created > 0 ? ` Updated ${backfillData.created} refund record(s).` : "";
      setPolicyMessage(`Cancellation policy saved.${backfillInfo}`);
    }
    setPolicySaving(false);
  }

  async function handleAddSubject(e: React.FormEvent) {
    e.preventDefault();
    if (!newSubjectName.trim() || !newSubjectCategory.trim()) return;
    setSubjectSaving(true);
    setSubjectMessage(null);

    const cat = newSubjectCategory.trim();
    // Determine sort orders for new subject
    const catSubjects = subjects.filter((s) => s.category === cat);
    const newSortOrder = catSubjects.length > 0 ? Math.max(...catSubjects.map((s) => s.sort_order)) + 1 : 0;
    const existingCatOrder = catSubjects.length > 0 ? catSubjects[0].category_sort_order : Math.max(0, ...subjects.map((s) => s.category_sort_order)) + 1;

    const supabase = createClient();
    const { error } = await supabase.from("subjects").insert({
      name: newSubjectName.trim(),
      category: cat,
      sort_order: newSortOrder,
      category_sort_order: existingCatOrder,
    });

    if (error) {
      setSubjectMessage(
        error.code === "23505"
          ? "Error: A subject with that name already exists."
          : `Error: ${error.message}`
      );
    } else {
      setNewSubjectName("");
      setNewSubjectCategory("");
      setSubjectMessage("Subject added.");
      await loadSubjects();
    }
    setSubjectSaving(false);
  }

  async function handleDeleteSubject(id: string, name: string) {
    const tutorCount = subjects.find((s) => s.id === id)?.tutors.length ?? 0;
    const msg = tutorCount > 0
      ? `"${name}" is used by ${tutorCount} tutor(s). Deleting it will remove it from their profiles too. Continue?`
      : `Delete "${name}"? This cannot be undone.`;
    if (!confirm(msg)) return;

    setDeletingId(id);
    const supabase = createClient();
    const { error } = await supabase.from("subjects").delete().eq("id", id);

    if (error) {
      setSubjectMessage(`Error: ${error.message}`);
    } else {
      setSubjectMessage(`"${name}" deleted.`);
      await loadSubjects();
    }
    setDeletingId(null);
  }

  async function handleRenameSubject(id: string) {
    const trimmed = editingSubjectName.trim();
    if (!trimmed) return;
    const supabase = createClient();
    const { error } = await supabase.from("subjects").update({ name: trimmed }).eq("id", id);
    if (error) {
      setSubjectMessage(`Error: ${error.message}`);
    } else {
      setSubjectMessage("Subject renamed.");
      await loadSubjects();
    }
    setEditingSubjectId(null);
  }

  async function handleRenameCategory(oldCategory: string) {
    const trimmed = editingCategoryName.trim() || null;
    const supabase = createClient();
    const { error } = await supabase
      .from("subjects")
      .update({ category: trimmed })
      .eq("category", oldCategory);
    if (error) {
      setSubjectMessage(`Error: ${error.message}`);
    } else {
      setSubjectMessage("Category renamed.");
      await loadSubjects();
    }
    setEditingCategory(null);
  }

  async function handleDeleteCategory(category: string) {
    const catSubjects = subjects.filter((s) => (s.category || "Uncategorized") === category);
    const totalTutors = catSubjects.reduce((sum, s) => sum + s.tutors.length, 0);
    const msg = totalTutors > 0
      ? `Delete category "${category}" and all ${catSubjects.length} subject(s)? ${totalTutors} tutor assignment(s) will also be removed. This cannot be undone.`
      : `Delete category "${category}" and all ${catSubjects.length} subject(s)? This cannot be undone.`;
    if (!confirm(msg)) return;

    const supabase = createClient();
    const ids = catSubjects.map((s) => s.id);
    const { error } = await supabase.from("subjects").delete().in("id", ids);
    if (error) {
      setSubjectMessage(`Error: ${error.message}`);
    } else {
      setSubjectMessage(`Category "${category}" and ${catSubjects.length} subject(s) deleted.`);
      await loadSubjects();
    }
  }

  async function handleAddSubjectToCategory(category: string) {
    const trimmed = addingSubjectName.trim();
    if (!trimmed) return;
    const catSubjects = subjects.filter((s) => (s.category || "Uncategorized") === category);
    const newSortOrder = catSubjects.length > 0 ? Math.max(...catSubjects.map((s) => s.sort_order)) + 1 : 0;
    const catSortOrder = catSubjects.length > 0 ? catSubjects[0].category_sort_order : 0;

    const supabase = createClient();
    const { error } = await supabase.from("subjects").insert({
      name: trimmed,
      category,
      sort_order: newSortOrder,
      category_sort_order: catSortOrder,
    });
    if (error) {
      setSubjectMessage(
        error.code === "23505"
          ? "Error: A subject with that name already exists."
          : `Error: ${error.message}`
      );
    } else {
      setSubjectMessage("Subject added.");
      await loadSubjects();
    }
    setAddingToCategory(null);
    setAddingSubjectName("");
  }

  /* ---------------------------------------------------------------- */
  /*  Drag end handlers                                                */
  /* ---------------------------------------------------------------- */
  async function handleCategoryDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const activeKey = (active.id as string).replace("cat::", "");
    const overKey = (over.id as string).replace("cat::", "");

    // Get ordered category list
    const orderedCategories = getOrderedCategories();
    const oldIndex = orderedCategories.indexOf(activeKey);
    const newIndex = orderedCategories.indexOf(overKey);
    if (oldIndex === -1 || newIndex === -1) return;

    const reordered = arrayMove(orderedCategories, oldIndex, newIndex);

    // Optimistic update
    setSubjects((prev) => {
      const updated = [...prev];
      for (const s of updated) {
        const cat = s.category || "Uncategorized";
        const idx = reordered.indexOf(cat);
        if (idx !== -1) s.category_sort_order = idx;
      }
      return updated;
    });

    // Persist: update category_sort_order for each category
    const supabase = createClient();
    const promises = reordered.map((cat, idx) => {
      if (cat === "Uncategorized") {
        return supabase.from("subjects").update({ category_sort_order: idx }).is("category", null);
      }
      return supabase.from("subjects").update({ category_sort_order: idx }).eq("category", cat);
    });
    await Promise.all(promises);
  }

  async function handleSubjectDragEnd(event: DragEndEvent, category: string) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const catSubjects = getSubjectsForCategory(category);
    const oldIndex = catSubjects.findIndex((s) => s.id === active.id);
    const newIndex = catSubjects.findIndex((s) => s.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;

    const reordered = arrayMove(catSubjects, oldIndex, newIndex);

    // Optimistic update
    setSubjects((prev) => {
      const updated = [...prev];
      for (let i = 0; i < reordered.length; i++) {
        const target = updated.find((s) => s.id === reordered[i].id);
        if (target) target.sort_order = i;
      }
      return updated;
    });

    // Persist
    const supabase = createClient();
    const promises = reordered.map((s, idx) =>
      supabase.from("subjects").update({ sort_order: idx }).eq("id", s.id)
    );
    await Promise.all(promises);
  }

  /* ---------------------------------------------------------------- */
  /*  Helpers                                                          */
  /* ---------------------------------------------------------------- */
  function getOrderedCategories(): string[] {
    const catMap: Record<string, number> = {};
    for (const s of subjects) {
      const cat = s.category || "Uncategorized";
      if (!(cat in catMap) || s.category_sort_order < catMap[cat]) {
        catMap[cat] = s.category_sort_order;
      }
    }
    return Object.entries(catMap)
      .sort(([, a], [, b]) => a - b)
      .map(([cat]) => cat);
  }

  function getSubjectsForCategory(category: string): SubjectRow[] {
    return subjects
      .filter((s) => (s.category || "Uncategorized") === category)
      .sort((a, b) => a.sort_order - b.sort_order);
  }

  const sections = useMemo(() => {
    const s: { id: string; label: string }[] = [];
    if (policySettings) {
      s.push(
        { id: "booking-rules", label: "Booking rules" },
        { id: "cancellation-policy", label: "Cancellation" },
      );
    }
    s.push(
      { id: "stripe", label: "Stripe" },
      { id: "refunds", label: "Refunds" },
      { id: "payment-methods", label: "Payment methods" },
      { id: "meeting-platforms", label: "Meeting platforms" },
      { id: "subject-catalog", label: "Subject catalog" },
    );
    return s;
  }, [policySettings]);

  if (!authorized || loading) {
    return <p className="py-12 text-center text-muted-foreground">Loading...</p>;
  }

  const orderedCategories = getOrderedCategories();

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Admin settings</h1>

      <div className="flex gap-8">
        <SectionNav sections={sections} />
        <div className="flex-1 min-w-0 space-y-6">

      {/* Booking Rules */}
      {policySettings && (
        <>
          {policyMessage && (
            <div
              className={`rounded-md p-3 text-sm ${
                policyMessage.startsWith("Error")
                  ? "bg-destructive/10 text-destructive"
                  : "bg-green-500/10 text-green-700"
              }`}
            >
              {policyMessage}
            </div>
          )}

          <CollapsibleCard id="booking-rules" title="Booking rules" description="Default booking rules applied to all tutors. Tutors can customize their own, and reset to these defaults." defaultOpen>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label required>Buffer between lessons (minutes)</Label>
                  <Input
                    type="number"
                    min="0"
                    max="60"
                    required
                    value={policySettings.buffer_minutes}
                    onChange={(e) =>
                      setPolicySettings({ ...policySettings, buffer_minutes: parseInt(e.target.value) || 0 })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label required>Minimum notice (hours)</Label>
                  <Input
                    type="number"
                    min="0"
                    required
                    value={policySettings.min_notice_hours}
                    onChange={(e) =>
                      setPolicySettings({ ...policySettings, min_notice_hours: parseInt(e.target.value) || 0 })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label required>Booking window (days ahead)</Label>
                  <Input
                    type="number"
                    min="1"
                    required
                    value={policySettings.booking_window_days}
                    onChange={(e) =>
                      setPolicySettings({ ...policySettings, booking_window_days: parseInt(e.target.value) || 60 })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>Max lessons per day (blank = no limit)</Label>
                  <Input
                    type="number"
                    min="1"
                    value={policySettings.max_lessons_per_day ?? ""}
                    onChange={(e) =>
                      setPolicySettings({
                        ...policySettings,
                        max_lessons_per_day: e.target.value ? parseInt(e.target.value) : null,
                      })
                    }
                  />
                </div>
              </div>
              <div className="space-y-2 max-w-xs">
                <Label>Booking mode</Label>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setBookingMode(bookingMode === "single" ? "multi" : "single")}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
                      bookingMode === "single" ? "bg-primary" : "bg-muted"
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        bookingMode === "single" ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                  <span className="text-sm font-medium">{bookingMode === "single" ? "Single tutor" : "Multiple tutors"}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Single tutor mode skips tutor selection during booking — students go directly to picking a time slot.
                </p>
                {bookingMode === "single" && activeTutors.length > 0 && (
                  <div className="space-y-1 pt-1">
                    <Label className="text-xs">Select tutor</Label>
                    <Select value={singleTutorId} onValueChange={setSingleTutorId}>
                      <SelectTrigger className="max-w-[240px]">
                        <SelectValue placeholder="Choose a tutor" />
                      </SelectTrigger>
                      <SelectContent>
                        {activeTutors.map((t) => (
                          <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {bookingModeMessage && (
                  <p className={`text-xs ${bookingModeMessage.startsWith("Error") ? "text-destructive" : "text-green-600"}`}>{bookingModeMessage}</p>
                )}
              </div>
              <div className="space-y-2 max-w-xs">
                <Label required>Tutor commission rate (%)</Label>
                <Input
                  type="number"
                  min="0"
                  max="100"
                  required
                  className="max-w-[120px]"
                  value={commissionRate}
                  onChange={(e) => setCommissionRate(parseInt(e.target.value) || 0)}
                />
                <p className="text-xs text-muted-foreground">
                  Percentage of each lesson payment retained by the platform. Tutors receive the remainder.
                </p>
              </div>
            </CardContent>
            {bookingRulesMessage && (
              <div className={`mx-6 mb-2 rounded-md px-3 py-2 text-sm ${
                bookingRulesMessage.startsWith("Error") ? "bg-destructive/10 text-destructive" : "bg-green-500/10 text-green-700"
              }`}>
                {bookingRulesMessage}
              </div>
            )}
            <CardFooter className="justify-end">
              <Button size="sm" onClick={async () => {
                await handleBookingRulesSave();
                await Promise.all([
                  fetch("/api/admin/settings", {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ key: "tutor_commission_rate", value: commissionRate }),
                  }),
                  fetch("/api/admin/settings", {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ key: "booking_mode", value: bookingMode }),
                  }),
                  fetch("/api/admin/settings", {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ key: "single_tutor_id", value: singleTutorId || null }),
                  }),
                ]);
                setBookingRulesMessage("Booking rules, commission rate, and booking mode saved.");
              }} disabled={bookingRulesSaving}>
                {bookingRulesSaving ? "Saving..." : "Save"}
              </Button>
            </CardFooter>
          </CollapsibleCard>

          <CollapsibleCard
            id="cancellation-policy"
            title="Cancellation policy"
            description="Displayed to clients at checkout. Applied automatically."
            defaultOpen
          >
            <CardContent className="space-y-6">
              {/* Full refund */}
              <div className="space-y-2">
                <p className="text-sm font-medium">Full refund</p>
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-muted-foreground">Cancel</span>
                  <Input
                    type="number"
                    min="0"
                    required
                    className="w-20"
                    value={policySettings.cancellation_policy.full_refund_hours}
                    onChange={(e) =>
                      setPolicySettings({
                        ...policySettings,
                        cancellation_policy: {
                          ...policySettings.cancellation_policy,
                          full_refund_hours: parseInt(e.target.value) || 0,
                        },
                      })
                    }
                  />
                  <span className="text-muted-foreground">hours or more before the lesson =</span>
                  <Input
                    type="number"
                    min="0"
                    max="100"
                    required
                    className="w-20"
                    value={policySettings.cancellation_policy.full_refund_pct ?? 100}
                    onChange={(e) =>
                      setPolicySettings({
                        ...policySettings,
                        cancellation_policy: {
                          ...policySettings.cancellation_policy,
                          full_refund_pct: parseInt(e.target.value) || 0,
                        },
                      })
                    }
                  />
                  <span className="text-muted-foreground">% refund</span>
                </div>
              </div>

              {/* Partial refund */}
              <div className="space-y-2">
                <p className="text-sm font-medium">Partial refund</p>
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-muted-foreground">Cancel under</span>
                  <Input
                    type="number"
                    min="0"
                    required
                    className="w-20"
                    value={policySettings.cancellation_policy.partial_refund_hours ?? policySettings.cancellation_policy.full_refund_hours}
                    onChange={(e) =>
                      setPolicySettings({
                        ...policySettings,
                        cancellation_policy: {
                          ...policySettings.cancellation_policy,
                          partial_refund_hours: parseInt(e.target.value) || 0,
                        },
                      })
                    }
                  />
                  <span className="text-muted-foreground">hours before =</span>
                  <Input
                    type="number"
                    min="0"
                    max="100"
                    required
                    className="w-20"
                    value={policySettings.cancellation_policy.partial_refund_pct}
                    onChange={(e) =>
                      setPolicySettings({
                        ...policySettings,
                        cancellation_policy: {
                          ...policySettings.cancellation_policy,
                          partial_refund_pct: parseInt(e.target.value) || 0,
                        },
                      })
                    }
                  />
                  <span className="text-muted-foreground">% refund</span>
                </div>
              </div>

              {/* No-show */}
              <div className="space-y-2">
                <p className="text-sm font-medium">No-show</p>
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-muted-foreground">Student no-show =</span>
                  <Input
                    type="number"
                    min="0"
                    max="100"
                    required
                    className="w-20"
                    value={policySettings.cancellation_policy.no_show_charge_pct}
                    onChange={(e) =>
                      setPolicySettings({
                        ...policySettings,
                        cancellation_policy: {
                          ...policySettings.cancellation_policy,
                          no_show_charge_pct: parseInt(e.target.value) || 0,
                        },
                      })
                    }
                  />
                  <span className="text-muted-foreground">% charged</span>
                </div>
              </div>

              <div className="border-t pt-6">
                <p className="text-base font-semibold mb-4">Reschedule policy</p>

                {/* Reschedule — free window */}
                <div className="space-y-2 mb-4">
                  <p className="text-sm font-medium">Free reschedule</p>
                  <div className="flex items-center gap-2 text-sm">
                    <span className="text-muted-foreground">Reschedule</span>
                    <Input
                      type="number"
                      min="0"
                      required
                      className="w-20"
                      value={policySettings.cancellation_policy.reschedule_full_hours ?? policySettings.cancellation_policy.full_refund_hours}
                      onChange={(e) =>
                        setPolicySettings({
                          ...policySettings,
                          cancellation_policy: {
                            ...policySettings.cancellation_policy,
                            reschedule_full_hours: parseInt(e.target.value) || 0,
                          },
                        })
                      }
                    />
                    <span className="text-muted-foreground">hours or more before the lesson = no fee (</span>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      required
                      className="w-20"
                      value={policySettings.cancellation_policy.reschedule_full_pct ?? 100}
                      onChange={(e) =>
                        setPolicySettings({
                          ...policySettings,
                          cancellation_policy: {
                            ...policySettings.cancellation_policy,
                            reschedule_full_pct: parseInt(e.target.value) || 0,
                          },
                        })
                      }
                    />
                    <span className="text-muted-foreground">% credit)</span>
                  </div>
                </div>

                {/* Reschedule — late window */}
                <div className="space-y-2">
                  <p className="text-sm font-medium">Late reschedule</p>
                  <div className="flex items-center gap-2 text-sm">
                    <span className="text-muted-foreground">Reschedule under</span>
                    <Input
                      type="number"
                      min="0"
                      required
                      className="w-20"
                      value={policySettings.cancellation_policy.reschedule_partial_hours ?? policySettings.cancellation_policy.reschedule_full_hours ?? policySettings.cancellation_policy.full_refund_hours}
                      onChange={(e) =>
                        setPolicySettings({
                          ...policySettings,
                          cancellation_policy: {
                            ...policySettings.cancellation_policy,
                            reschedule_partial_hours: parseInt(e.target.value) || 0,
                          },
                        })
                      }
                    />
                    <span className="text-muted-foreground">hours before =</span>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      required
                      className="w-20"
                      value={policySettings.cancellation_policy.reschedule_partial_pct ?? policySettings.cancellation_policy.partial_refund_pct}
                      onChange={(e) =>
                        setPolicySettings({
                          ...policySettings,
                          cancellation_policy: {
                            ...policySettings.cancellation_policy,
                            reschedule_partial_pct: parseInt(e.target.value) || 0,
                          },
                        })
                      }
                    />
                    <span className="text-muted-foreground">% credit</span>
                  </div>
                </div>
              </div>
            </CardContent>
            <CardFooter className="justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
                Cancel
              </Button>
              <Button size="sm" onClick={handlePolicySave} disabled={policySaving}>
                {policySaving ? "Saving..." : "Save policies"}
              </Button>
            </CardFooter>
          </CollapsibleCard>
        </>
      )}

      {/* Stripe Mode */}
      <CollapsibleCard id="stripe" title="Stripe mode" description="Switch between test (sandbox) and live payment processing.">
        <CardContent className="space-y-4">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStripeMode("test")}
                className={`rounded-lg border-2 px-4 py-2 text-sm font-medium transition-colors ${
                  stripeMode === "test"
                    ? "border-gold-400 bg-gold-400/20"
                    : "border-muted hover:bg-gold-400/10 hover:border-gold-400/30"
                }`}
              >
                Test (Sandbox)
              </button>
              <button
                type="button"
                onClick={() => setStripeMode("live")}
                className={`rounded-lg border-2 px-4 py-2 text-sm font-medium transition-colors ${
                  stripeMode === "live"
                    ? "border-red-400 bg-red-50 text-red-700"
                    : "border-muted hover:bg-red-50/50 hover:border-red-300"
                }`}
              >
                Live
              </button>
            </div>
          </div>
          {stripeMode === "live" && (
            <p className="text-xs text-red-600 font-medium">
              Live mode processes real payments. Make sure your live Stripe keys are configured in environment variables.
            </p>
          )}
          {stripeMode === "test" && (
            <p className="text-xs text-muted-foreground">
              Test mode uses Stripe test keys. No real charges are made.
            </p>
          )}
          {stripeModeMessage && (
            <p className={`text-xs ${stripeModeMessage.startsWith("Error") ? "text-destructive" : "text-green-600"}`}>
              {stripeModeMessage}
            </p>
          )}
        </CardContent>
        <CardFooter className="justify-end">
          <Button
            size="sm"
            disabled={stripeModeSaving}
            onClick={async () => {
              setStripeModeSaving(true);
              setStripeModeMessage(null);
              try {
                const res = await fetch("/api/admin/settings", {
                  method: "PUT",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ key: "stripe_mode", value: stripeMode }),
                });
                if (!res.ok) throw new Error("Failed to save");
                setStripeModeMessage(`Stripe mode set to ${stripeMode}.`);
              } catch {
                setStripeModeMessage("Error saving Stripe mode.");
              }
              setStripeModeSaving(false);
            }}
          >
            {stripeModeSaving ? "Saving..." : "Save"}
          </Button>
        </CardFooter>
      </CollapsibleCard>

      {/* Refunds */}
      <CollapsibleCard id="refunds" title="Refunds" description="Issue and view refunds for payments.">
        <CardContent>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" render={<Link href="/admin/refunds" />}>
              View refunds
            </Button>
            <Button type="button" size="sm" render={<Link href="/admin/refunds" />}>
              Issue refunds
            </Button>
          </div>
        </CardContent>
      </CollapsibleCard>

      {/* Payment Methods (Zelle / Venmo / PayPal) */}
      <CollapsibleCard
        id="payment-methods"
        title="Payment methods"
        description="Accept Zelle, Venmo, or PayPal payments. Clients will see these options at checkout alongside card payment. Leave blank to hide an option."
      >
        <CardContent className="space-y-4">
          <div className="space-y-3">
            <div>
              <Label className="text-xs">Zelle (email or phone)</Label>
              <Input
                value={pmForm.zelle}
                onChange={(e) => setPmForm((f) => ({ ...f, zelle: e.target.value }))}
                placeholder="e.g. payments@tutoringhive.com"
              />
            </div>
            <div>
              <Label className="text-xs">Venmo username</Label>
              <Input
                value={pmForm.venmo}
                onChange={(e) => setPmForm((f) => ({ ...f, venmo: e.target.value }))}
                placeholder="e.g. @TutoringHive"
              />
            </div>
            <div>
              <Label className="text-xs">PayPal (email or PayPal.me link)</Label>
              <Input
                value={pmForm.paypal}
                onChange={(e) => setPmForm((f) => ({ ...f, paypal: e.target.value }))}
                placeholder="e.g. payments@tutoringhive.com"
              />
            </div>
          </div>
          <div className="flex items-center justify-between">
            {pmMessage && <p className="text-sm text-green-600">{pmMessage}</p>}
            <div className="flex justify-end flex-1">
              <Button
                size="sm"
                disabled={pmSaving}
                onClick={async () => {
                  setPmSaving(true);
                  setPmMessage(null);
                  const info: Record<string, string> = {};
                  if (pmForm.zelle.trim()) info.zelle = pmForm.zelle.trim();
                  if (pmForm.venmo.trim()) info.venmo = pmForm.venmo.trim();
                  if (pmForm.paypal.trim()) info.paypal = pmForm.paypal.trim();
                  await fetch("/api/admin/settings", {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ key: "payment_methods", value: info }),
                  });
                  setPmSaving(false);
                  setPmMessage("Saved!");
                  setTimeout(() => setPmMessage(null), 2000);
                }}
              >
                {pmSaving ? "Saving..." : "Save"}
              </Button>
            </div>
          </div>
        </CardContent>
      </CollapsibleCard>

      {/* Meeting Platforms */}
      <CollapsibleCard
        id="meeting-platforms"
        title="Meeting platforms"
        description="Configure video meeting options for tutoring sessions. When a lesson is booked, a meeting link is automatically generated and sent to the tutor and student."
      >
        <CardContent className="space-y-6">
          {meetingMessage && (
            <div
              className={`rounded-md p-3 text-sm ${
                meetingMessage.startsWith("Error")
                  ? "bg-destructive/10 text-destructive"
                  : "bg-green-500/10 text-green-700"
              }`}
            >
              {meetingMessage}
            </div>
          )}

          {/* Google Meet */}
          <div className="rounded-lg border p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <svg className="h-5 w-5" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" />
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                  </svg>
                  Google Meet
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Auto-generates a unique Meet link for each lesson.
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const enabled = meetingPlatforms.includes("google_meet");
                  const updated = enabled
                    ? meetingPlatforms.filter((p) => p !== "google_meet")
                    : [...meetingPlatforms, "google_meet"];
                  setMeetingPlatforms(updated);
                  await fetch("/api/admin/settings", {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ key: "meeting_platforms", value: updated }),
                  });
                }}
                className={`relative h-6 w-11 rounded-full transition-colors ${
                  meetingPlatforms.includes("google_meet") ? "bg-primary" : "bg-muted"
                }`}
              >
                <span
                  className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                    meetingPlatforms.includes("google_meet") ? "translate-x-5" : "translate-x-0.5"
                  }`}
                />
              </button>
            </div>
            {meetingPlatforms.includes("google_meet") && (
              <div className="pt-2 border-t space-y-2">
                {googleMeetEmail ? (
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary" className="bg-green-500/10 text-green-700">Connected</Badge>
                      <span className="text-sm">{googleMeetEmail}</span>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      onClick={async () => {
                        if (!confirm("Disconnect Google Meet? New lessons will no longer get Meet links.")) return;
                        await fetch("/api/admin/settings", {
                          method: "PUT",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ key: "google_meet_credentials", value: null }),
                        });
                        setGoogleMeetEmail(null);
                        setMeetingMessage("Google Meet disconnected.");
                      }}
                    >
                      Disconnect
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      window.location.href = "/api/admin/meetings/google/connect";
                    }}
                  >
                    <svg className="mr-2 h-4 w-4" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                    </svg>
                    Connect Google Account
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Zoom */}
          <div className="rounded-lg border p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none">
                    <rect width="24" height="24" rx="4" fill="#2D8CFF"/>
                    <path d="M5 8.5C5 7.67 5.67 7 6.5 7H14.5C15.33 7 16 7.67 16 8.5V15.5C16 16.33 15.33 17 14.5 17H6.5C5.67 17 5 16.33 5 15.5V8.5Z" fill="white"/>
                    <path d="M16 10.5L19.5 8V16L16 13.5V10.5Z" fill="white"/>
                  </svg>
                  Zoom
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {zoomConfigured
                    ? "Auto-creates a unique Zoom meeting for each lesson."
                    : "Uses a shared Zoom meeting link for all lessons."}
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const enabled = meetingPlatforms.includes("zoom");
                  const updated = enabled
                    ? meetingPlatforms.filter((p) => p !== "zoom")
                    : [...meetingPlatforms, "zoom"];
                  setMeetingPlatforms(updated);
                  await fetch("/api/admin/settings", {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ key: "meeting_platforms", value: updated }),
                  });
                }}
                className={`relative h-6 w-11 rounded-full transition-colors ${
                  meetingPlatforms.includes("zoom") ? "bg-primary" : "bg-muted"
                }`}
              >
                <span
                  className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                    meetingPlatforms.includes("zoom") ? "translate-x-5" : "translate-x-0.5"
                  }`}
                />
              </button>
            </div>
            {meetingPlatforms.includes("zoom") && (
              <div className="pt-2 border-t space-y-3">
                {zoomConfigured && (
                  <div className="rounded-md bg-green-500/10 p-3 text-sm text-green-700 flex items-center gap-2">
                    <Check className="size-4" />
                    Zoom API connected — unique meetings will be created automatically for each lesson.
                  </div>
                )}
                <div className="space-y-1">
                  <Label className="text-xs">
                    {zoomConfigured ? "Fallback Zoom link (optional)" : "Zoom meeting link"}
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      type="url"
                      value={zoomLink}
                      onChange={(e) => setZoomLink(e.target.value)}
                      placeholder="https://zoom.us/j/..."
                      className="flex-1"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={meetingSaving}
                      onClick={async () => {
                        setMeetingSaving(true);
                        await fetch("/api/admin/settings", {
                          method: "PUT",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ key: "zoom_meeting_link", value: zoomLink }),
                        });
                        setMeetingMessage("Zoom link saved.");
                        setMeetingSaving(false);
                      }}
                    >
                      Save
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {zoomConfigured
                      ? "Used as a fallback if the Zoom API fails to create a meeting."
                      : "This link will be shared with students and tutors for all Zoom lessons. To auto-create unique meetings per lesson, add ZOOM_ACCOUNT_ID, ZOOM_CLIENT_ID, and ZOOM_CLIENT_SECRET to your environment variables."}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Info text */}
          {meetingPlatforms.length > 0 && (
            <div className="rounded-md bg-muted/50 p-3 text-xs text-muted-foreground space-y-1">
              {meetingPlatforms.length === 2 ? (
                <p>Both platforms are enabled. Each tutor can choose their preferred platform in their profile.</p>
              ) : meetingPlatforms.includes("google_meet") ? (
                <p>All lessons will use Google Meet. A unique link is generated for each lesson.</p>
              ) : (
                <p>{zoomConfigured ? "All lessons will use Zoom. A unique meeting is created for each lesson." : "All lessons will use Zoom with the shared meeting link above."}</p>
              )}
              <p>Meeting links are automatically included in booking confirmations and calendar invites sent to both the student and tutor.</p>
            </div>
          )}
        </CardContent>
      </CollapsibleCard>

      {/* Subject Catalog */}
      <CollapsibleCard
        id="subject-catalog"
        title="Subject catalog"
        description="Manage the subjects available for tutors to select. Drag to reorder categories and subjects."
        defaultOpen
      >
        <CardContent className="space-y-6">
          {subjectMessage && (
            <div
              className={`rounded-md p-3 text-sm ${
                subjectMessage.startsWith("Error")
                  ? "bg-destructive/10 text-destructive"
                  : "bg-green-500/10 text-green-700"
              }`}
            >
              {subjectMessage}
            </div>
          )}

          {/* Add subject form */}
          <form onSubmit={handleAddSubject} className="rounded-lg border-2 border-primary p-4 space-y-3">
            <p className="text-sm font-medium">Add New Subject</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs" required>Category</Label>
                <Input
                  required
                  value={newSubjectCategory}
                  onChange={(e) => setNewSubjectCategory(e.target.value)}
                  placeholder="e.g. Mathematics"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs" required>Subject Name</Label>
                <Input
                  required
                  value={newSubjectName}
                  onChange={(e) => setNewSubjectName(e.target.value)}
                  placeholder="e.g. Trigonometry"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => { setNewSubjectName(""); setNewSubjectCategory(""); }}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={subjectSaving || !newSubjectName.trim() || !newSubjectCategory.trim()}>
                {subjectSaving ? "Adding..." : "Add"}
              </Button>
            </div>
          </form>

          {/* Subject list */}
          {subjectsLoading ? (
            <p className="text-sm text-muted-foreground">Loading subjects...</p>
          ) : subjects.length === 0 ? (
            <p className="text-sm text-muted-foreground">No subjects yet. Add one above.</p>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleCategoryDragEnd}
            >
              <SortableContext
                items={orderedCategories.map((c) => `cat::${c}`)}
                strategy={verticalListSortingStrategy}
              >
                <div className="space-y-6">
                  {orderedCategories.map((category) => {
                    const catSubjects = getSubjectsForCategory(category);
                    return (
                      <SortableCategoryCard key={category} category={category}>
                        {({ listeners, attributes }: { listeners: Record<string, unknown>; attributes: Record<string, unknown> }) => (
                          <>
                            {/* Category header */}
                            <div className="flex items-center justify-between border-b px-4 py-3">
                              {editingCategory === category ? (
                                <form
                                  className="flex items-center gap-2 flex-1"
                                  onSubmit={(e) => { e.preventDefault(); handleRenameCategory(category); }}
                                >
                                  <Input
                                    value={editingCategoryName}
                                    onChange={(e) => setEditingCategoryName(e.target.value)}
                                    className="h-8 max-w-64 text-sm"
                                    autoFocus
                                  />
                                  <Button type="submit" variant="ghost" size="sm" className="text-green-600 shrink-0">
                                    <Check className="size-4" />
                                  </Button>
                                  <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => setEditingCategory(null)}>
                                    <X className="size-4" />
                                  </Button>
                                </form>
                              ) : (
                                <>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      className="cursor-grab text-muted-foreground hover:text-foreground shrink-0 touch-none"
                                      {...attributes}
                                      {...listeners}
                                    >
                                      <GripVertical className="size-4" />
                                    </button>
                                    <h3 className="text-sm font-bold uppercase tracking-wider">
                                      {category}
                                    </h3>
                                    <Badge variant="secondary" className="text-xs">
                                      {catSubjects.length}
                                    </Badge>
                                  </div>
                                  <div className="flex items-center gap-1">
                                    {category !== "Uncategorized" && (
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="shrink-0"
                                        onClick={() => { setEditingCategory(category); setEditingCategoryName(category); }}
                                      >
                                        <Pencil className="size-3.5" />
                                      </Button>
                                    )}
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      className="text-destructive shrink-0"
                                      onClick={() => handleDeleteCategory(category)}
                                    >
                                      <Trash2 className="size-3.5" />
                                    </Button>
                                  </div>
                                </>
                              )}
                            </div>

                            {/* Subjects in this category */}
                            <DndContext
                              sensors={sensors}
                              collisionDetection={closestCenter}
                              onDragEnd={(event) => handleSubjectDragEnd(event, category)}
                            >
                              <SortableContext
                                items={catSubjects.map((s) => s.id)}
                                strategy={verticalListSortingStrategy}
                              >
                                <div className="divide-y">
                                  {catSubjects.map((subject) => (
                                    <SortableSubjectRow
                                      key={subject.id}
                                      subject={subject}
                                      editingSubjectId={editingSubjectId}
                                      editingSubjectName={editingSubjectName}
                                      setEditingSubjectId={setEditingSubjectId}
                                      setEditingSubjectName={setEditingSubjectName}
                                      handleRenameSubject={handleRenameSubject}
                                      deletingId={deletingId}
                                      handleDeleteSubject={handleDeleteSubject}
                                    />
                                  ))}

                                  {/* Add subject to category */}
                                  {addingToCategory === category ? (
                                    <form
                                      className="flex items-center gap-2 px-4 py-2.5"
                                      onSubmit={(e) => { e.preventDefault(); handleAddSubjectToCategory(category); }}
                                    >
                                      <Input
                                        value={addingSubjectName}
                                        onChange={(e) => setAddingSubjectName(e.target.value)}
                                        placeholder="New subject name"
                                        className="h-8 text-sm"
                                        autoFocus
                                      />
                                      <Button type="submit" variant="ghost" size="sm" className="text-green-600 shrink-0" disabled={!addingSubjectName.trim()}>
                                        <Check className="size-4" />
                                      </Button>
                                      <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => { setAddingToCategory(null); setAddingSubjectName(""); }}>
                                        <X className="size-4" />
                                      </Button>
                                    </form>
                                  ) : (
                                    <div className="px-4 py-2.5">
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="w-full bg-gray-200 text-gray-700 hover:bg-gray-300 border-gray-300"
                                        onClick={() => { setAddingToCategory(category); setAddingSubjectName(""); }}
                                      >
                                        <Plus className="size-3.5 mr-1.5" />
                                        Add Subject
                                      </Button>
                                    </div>
                                  )}
                                </div>
                              </SortableContext>
                            </DndContext>
                          </>
                        )}
                      </SortableCategoryCard>
                    );
                  })}
                </div>
              </SortableContext>
            </DndContext>
          )}

          <p className="text-xs text-muted-foreground">
            {subjects.length} subject{subjects.length !== 1 ? "s" : ""} total
          </p>
        </CardContent>
      </CollapsibleCard>
        </div>
      </div>
    </div>
  );
}
