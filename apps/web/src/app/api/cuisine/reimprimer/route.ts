import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/get-session";
import { demanderReimpressionChoisie, type ChoixReimpression } from "@/lib/caisse/nouvelles-commandes";

/** Ticket perdu/abîmé — redemande l'impression : les 2 tickets, le ticket client seul ou le bon de cuisine seul (cf. `demanderReimpressionChoisie`). */
export async function POST(request: Request) {
  const session = await requireRole(["employe"]);
  if (!session) {
    return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { commandeId?: string; choix?: string } | null;
  if (!body?.commandeId || typeof body.commandeId !== "string") {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  try {
    const choix: ChoixReimpression = body.choix === "client" || body.choix === "cuisine" ? body.choix : "les_deux";
    await demanderReimpressionChoisie(body.commandeId, choix);
    return NextResponse.json({ ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erreur inconnue.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
