import { NextResponse } from "next/server";
import { getClientConnecte } from "@/lib/compte/get-client";
import { modifierIdentite } from "@/lib/compte/compte";

/** Modifier son prénom et son nom — réservé au client connecté. */
export async function POST(request: Request) {
  const client = await getClientConnecte();
  if (!client) return NextResponse.json({ error: "Connecte-toi d'abord." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { prenom?: string; nom?: string } | null;
  if (typeof body?.prenom !== "string" || typeof body.nom !== "string") return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  const resultat = await modifierIdentite(client.telephone, body.prenom, body.nom);
  return resultat.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: resultat.erreur }, { status: 400 });
}
