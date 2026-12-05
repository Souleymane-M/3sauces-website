import { NextResponse } from "next/server";
import { executerCampagneDuJour } from "@/lib/patron/campagnes-auto";
import { renvoyerConfirmationsEnAttente } from "@/lib/fidelite/email-confirme";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import { annulerPaiementsEnLigneAbandonnes } from "@/lib/commande-publique/paiements-abandonnes";

/** Marge de temps pour envoyer à tous les clients (un e-mail à la fois). */
export const maxDuration = 300;

/**
 * Déclenché par le planificateur de Vercel (cf. vercel.json) les lundi, mercredi et vendredi matin. Vercel envoie
 * `Authorization: Bearer <CRON_SECRET>` ; sans ce secret configuré, la route refuse tout appel.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET non configuré." }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
  }
  try {
    // Chaque matin : renvoie d'abord les emails de confirmation restés bloqués (quota d'envoi atteint la veille), avant la campagne.
    const confirmations = await renvoyerConfirmationsEnAttente().catch(() => null);
    // Paiements en ligne jamais aboutis (clients partis sans payer) : annulés, ils ne doivent plus apparaître nulle part.
    await annulerPaiementsEnLigneAbandonnes().catch(() => null);
    // Mesure d'audience anonyme : efface les données de plus de 90 jours (aucun impact si la fonction échoue).
    await createServiceSupabaseClient().rpc("purger_suivi_site").then(() => null, () => null);
    // Stocks du jour (ex. 20 formules poulet grillé) remis à leur quantité de départ chaque matin.
    await createServiceSupabaseClient().rpc("reinitialiser_stocks_du_jour").then(() => null, () => null);
    // Points de fidélité : crédités chaque matin pour les commandes de la veille (et des jours précédents encore en attente) qui sont
    // payées ET livrées / remises au client. Idempotent : une commande n'est jamais créditée deux fois.
    const pointsCredites = await createServiceSupabaseClient()
      .rpc("crediter_points_de_la_veille")
      .then((r) => (r.error ? null : r.data), () => null);
    return NextResponse.json({ ...(await executerCampagneDuJour()), confirmations, pointsCredites });
  } catch (e) {
    console.error("[cron/campagnes] échec :", e);
    return NextResponse.json({ error: "Échec de l'exécution." }, { status: 500 });
  }
}
