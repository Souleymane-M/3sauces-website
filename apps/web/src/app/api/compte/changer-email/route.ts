import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { getClientConnecte } from "@/lib/compte/get-client";
import { demanderChangementEmail } from "@/lib/compte/compte";

/** Demande de changement d'e-mail : mot de passe exigé, lien envoyé au nouvel e-mail. */
export async function POST(request: Request) {
  const client = await getClientConnecte();
  if (!client) return NextResponse.json({ error: "Connecte-toi d'abord." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { motDePasse?: string; email?: string } | null;
  if (typeof body?.motDePasse !== "string" || typeof body.email !== "string") return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  const ip = (await headers()).get("x-forwarded-for") ?? "local";
  const resultat = await demanderChangementEmail(client.telephone, body.motDePasse, body.email, ip);
  return resultat.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: resultat.erreur }, { status: 400 });
}
