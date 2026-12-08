/**
 * Lieux de livraison du site : les trois lieux principaux ont des créneaux fixes (le livreur y passe à
 * heures précises), les villages de la commune gardent une heure libre. Aucun nombre de places limité
 * (décision du patron : on observe d'abord les volumes).
 */

import { filtrerCreneauxLivraison } from "./creneau";

export interface LieuLivraison {
  id: string;
  nom: string;
  /** Créneaux imposés (début de chaque créneau, "HH:MM") ; null = heure libre. */
  creneaux: string[] | null;
  /** Durée d'une fourchette en minutes (créneau affiché « entre 11h00 et 11h30 ») ; null = heure précise. */
  fourchetteMinutes: number | null;
  /** Village : une précision (mairie, CCAS, rue…) est obligatoire. */
  village: boolean;
  /** Lieu unique et sans ambiguïté (fac, lycée) : aucune précision demandée. */
  sansPrecision?: boolean;
  /** Montant minimum à payer propre à ce lieu (€), quand il dépasse le minimum général de livraison. */
  minimum?: number;
  /** Premier jour (heure de Mayotte, « AAAA-MM-JJ ») où le lieu est proposé ; avant, il n'apparaît pas. */
  aPartirDu?: string;
}


export const LIEUX_PRINCIPAUX: LieuLivraison[] = [
  {
    id: "universite",
    nom: "Université de Mayotte",
    creneaux: null,
    fourchetteMinutes: null,
    village: false,
    sansPrecision: true,
  },
  { id: "lycee", nom: "Lycée de Dembéni", creneaux: null, fourchetteMinutes: null, village: false, sansPrecision: true },
  { id: "technopole", nom: "Technopole", creneaux: null, fourchetteMinutes: null, village: false, sansPrecision: true },
];

export const VILLAGES: LieuLivraison[] = ["Dembéni", "Iloni", "Tsararano", "Hajangoua", "Ongojou"].map((nom) => ({
  id: `village-${nom.toLowerCase()}`,
  nom,
  creneaux: null,
  fourchetteMinutes: null,
  village: true,
}));

/** Plage livrée pendant les vacances (patron, 08/12/2026) : trajet hors commune, donc minimum de commande plus élevé. */
export const PLAGES: LieuLivraison[] = [
  {
    id: "plage-sakouli",
    nom: "Plage de Sakouli",
    creneaux: null,
    fourchetteMinutes: null,
    village: false,
    sansPrecision: true,
    minimum: 30,
    aPartirDu: "2026-12-14",
  },
];

export const TOUS_LES_LIEUX: LieuLivraison[] = [...LIEUX_PRINCIPAUX, ...VILLAGES, ...PLAGES];

/** Faux tant que le lieu n'est pas encore ouvert à la livraison (`jour` : date de Mayotte du jour). */
export function lieuOuvert(lieu: LieuLivraison, jour: string): boolean {
  return !lieu.aPartirDu || jour >= lieu.aPartirDu;
}

/** Minimum à payer pour une livraison : le minimum général, ou celui du lieu s'il est plus élevé. */
export function minimumLivraison(lieu: LieuLivraison | null | undefined, general: number): number {
  return Math.max(general, lieu?.minimum ?? 0);
}

export function trouverLieu(id: string | null | undefined): LieuLivraison | null {
  return TOUS_LES_LIEUX.find((l) => l.id === id) ?? null;
}

function versHeureMinute(minutes: number, sansMinutesNulles = false): string {
  const h = String(Math.floor(minutes / 60)).padStart(2, "0");
  return sansMinutesNulles && minutes % 60 === 0 ? `${h}h` : `${h}h${String(minutes % 60).padStart(2, "0")}`;
}

