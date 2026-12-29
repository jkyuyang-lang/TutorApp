"use client";

import { useState, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";

const navLinks = [
  { href: "/#hero-search", label: "Find a Tutor" },
  { href: "/#faq", label: "How Lessons Work" },
  { href: "/apply", label: "Become a Tutor" },
  { href: "/#about", label: "About Us" },
];

export function PublicShellNav({ transparent }: { transparent?: boolean }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Build redirect param from current URL (for login/signup links)
  const currentUrl = pathname + (searchParams.toString() ? `?${searchParams.toString()}` : "");
  const skipRedirect = pathname === "/" || pathname === "/login" || pathname === "/signup";
  const loginHref = skipRedirect ? "/login" : `/login?redirect=${encodeURIComponent(currentUrl)}`;
  const signupHref = skipRedirect ? "/signup" : `/signup?redirect=${encodeURIComponent(currentUrl)}`;

  useEffect(() => {
    if (!transparent) return;
    function handleScroll() {
      setScrolled(window.scrollY > 10);
    }
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [transparent]);

  useEffect(() => {
    if (open) {
      setMounted(true);
      document.body.style.overflow = "hidden";
      requestAnimationFrame(() => {
        requestAnimationFrame(() => setVisible(true));
      });
    } else {
      setVisible(false);
      document.body.style.overflow = "";
    }
    return () => { document.body.style.overflow = ""; };
  }, [open]);

  const isTransparentTop = transparent && !scrolled;

  const handleTransitionEnd = useCallback(() => {
    if (!open) setMounted(false);
  }, [open]);

  return (
    <>
      <header className={`${transparent ? "" : "sticky top-0"} z-[60] transition-all duration-300 ${open ? "bg-navy-900 border-b border-white/10" : isTransparentTop ? "bg-transparent border-b border-transparent" : "border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60"}`}>
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-6">
          <Link href="/" className={`flex items-center transition-opacity duration-300 ${open ? "opacity-0" : ""}`}>
            <img src={open ? "/logo-white.svg" : "/logo-color.svg"} alt="TutoringHive" className="h-[38px]" />
          </Link>
          <nav className="hidden items-center gap-6 md:flex">
            {navLinks.map((link) => (
              <Link key={link.label} href={link.href} className="text-sm text-muted-foreground hover:text-foreground transition-colors">
                {link.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-3">
            <Link href={loginHref} className={`text-sm text-muted-foreground hover:text-foreground transition-opacity duration-300 ${open ? "opacity-0 pointer-events-none" : ""}`}>
              Log in
            </Link>
            <div className={`transition-opacity duration-300 ${open ? "opacity-0 pointer-events-none" : ""}`}>
              <Button size="sm" render={<Link href={signupHref} />}>Sign up</Button>
            </div>
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className={`md:hidden relative w-5 h-5 transition-colors ${open ? "text-white hover:text-white/80" : "text-foreground hover:text-foreground/80"}`}
              aria-label="Toggle menu"
            >
              <span className={`absolute left-0 top-[4px] block h-0.5 w-5 bg-current transition-all duration-300 origin-center ${open ? "translate-y-[5px] rotate-45" : ""}`} />
              <span className={`absolute left-0 top-[9px] block h-0.5 w-5 bg-current transition-opacity duration-300 ${open ? "opacity-0" : ""}`} />
              <span className={`absolute left-0 top-[14px] block h-0.5 w-5 bg-current transition-all duration-300 origin-center ${open ? "-translate-y-[5px] -rotate-45" : ""}`} />
            </button>
          </div>
        </div>
      </header>

      {mounted && createPortal(
        <div
          className={`fixed inset-0 z-50 md:hidden bg-navy-900 flex flex-col pt-14 transition-transform duration-300 ease-in-out ${
            visible ? "translate-y-0" : "-translate-y-full"
          }`}
          onTransitionEnd={handleTransitionEnd}
        >
          <nav className="flex flex-col px-6 py-4 flex-1">
            {navLinks.map((link) => (
              <Link
                key={link.label}
                href={link.href}
                onClick={() => setOpen(false)}
                className="rounded-md px-3 py-3.5 text-lg text-white/80 hover:text-white hover:bg-white/5 transition-colors"
              >
                {link.label}
              </Link>
            ))}
          </nav>
          <div className="px-6 py-6 border-t border-white/10 flex flex-col gap-3">
            <Link href={loginHref} onClick={() => setOpen(false)} className="text-center text-sm text-white/80 hover:text-white transition-colors py-2">
              Log in
            </Link>
            <Button size="md" className="w-full bg-gold-400 text-navy-900 hover:bg-gold-300 font-semibold" render={<Link href={signupHref} onClick={() => setOpen(false)} />}>
              Sign up
            </Button>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
