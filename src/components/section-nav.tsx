"use client";

import { useEffect, useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface Section {
  id: string;
  label: string;
  children?: { id: string; label: string }[];
}

interface SectionNavProps {
  sections: Section[];
}

export function SectionNav({ sections }: SectionNavProps) {
  const allIds = sections.flatMap((s) =>
    s.children ? s.children.map((c) => c.id) : [s.id]
  );
  const [active, setActive] = useState(allIds[0] ?? "");

  useEffect(() => {
    const visibleIds = new Set<string>();
    const observedIds = new Set<string>();

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            visibleIds.add(entry.target.id);
          } else {
            visibleIds.delete(entry.target.id);
          }
        }
        // Pick the first visible section in document order
        for (const id of allIds) {
          if (visibleIds.has(id)) {
            setActive(id);
            return;
          }
        }
      },
      { rootMargin: "-80px 0px -60% 0px", threshold: 0 }
    );

    function observeAll() {
      for (const id of allIds) {
        if (observedIds.has(id)) continue;
        const el = document.getElementById(id);
        if (el) {
          intersectionObserver.observe(el);
          observedIds.add(id);
        }
      }
    }

    observeAll();

    // Re-check for newly mounted elements
    const mutationObserver = new MutationObserver(() => {
      if (observedIds.size < allIds.length) observeAll();
    });
    mutationObserver.observe(document.body, { childList: true, subtree: true });

    return () => {
      intersectionObserver.disconnect();
      mutationObserver.disconnect();
    };
  }, [sections]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleClick(id: string) {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      setActive(id);
    }
  }

  // Check if a parent's children contain the active section
  function isParentActive(s: Section) {
    return s.children?.some((c) => c.id === active) ?? false;
  }

  // Flat list for the mobile dropdown
  const flatSections = sections.flatMap((s) =>
    s.children
      ? s.children.map((c) => ({ id: c.id, label: `${s.label} — ${c.label}` }))
      : [{ id: s.id, label: s.label }]
  );

  const activeLabel = flatSections.find((s) => s.id === active)?.label ?? "";

  return (
    <>
      {/* Mobile: top dropdown */}
      <div className="lg:hidden sticky top-16 z-10 -mx-4 sm:-mx-6 px-4 sm:px-6 py-2 bg-background">
        <Select value={active} onValueChange={handleClick}>
          <SelectTrigger className="w-full">
            <SelectValue>{activeLabel}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {flatSections.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Desktop: left sidebar */}
      <nav className="hidden lg:block sticky top-20 w-44 shrink-0 self-start space-y-1">
        {sections.map((s) =>
          s.children ? (
            <div key={s.id}>
              <button
                type="button"
                onClick={() => handleClick(s.children![0].id)}
                className={`block w-full text-left rounded-md px-3 py-1.5 text-sm transition-colors ${
                  isParentActive(s)
                    ? "text-foreground font-medium"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                }`}
              >
                {s.label}
              </button>
              {isParentActive(s) && (
                <div className="ml-3 space-y-0.5 mt-0.5">
                  {s.children.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleClick(c.id)}
                      className={`block w-full text-left rounded-md px-3 py-1 text-xs transition-colors ${
                        active === c.id
                          ? "text-foreground font-medium"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <button
              key={s.id}
              type="button"
              onClick={() => handleClick(s.id)}
              className={`block w-full text-left rounded-md px-3 py-1.5 text-sm transition-colors ${
                active === s.id
                  ? "text-foreground font-medium"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
              }`}
            >
              {s.label}
            </button>
          )
        )}
      </nav>
    </>
  );
}
