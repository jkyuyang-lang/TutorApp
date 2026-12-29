import { NextRequest, NextResponse } from "next/server";
import { requireSuperadmin } from "@/lib/admin";
import { createServiceClient } from "@/lib/supabase/admin";

// GET /api/admin/policies — load current policies from first tutor
export async function GET() {
  const auth = await requireSuperadmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("tutors")
    .select("buffer_minutes, min_notice_hours, booking_window_days, max_lessons_per_day, cancellation_policy")
    .limit(1)
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ policies: data });
}

// PUT /api/admin/policies — apply policies to ALL tutors
// Supports partial updates: only provided fields are updated
export async function PUT(req: NextRequest) {
  const auth = await requireSuperadmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json();
  const { buffer_minutes, min_notice_hours, booking_window_days, max_lessons_per_day, cancellation_policy } = body;

  const supabase = createServiceClient();

  // Build update object with only provided fields
  const updateFields: Record<string, unknown> = {};
  if (buffer_minutes !== undefined) updateFields.buffer_minutes = buffer_minutes;
  if (min_notice_hours !== undefined) updateFields.min_notice_hours = min_notice_hours;
  if (booking_window_days !== undefined) updateFields.booking_window_days = booking_window_days;
  if (max_lessons_per_day !== undefined) updateFields.max_lessons_per_day = max_lessons_per_day;
  if (cancellation_policy !== undefined) updateFields.cancellation_policy = cancellation_policy;

  if (Object.keys(updateFields).length === 0) {
    return NextResponse.json({ error: "No fields to update" }, { status: 400 });
  }

  // Update all tutor rows
  const { error } = await supabase
    .from("tutors")
    .update(updateFields)
    .not("id", "is", null); // match all rows

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Store booking rule defaults in app_settings if any were provided
  if (buffer_minutes !== undefined || min_notice_hours !== undefined || booking_window_days !== undefined || max_lessons_per_day !== undefined) {
    const defaults = JSON.stringify({ buffer_minutes, min_notice_hours, booking_window_days, max_lessons_per_day });
    await supabase
      .from("app_settings")
      .upsert({ key: "default_booking_rules", value: defaults }, { onConflict: "key" });
  }

  // Store the cancellation policy in app_settings for fallback
  if (cancellation_policy) {
    await supabase
      .from("app_settings")
      .upsert({ key: "cancellation_policy", value: JSON.stringify(cancellation_policy) }, { onConflict: "key" });
  }

  return NextResponse.json({ success: true });
}
