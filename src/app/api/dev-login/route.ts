import { NextResponse, type NextRequest } from "next/server";
import { login } from "@/lib/auth";

/** Development-only shortcut used by smoke tests: /api/dev-login?email=teacher@ssv.demo */
export async function GET(req: NextRequest) {
  if (process.env.NODE_ENV === "production") return new NextResponse("Not found", { status: 404 });
  const email = req.nextUrl.searchParams.get("email") ?? "";
  const r = await login(email, "demo1234");
  if (!r.ok) return NextResponse.json({ ok: false }, { status: 401 });
  return NextResponse.redirect(new URL(req.nextUrl.searchParams.get("next") ?? "/app", req.url));
}
