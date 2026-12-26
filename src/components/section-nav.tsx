"use client";

import { useEffect, useState } from "react";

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
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActive(entry.target.id);
            break;
          }
        }
      },
      { rootMargin: "-80px 0px -60% 0px", threshold: 0 }
    );

    for (const id of allIds) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
  }, [sections]);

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

  return (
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
  );
}
