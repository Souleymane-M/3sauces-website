import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { limiterDebit } from "@/lib/auth/rate-limit";
import { creerDevis, type SaisieDevis } from "@/lib/devis/devis";

/** Le client crée son devis, sans rien demander à personne. */
export async function POST(request: Request) {
  const ip = (await headers()).get("x-forwarded-for") ?? "local";
  // Chaque devis envoie un e-mail : on évite qu'un robot vide le quota.
  if (limiterDebit(`devis:${ip}`, 10, 60 * 60 * 1000)) return NextResponse.json({ error: "Trop de devis d'affilée, réessayez plus tard." }, { status: 429 });
  const b = (await request.json().catch(() => null)) as Partial<SaisieDevis> | null;
  if (!b || !Array.isArray(b.articles) || b.articles.length > 100 || (b.mode !== "livraison" && b.mode !== "retrait")) {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }
  const texte = (v: unknown) => (typeof v === "string" ? v : "");
  const r = await creerDevis({
    nom: texte(b.nom),
    telephone: texte(b.telephone),
    email: texte(b.email),
    mode: b.mode,
    jour: texte(b.jour),
    heure: texte(b.heure),
    lieu: texte(b.lieu) || null,
    repere: texte(b.repere) || null,
    precisions: texte(b.precisions) || null,
    articles: b.articles,
  });
  return r.ok ? NextResponse.json({ ok: true, id: r.id }) : NextResponse.json({ error: r.erreur }, { status: 400 });
}
