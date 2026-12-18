import { Tabs } from "@/components/ui";
import type { User } from "@/lib/auth";

export function AdminTabs({ u, active }: { u: User; active: string }) {
  const items = [
    { key: "setup", label: "Setup", href: "/app/admin" },
    { key: "structure", label: u.institutionKind === "college" ? "Departments & sections" : "Branches & sections", href: "/app/admin/structure" },
    { key: "subjects", label: "Subjects & syllabus", href: "/app/admin/subjects" },
    { key: "staff", label: "Staff", href: "/app/admin/staff" },
    { key: "students", label: "Students & parents", href: "/app/admin/students" },
    { key: "assignments", label: "Teaching assignments", href: "/app/admin/assignments" },
    ...(u.institutionKind === "college" ? [{ key: "outcomes", label: "Program outcomes", href: "/app/admin/outcomes" }] : []),
    ...(u.role === "management" ? [{ key: "institution", label: "Institution & payments", href: "/app/admin/institution" }] : []),
  ];
  return <Tabs items={items} active={active} />;
}
