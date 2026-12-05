import { createServiceSupabaseClient } from "@3sauces/supabase";

const NOM_PROFIL_SYSTEME = "Système (nettoyage automatique)";
/** Une session Stripe expire après 30 min : au-delà de ce délai, un paiement en ligne non abouti est un panier abandonné. */
const DELAI_ABANDON_MS = 3 * 60 * 60 * 1000;

/**
 * Annule les commandes dont le paiement en ligne n'a jamais abouti (client parti sans payer) : elles ne comptent pour personne et ne
 * doivent plus apparaître (demande du patron, 2026-12-05). Le webhook `checkout.session.expired` ne suffit pas : #1477 et #1517 sont
 * restées « en attente » des semaines. Passe chaque matin (cron). Aucune notification au client, aucune restitution de stock (les stocks
 * du jour sont remis à zéro chaque matin). Renvoie le nombre de commandes annulées.
 */
export async function annulerPaiementsEnLigneAbandonnes(): Promise<number> {
  const supabase = createServiceSupabaseClient();
  const limite = new Date(Date.now() - DELAI_ABANDON_MS).toISOString();
  const { data: commandes, error } = await supabase
    .from("commandes")
    .select("id")
    .eq("mode_paiement", "stripe")
    .neq("paiement_statut", "paye")
    .eq("statut", "en_attente")
    .lt("created_at", limite);
  if (error || !commandes || commandes.length === 0) return 0;

  const { data: profilSysteme } = await supabase.from("profils").select("id").eq("nom", NOM_PROFIL_SYSTEME).maybeSingle();
  const ids = commandes.map((c) => c.id);
  const maintenant = new Date().toISOString();
  const { error: erreurMaj } = await supabase
    .from("commandes")
    .update({ statut: "annulee", statut_change_le: maintenant, motif_annulation: "Paiement en ligne abandonné par le client — annulation automatique." })
    .in("id", ids)
    .eq("statut", "en_attente")
    .neq("paiement_statut", "paye");
  if (erreurMaj) return 0;
  if (profilSysteme) {
    await supabase.from("commandes_evenements").insert(ids.map((id) => ({ commande_id: id, statut: "annulee" as const, profil_id: profilSysteme.id })));
  }
  return ids.length;
}
