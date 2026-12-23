"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavLinks({ items }: { items: [string, string][] }) {
  const path = usePathname();
  return (
    <nav className="flex flex-col gap-0.5 overflow-y-auto px-3">
      {items.map(([href, label]) => {
        const active = href === "/app" ? path === "/app" : path.startsWith(href);
        return (
          <Link key={href} href={href}
            className={`relative rounded-lg px-3 py-2 text-sm font-medium transition ${active ? "bg-white/10 text-white" : "text-brand-100/80 hover:bg-white/5 hover:text-white"}`}>
            {active && <span className="absolute inset-y-1.5 left-0 w-1 rounded-full bg-accent-500" />}
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