/** « entre 11h00 et 11h30 » ou « entre 11h et 12h » (minutes à zéro omises) pour une fourchette, « 11h20 » sinon. */
export function libelleCreneauLieu(lieu: LieuLivraison | null, creneau: string): string {
  if (!creneau) return "";
  const [h, m] = creneau.split(":").map(Number);
  if (lieu?.fourchetteMinutes) {
    const entiere = lieu.fourchetteMinutes % 60 === 0;
    return `entre ${versHeureMinute(h * 60 + m, entiere)} et ${versHeureMinute(h * 60 + m + lieu.fourchetteMinutes, entiere)}`;
  }
  return versHeureMinute(h * 60 + m);
}

/** Créneaux de livraison proposables : délai minimum respecté, puis créneaux fixes du lieu s'il en a. */
export function creneauxLivraisonPossibles(tous: string[], date: string, lieu: LieuLivraison | null): string[] {
  const apresDelai = filtrerCreneauxLivraison(tous, date);
  return lieu?.creneaux ? apresDelai.filter((c) => lieu.creneaux!.includes(c)) : apresDelai;
}

/** Adresse enregistrée sur la commande : « Lieu — précision » (précision obligatoire pour un village). */
export function composerAdresseLivraison(lieu: LieuLivraison, precision: string): string | null {
  const p = lieu.sansPrecision ? "" : precision.trim();
  if (lieu.village && !p) return null;
  return p ? `${lieu.nom} — ${p}` : lieu.nom;
}

/** « entre 11h00 et 11h30 » / « entre 11h et 12h » pour une commande livrée dans un lieu à fourchette dont l'heure enregistrée est le début d'un créneau ; null sinon (affichage inchangé). */
export function fourchetteLivraison(adresse: string | null | undefined, heureSouhaiteeIso: string | null | undefined): string | null {
  const lieu = lieuPrincipalDeAdresse(adresse);
  if (!lieu?.creneaux || !lieu.fourchetteMinutes || !heureSouhaiteeIso) return null;
  const creneau = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Indian/Mayotte",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(heureSouhaiteeIso));
  return lieu.creneaux.includes(creneau) ? libelleCreneauLieu(lieu, creneau) : null;
}

/** Lieu principal reconnu dans une adresse (nouveau format « Université de Mayotte… » ou saisie libre « univ », « lycée »…). */
export function lieuPrincipalDeAdresse(adresse: string | null | undefined): LieuLivraison | null {
  const a = (adresse ?? "").toLowerCase();
  if (/univ|\bfac\b/.test(a)) return LIEUX_PRINCIPAUX[0];
  if (/lyc/.test(a)) return LIEUX_PRINCIPAUX[1];
  if (/techno/.test(a)) return LIEUX_PRINCIPAUX[2];
  // Villages : uniquement l'adresse composée « Village — précision » (jamais un simple mot dans une saisie libre).
  return [...VILLAGES, ...PLAGES].find((v) => adresse && (adresse.trim() === v.nom || adresse.trim().startsWith(`${v.nom} — `))) ?? null;
}

/** Lieu d'une adresse composée « Lieu » ou « Lieu — précision » (caisse, commandes enregistrées) ; null si l'adresse ne commence par aucun lieu connu. */
export function lieuDeLAdresse(adresse: string | null | undefined): LieuLivraison | null {
  const a = (adresse ?? "").trim();
  return TOUS_LES_LIEUX.find((l) => a.startsWith(l.nom)) ?? null;
}

/** « Technopole, Iloni » : noms des lieux désactivés (ids inconnus ignorés). */
export function nomsLieux(ids: string[]): string {
  return TOUS_LES_LIEUX.filter((l) => ids.includes(l.id))
    .map((l) => l.nom)
    .join(", ");
}

/** Message affiché au client / à la caissière quand le lieu choisi n'est plus livré. */
export function messageLieuIndisponible(nomLieu: string): string {
  return `La livraison vers ${nomLieu} est indisponible pour le moment. Choisis un autre lieu, ou le retrait sur place / à emporter.`;
}
