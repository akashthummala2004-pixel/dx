import { NextResponse } from "next/server";
import { driverKind, system } from "@/lib/db";
import { aiProvider } from "@/lib/ai";

export async function GET() {
  try {
    const kind = await driverKind();
    const counts = await system((tx) =>
      tx.one<{ institutions: number; users: number; questions: number }>(
        `select (select count(*) from institutions)::int as institutions, (select count(*) from users)::int as users,
                (select count(*) from questions)::int as questions`,
      ),
    );
    return NextResponse.json({ ok: true, database: kind, ai: aiProvider(), counts });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
