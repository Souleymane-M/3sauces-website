/** Stades d'une commande en livraison AVANT la prise en charge par le livreur (liste « À récupérer » de /livreur). */
export type EtatAvantPriseEnCharge = "en_attente" | "en_preparation" | "pret";

export const LIBELLE_ETAT: Record<EtatAvantPriseEnCharge, string> = {
  pret: "Prête",
  en_preparation: "En préparation",
  en_attente: "En attente",
};

/** Couleurs du badge : vert = à prendre, orange = en cours, gris = pas commencée. */
export const COULEUR_ETAT: Record<EtatAvantPriseEnCharge, string> = {
  pret: "bg-[#2D5A27] text-white",
  en_preparation: "bg-orange-500 text-white",
  en_attente: "bg-gray-300 text-gray-900",
};

const RANG: Record<EtatAvantPriseEnCharge, number> = { pret: 0, en_preparation: 1, en_attente: 2 };

/** Prêtes d'abord (le livreur peut les prendre), puis en préparation, puis en attente ; à stade égal, heure demandée la plus proche en premier. */
export function trierParEtat<T extends { statut: EtatAvantPriseEnCharge; heureSouhaitee: string | null }>(livraisons: T[]): T[] {
  const heure = (l: T) => (l.heureSouhaitee ? new Date(l.heureSouhaitee).getTime() : Number.MAX_SAFE_INTEGER);
  return [...livraisons].sort((a, b) => RANG[a.statut] - RANG[b.statut] || heure(a) - heure(b));
}

/** Nombre de commandes par stade, pour le résumé « 3 prêtes · 5 en préparation · 12 en attente ». */
export function compterParEtat(livraisons: { statut: EtatAvantPriseEnCharge }[]): Record<EtatAvantPriseEnCharge, number> {
  const compte: Record<EtatAvantPriseEnCharge, number> = { pret: 0, en_preparation: 0, en_attente: 0 };
  for (const l of livraisons) compte[l.statut] += 1;
  return compte;
}

/** « depuis 4 min », « depuis 1 h 05 » (jamais négatif). */
export function libelleDepuis(isoDepuis: string, maintenantMs: number): string {
  const minutes = Math.max(0, Math.floor((maintenantMs - new Date(isoDepuis).getTime()) / 60_000));
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `depuis ${minutes} min`;
  return `depuis ${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
}
