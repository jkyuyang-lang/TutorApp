import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/admin";

/**
 * Resolves the target tutor's profile ID for Stripe Connect operations.
 * - If `profileId` is provided and the caller is an admin, uses that profile.
 * - Otherwise, uses the logged-in user's own profile (must be a tutor).
 *
 * Returns `{ profileId, error, status }`.
 */
export async function resolveTutorProfile(profileIdParam?: string | null) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { profileId: null, error: "Unauthorized", status: 401 };
  }

  const { data: callerProfile } = await supabase
    .from("profiles")
    .select("id, role")
    .eq("user_id", user.id)
    .single();

  if (!callerProfile) {
    return { profileId: null, error: "Profile not found", status: 404 };
  }

  // Admin viewing another user's profile
  if (profileIdParam && profileIdParam !== callerProfile.id) {
    if (!["admin", "superadmin"].includes(callerProfile.role)) {
      return { profileId: null, error: "Forbidden", status: 403 };
    }
    // Verify the target profile is a tutor
    const adminClient = createServiceClient();
    const { data: targetProfile } = await adminClient
      .from("profiles")
      .select("id, role")
      .eq("id", profileIdParam)
      .single();

    if (!targetProfile || targetProfile.role !== "tutor") {
      return { profileId: null, error: "Target is not a tutor", status: 400 };
    }
    return { profileId: profileIdParam, error: null, status: 200 };
  }

  // Self-service: caller must be a tutor
  if (callerProfile.role !== "tutor") {
    return { profileId: null, error: "Only tutors can access this", status: 403 };
  }

  return { profileId: callerProfile.id, error: null, status: 200 };
}
