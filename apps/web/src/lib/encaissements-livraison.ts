import { encaisseDevis } from "@/lib/devis/encaissements";
import "server-only";
import { modeGlobalDepuisPaiements } from "@/lib/libelle-paiement";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import type { ModePaiement } from "@3sauces/supabase";
import { changerStatutCommande } from "@/lib/cuisine/commandes";
import { notifierPaiementConfirme } from "@/lib/notifications/paiement";
import type { EncaissementsJour, LivraisonAEncaisser } from "./encaissements-livraison-types";

/** Nombre de commandes à encaisser (mêmes filtres que `listerLivraisonsAEncaisser`), pour le badge de la caisse. */
export async function compterLivraisonsAEncaisser(): Promise<number> {
  const supabase = createServiceSupabaseClient();
  const { count, error } = await supabase
    .from("commandes")
    .select("id", { count: "exact", head: true })
    .neq("paiement_statut", "paye")
    .neq("statut", "annulee")
    .neq("mode_paiement", "stripe");
  if (error) throw new Error(`Impossible de compter les encaissements : ${error.message}`);
  return count ?? 0;
}

/**
 * Une livraison prise au téléphone par la caisse est enregistrée
 * "non_paye" (cf. /api/caisse/commandes) : le client paie le livreur à la
 * remise, pas la caisse à la prise de commande. Le livreur déclare ensuite
 * ce qu'il a récupéré depuis /livreur (lib/livreur/commandes.ts,
 * `declarerLivraison`) — la commande passe alors à "declare", avec ses
 * lignes `paiements` déjà enregistrées.
 *
 * Depuis le 2026-10-07, une commande sur place/à emporter peut elle aussi
 * rester "non_paye" à la création — prise par téléphone, ou réservée pour
 * un autre jour (cf. /api/caisse/commandes, `encaisserMaintenant`) — sans
 * jamais passer par un livreur ni par l'étape "declare" : elle apparaît
 * donc ici directement à "non_paye", réglée par la même saisie manuelle
 * que le filet de secours livraison (`declarerEtValiderManuellement`).
 *
 * Cette régularisation est accessible à la fois côté caisse
 * (components/caisse/encaissements-livraison-caisse.tsx, contrôle sur
 * place par le responsable de caisse) et côté patron
 * (components/patron/encaissements-livraison-app.tsx, contrôle à
 * distance) — le patron n'a pas vocation à être présent en permanence.
 * "Valider" (ex-"Encaissée") passe `paiement_statut` à 'paye', ce qui
 * déclenche le trigger DB `commandes_appliquer_fidelite` au bon moment ;
 * "Signaler un écart" ne change jamais `paiement_statut`, juste un
 * signalement pour revue.
 */
