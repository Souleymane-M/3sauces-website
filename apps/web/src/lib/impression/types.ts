import type { Canal, ModePaiementCommande } from "@3sauces/supabase";
import type { LigneCommande } from "@/lib/caisse/types";

/**
 * Forme minimale nécessaire pour imprimer un ticket client + un bon de
 * préparation — construite soit juste après un "Encaisser" (à partir de
 * l'état déjà connu du panier caisse), soit par le polling des commandes
 * publiques (lib/caisse/nouvelles-commandes.ts). `qrCode` n'est jamais
 * renseigné hors canal "livraison" (pas de livreur à flasher sur place/à
 * emporter).
 */
export interface CommandePourImpression {
  id: string;
  numero: number;
  canal: Canal;
  lignes: LigneCommande[];
  montant: number;
  modePaiement: ModePaiementCommande;
  /** true si le montant est déjà réglé (Stripe, ou encaissé au comptoir) — pour afficher "DÉJÀ PAYÉ" plutôt que "À PAYER" dans le bloc client. */
  dejaPayee: boolean;
  nom: string;
  adresse: string | null;
  heureSouhaitee: string | null;
  creeLe: string;
  qrCode: string | null;
  nbPlats: number;
  /** Téléphone du client, pour le bloc fidélité du reçu — null si non identifié. */
  clientTelephone: string | null;
  /** Prénom brut (jamais combiné au nom), pour personnaliser le message de fidélité imprimé — null si non communiqué (sur place/à emporter uniquement, facultatif en caisse). */
  prenom: string | null;
  /** Vrai si aucune autre commande n'a jamais été passée avec ce téléphone avant celle-ci — null si client non identifié. */
  clientNouveau: boolean | null;
  /** Nombre de tampons à afficher (0-10+), déjà résolu par l'appelant (jamais calculé dans epos-print.ts, qui reste pur) — null si client non identifié. */
  tamponsAffiches: number | null;
  /** Euros qui manquent avant le prochain point de fidélité — null si client non identifié. */
  resteAvantProchainPoint?: number | null;
  /** Une récompense (10 tampons) est disponible et pas encore utilisée. */
  recompenseDisponible: boolean;
  /** Message du moment actif à imprimer sur le reçu client — null si inactif/vide. */
  messageDuMoment: string | null;
  /** Vrai = saisie en caisse par un employé, faux = passée par le client sur le site public. */
  origineCaisse: boolean;
  /** Nombre de récompenses (10€ chacune) utilisées sur CETTE commande — jamais confondu avec le solde de tampons restant. */
  tamponsUtilises: number;
  /** Faux = le ticket client (reçu) n'est jamais envoyé à l'impression — choix fait en caisse. Le bon de cuisine n'est jamais concerné. */
  imprimerTicketClient: boolean;
  /** Le bon de cuisine est déjà sorti : n'imprimer que le ticket client (remise de la commande). */
  ticketClientSeul: boolean;
  /**
   * Client dont le compte n'est pas activé (email absent ou non confirmé, avec ou sans points de fidélité), commande payée, hors
   * livraison, SANS ticket client complet : un petit ticket d'activation (QR) est imprimé automatiquement, sans choix de la
   * caissière ni du client. Quand le ticket complet sort, c'est lui qui porte le QR.
   */
  activationAImprimer: boolean;
  /** Compte fidélité pas encore activé (email absent ou non confirmé, ou toute première commande) : le message d'activation doit figurer bien visible sur le ticket, livraison comprise. */
  compteNonActive: boolean;
  /** Compte non activé mais email déjà enregistré (un lien de confirmation lui a été envoyé) : le message demande de cliquer sur ce lien. */
  emailEnAttente: boolean;
  /** Nom du client à facturer : si renseigné, c'est une FACTURE qui sort (et non les tickets habituels). Demandée depuis /patron. */
  factureA?: string | null;
}
