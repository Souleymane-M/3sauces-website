import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/get-session";
import { demanderTicketClientSeul } from "@/lib/caisse/nouvelles-commandes";

/** Imprime le ticket client d'une commande à l'imprimante du restaurant, depuis /patron (onglet « Commandes »). Réservé au patron. */
export async function POST(request: Request) {
  const session = await requireRole(["patron"]);
  if (!session) {
    return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { commandeId?: string } | null;
  if (!body?.commandeId || typeof body.commandeId !== "string") {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  try {
    await demanderTicketClientSeul(body.commandeId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erreur inconnue.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
