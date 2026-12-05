import { NextResponse } from "next/server";
import { requireRoleMetier } from "@/lib/auth/get-session";
import { avancerCommandeRetrait, type ChoixRemiseScan } from "@/lib/retrait/commande-retrait";

/**
 * Scan du QR du bon de cuisine (sur place / à emporter) : « prête » (cuisine) ou « remise au client » (caissière).
 * Body : `{ code, action: "prete" | "remise", modePaiementReel?, paiements?, imprimerTicketClient? }`.
 */
export async function POST(request: Request) {
  const session = await requireRoleMetier(["cuisine", "comptoir"]);
  if (!session) {
    return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  }
  const body = (await request.json().catch(() => null)) as
    | { code?: string; action?: string; modePaiementReel?: string; paiements?: { mode?: string; montant?: number }[]; imprimerTicketClient?: boolean }
    | null;
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  if (!code || code.length > 100 || (body?.action !== "prete" && body?.action !== "remise")) {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  const roleMetier = session.rolesMetier.includes("comptoir") ? "comptoir" : "cuisine";
  const choix: ChoixRemiseScan = {
    modePaiementReel: body.modePaiementReel === "especes" || body.modePaiementReel === "cb" || body.modePaiementReel === "mixte" ? body.modePaiementReel : undefined,
    paiements: Array.isArray(body.paiements)
      ? body.paiements.filter((p) => (p.mode === "especes" || p.mode === "cb") && typeof p.montant === "number").map((p) => ({ mode: p.mode as "especes" | "cb", montant: p.montant as number }))
      : undefined,
    imprimerTicketClient: body.imprimerTicketClient === true,
  };

  try {
    await avancerCommandeRetrait(code, body.action === "prete" ? "pret" : "remis_au_client", session.profilId, roleMetier, choix);
    return NextResponse.json({ ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erreur inconnue.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
