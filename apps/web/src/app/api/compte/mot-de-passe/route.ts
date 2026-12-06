import { NextResponse } from "next/server";
import { definirMotDePasse } from "@/lib/compte/compte";
import { ouvrirSessionClient } from "@/lib/compte/cookie";

/** Choix du mot de passe depuis le lien reçu par e-mail : définit le mot de passe, confirme l'e-mail et connecte le client. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { jeton?: string; motDePasse?: string } | null;
  if (typeof body?.jeton !== "string" || typeof body.motDePasse !== "string") return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  const resultat = await definirMotDePasse(body.jeton, body.motDePasse);
  if (!resultat.ok) return NextResponse.json({ error: resultat.erreur }, { status: 400 });
  await ouvrirSessionClient(resultat.telephone);
  return NextResponse.json({ ok: true });
}
