"use client";

import { useState, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { StickyNav } from "@/components/sticky-nav";

const navLinks = [
  { href: "#hero-search", label: "Find a Tutor" },
  { href: "#faq", label: "How Lessons Work" },
  { href: "#faq", label: "FAQs" },
  { href: "#become-tutor", label: "Become a Tutor" },
  { href: "#about", label: "About Us" },
];

export function PublicNav() {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);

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

  const handleTransitionEnd = useCallback(() => {
    if (!open) setMounted(false);
  }, [open]);

  return (
    <>
      {/* Nav bar — z-[70] so it stays above the sliding panel */}
      <StickyNav>
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <span className={`text-lg font-bold text-white tracking-tight transition-opacity duration-300 ${open ? "opacity-0" : ""}`}>TutorApp</span>
          <nav className="hidden items-center gap-8 md:flex">
            {navLinks.map((link) => (
              <a key={link.label} href={link.href} className="text-sm text-white/70 hover:text-white transition-colors">
                {link.label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-3">
            <Link href="/login" className={`text-sm text-white/80 hover:text-white transition-opacity duration-300 ${open ? "opacity-0 pointer-events-none" : ""}`}>Log in</Link>
            <div className={`transition-opacity duration-300 ${open ? "opacity-0 pointer-events-none" : ""}`}>
              <Button size="sm" className="bg-gold-400 text-navy-900 hover:bg-gold-300 font-semibold" render={<Link href="/signup" />}>Sign up</Button>
            </div>
            {/* Hamburger / X toggle — single button that morphs */}
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="md:hidden relative w-5 h-5 text-white hover:text-white/80 transition-colors"
              aria-label="Toggle menu"
            >
              <span className={`absolute left-0 top-[4px] block h-0.5 w-5 bg-current transition-all duration-300 origin-center ${open ? "translate-y-[5px] rotate-45" : ""}`} />
              <span className={`absolute left-0 top-[9px] block h-0.5 w-5 bg-current transition-opacity duration-300 ${open ? "opacity-0" : ""}`} />
              <span className={`absolute left-0 top-[14px] block h-0.5 w-5 bg-current transition-all duration-300 origin-center ${open ? "-translate-y-[5px] -rotate-45" : ""}`} />
            </button>
          </div>
        </div>
      </StickyNav>

      {/* Sliding panel — below the nav bar, no header row */}
      {mounted && createPortal(
        <div
          className={`fixed inset-0 z-50 md:hidden bg-navy-900 flex flex-col pt-16 transition-transform duration-300 ease-in-out ${
            visible ? "translate-y-0" : "-translate-y-full"
          }`}
          onTransitionEnd={handleTransitionEnd}
        >
          <nav className="flex flex-col px-6 py-4 flex-1">
            {navLinks.map((link) => (
              <a
                key={link.label}
                href={link.href}
                onClick={() => setOpen(false)}
                className="rounded-md px-3 py-3.5 text-lg text-white/80 hover:text-white hover:bg-white/5 transition-colors"
              >
                {link.label}
              </a>
            ))}
          </nav>
          <div className="px-6 py-6 border-t border-white/10 flex flex-col gap-3">
            <Link href="/login" onClick={() => setOpen(false)} className="text-center text-sm text-white/80 hover:text-white transition-colors py-2">
              Log in
            </Link>
            <Button size="md" className="w-full bg-gold-400 text-navy-900 hover:bg-gold-300 font-semibold" render={<Link href="/signup" onClick={() => setOpen(false)} />}>
              Sign up
            </Button>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
