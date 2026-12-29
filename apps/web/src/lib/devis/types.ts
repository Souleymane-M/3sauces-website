/** Devis : types et calculs partagés entre le serveur et les écrans. */
export type ModeDevis = "livraison" | "retrait";
export type MoyenDevis = "carte" | "comptoir" | "virement";

export interface LigneDevis {
  produitId: string;
  nom: string;
  prix: number;
  quantite: number;
}

export interface Devis {
  id: string;
  numero: number;
  creeLe: string;
  telephone: string;
  nom: string;
  email: string;
  mode: ModeDevis;
  jour: string;
  heure: string;
  lieu: string | null;
  repere: string | null;
  lignes: LigneDevis[];
  precisions: string | null;
  totalArticles: number;
  frais: number;
  total: number;
  commandeLe: string | null;
  moyenPrevu: MoyenDevis | null;
  paye: number;
  factureNumero: number | null;
  factureLe: string | null;
}

export interface Rib {
  titulaire: string;
  iban: string;
  bic: string;
}

export interface LieuFrais {
  nom: string;
  frais: number;
}

export const PART_ACOMPTE = 0.5;

export const euros = (n: number): string => `${n.toFixed(2).replace(".", ",")} €`;
export const arrondi = (n: number): number => Math.round(n * 100) / 100;
export const acompte = (total: number): number => arrondi(total * PART_ACOMPTE);
export const reste = (d: Pick<Devis, "total" | "paye">): number => arrondi(Math.max(0, d.total - d.paye));
export const jourLisible = (iso: string): string =>
  new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
