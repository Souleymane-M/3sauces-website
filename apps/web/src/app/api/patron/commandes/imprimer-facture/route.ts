import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/get-session";
import { demanderFacture } from "@/lib/caisse/nouvelles-commandes";

/** Imprime une facture (ticket 80 mm) au nom d'un client, depuis /patron (onglet « Commandes »). Réservé au patron. */
export async function POST(request: Request) {
  const session = await requireRole(["patron"]);
  if (!session) {
    return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { commandeId?: string; nom?: string } | null;
  if (!body?.commandeId || typeof body.commandeId !== "string" || typeof body.nom !== "string") {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  try {
    await demanderFacture(body.commandeId, body.nom);
    return NextResponse.json({ ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erreur inconnue.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
