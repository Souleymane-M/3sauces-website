import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/get-session";
import { listerCommandesAnciennesNonTraitees } from "@/lib/cuisine/commandes";

/** Commandes des jours précédents restées non terminées, retirées de la caisse (lecture seule, patron). */
export async function GET() {
  const session = await requireRole(["patron"]);
  if (!session) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  try {
    return NextResponse.json({ commandes: await listerCommandesAnciennesNonTraitees() });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Chargement impossible." }, { status: 500 });
  }
}
