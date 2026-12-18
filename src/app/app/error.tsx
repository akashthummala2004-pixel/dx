"use client";

import { useEffect } from "react";

export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  const digest = (error as { digest?: string })?.digest;
  return (
    <div className="mx-auto max-w-lg py-16 text-center">
      <h2 className="text-xl font-bold">Something went wrong</h2>
      <p className="mt-2 text-slate-600">The page couldn&apos;t load. Your data is safe. Please try again; if it keeps happening, share the reference below with support.</p>
      {digest && <p className="mt-2 font-mono text-xs text-slate-500">Reference: {digest}</p>}
      <button className="btn-primary mt-4" onClick={() => retry()}>Try again</button>
    </div>
  );
}
