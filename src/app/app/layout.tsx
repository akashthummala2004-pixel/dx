import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, type Role } from "@/lib/auth";
import { aiProvider } from "@/lib/ai";
import { logoutAction } from "../login/actions";
import { NavLinks } from "./nav";

const NAV: Record<Role, [string, string][]> = {
  management: [["/app/overview", "Overview"], ["/app/heatmap", "Gap heatmap"], ["/app/assessments", "Assessments"], ["/app/compliance", "Compliance"], ["/app/fees", "Fees"], ["/app/notices", "Notices"], ["/app/notifications", "Message log"], ["/app/admin", "Administration"], ["/app/settings", "Settings & safety"]],
  principal: [["/app/overview", "Overview"], ["/app/heatmap", "Gap heatmap"], ["/app/assessments", "Assessments"], ["/app/compliance", "Compliance"], ["/app/fees", "Fees"], ["/app/notices", "Notices"], ["/app/tutor-logs", "Tutor logs"], ["/app/notifications", "Message log"], ["/app/admin", "Administration"], ["/app/settings", "Settings & safety"]],
  hod: [["/app/overview", "Overview"], ["/app/heatmap", "Gap heatmap"], ["/app/assessments", "Assessments"], ["/app/compliance", "CO-PO attainment"], ["/app/syllabus", "Syllabus coverage"], ["/app/notices", "Notices"], ["/app/tutor-logs", "Tutor logs"], ["/app/admin", "Administration"], ["/app/settings", "Settings"]],
  teacher: [["/app", "Home"], ["/app/materials", "PDF → Quiz"], ["/app/questions", "Question bank"], ["/app/assessments", "Assessments"], ["/app/heatmap", "Gap heatmap"], ["/app/copilot", "Co-Pilot"], ["/app/attendance", "Attendance"], ["/app/syllabus", "Syllabus coverage"], ["/app/notices", "Notices"], ["/app/tutor-logs", "Tutor logs"], ["/app/notifications", "Alerts"], ["/app/settings", "Settings"]],
  student: [["/app", "Home"], ["/app/assessments", "My tests"], ["/app/practice", "Adaptive practice"], ["/app/tutor", "AI tutor"], ["/app/notices", "Notices"], ["/app/settings", "Settings"]],
  parent: [["/app", "My child"], ["/app/notices", "Notices"], ["/app/notifications", "Messages"], ["/app/settings", "Settings"]],
};

const ROLE_LABEL: Record<Role, string> = {
  management: "Management", principal: "Principal", hod: "HOD", teacher: "Faculty", student: "Student", parent: "Parent",
};

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  if (u.mustChangePassword) redirect("/account/password");
  const ai = aiProvider();
  return (
    <div className="flex min-h-screen">
      <aside className="no-print sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
        <Link href="/app" className="flex items-center gap-2 px-4 py-4 font-bold">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-white">M</span>
          <span className="leading-tight">Mind Masters<span className="block text-xs font-normal text-slate-500">{u.institutionName}</span></span>
        </Link>
        <NavLinks items={NAV[u.role]} />
        <div className="mt-auto border-t border-slate-100 p-4 text-sm">
          <div className="font-medium">{u.name}</div>
          <div className="text-xs text-slate-500">{ROLE_LABEL[u.role]} · {u.email}</div>
          <div className="mt-2 text-xs text-slate-500" title="AI provider">
            AI: <span className={ai.name === "offline" ? "text-amber-700" : "text-emerald-700"}>{ai.name === "offline" ? "offline mode" : `${ai.name} · ${ai.model}`}</span>
          </div>
          <form action={logoutAction} className="mt-3">
            <button className="btn-secondary w-full">Sign out</button>
          </form>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <div className="no-print flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 md:hidden">
          <Link href="/app" className="font-bold">Mind Masters</Link>
          <form action={logoutAction}><button className="btn-ghost">Sign out</button></form>
        </div>
        <div className="no-print flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-2 py-2 md:hidden">
          {NAV[u.role].map(([href, label]) => (
            <Link key={href} href={href} className="whitespace-nowrap rounded-md px-2 py-1 text-sm text-slate-700 hover:bg-slate-100">{label}</Link>
          ))}
        </div>
        <main className="mx-auto max-w-7xl px-4 py-6 md:px-8">{children}</main>
      </div>
    </div>
  );
}
