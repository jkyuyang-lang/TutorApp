import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppNav } from "@/components/app-nav";
import { expireHolds } from "@/lib/expire-holds";

export default async function TutorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  // Release any expired lesson holds
  expireHolds();

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("user_id", user.id)
    .single();

  if (!profile) redirect("/onboarding");
  if (profile.role !== "tutor" && profile.role !== "superadmin") redirect("/lessons");

  return (
    <div className="flex min-h-screen flex-col">
      <AppNav user={user} profile={profile} />
      <main className="flex-1 px-6 py-6">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
