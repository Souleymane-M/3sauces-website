import { NextResponse } from "next/server";
import { fermerSessionClient } from "@/lib/compte/cookie";

export async function POST() {
  await fermerSessionClient();
  return NextResponse.json({ ok: true });
}
