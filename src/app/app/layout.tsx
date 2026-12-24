import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, type Role } from "@/lib/auth";
import { aiProvider, PROVIDER_LABEL } from "@/lib/ai";
import { logoutAction } from "../login/actions";
import { NavLinks } from "./nav";
import { Logo } from "@/components/logo";
import { InstallButton } from "@/components/pwa";

const NAV: Record<Role, [string, string][]> = {
  management: [["/app/overview", "Overview"], ["/app/heatmap", "Gap heatmap"], ["/app/assessments", "Assessments"], ["/app/exams", "Examinations"], ["/app/timetable", "Timetable"], ["/app/staff-leave", "Staff leave"], ["/app/substitutions", "Substitutions"], ["/app/checkin", "Class attendance"], ["/app/calendar", "Calendar"], ["/app/compliance", "Compliance"], ["/app/admissions", "Admissions"], ["/app/fees", "Fees"], ["/app/fee-structures", "Fee structures"], ["/app/notices", "Notices"], ["/app/notifications", "Message log"], ["/app/admin", "Administration"], ["/app/settings", "Settings & safety"]],
  principal: [["/app/overview", "Overview"], ["/app/heatmap", "Gap heatmap"], ["/app/assessments", "Assessments"], ["/app/assignments", "Assignments"], ["/app/exams", "Examinations"], ["/app/timetable", "Timetable"], ["/app/attendance", "Attendance"], ["/app/checkin", "Class attendance"], ["/app/leave", "Student leave"], ["/app/staff-leave", "Staff leave"], ["/app/substitutions", "Substitutions"], ["/app/compliance", "Compliance"], ["/app/admissions", "Admissions"], ["/app/fees", "Fees"], ["/app/fee-structures", "Fee structures"], ["/app/notices", "Notices"], ["/app/calendar", "Calendar"], ["/app/messages", "Parent messages"], ["/app/tutor-logs", "Tutor logs"], ["/app/notifications", "Message log"], ["/app/admin", "Administration"], ["/app/settings", "Settings & safety"]],
  hod: [["/app/overview", "Overview"], ["/app/heatmap", "Gap heatmap"], ["/app/assessments", "Assessments"], ["/app/assignments", "Assignments"], ["/app/exams", "Examinations"], ["/app/timetable", "Timetable"], ["/app/checkin", "Class attendance"], ["/app/calendar", "Calendar"], ["/app/compliance", "CO-PO attainment"], ["/app/syllabus", "Syllabus coverage"], ["/app/notices", "Notices"], ["/app/tutor-logs", "Tutor logs"], ["/app/admin", "Administration"], ["/app/staff-leave", "My leave"], ["/app/settings", "Settings"]],
  teacher: [["/app", "Home"], ["/app/materials", "PDF → Quiz"], ["/app/questions", "Question bank"], ["/app/assessments", "Tests"], ["/app/assignments", "Assignments"], ["/app/exams", "Exam marks"], ["/app/heatmap", "Gap heatmap"], ["/app/copilot", "Co-Pilot"], ["/app/attendance", "Attendance"], ["/app/checkin", "Class attendance"], ["/app/timetable", "Timetable"], ["/app/leave", "Student leave"], ["/app/staff-leave", "My leave"], ["/app/messages", "Parent messages"], ["/app/syllabus", "Syllabus coverage"], ["/app/notices", "Notices"], ["/app/calendar", "Calendar"], ["/app/tutor-logs", "Tutor logs"], ["/app/notifications", "Alerts"], ["/app/settings", "Settings"]],
  student: [["/app", "Home"], ["/app/checkin", "Class attendance"], ["/app/assessments", "My tests"], ["/app/assignments", "Assignments"], ["/app/timetable", "Timetable"], ["/app/calendar", "Calendar"], ["/app/practice", "Adaptive practice"], ["/app/tutor", "AI tutor"], ["/app/notices", "Notices"], ["/app/settings", "Settings"]],
  parent: [["/app", "My child"], ["/app/assignments", "Homework"], ["/app/exams", "Exams & results"], ["/app/timetable", "Timetable"], ["/app/calendar", "Calendar"], ["/app/leave", "Leave"], ["/app/my-fees", "Fees"], ["/app/messages", "Message teachers"], ["/app/notices", "Notices"], ["/app/notifications", "School alerts"], ["/app/settings", "Settings"]],
};

const ROLE_LABEL: Record<Role, string> = {
  management: "Management", principal: "Principal", hod: "HOD", teacher: "Faculty", student: "Student", parent: "Parent",
};

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  if (u.mustChangePassword) redirect("/account/password");
  const ai = aiProvider();
  // class self check-in only appears where the institution has switched it on (colleges by default)
  const nav = NAV[u.role].filter(([href]) => href !== "/app/checkin" || u.selfCheckin);
  return (
    <div className="flex min-h-screen">
      <aside className="no-print sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-brand-800 text-brand-50 md:flex">
        <Link href="/app" className="px-5 pb-4 pt-5">
          <Logo tone="paper" sub={u.institutionName} />
        </Link>
        <div className="mx-5 mb-3 border-t border-white/10" />
        <NavLinks items={nav} />
        <div className="mt-auto m-3 rounded-xl bg-white/5 p-3 text-sm">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent-500 font-display text-sm font-semibold text-slate-900">
              {u.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase()}
            </span>
            <div className="min-w-0">
              <div className="truncate font-semibold text-white">{u.name}</div>
              <div className="truncate text-xs text-brand-100/70">{ROLE_LABEL[u.role]}{u.email ? ` · ${u.email}` : ""}</div>
            </div>
          </div>
          <div className="mt-2.5 flex items-center gap-1.5 text-xs text-brand-100/70" title="AI provider">
            <span className={`h-1.5 w-1.5 rounded-full ${ai.name === "offline" ? "bg-accent-400" : "bg-emerald-400"}`} />
            {ai.name === "offline" ? "AI: offline mode" : `AI: ${PROVIDER_LABEL[ai.name]}`}
          </div>
          <InstallButton className="mt-3 w-full" />
          <form action={logoutAction} className="mt-2">
            <button className="btn w-full bg-white/10 text-white hover:bg-white/20">Sign out</button>
          </form>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <div className="no-print flex items-center justify-between bg-brand-800 px-4 py-3 md:hidden">
          <Link href="/app"><Logo tone="paper" /></Link>
          <div className="flex items-center gap-1"><InstallButton className="!px-2.5 !py-1 text-xs" /><form action={logoutAction}><button className="btn text-brand-50 hover:bg-white/10">Sign out</button></form></div>
        </div>
        <div className="no-print flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-2 py-2 md:hidden">
          {nav.map(([href, label]) => (
            <Link key={href} href={href} className="whitespace-nowrap rounded-md px-2 py-1 text-sm text-slate-700 hover:bg-slate-100">{label}</Link>
          ))}
        </div>
        <main className="mx-auto max-w-7xl px-4 py-6 md:px-8">{children}</main>
      </div>
    </div>
  );
}
