import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/get-session";
import { chargerDevis, enregistrerPaiementDevis } from "@/lib/devis/devis";
import { acompte, reste } from "@/lib/devis/types";

/** « Acompte reçu » / « Payée » : paiements que le site ne voit pas (comptoir, virement). Caisse et patron. */
export async function POST(request: Request) {
  const session = await requireRole(["employe"]);
  if (!session) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  const b = (await request.json().catch(() => null)) as { id?: string; quoi?: string; moyen?: string } | null;
  const devis = b?.id ? await chargerDevis(b.id) : null;
  const moyen = b?.moyen;
  if (!devis || (b?.quoi !== "acompte" && b?.quoi !== "solde") || (moyen !== "especes" && moyen !== "cb" && moyen !== "virement")) return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  if (b.quoi === "acompte" && devis.paye > 0) return NextResponse.json({ error: "L'acompte est déjà noté." }, { status: 400 });
  if (reste(devis) <= 0) return NextResponse.json({ error: "Déjà payé." }, { status: 400 });
  try {
    await enregistrerPaiementDevis(devis.id, b.quoi === "acompte" ? acompte(devis.total) : reste(devis), moyen, null, session.profilId);
  } catch (e) {
    console.error("[/api/devis/equipe]", e);
    return NextResponse.json({ error: "Impossible d'enregistrer, rechargez la page." }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
