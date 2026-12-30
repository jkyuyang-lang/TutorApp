import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PublicShell } from "@/components/public-shell";
import { expireHolds } from "@/lib/expire-holds";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !user.email_confirmed_at) {
    redirect("/login");
  }

  // Release any expired lesson holds
  expireHolds();

  return (
    <PublicShell>
      <div className="px-6 py-6">
        <div className="mx-auto max-w-6xl">{children}</div>
      </div>
    </PublicShell>
  );
}
