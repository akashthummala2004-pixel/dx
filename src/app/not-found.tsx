import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-lg py-24 text-center">
      <h1 className="text-2xl font-bold">Page not found</h1>
      <p className="mt-2 text-slate-600">It may have been moved, or you may not have access to it.</p>
      <Link href="/app" className="btn-primary mt-4">Go to dashboard</Link>
    </main>
  );
}
