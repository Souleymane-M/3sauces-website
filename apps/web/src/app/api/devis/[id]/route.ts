import { NextResponse } from "next/server";
import { headers } from "next/headers";
import Stripe from "stripe";
import { limiterDebit } from "@/lib/auth/rate-limit";
import { chargerDevis, chargerRib, commanderDevis } from "@/lib/devis/devis";
import { acompte, reste, type MoyenDevis } from "@/lib/devis/types";

/**
 * Commander son devis, ou payer le reste. Body : `{ moyen, tout }`.
 * Carte : renvoie l'adresse de paiement Stripe ; le paiement n'est noté que par le webhook.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const entetes = await headers();
  const ip = entetes.get("x-forwarded-for") ?? "local";
  if (limiterDebit(`devis-payer:${ip}`, 30, 5 * 60 * 1000)) return NextResponse.json({ error: "Trop de tentatives, réessayez dans quelques minutes." }, { status: 429 });

  const devis = await chargerDevis((await params).id);
  if (!devis) return NextResponse.json({ error: "Devis introuvable." }, { status: 404 });
  if (reste(devis) <= 0) return NextResponse.json({ error: "Ce devis est déjà payé." }, { status: 400 });
  const b = (await request.json().catch(() => null)) as { moyen?: string; tout?: boolean } | null;
  const moyen = b?.moyen as MoyenDevis;
  if (!["carte", "comptoir", "virement"].includes(moyen)) return NextResponse.json({ error: "Choisissez comment payer." }, { status: 400 });
  if (moyen === "virement" && !(await chargerRib())) return NextResponse.json({ error: "Le virement n'est pas disponible." }, { status: 400 });

  await commanderDevis(devis.id, moyen);
  if (moyen !== "carte") return NextResponse.json({ ok: true });

  // Première fois : acompte de 50 % ou totalité. Ensuite : le reste.
  const montant = devis.paye > 0 || b?.tout ? reste(devis) : acompte(devis.total);
  const origine = entetes.get("origin") ?? new URL(request.url).origin;
  try {
    const session = await new Stripe(process.env.STRIPE_SECRET_KEY!).checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      line_items: [{ quantity: 1, price_data: { currency: "eur", unit_amount: Math.round(montant * 100), product_data: { name: `Devis n° ${devis.numero} — 3 Sauces` } } }],
      metadata: { devis_id: devis.id },
      customer_email: devis.email,
      success_url: `${origine}/devis/${devis.id}?paiement=ok`,
      cancel_url: `${origine}/devis/${devis.id}`,
      expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
    });
    return NextResponse.json({ ok: true, url: session.url });
  } catch (e) {
    console.error("[/api/devis] Stripe :", e);
    return NextResponse.json({ error: "Impossible de démarrer le paiement en ligne." }, { status: 500 });
  }
}