export async function listerLivraisonsAEncaisser(): Promise<LivraisonAEncaisser[]> {
  const supabase = createServiceSupabaseClient();
  const { data, error } = await supabase
    .from("commandes")
    .select(
      "id, numero, canal, nom_livraison, adresse_livraison, montant, mode_paiement, created_at, paiement_statut, alerte_signalee, alerte_note"
    )
    .neq("paiement_statut", "paye")
    .neq("statut", "annulee")
    // Une commande Stripe n'a jamais rien à encaisser manuellement — son
    // paiement est confirmé par le webhook, pas par la caisse/le patron. La
    // seule chose qui pouvait la faire apparaître ici était le court
    // instant entre la création de la commande et l'arrivée du webhook
    // (quelques secondes), ce qui a déjà mené à un faux encaissement
    // "espèces" saisi par erreur sur une commande déjà payée en ligne
    // (#376, 2026-10-16).
    .neq("mode_paiement", "stripe")
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(`Impossible de charger les livraisons à encaisser : ${error.message}`);
  }
  if (!data || data.length === 0) {
    return [];
  }

  const idsCommandes = data.map((c) => c.id);
  const { data: paiements, error: erreurPaiements } = await supabase
    .from("paiements")
    .select("commande_id, mode, montant, payeur")
    .in("commande_id", idsCommandes);

  if (erreurPaiements) {
    throw new Error(`Impossible de charger les paiements déclarés : ${erreurPaiements.message}`);
  }

  const paiementsParCommandeId = new Map<string, { mode: string; montant: number; payeur: string | null }[]>();
  for (const p of paiements ?? []) {
    if (!p.commande_id) continue;
    const liste = paiementsParCommandeId.get(p.commande_id) ?? [];
    liste.push({ mode: p.mode, montant: p.montant, payeur: p.payeur });
    paiementsParCommandeId.set(p.commande_id, liste);
  }

  return data.map((c) => ({
    id: c.id,
    numero: c.numero,
    canal: c.canal,
    nom: c.nom_livraison ?? "",
    adresse: c.adresse_livraison,
    montant: c.montant,
    modePaiement: c.mode_paiement,
    creeLe: c.created_at,
    statutPaiement: c.paiement_statut === "declare" ? "declare" : "non_paye",
    paiementsDeclares: (paiementsParCommandeId.get(c.id) ?? []).map((p) => ({
      mode: p.mode as ModePaiement,
      montant: p.montant,
      payeur: p.payeur,
    })),
    alerteSignalee: c.alerte_signalee,
    alerteNote: c.alerte_note,
  }));
}

export async function marquerLivraisonEncaissee(commandeId: string): Promise<void> {
  const supabase = createServiceSupabaseClient();

  const { data: commande, error: erreurLecture } = await supabase
    .from("commandes")
    .select("id, canal, paiement_statut")
    .eq("id", commandeId)
    .maybeSingle();

  if (erreurLecture || !commande) {
    throw new Error("Commande introuvable.");
  }
  if (commande.canal !== "livraison") {
    throw new Error("Cette commande n'est pas une livraison.");
  }
  if (commande.paiement_statut === "paye") {
    throw new Error("Cette commande est déjà marquée comme encaissée.");
  }
  if (commande.paiement_statut !== "declare") {
    throw new Error("Le livreur n'a pas encore déclaré cette livraison.");
  }

  // Les paiements sont déjà enregistrés (déclarés par le livreur à la
  // livraison, cf. lib/livreur/commandes.ts) — valider ne fait que
  // confirmer, jamais de nouvelle ligne `paiements` créée ici.
  const { error: erreurMaj } = await supabase
    .from("commandes")
    .update({ paiement_statut: "paye" })
    .eq("id", commandeId);

  if (erreurMaj) {
    throw new Error(`Impossible de valider l'encaissement : ${erreurMaj.message}`);
  }

  await notifierPaiementConfirme(commandeId);
}

interface PaiementManuel {
  mode: ModePaiement;
  montant: number;
  payeur?: string;
}

/**
 * Filet de secours pour toute commande restée "non_paye" sans jamais passer
 * par une déclaration livreur — à l'origine pensé pour une livraison dont
 * le livreur n'est jamais passé par /livreur (cas très fréquent en
 * pratique), étendu depuis le 2026-10-07 à une commande sur place/à
 * emporter prise par téléphone ou réservée à l'avance (cf.
 * /api/caisse/commandes, `encaisserMaintenant`) : ni l'une ni l'autre
 * n'atteint jamais l'étape "declare" par elle-même. Permet à la caisse/au
 * patron de saisir directement ce qui a été remis. Contrairement à
 * `marquerLivraisonEncaissee`, insère elle-même les lignes `paiements`
 * (jamais encore enregistrées ici) et fait aussi passer une livraison à
 * "livre" si elle ne l'était pas déjà (sans effet pour les autres canaux).
 */
