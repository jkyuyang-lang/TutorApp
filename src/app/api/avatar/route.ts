import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/admin";

export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const formData = await req.formData();
  const file = formData.get("file") as File | null;
  if (!file) return NextResponse.json({ error: "No file provided" }, { status: 400 });

  const targetProfileId = formData.get("profile_id") as string | null;

  let profileId: string;
  if (targetProfileId) {
    // Superadmin uploading on behalf of another user
    const admin = createServiceClient();
    const { data: callerProfile } = await admin
      .from("profiles")
      .select("role")
      .eq("user_id", user.id)
      .single();
    if (callerProfile?.role !== "superadmin") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    profileId = targetProfileId;
  } else {
    const { data: profile } = await supabase
      .from("profiles")
      .select("id")
      .eq("user_id", user.id)
      .single();
    if (!profile) return NextResponse.json({ error: "Profile not found" }, { status: 404 });
    profileId = profile.id;
  }

  if (!file.type.startsWith("image/")) {
    return NextResponse.json({ error: "File must be an image" }, { status: 400 });
  }
  if (file.size > 5 * 1024 * 1024) {
    return NextResponse.json({ error: "Image must be under 5MB" }, { status: 400 });
  }

  const admin = createServiceClient();
  const ext = file.name.split(".").pop() || "jpg";
  const filePath = `${profileId}/${Date.now()}.${ext}`;

  const { error: uploadError } = await admin.storage
    .from("avatars")
    .upload(filePath, file, { upsert: true });

  if (uploadError) {
    return NextResponse.json({ error: uploadError.message }, { status: 500 });
  }

  const { data: urlData } = admin.storage
    .from("avatars")
    .getPublicUrl(filePath);

  const { error: updateError } = await admin
    .from("profiles")
    .update({ avatar_url: urlData.publicUrl })
    .eq("id", profileId);

  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 500 });
  }

  return NextResponse.json({ url: urlData.publicUrl });
}

export async function DELETE(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const admin = createServiceClient();

  let targetProfileId: string | null = null;
  try {
    const body = await req.json();
    targetProfileId = body.profile_id || null;
  } catch {
    // No body — use logged-in user
  }

  let profileId: string;
  if (targetProfileId) {
    const { data: callerProfile } = await admin
      .from("profiles")
      .select("role")
      .eq("user_id", user.id)
      .single();
    if (callerProfile?.role !== "superadmin") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    profileId = targetProfileId;
  } else {
    const { data: profile } = await admin
      .from("profiles")
      .select("id")
      .eq("user_id", user.id)
      .single();
    if (!profile) return NextResponse.json({ error: "Profile not found" }, { status: 404 });
    profileId = profile.id;
  }

  await admin
    .from("profiles")
    .update({ avatar_url: null })
    .eq("id", profileId);

  return NextResponse.json({ success: true });
}
