import type { LigneCommande } from "@/lib/caisse/types";

/**
 * Offre « 1 snack acheté, le 2ᵉ à -50 % » (site public uniquement, vendredi 04/12/2026, demande du patron) : pour 2 snacks de la liste dans la
 * même commande, le moins cher des deux est à moitié prix ; 4 snacks = 2 remises, etc. Menu Étudiant, Grande Barquette, grands tacos et
 * TACOS DU CHEF sont exclus (décision du patron : seuls les trois snacks à 8 €). Aucune base de données : on ajoute les jours concernés à
 * `JOURS_OFFRE_SNACK_2E`.
 * Règles (offre spéciale, comme le 2ᵉ demi-poulet et le Menu Étudiant) : aucune autre offre sur la commande (ni canette offerte, ni points de
 * fidélité gagnés) ; l'offre est refusée si le client utilise ses points de fidélité (il choisit l'un ou l'autre).
 */
export const JOURS_OFFRE_SNACK_2E: readonly string[] = ["2026-12-04"];
export const NOMS_SNACKS_2E: readonly string[] = ["Tacos Bowl", "Tacos 1 viande", "Barquette"];
export const TAUX_REMISE_2E_SNACK = 0.5;
export const LIBELLE_SNACKS_2E = "Tacos Bowl, Tacos 1 viande, Barquette";

export function offreSnack2eActive(jour: string): boolean {
  return JOURS_OFFRE_SNACK_2E.includes(jour);
}

export function estSnack2e(nomProduit: string): boolean {
  return NOMS_SNACKS_2E.includes(nomProduit);
}

/** Une remise par paire de snacks : 2 → 1, 3 → 1, 4 → 2. */
export function nombrePairesSnack(nbSnacks: number): number {
  return Math.floor(nbSnacks / 2);
}

/** Montant de la remise sur un snack : la moitié de son prix (8 € → 4 €). */
export function remiseUnitaireSnack2e(prixUnitaire: number): number {
  return Math.round(prixUnitaire * TAUX_REMISE_2E_SNACK * 100) / 100;
}

/**
 * Applique l'offre aux lignes d'une commande : un snack par paire (toujours le moins cher restant) passe à moitié prix et est marqué `remise2e`.
 * Il reste une ligne à part entière pour que la cuisine prépare bien tous les snacks.
 */
export function appliquerSnack2e(lignes: LigneCommande[]): { lignes: LigneCommande[]; nbPaires: number } {
  const resultat = lignes.map((l) => ({ ...l }));
  const nbSnacks = resultat.filter((l) => estSnack2e(l.nom) && !l.remise2e).reduce((t, l) => t + l.quantite, 0);
  const nbPaires = nombrePairesSnack(nbSnacks);
  for (let i = 0; i < nbPaires; i++) {
    let index = -1;
    resultat.forEach((l, k) => {
      if (!estSnack2e(l.nom) || l.remise2e || l.quantite < 1) return;
      if (index === -1 || l.prixUnitaire < resultat[index].prixUnitaire) index = k;
    });
    if (index === -1) break;
    const ligne = resultat[index];
    const prixRemise = Math.round((ligne.prixUnitaire - remiseUnitaireSnack2e(ligne.prixUnitaire)) * 100) / 100;
    if (ligne.quantite === 1) {
      resultat[index] = { ...ligne, prixUnitaire: prixRemise, remise2e: true };
    } else {
      ligne.quantite -= 1;
      resultat.splice(index + 1, 0, { ...ligne, quantite: 1, prixUnitaire: prixRemise, remise2e: true });
    }
  }
  return { lignes: resultat, nbPaires };
}
