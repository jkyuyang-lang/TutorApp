import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/admin";

export async function GET() {
  const supabase = createServiceClient();

  // Load all active tutor_subjects with subject info
  const { data: allTS, error } = await supabase
    .from("tutor_subjects")
    .select("id, tutor_id, subject_id, levels, format, durations, prices, subjects(id, name, category)")
    .eq("active", true);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Get unique tutor IDs and fetch their full info via profiles (bypasses RLS)
  const tutorIds = [...new Set((allTS ?? []).map((ts: { tutor_id: string }) => ts.tutor_id))];

  interface TutorInfo {
    name: string;
    avatar_url: string | null;
    slug: string;
    bio: string | null;
    education: string | null;
    credentials: string | null;
    years_experience: number | null;
    all_subjects: string[];
  }
  const tutorInfoMap = new Map<string, TutorInfo>();

  if (tutorIds.length > 0) {
    const { data: tutorsData } = await supabase
      .from("tutors")
      .select("id, profile_id, slug, bio, education, credentials, years_experience")
      .in("id", tutorIds);

    if (tutorsData && tutorsData.length > 0) {
      const profileIds = tutorsData.map((t) => t.profile_id);
      const { data: profilesData } = await supabase
        .from("profiles")
        .select("id, full_name, avatar_url, role")
        .in("id", profileIds)
        .in("role", ["tutor", "superadmin"]);

      const profileMap = new Map<string, { full_name: string; avatar_url: string | null }>();
      for (const p of profilesData ?? []) {
        profileMap.set(p.id, { full_name: p.full_name, avatar_url: p.avatar_url });
      }

      // Build a set of active tutor IDs (only those with tutor/superadmin profiles)
      const activeTutorIds = new Set<string>();
      for (const t of tutorsData) {
        if (profileMap.has(t.profile_id)) activeTutorIds.add(t.id);
      }

      // Build all-subjects map per tutor
      const tutorAllSubjects = new Map<string, string[]>();
      for (const ts of allTS ?? []) {
        const subj = ts.subjects as unknown as { name: string } | null;
        if (!subj) continue;
        const list = tutorAllSubjects.get(ts.tutor_id) ?? [];
        if (!list.includes(subj.name)) list.push(subj.name);
        tutorAllSubjects.set(ts.tutor_id, list);
      }

      for (const t of tutorsData) {
        if (!activeTutorIds.has(t.id)) continue;
        const prof = profileMap.get(t.profile_id);
        tutorInfoMap.set(t.id, {
          name: prof?.full_name || "Tutor",
          avatar_url: prof?.avatar_url ?? null,
          slug: t.slug || t.id,
          bio: t.bio,
          education: t.education,
          credentials: t.credentials,
          years_experience: t.years_experience,
          all_subjects: tutorAllSubjects.get(t.id) ?? [],
        });
      }
    }
  }

  // Build grouped subjects
  const subjectMap = new Map<string, {
    subject_id: string;
    name: string;
    category: string;
    tutors: {
      tutor_id: string;
      tutor_subject_id: string;
      tutor_name: string;
      tutor_slug: string;
      avatar_url: string | null;
      bio: string | null;
      education: string | null;
      credentials: string | null;
      years_experience: number | null;
      all_subjects: string[];
      levels: string[];
      durations: number[];
      prices: Record<string, number>;
      format: string;
    }[];
  }>();

  for (const ts of allTS ?? []) {
    const subjects = ts.subjects as unknown as { id: string; name: string; category: string } | null;
    if (!subjects) continue;
    // Skip tutor_subjects from inactive/non-tutor profiles
    if (!tutorInfoMap.has(ts.tutor_id)) continue;
    let entry = subjectMap.get(ts.subject_id);
    if (!entry) {
      entry = { subject_id: ts.subject_id, name: subjects.name, category: subjects.category, tutors: [] };
      subjectMap.set(ts.subject_id, entry);
    }
    const info = tutorInfoMap.get(ts.tutor_id);
    entry.tutors.push({
      tutor_id: ts.tutor_id,
      tutor_subject_id: ts.id,
      tutor_name: info?.name || "Tutor",
      tutor_slug: info?.slug || ts.tutor_id,
      avatar_url: info?.avatar_url ?? null,
      bio: info?.bio ?? null,
      education: info?.education ?? null,
      credentials: info?.credentials ?? null,
      years_experience: info?.years_experience ?? null,
      all_subjects: info?.all_subjects ?? [],
      levels: ts.levels,
      durations: ts.durations,
      prices: ts.prices,
      format: ts.format,
    });
  }

  // Load booking mode and single tutor settings
  const { data: appSettings } = await supabase
    .from("app_settings")
    .select("key, value")
    .in("key", ["booking_mode", "single_tutor_id"]);

  const settingsMap = new Map((appSettings ?? []).map((s) => [s.key, s.value]));
  const bookingMode = (settingsMap.get("booking_mode") as string) || "multi";
  const singleTutorId = settingsMap.get("single_tutor_id") as string | null;

  let subjects = Array.from(subjectMap.values());

  // In single-tutor mode, filter to only the selected tutor's subjects
  if (bookingMode === "single" && singleTutorId) {
    subjects = subjects
      .map((s) => ({
        ...s,
        tutors: s.tutors.filter((t) => t.tutor_id === singleTutorId),
      }))
      .filter((s) => s.tutors.length > 0);
  }

  return NextResponse.json({ subjects, bookingMode });
}
