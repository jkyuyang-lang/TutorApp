import { createServiceClient } from "@/lib/supabase/admin";

/**
 * Cancels any lessons whose hold has expired.
 * Safe to call from any server component — runs with service role.
 * Returns the number of lessons released.
 */
export async function expireHolds(): Promise<number> {
  const supabase = createServiceClient();

  const { data } = await supabase
    .from("lessons")
    .update({ status: "canceled", cancel_reason: "Hold expired" })
    .eq("status", "held")
    .lt("hold_expires_at", new Date().toISOString())
    .select("id");

  return data?.length ?? 0;
}
