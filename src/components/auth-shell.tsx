import Link from "next/link";

export function AuthShell({ title, subtitle, children, wide }: { title: string; subtitle?: React.ReactNode; children: React.ReactNode; wide?: boolean }) {
  return (
    <main className={`mx-auto flex min-h-screen flex-col justify-center px-6 py-10 ${wide ? "max-w-2xl" : "max-w-md"}`}>
      <Link href="/" className="mb-6 flex items-center gap-2 font-bold">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-white">M</span> Mind Masters
      </Link>
      <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
      {subtitle && <p className="mt-1 text-slate-600">{subtitle}</p>}
      <div className="card mt-6 p-5">{children}</div>
    </main>
  );
}
