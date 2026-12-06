import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { verifierConnexion } from "@/lib/compte/compte";
import { ouvrirSessionClient } from "@/lib/compte/cookie";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { identifiant?: string; motDePasse?: string } | null;
  if (typeof body?.identifiant !== "string" || typeof body.motDePasse !== "string" || body.identifiant.length > 120 || body.motDePasse.length > 100) {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }
  const ip = (await headers()).get("x-forwarded-for") ?? "local";
  const resultat = await verifierConnexion(body.identifiant, body.motDePasse, ip);
  if (!resultat.ok) return NextResponse.json({ error: resultat.erreur }, { status: 401 });
  await ouvrirSessionClient(resultat.telephone);
  return NextResponse.json({ ok: true });
}
