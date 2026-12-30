import { NextResponse } from "next/server";
import { activerCompte } from "@/lib/compte/fiche";
import { ouvrirSessionClient } from "@/lib/compte/cookie";

/** « Termine ta fiche » : active le compte depuis le lien reçu par WhatsApp et connecte le client. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { jeton?: string; prenom?: string; nom?: string; profil?: string; email?: string; motDePasse?: string } | null;
  if (typeof body?.jeton !== "string" || typeof body.prenom !== "string" || typeof body.nom !== "string" || typeof body.motDePasse !== "string") {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }
  const resultat = await activerCompte(body.jeton, {
    prenom: body.prenom,
    nom: body.nom,
    profil: body.profil,
    email: typeof body.email === "string" ? body.email : "",
    motDePasse: body.motDePasse,
  });
  if (!resultat.ok) return NextResponse.json({ error: resultat.erreur }, { status: 400 });
  await ouvrirSessionClient(resultat.telephone);
  return NextResponse.json({ ok: true });
}
