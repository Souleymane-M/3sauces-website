/**
 * Nouveautés mises en avant en haut du menu de 3sauces.fr (rubrique « NOUVEAUTÉ »).
 * On ajoute une entrée (nom EXACT du produit dans la carte + période AAAA-MM-JJ à l'heure de Mayotte) ; elle disparaît seule après `fin`.
 * Un produit désactivé ou absent de la carte n'est jamais affiché.
 */
export type Nouveaute = {
  /** Nom exact du produit. */
  nom: string;
  /** Premier et dernier jour d'affichage (AAAA-MM-JJ, heure de Mayotte). */
  debut: string;
  fin: string;
};

export const NOUVEAUTES: readonly Nouveaute[] = [{ nom: "1/2 poulet grillé", debut: "2026-11-30", fin: "2026-12-12" }];

/** Noms des produits à mettre en avant ce jour-là. */
export function nomsNouveautesDuJour(jour: string): string[] {
  return NOUVEAUTES.filter((n) => jour >= n.debut && jour <= n.fin).map((n) => n.nom);
}
