import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/get-session";
import { enregistrerReglages } from "@/lib/devis/devis";
import type { LieuFrais, Rib } from "@/lib/devis/types";

/** RIB et frais de livraison hors commune — patron uniquement. */
export async function POST(request: Request) {
  if (!(await requireRole(["patron"]))) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  const b = (await request.json().catch(() => null)) as { rib?: Rib; lieux?: LieuFrais[] } | null;
  if (!b?.rib || !Array.isArray(b.lieux) || b.lieux.some((l) => typeof l.nom !== "string" || !Number.isFinite(l.frais))) {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }
  try {
    await enregistrerReglages(b.rib, b.lieux);
  } catch (e) {
    console.error("[/api/devis/reglages]", e);
    return NextResponse.json({ error: "Impossible d'enregistrer." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
