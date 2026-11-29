"use client";

import { useState, useRef, useEffect } from "react";

export function FaqItemClient({ question, answer }: { question: string; answer: string }) {
  const [open, setOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | "auto">(0);

  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;

    if (open) {
      // Measure and animate to full height
      setHeight(el.scrollHeight);
    } else {
      if (height === "auto") {
        // Snap to current pixel height first, then animate to 0 on next frame
        setHeight(el.scrollHeight);
        requestAnimationFrame(() => {
          requestAnimationFrame(() => setHeight(0));
        });
      } else {
        setHeight(0);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function handleTransitionEnd() {
    if (open) setHeight("auto");
  }

  return (
    <div className="rounded-xl bg-navy-800 ring-1 ring-white/10 px-6 py-4">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full cursor-pointer items-center justify-between font-medium text-white text-left"
      >
        {question}
        <span className={`ml-4 shrink-0 text-gold-300/60 transition-transform duration-300 ${open ? "rotate-180" : ""}`}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </button>
      <div
        ref={contentRef}
        className="overflow-hidden transition-[height] duration-300 ease-in-out"
        style={{ height: height === "auto" ? "auto" : height }}
        onTransitionEnd={handleTransitionEnd}
      >
        <p className="pt-3 text-sm text-gold-100/60 leading-relaxed">{answer}</p>
      </div>
    </div>
  );
}
