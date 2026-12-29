import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * GET /api/booking-rules/defaults
 * Returns the admin-set default booking rules.
 * Tries app_settings first, falls back to first tutor's values.
 */
export async function GET() {
  const supabase = createServiceClient();

  // Try app_settings first
  const { data: setting } = await supabase
    .from("app_settings")
    .select("value")
    .eq("key", "default_booking_rules")
    .single();

  if (setting?.value) {
    const parsed = typeof setting.value === "string" ? JSON.parse(setting.value) : setting.value;
    return NextResponse.json({ defaults: parsed });
  }

  // Fall back to first tutor's values
  const { data: tutor } = await supabase
    .from("tutors")
    .select("buffer_minutes, min_notice_hours, booking_window_days, max_lessons_per_day")
    .limit(1)
    .single();

  if (tutor) {
    return NextResponse.json({
      defaults: {
        buffer_minutes: tutor.buffer_minutes ?? 10,
        min_notice_hours: tutor.min_notice_hours ?? 12,
        booking_window_days: tutor.booking_window_days ?? 60,
        max_lessons_per_day: tutor.max_lessons_per_day ?? null,
      },
    });
  }

  return NextResponse.json({ defaults: null });
}
