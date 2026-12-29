"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { LoadingPlaceholder } from "@/components/loading-placeholder";
import { EmptyState } from "@/components/empty-state";
import { formatShortDate, formatTime, formatCurrency } from "@/lib/format";
import { lessonStatusColors, getLessonDisplayStatus, getLessonStatusLabel } from "@/lib/status-colors";
import { Badge } from "@/components/ui/badge";
import { BookOpen, Calendar, MessageCircle } from "lucide-react";
import Link from "next/link";

interface UpcomingLesson {
  id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  subjects: { name: string } | null;
  learners: { full_name: string } | null;
  tutors: { profiles: { full_name: string } | null } | null;
}

export default function ClientDashboardPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [upcomingLessons, setUpcomingLessons] = useState<UpcomingLesson[]>([]);
  const [stats, setStats] = useState({
    totalLessons: 0,
    upcomingCount: 0,
    unreadMessages: 0,
  });
  const [profileName, setProfileName] = useState("");

  const loadData = useCallback(async () => {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { router.push("/login"); return; }

    const { data: profile } = await supabase
      .from("profiles")
      .select("id, full_name")
      .eq("user_id", user.id)
      .single();

    if (!profile) { router.push("/onboarding"); return; }
    setProfileName(profile.full_name?.split(" ")[0] || "");

    // Upcoming lessons
    const now = new Date().toISOString();
    const { data: upcoming } = await supabase
      .from("lessons")
      .select(`
        id, starts_at, ends_at, status,
        subjects(name),
        learners(full_name),
        tutors(profiles(full_name))
      `)
      .eq("booked_by", profile.id)
      .eq("status", "confirmed")
      .gte("starts_at", now)
      .order("starts_at", { ascending: true })
      .limit(5);

    setUpcomingLessons((upcoming as unknown as UpcomingLesson[]) ?? []);

    // Total lessons count
    const { count: totalCount } = await supabase
      .from("lessons")
      .select("id", { count: "exact", head: true })
      .eq("booked_by", profile.id)
      .neq("status", "held");

    // Unread messages
    const { data: convos } = await supabase
      .from("conversations")
      .select("id")
      .eq("account_holder_id", profile.id);

    let unread = 0;
    if (convos && convos.length > 0) {
      const { count } = await supabase
        .from("messages")
        .select("id", { count: "exact", head: true })
        .in("conversation_id", convos.map((c) => c.id))
        .neq("sender_id", profile.id)
        .is("read_at", null);
      unread = count ?? 0;
    }

    setStats({
      totalLessons: totalCount ?? 0,
      upcomingCount: (upcoming as unknown as UpcomingLesson[])?.length ?? 0,
      unreadMessages: unread,
    });

    setLoading(false);
  }, [router]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (loading) return <LoadingPlaceholder />;

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
      <h1 className="text-2xl font-bold mb-6">
        Welcome back{profileName ? `, ${profileName}` : ""}
      </h1>

      {/* Quick stats */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 mb-6">
        <Link href="/lessons?tab=upcoming">
          <Card className="bg-white cursor-pointer hover:bg-yellow-50 transition-colors h-full">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="rounded-lg bg-blue-50 p-2">
                <Calendar className="size-5 text-blue-600" />
              </div>
              <div>
                <p className="text-2xl font-bold">{stats.upcomingCount}</p>
                <p className="text-xs text-muted-foreground">Upcoming</p>
              </div>
            </CardContent>
          </Card>
        </Link>
        <Link href="/lessons?tab=all">
          <Card className="bg-white cursor-pointer hover:bg-yellow-50 transition-colors h-full">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="rounded-lg bg-green-50 p-2">
                <BookOpen className="size-5 text-green-600" />
              </div>
              <div>
                <p className="text-2xl font-bold">{stats.totalLessons}</p>
                <p className="text-xs text-muted-foreground">Total lessons</p>
              </div>
            </CardContent>
          </Card>
        </Link>
        <Link href="/messages">
          <Card className="bg-white cursor-pointer hover:bg-yellow-50 transition-colors h-full">
            <CardContent className="p-4 flex items-center gap-3">
              <div className="rounded-lg bg-amber-50 p-2">
                <MessageCircle className="size-5 text-amber-600" />
              </div>
              <div>
                <p className="text-2xl font-bold">{stats.unreadMessages}</p>
                <p className="text-xs text-muted-foreground">Unread messages</p>
              </div>
            </CardContent>
          </Card>
        </Link>
      </div>

      {/* Upcoming lessons */}
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold">Upcoming lessons</h2>
        <Button variant="outline" size="sm" render={<Link href="/lessons" />}>
          View all
        </Button>
      </div>

      {upcomingLessons.length === 0 ? (
        <Card className="bg-white">
          <CardContent className="p-6">
            <EmptyState message="No upcoming lessons.">
              <Button size="sm" render={<Link href="/book" />}>
                Book a lesson
              </Button>
            </EmptyState>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {upcomingLessons.map((lesson) => {
            const start = new Date(lesson.starts_at);
            const ds = getLessonDisplayStatus(lesson.status, lesson.starts_at, lesson.ends_at);
            const statusStyle = lessonStatusColors[ds] || "";
            return (
              <Card
                key={lesson.id}
                className="bg-white hover:bg-yellow-50 transition-colors cursor-pointer"
                onClick={() => router.push(`/lessons?detail=${lesson.id}`)}
              >
                <CardContent className="p-4 flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="text-center min-w-[52px]">
                      <p className="text-xs text-muted-foreground">{start.toLocaleDateString("en-US", { weekday: "short" })}</p>
                      <p className="text-lg font-bold">{start.getDate()}</p>
                    </div>
                    <div>
                      <p className="font-medium text-sm">
                        {lesson.subjects?.name || "Lesson"}
                        {lesson.learners?.full_name ? ` — ${lesson.learners.full_name}` : ""}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatTime(start)} · {lesson.tutors?.profiles?.full_name || "TBD"}
                      </p>
                    </div>
                  </div>
                  <Badge className={statusStyle}>{getLessonStatusLabel(ds)}</Badge>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

    </div>
  );
}
