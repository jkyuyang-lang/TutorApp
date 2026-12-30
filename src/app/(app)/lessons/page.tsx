"use client";

import { Suspense, useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SubjectSearch, type SearchableSubject } from "@/components/subject-search";
import { LessonDetailModal } from "@/components/lesson-detail-modal";
import { LoadingPlaceholder } from "@/components/loading-placeholder";
import { EmptyState } from "@/components/empty-state";
import { LessonTile, type LessonTileData } from "@/components/lesson-tile";

type Lesson = LessonTileData;

const UPCOMING_STATUSES = ["confirmed"];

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
    if (tabParam && ["upcoming", "all"].includes(tabParam)) return tabParam;
    return "upcoming";
  });
  const [profileId, setProfileId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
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

    const { data: lessonData } = await supabase
      .from("lessons")
      .select(`
        id, starts_at, ends_at, status, format, tutor_id, meeting_link, cancel_reason,
        subjects(name),
        learners(full_name),
        tutors(meeting_link, profiles(full_name)),
        payments(amount_cents, status, created_at, refunds(amount_cents, created_at))
      `)
      .eq("booked_by", profile.id)
      .neq("status", "held")
      .order("starts_at", { ascending: false })
      .limit(200);

    setLessons(((lessonData ?? []) as unknown as (Lesson & { cancel_reason?: string | null })[]).filter((l) => l.cancel_reason !== "Rescheduled") as Lesson[]);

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
    if (tab && ["upcoming", "all"].includes(tab)) {
      setActiveTab(tab);
    }
  }, [searchParams]);

  useEffect(() => {
    loadData();
  }, [loadData]);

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

  const displayedLessons = useMemo(() => {
    if (activeTab === "upcoming") {
      // Soonest first (10min before 20min)
      return [...upcomingLessons].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    }
    // All: upcoming (soonest first), then past (most recent first)
    const upcoming = lessons.filter((l) => UPCOMING_STATUSES.includes(l.status) && l.ends_at >= now);
    const past = lessons.filter((l) => !UPCOMING_STATUSES.includes(l.status) || l.ends_at < now);
    return [
      ...upcoming.sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
      ...past.sort((a, b) => b.starts_at.localeCompare(a.starts_at)),
    ];
  }, [activeTab, upcomingLessons, lessons]);

  const tabs = useMemo(() => [
    { key: "upcoming", label: "Upcoming", count: upcomingLessons.length },
    { key: "all", label: "All lessons", count: lessons.length },
  ], [upcomingLessons.length, lessons.length]);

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
                      : "No lessons yet"
                  }
                  className="py-6"
                />
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {displayedLessons.map((lesson) => (
                <LessonTile
                  key={lesson.id}
                  lesson={lesson}
                  unreadCount={unreadCounts.get(lesson.id) ?? 0}
                  isUpcoming={UPCOMING_STATUSES.includes(lesson.status) && lesson.ends_at >= now}
                  onClick={() => setDetailLessonId(lesson.id)}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <LessonDetailModal lessonId={detailLessonId} onClose={() => setDetailLessonId(null)} />
    </div>
  );
}

/* LessonTile is imported from @/components/lesson-tile */
