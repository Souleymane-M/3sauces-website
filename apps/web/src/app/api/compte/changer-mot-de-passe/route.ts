import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { getClientConnecte } from "@/lib/compte/get-client";
import { changerMotDePasse } from "@/lib/compte/compte";

export async function POST(request: Request) {
  const client = await getClientConnecte();
  if (!client) return NextResponse.json({ error: "Connecte-toi d'abord." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { actuel?: string; nouveau?: string } | null;
  if (typeof body?.actuel !== "string" || typeof body.nouveau !== "string") return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  const ip = (await headers()).get("x-forwarded-for") ?? "local";
  const resultat = await changerMotDePasse(client.telephone, body.actuel, body.nouveau, ip);
  return resultat.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: resultat.erreur }, { status: 400 });
}
