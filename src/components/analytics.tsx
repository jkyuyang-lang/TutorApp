"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import posthog from "posthog-js";

const POSTHOG_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY;
const POSTHOG_HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com";
const CLARITY_ID = process.env.NEXT_PUBLIC_CLARITY_ID;

let posthogInitialized = false;

function initPostHog() {
  if (posthogInitialized || !POSTHOG_KEY || typeof window === "undefined") return;
  posthog.init(POSTHOG_KEY, {
    api_host: POSTHOG_HOST,
    person_profiles: "identified_only",
    capture_pageview: false, // we capture manually on route change
    capture_pageleave: true,
  });
  posthogInitialized = true;
}

function initClarity() {
  if (!CLARITY_ID || typeof window === "undefined") return;
  // Avoid double-init
  if ((window as unknown as Record<string, unknown>).clarity) return;

  (function (c: Window & Record<string, unknown>, l: Document, a: string, r: string, i: string) {
    c[a] =
      c[a] ||
      function (...args: unknown[]) {
        (c[a] as { q?: unknown[][] }).q = (c[a] as { q?: unknown[][] }).q || [];
        (c[a] as { q: unknown[][] }).q.push(args);
      };
    const t = l.createElement("script") as HTMLScriptElement;
    t.async = true;
    t.src = "https://www.clarity.ms/tag/" + i;
    const y = l.getElementsByTagName("script")[0];
    y?.parentNode?.insertBefore(t, y);
  })(window as unknown as Window & Record<string, unknown>, document, "clarity", "script", CLARITY_ID);
}

export function Analytics() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Initialize on mount
  useEffect(() => {
    initPostHog();
    initClarity();
  }, []);

  // Capture page views on route change
  useEffect(() => {
    if (!POSTHOG_KEY || !posthogInitialized) return;
    const url = pathname + (searchParams.toString() ? `?${searchParams.toString()}` : "");
    posthog.capture("$pageview", { $current_url: url });
  }, [pathname, searchParams]);

  return null;
}