export async function declarerEtValiderManuellement(
  commandeId: string,
  paiements: PaiementManuel[],
  profilId: string
): Promise<void> {
  if (paiements.length === 0) {
    throw new Error("Au moins un paiement est requis.");
  }
  for (const p of paiements) {
    if (!Number.isFinite(p.montant) || p.montant <= 0) {
      throw new Error("Montant de paiement invalide.");
    }
  }

  const supabase = createServiceSupabaseClient();

  const { data: commande, error: erreurLecture } = await supabase
    .from("commandes")
    .select("id, canal, statut, montant, paiement_statut")
    .eq("id", commandeId)
    .maybeSingle();
  if (erreurLecture || !commande) {
    throw new Error("Commande introuvable.");
  }
  if (commande.paiement_statut === "paye") {
    throw new Error("Cette commande est déjà marquée comme encaissée.");
  }

  const totalDeclare = Math.round(paiements.reduce((total, p) => total + p.montant, 0) * 100) / 100;
  const totalAttendu = Math.round(commande.montant * 100) / 100;
  if (totalDeclare !== totalAttendu) {
    throw new Error(
      `Le total saisi (${totalDeclare.toFixed(2)} €) ne correspond pas au montant dû (${totalAttendu.toFixed(2)} €).`
    );
  }

  const { error: erreurPaiements } = await supabase.from("paiements").insert(
    paiements.map((p) => ({
      commande_id: commandeId,
      mode: p.mode,
      montant: p.montant,
      payeur: p.payeur ?? null,
    }))
  );
  if (erreurPaiements) {
    throw new Error(`Impossible d'enregistrer les paiements : ${erreurPaiements.message}`);
  }

  const modeReel = modeGlobalDepuisPaiements(paiements.map((p) => p.mode));
  const { error: erreurMaj } = await supabase
    .from("commandes")
    .update({ paiement_statut: "paye", ...(modeReel ? { mode_paiement: modeReel } : {}) })
    .eq("id", commandeId);
  if (erreurMaj) {
    throw new Error(`Impossible de valider l'encaissement : ${erreurMaj.message}`);
  }

  if (commande.statut === "pris_par_livreur") {
    await changerStatutCommande({ commandeId, statut: "livre", profilId });
  }

  await notifierPaiementConfirme(commandeId);
}

export async function signalerEcartLivraison(commandeId: string, note: string, profilId: string): Promise<void> {
  const supabase = createServiceSupabaseClient();
  const { error } = await supabase
    .from("commandes")
    .update({
      alerte_signalee: true,
      alerte_note: note,
      alerte_signalee_par: profilId,
      alerte_signalee_le: new Date().toISOString(),
    })
    .eq("id", commandeId);

  if (error) {
    throw new Error(`Impossible de signaler l'écart : ${error.message}`);
  }
}

/** Total encaissé du jour par mode de paiement — lit la vue `v_encaissements_jour`. */
export async function calculerEncaissementsJour(): Promise<EncaissementsJour> {
  const supabase = createServiceSupabaseClient();
  const { data, error } = await supabase.from("v_encaissements_jour").select("mode, total");

  if (error) {
    throw new Error(`Impossible de calculer les encaissements du jour : ${error.message}`);
  }

  const parMode = new Map((data ?? []).map((r) => [r.mode, r.total as number]));
  return {
    especes: (parMode.get("especes") ?? 0) + (await encaisseDevis("especes")),
    cb: (parMode.get("cb") ?? 0) + (await encaisseDevis("cb")),
  };
}

/** Commandes avec un écart signalé non résolu (tous canaux confondus). */
export async function listerAlertesEncaissement(): Promise<
  { id: string; numero: number; nom: string; note: string | null; signaleeLe: string | null }[]
> {
  const supabase = createServiceSupabaseClient();
  const { data, error } = await supabase
    .from("commandes")
    .select("id, numero, nom_livraison, alerte_note, alerte_signalee_le")
    .eq("alerte_signalee", true)
    .order("alerte_signalee_le", { ascending: false });

  if (error) {
    throw new Error(`Impossible de charger les alertes : ${error.message}`);
  }

  return (data ?? []).map((c) => ({
    id: c.id,
    numero: c.numero,
    nom: c.nom_livraison ?? "",
    note: c.alerte_note,
    signaleeLe: c.alerte_signalee_le,
  }));
}
