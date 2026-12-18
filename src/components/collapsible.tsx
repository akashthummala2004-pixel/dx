"use client";

import { useState } from "react";

/** <details> whose open state survives server re-renders (e.g. after a server action revalidates). */
export function Collapsible({ summary, initiallyOpen = false, className = "", children }: {
  summary: React.ReactNode; initiallyOpen?: boolean; className?: string; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <details className={className} open={open} suppressHydrationWarning onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer font-semibold">{summary}</summary>
      {children}
    </details>
  );
}
