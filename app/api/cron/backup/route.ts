import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { runAutomatedBackup } from "@/lib/backup";

export const dynamic = "force-dynamic";

function verifyCronSecret(authorizationHeader: string | null): boolean {
  const secret = process.env.CRON_SECRET || process.env.MONITORING_SECRET;
  if (!secret || secret.length < 16 || !authorizationHeader) return false;
  const expected = `Bearer ${secret}`;
  if (Buffer.byteLength(authorizationHeader) !== Buffer.byteLength(expected)) return false;
  return timingSafeEqual(Buffer.from(authorizationHeader), Buffer.from(expected));
}

export async function GET(request: Request) {
  if (!verifyCronSecret(request.headers.get("authorization"))) {
    return NextResponse.json(
      { status: "unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const summary = await runAutomatedBackup({
      trigger: "SCHEDULED_CRON",
      actor: "system",
      actorName: "Scheduled Cron Backup",
      sendEmail: true,
    });
    return NextResponse.json(
      { status: "ok", backup: summary },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    console.error("Scheduled fleet backup failed.");
    return NextResponse.json(
      { status: "error" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
