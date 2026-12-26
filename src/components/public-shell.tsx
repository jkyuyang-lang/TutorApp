import Link from "next/link";
import { createServiceClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { AppNav } from "@/components/app-nav";
import { PublicShellNav } from "@/components/public-shell-nav";

export async function PublicShell({
  children,
  transparent,
}: {
  children: React.ReactNode;
  transparent?: boolean;
}) {
  const supabase = createServiceClient();

  // Get tutor name for branding
  const { data: tutor } = await supabase
    .from("tutors")
    .select("profile_id")
    .limit(1)
    .single();

  let tutorName = "TutorApp";
  if (tutor) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", tutor.profile_id)
      .single();
    if (profile) tutorName = profile.full_name;
  }

  // Check auth
  const authSupabase = await createClient();
  const { data: { user } } = await authSupabase.auth.getUser();
  let authProfile = null;
  if (user) {
    const { data } = await authSupabase
      .from("profiles")
      .select("id, role, full_name, avatar_url")
      .eq("user_id", user.id)
      .single();
    if (data) {
      authProfile = data;
    } else if (user.email_confirmed_at) {
      // Auto-create profile for newly verified users (e.g. after OTP during booking)
      const fullName = user.user_metadata?.full_name || "New User";
      const phone = user.user_metadata?.phone || null;
      const { data: newProfile } = await supabase
        .from("profiles")
        .insert({
          user_id: user.id,
          role: "client",
          full_name: fullName,
          phone,
          time_zone: "America/New_York",
        })
        .select("id, role, full_name, avatar_url")
        .single();
      authProfile = newProfile;
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      {transparent ? (
        <div className="fixed top-0 left-0 right-0 z-[60]">
          {user && authProfile ? (
            <AppNav user={user} profile={authProfile} transparent transparentLight />
          ) : (
            <PublicShellNav transparent />
          )}
        </div>
      ) : user && authProfile ? (
        <AppNav user={user} profile={authProfile} />
      ) : (
        <PublicShellNav />
      )}

      <main className="flex-1">
        {children}
      </main>

      <footer className="bg-navy-900 text-gold-100">
        <div className="mx-auto max-w-6xl px-6 py-16">
          <div className="grid gap-10 sm:grid-cols-3">
            <div>
              <span className="text-lg font-bold text-white">{tutorName} Tutoring</span>
              <p className="mt-3 text-sm text-gold-100/50 leading-relaxed">
                Personalized one-on-one tutoring to help students build confidence and achieve their goals.
              </p>
            </div>
            <div>
              <p className="fh-label text-gold-400 mb-4">Navigate</p>
              <div className="space-y-2 text-sm">
                <Link href="/#hero-search" className="block text-gold-100/60 hover:text-white transition-colors">Find a Tutor</Link>
                <Link href="/#faq" className="block text-gold-100/60 hover:text-white transition-colors">How Lessons Work</Link>
                <Link href="/#faq" className="block text-gold-100/60 hover:text-white transition-colors">FAQs</Link>
                <Link href="/apply" className="block text-gold-100/60 hover:text-white transition-colors">Become a Tutor</Link>
                <Link href="/#about" className="block text-gold-100/60 hover:text-white transition-colors">About Us</Link>
              </div>
            </div>
            <div>
              <p className="fh-label text-gold-400 mb-4">Get started</p>
              <div className="space-y-2 text-sm">
                <Link href="/signup" className="block text-gold-100/60 hover:text-white transition-colors">Create account</Link>
                <Link href="/login" className="block text-gold-100/60 hover:text-white transition-colors">Log in</Link>
                <Link href="/inquiry" className="block text-gold-100/60 hover:text-white transition-colors">Send inquiry</Link>
              </div>
            </div>
          </div>
          <div className="mt-12 border-t border-white/10 pt-8 text-center text-xs text-gold-100/40">
            &copy; {new Date().getFullYear()} {tutorName} Tutoring. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
}
