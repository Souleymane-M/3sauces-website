import type { Canal, ModePaiementCommande, StatutCommande } from "@3sauces/supabase";
import type { LigneCommande } from "@/lib/caisse/types";
import type { PalierGroupe } from "@/lib/commande-publique/groupe-priorite";

/**
 * Commande affichée sur /commandes (écran cuisine). Les prix par ligne et
 * le montant total sont affichés (pour que personne n'ait à resommer de
 * tête le montant à faire payer) — en revanche, jamais de statistiques de
 * vente agrégées sur cet écran, qui reste un tableau de bord opérationnel.
 */
export interface CommandeCuisine {
  id: string;
  numero: number;
  canal: Canal;
  statut: StatutCommande;
  lignes: LigneCommande[];
  /** Montant réel à faire payer (remises déjà déduites) — jamais à resommer les lignes, qui donnerait le montant brut. */
  montant: number;
  nom: string;
  telephone: string | null;
  adresse: string | null;
  modePaiement: ModePaiementCommande | null;
  /**
   * Vrai UNIQUEMENT si le paiement en ligne a réellement abouti — jamais
   * déduit du seul `modePaiement === "stripe"` (ne reflète que le choix du
   * client, pas si Stripe a confirmé l'encaissement). Bug réel constaté le
   * 2026-10-21, commande #455 : paiement Stripe abandonné affiché comme
   * "déjà payé".
   */
  dejaPayee: boolean;
  heureSouhaitee: string | null;
  creeLe: string;
  nbPlats: number;
  /** Palier de l'offre "commande groupée" atteint à la soumission, null sinon. */
  palierGroupe: PalierGroupe;
  /** Vrai si la date de retrait diffère de la date de création — commande passée à l'avance. */
  commandeAvance: boolean;
  /** Renseigné une fois le ticket physiquement imprimé (commandes à l'avance uniquement) — null tant que ce n'est pas fait. */
  ticketImprimeLe: string | null;
  /** Dernier changement de statut — minuteur par étape de l'écran cuisine, null pour une commande encore "en_attente" (jamais transitionnée), repli sur `creeLe` dans ce cas. */
  statutChangeLe: string | null;
  /** Vrai = saisie en caisse par un employé, faux = passée par le client sur le site public. */
  origineCaisse: boolean;
  /** Faux = le ticket client n'est pas encore sorti (commande du site ou du téléphone sur place / à emporter) : à proposer à la remise. */
  ticketClientImprime: boolean;
  /** Code de parrainage du client (lien `3sauces.fr/inviter/CODE`) pour le message WhatsApp de la caissière ; null / absent si inconnu. */
  codeParrainage?: string | null;
  /** Lien « Termine ta fiche » : commande prête à remettre, client sans compte. */
  lienFiche?: string;
}

/** Statuts journalisables dans `commandes_evenements` — jamais "en_attente" (état initial automatique, pas une action). */
export type StatutEvenement = Exclude<StatutCommande, "en_attente">;

export interface EvenementCuisine {
  statut: StatutCommande;
  profilNom: string;
  creeLe: string;
}

export interface LivreurActif {
  id: string;
  nom: string;
}

/**
 * Livraison prise en charge par un livreur (statut "pris_par_livreur"),
 * pour la colonne "En cours de livraison" de l'écran cuisine — distinct de
 * `CommandeCuisine` : volontairement pas mélangé dans `listerCommandesActives`
 * (cf. commentaire sur `STATUTS_TERMINAUX`), récupéré séparément par
 * `listerLivraisonsEnCours`.
 */
export interface LivraisonEnCours {
  id: string;
  numero: number;
  lignes: LigneCommande[];
  montant: number;
  nom: string;
  telephone: string | null;
  adresse: string | null;
  heureSouhaitee: string | null;
  creeLe: string;
  /** Nom du livreur qui a pris la commande — jamais null une fois "pris_par_livreur". */
  livreurNom: string;
  /** Signalement "impossible de livrer" depuis le scan — cf. `signalerLivraisonNonEffectuee`. */
  alerteSignalee: boolean;
  alerteNote: string | null;
  alerteSignaleeLe: string | null;
  /** Livrée mais payée en partie seulement : reste à traiter (plat non récupéré), jusqu'à ce que le comptoir le classe. */
  paiementPartiel: boolean;
  /** Vrai = saisie en caisse par un employé, faux = passée par le client sur le site public. */
  origineCaisse: boolean;
  /** Déjà payée (en ligne ou autre) : valider la livraison ne demande alors aucun encaissement. */
  dejaPayee: boolean;
}

/**
 * Statut suivant valide selon le canal, à partir du statut actuel.
 * "pris_par_livreur" -> "livre" est déclenché depuis /livreur (déclaration
 * de paiement à la livraison), pas depuis /commandes — même fonction
 * `changerStatutCommande` réutilisée dans les deux cas, cf.
 * lib/livreur/commandes.ts.
 */
/** Retour d'une étape en arrière (client qui change d'avis, commande à refaire) : jamais plus loin que « prête » → « en préparation » → « en attente ». */
export const RECUL_STATUT: Partial<Record<StatutCommande, StatutCommande>> = { pret: "en_preparation", en_preparation: "en_attente" };

export const TRANSITIONS_PAR_CANAL: Record<Canal, Partial<Record<StatutCommande, StatutCommande>>> = {
  sur_place: { en_attente: "en_preparation", en_preparation: "pret", pret: "remis_au_client" },
  emporter: { en_attente: "en_preparation", en_preparation: "pret", pret: "remis_au_client" },
  livraison: { en_attente: "en_preparation", en_preparation: "pret", pret: "pris_par_livreur", pris_par_livreur: "livre" },
  en_ligne: {},
};

/**
 * Statuts au-delà desquels une commande sort de `listerCommandesActives`
 * (colonnes "En attente"/"En préparation"/"Prête" de l'écran cuisine) —
 * "pris_par_livreur" y reste terminal, rien à faire dessus niveau
 * préparation. Depuis le 2026-10-16, une livraison "pris_par_livreur"
 * réapparaît quand même sur le même écran, dans une colonne séparée
 * ("En cours de livraison", via `listerLivraisonsEnCours`) — ce tableau
 * ne sert qu'à exclure ce statut de la requête de préparation, pas à le
 * cacher de l'écran entier.
 */
export const STATUTS_TERMINAUX: StatutCommande[] = ["remis_au_client", "pris_par_livreur", "livre", "annulee"];

export const LIBELLES_STATUT: Record<StatutCommande, string> = {
  en_attente: "En attente",
  en_preparation: "En préparation",
  pret: "Prêt",
  remis_au_client: "Remis au client",
  pris_par_livreur: "Pris par livreur",
  livre: "Livré",
  annulee: "Annulée",
};
