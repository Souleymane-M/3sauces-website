import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { demanderLienCompte } from "@/lib/compte/compte";

/** « Créer mon compte » / « Mot de passe oublié » : envoie le lien pour choisir son mot de passe. Body : `{ identifiant, email? }`. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { identifiant?: string; email?: string } | null;
  const identifiant = typeof body?.identifiant === "string" ? body.identifiant.trim() : "";
  if (!identifiant || identifiant.length > 120) return NextResponse.json({ error: "Indique ton numéro de téléphone ou ton e-mail." }, { status: 400 });
  const ip = (await headers()).get("x-forwarded-for") ?? "local";
  const resultat = await demanderLienCompte(identifiant, typeof body?.email === "string" ? body.email : undefined, ip);
  if (!resultat.ok) return NextResponse.json({ error: resultat.erreur }, { status: resultat.limite ? 429 : 400 });
  return NextResponse.json({ ok: true, besoinEmail: resultat.besoinEmail === true, emailMasque: resultat.emailMasque ?? null });
}
