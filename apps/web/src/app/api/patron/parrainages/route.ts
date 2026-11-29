import { NextResponse } from "next/server";
import { requireRoleMetier } from "@/lib/auth/get-session";
import { chargerParrainages } from "@/lib/patron/parrainages";

export async function GET() {
  const session = await requireRoleMetier(["patron"]);
  if (!session) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  try {
    return NextResponse.json({ etat: await chargerParrainages() }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erreur inconnue." }, { status: 500 });
  }
}
