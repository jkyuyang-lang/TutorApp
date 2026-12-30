"use client";

declare global {
  interface Window { __loggingOut?: boolean; }
}

import { useEffect, useState, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import type { User } from "@supabase/supabase-js";
import { roleColors } from "@/lib/status-colors";
import { LessonDetailModal } from "@/components/lesson-detail-modal";

interface Profile {
  id: string;
  role: string;
  full_name: string;
  avatar_url: string | null;
}

const clientLinks = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/lessons", label: "Lessons" },
  { href: "/messages", label: "Messages" },
];

const tutorLinks = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/tutor-lessons", label: "Lessons" },
  { href: "/clients", label: "Clients" },
  { href: "/messages", label: "Messages" },
];

const superadminLinks = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/tutor-lessons", label: "Lessons" },
  { href: "/messages", label: "Messages" },
  { href: "/inbox", label: "Inbox" },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/settings", label: "Admin settings" },
];

export function AppNav({ user, profile, transparent, transparentLight }: { user: User; profile: Profile | null; transparent?: boolean; transparentLight?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const [scrolled, setScrolled] = useState(false);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [unreadInbox, setUnreadInbox] = useState(0);

  useEffect(() => {
    if (!transparent) return;
    function handleScroll() {
      setScrolled(window.scrollY > 10);
    }
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [transparent]);

  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileMounted, setMobileMounted] = useState(false);
  const [mobileVisible, setMobileVisible] = useState(false);
  const mobileMenuRef = useRef<HTMLDivElement>(null);

  // Close mobile menu on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Lock body scroll and manage mount lifecycle for animation
  useEffect(() => {
    if (mobileOpen) {
      setMobileMounted(true);
      document.body.style.overflow = "hidden";
      requestAnimationFrame(() => {
        requestAnimationFrame(() => setMobileVisible(true));
      });
    } else {
      setMobileVisible(false);
      document.body.style.overflow = "";
    }
    return () => { document.body.style.overflow = ""; };
  }, [mobileOpen]);

  // Close mobile menu on click outside
  useEffect(() => {
    if (!mobileOpen) return;
    function handleClick(e: MouseEvent) {
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(e.target as Node)) {
        setMobileOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [mobileOpen]);

  const links = profile?.role === "superadmin" ? superadminLinks : profile?.role === "tutor" ? tutorLinks : clientLinks;
  const initials = profile?.full_name
    ?.split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2) || "?";
  const isTransparentTop = transparent && !scrolled;
  const isTransparentDark = isTransparentTop && transparentLight;

  // Next upcoming lesson countdown
  const [nextLessonAt, setNextLessonAt] = useState<Date | null>(null);
  const [nextLessonEnd, setNextLessonEnd] = useState<Date | null>(null);
  const [nextLessonId, setNextLessonId] = useState<string | null>(null);
  const [nextLessonMeetingLink, setNextLessonMeetingLink] = useState<string | null>(null);
  const [nextCountdown, setNextCountdown] = useState("");
  const [canJoinNext, setCanJoinNext] = useState(false);
  const [isLessonActive, setIsLessonActive] = useState(false);
  const [showNextLessonModal, setShowNextLessonModal] = useState(false);
  const [showNextLessonPopover, setShowNextLessonPopover] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!profile || profile.role !== "client") return;
    const supabase = createClient();
    supabase
      .from("lessons")
      .select("id, starts_at, ends_at, meeting_link, tutors(meeting_link)")
      .eq("booked_by", profile.id)
      .eq("status", "confirmed")
      .gt("ends_at", new Date().toISOString())
      .order("starts_at", { ascending: true })
      .limit(1)
      .then(({ data }) => {
        if (data?.[0]) {
          setNextLessonAt(new Date(data[0].starts_at));
          setNextLessonEnd(new Date(data[0].ends_at));
          setNextLessonId(data[0].id);
          const link = (data[0].meeting_link as string) || (data[0].tutors as unknown as { meeting_link: string | null })?.meeting_link || null;
          setNextLessonMeetingLink(link);
        }
      });
  }, [profile]);

  useEffect(() => {
    if (!nextLessonAt) return;
    function update() {
      const now = Date.now();
      const diff = nextLessonAt!.getTime() - now;
      const isActive = nextLessonEnd && now >= nextLessonAt!.getTime() && now <= nextLessonEnd.getTime();
      setIsLessonActive(!!isActive);
      setCanJoinNext(!!isActive || (diff > 0 && diff < 15 * 60 * 1000));
      if (diff <= 0) { setNextCountdown("Now"); return; }
      const days = Math.floor(diff / 86400000);
      const hours = Math.floor((diff % 86400000) / 3600000);
      const minutes = Math.floor((diff % 3600000) / 60000);
      const seconds = Math.floor((diff % 60000) / 1000);
      if (days > 0) setNextCountdown(`${days}d ${hours}h ${minutes}m`);
      else if (hours > 0) setNextCountdown(`${hours}h ${minutes}m ${seconds}s`);
      else setNextCountdown(`${minutes}m ${seconds}s`);
    }
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [nextLessonAt, nextLessonEnd]);

  // Close popover on outside click
  useEffect(() => {
    if (!showNextLessonPopover) return;
    function handleClick(e: MouseEvent) {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setShowNextLessonPopover(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [showNextLessonPopover]);

  const loadUnread = useCallback(async () => {
    if (!profile) return;
    const supabase = createClient();

    // Load unread inbox count for superadmins
    if (profile.role === "superadmin") {
      const { count } = await supabase
        .from("inquiries")
        .select("id", { count: "exact", head: true })
        .eq("status", "new");
      setUnreadInbox(count ?? 0);
    }

    // For tutors, find their tutor record to scope conversations
    // Superadmin sees all conversations
    let convos: { id: string }[] | null = null;
    if (profile.role === "superadmin") {
      const { data } = await supabase.from("conversations").select("id");
      convos = data;
    } else if (profile.role === "tutor") {
      const { data: tutor } = await supabase
        .from("tutors")
        .select("id")
        .eq("profile_id", profile.id)
        .single();
      if (tutor) {
        const { data } = await supabase.from("conversations").select("id").eq("tutor_id", tutor.id);
        convos = data;
      }
    } else {
      const { data } = await supabase.from("conversations").select("id").eq("account_holder_id", profile.id);
      convos = data;
    }

    if (!convos || convos.length === 0) { setUnreadMessages(0); return; }

    const convoIds = convos.map((c) => c.id);

    if (profile.role === "superadmin") {
      // Superadmin: count all unread messages (read_at is null) across all conversations.
      // Since read_at is shared between tutor/client, this shows messages
      // that neither participant has read yet.
      const { count } = await supabase
        .from("messages")
        .select("id", { count: "exact", head: true })
        .in("conversation_id", convoIds)
        .is("read_at", null);
      setUnreadMessages(count ?? 0);
    } else {
      const { count } = await supabase
        .from("messages")
        .select("id", { count: "exact", head: true })
        .in("conversation_id", convoIds)
        .neq("sender_id", profile.id)
        .is("read_at", null);
      setUnreadMessages(count ?? 0);
    }
  }, [profile]);

  useEffect(() => {
    loadUnread();
  }, [loadUnread]);

  // Realtime: listen for new messages and read receipts
  useEffect(() => {
    if (!profile) return;
    const supabase = createClient();

    const channel = supabase
      .channel("nav-unread")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "messages" },
        () => { loadUnread(); }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "inquiries" },
        () => { loadUnread(); }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [profile, loadUnread]);

  // Detect account deletion: heartbeat + visibility check + auth state change
  useEffect(() => {
    if (!profile) return;
    const supabase = createClient();

    async function checkAuth() {
      const { data: { user: currentUser } } = await supabase.auth.getUser();
      if (!currentUser) {
        forceLogout();
      }
    }

    // Realtime: if our profile row is deleted, force logout
    const channel = supabase
      .channel("nav-profile-watch")
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "profiles", filter: `id=eq.${profile.id}` },
        () => { forceLogout(); }
      )
      .subscribe();

    // Listen for auth state changes (token refresh failure = deleted user)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "TOKEN_REFRESHED") {
        // TOKEN_REFRESHED with no session means user was deleted
        supabase.auth.getSession().then(({ data: { session } }) => {
          if (!session) forceLogout();
        });
      }
    });

    // Check when tab becomes visible (not on a timer — realtime handles the rest)
    function handleVisibility() {
      if (document.visibilityState === "visible") {
        checkAuth();
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      supabase.removeChannel(channel);
      subscription.unsubscribe();
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [profile]);

  function forceLogout() {
    if (window.__loggingOut) return;
    window.__loggingOut = true;
    window.location.href = "/login";
  }

  async function handleLogout() {
    if (window.__loggingOut) return;
    window.__loggingOut = true;
    const supabase = createClient();
    try {
      await Promise.race([
        supabase.auth.signOut(),
        new Promise((resolve) => setTimeout(resolve, 2000)),
      ]);
    } catch {
      // Ignore errors — we're logging out regardless
    }
    window.location.href = "/login";
  }

  return (
    <>
    <header
      className={`sticky top-0 z-[60] transition-all duration-300 ${
        mobileOpen
          ? "bg-navy-900 border-b border-white/10"
          : transparent && !scrolled
            ? "bg-transparent border-b border-transparent"
            : "border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60"
      }`}
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
        <Link href="/" className="flex items-center">
          <img src={(isTransparentTop && !isTransparentDark) || mobileOpen ? "/logo-white.svg" : "/logo-color.svg"} alt="TutoringHive" className="h-[38px]" />
        </Link>
        <nav className="hidden items-center gap-6 md:flex">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={`relative text-sm transition-colors ${
                isTransparentTop && !isTransparentDark
                  ? pathname.startsWith(link.href)
                    ? "text-white font-medium"
                    : "text-white/70 hover:text-white"
                  : pathname.startsWith(link.href)
                    ? "text-foreground font-medium"
                    : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {link.label}
              {link.href === "/messages" && unreadMessages > 0 && (
                <span className="absolute -top-2 -right-4 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
                  {unreadMessages > 99 ? "99+" : unreadMessages}
                </span>
              )}
              {link.href === "/inbox" && unreadInbox > 0 && (
                <span className="absolute -top-2 -right-4 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
                  {unreadInbox > 99 ? "99+" : unreadInbox}
                  </span>
                )}
              </Link>
            ))}
          </nav>

        <div className="flex items-center gap-3">
          {nextCountdown && canJoinNext ? (
            /* Within 15 min or lesson active — green pill with countdown + Join inside */
            <div className={`flex items-center gap-1 rounded-full pl-2 pr-1 py-1 text-xs font-bold ${
              isLessonActive
                ? isTransparentTop && !isTransparentDark
                  ? "bg-white/90 text-purple-700"
                  : "bg-purple-700 text-white"
                : isTransparentTop && !isTransparentDark
                  ? "bg-white/90 text-green-700"
                  : "bg-green-700 text-white"
            }`}>
              <button
                type="button"
                onClick={() => setShowNextLessonModal(true)}
                className="flex items-center gap-1.5 pr-1.5 cursor-pointer"
              >
                <BellIcon />
                <span className="hidden sm:inline">
                  {isLessonActive ? "It\u2019s your lesson time!" : `Starts in ${nextCountdown}`}
                </span>
                <span className="sm:hidden">{nextCountdown === "Now" ? "Now" : nextCountdown}</span>
              </button>
              {nextLessonMeetingLink && (
                <a
                  href={nextLessonMeetingLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 rounded-full bg-black text-gold-400 hover:bg-black/90 pl-2 pr-2.5 py-1 text-xs font-bold transition-colors"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polygon points="23 7 16 12 23 17 23 7" /><rect x="1" y="5" width="15" height="14" rx="2" ry="2" /></svg>
                  <span className="hidden sm:inline">Join</span>
                </a>
              )}
            </div>
          ) : nextCountdown ? (
            /* More than 15 min away — pill with message inside */
            <button
              type="button"
              onClick={() => setShowNextLessonModal(true)}
              className="flex flex-col items-start rounded-xl pl-3 pr-3 py-1.5 text-xs font-bold transition-colors cursor-pointer bg-green-700 text-white hover:bg-green-800"
            >
              <span className="flex items-center gap-1.5">
                <BellIcon />
                <span className="hidden sm:inline">Next lesson in {nextCountdown}</span>
                <span className="sm:hidden">{nextCountdown}</span>
              </span>
              <span className="text-[10px] font-normal text-green-200 hidden sm:block">
                Join button appears 15 min before the lesson
              </span>
            </button>
          ) : (
            <Button variant="ghost" size="sm" className={`relative ${isTransparentTop && !isTransparentDark ? "text-white hover:bg-white/10 hover:text-white" : ""}`} render={<Link href="/notifications" />}>
              <BellIcon />
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger openOnHover delay={0} render={<button type="button" className={`group flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring ${isTransparentTop && !isTransparentDark ? "text-white" : ""}`} />}>
              <Avatar className="h-7 w-7">
                {profile?.avatar_url && <AvatarImage src={profile.avatar_url} alt={profile.full_name} />}
                <AvatarFallback className={`text-xs transition-colors ${isTransparentTop && !isTransparentDark ? "bg-white/20 text-white group-hover:bg-white/30" : "bg-primary text-primary-foreground group-hover:bg-primary/80"}`}>{initials}</AvatarFallback>
              </Avatar>
              <span className={`hidden text-sm md:inline transition-colors ${isTransparentTop && !isTransparentDark ? "text-white/80 group-hover:text-white" : "text-muted-foreground group-hover:text-foreground"}`}>{profile?.full_name ? `${profile.full_name.split(" ")[0]} ${profile.full_name.split(" ").slice(1).map((n) => n[0]).join("").toUpperCase()}.` : ""}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <div className="px-1.5 py-1">
                <p className="text-sm font-medium truncate">{profile?.full_name}</p>
                <p className="text-xs text-muted-foreground truncate">{user.email}</p>
              </div>
              {(profile?.role === "tutor" || profile?.role === "superadmin") && (
                <DropdownMenuItem onClick={() => router.push("/profile")}>
                  <span className="flex items-center justify-between w-full">
                    Profile
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${roleColors[profile.role] || ""}`}>
                      {profile.role === "superadmin" ? "Super Admin" : "Tutor"}
                    </span>
                  </span>
                </DropdownMenuItem>
              )}
              {profile?.role === "client" && (
                <DropdownMenuItem onClick={() => router.push("/settings")}>
                  Profile
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => router.push("/billing")}>
                Billing
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleLogout}>Log out</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {/* Hamburger / X morphing toggle */}
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className={`md:hidden relative w-5 h-5 transition-colors ${(isTransparentTop && !isTransparentDark) || mobileOpen ? "text-white hover:text-white/80" : "text-foreground hover:text-foreground/80"}`}
            aria-label="Toggle menu"
          >
            <span className={`absolute left-0 top-[4px] block h-0.5 w-5 bg-current transition-all duration-300 origin-center ${mobileOpen ? "translate-y-[5px] rotate-45" : ""}`} />
            <span className={`absolute left-0 top-[9px] block h-0.5 w-5 bg-current transition-opacity duration-300 ${mobileOpen ? "opacity-0" : ""}`} />
            <span className={`absolute left-0 top-[14px] block h-0.5 w-5 bg-current transition-all duration-300 origin-center ${mobileOpen ? "-translate-y-[5px] -rotate-45" : ""}`} />
          </button>
        </div>
      </div>

    </header>

    {/* Mobile fullscreen menu — portaled to body, slides below nav bar */}
    {mobileMounted && createPortal(
      <div
        ref={mobileMenuRef}
        className={`fixed inset-0 z-50 md:hidden flex flex-col pt-14 transition-transform duration-300 ease-in-out ${
          mobileVisible ? "translate-y-0" : "-translate-y-full"
        } bg-navy-900`}
        onTransitionEnd={() => { if (!mobileOpen) setMobileMounted(false); }}
      >
        <nav className="flex flex-col px-4 py-4 flex-1">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={`relative flex items-center justify-between rounded-md px-3 py-3.5 text-lg transition-colors ${
                pathname.startsWith(link.href)
                  ? "text-white font-medium bg-white/10"
                  : "text-white/80 hover:text-white hover:bg-white/5"
              }`}
            >
              {link.label}
              {link.href === "/messages" && unreadMessages > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-[11px] font-bold text-destructive-foreground">
                  {unreadMessages > 99 ? "99+" : unreadMessages}
                </span>
              )}
              {link.href === "/inbox" && unreadInbox > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-[11px] font-bold text-destructive-foreground">
                  {unreadInbox > 99 ? "99+" : unreadInbox}
                </span>
              )}
            </Link>
          ))}
        </nav>
      </div>,
      document.body
    )}

    {/* Next lesson detail modal */}
    <LessonDetailModal
      lessonId={showNextLessonModal ? nextLessonId : null}
      onClose={() => setShowNextLessonModal(false)}
    />
    </>
  );
}

function MenuIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="4" x2="20" y1="12" y2="12" />
      <line x1="4" x2="20" y1="6" y2="6" />
      <line x1="4" x2="20" y1="18" y2="18" />
    </svg>
  );
}

function XIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

function BellIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}
