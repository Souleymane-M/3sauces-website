import type { LigneCommande } from "@/lib/caisse/types";
import { NOM_PRODUIT_FORMULE_POULET } from "./types";

/**
 * Offre « 2ᵉ demi-poulet grillé à -50 % » (formule 1/2 poulet + frites + salade + canette) : pour 2 formules dans la même commande, la 2ᵉ est à
 * moitié prix ; 4 formules = 2 remises, etc. Site public uniquement (test du mercredi 02/12/2026, demande du patron). Aucune base de données :
 * on ajoute les jours concernés à `JOURS_OFFRE_POULET_2E`.
 * Règles (offre spéciale, comme le Menu Étudiant) : aucune autre offre sur la commande (ni canette offerte, ni points de fidélité gagnés) ; l'offre
 * est refusée si le client utilise ses points de fidélité sur la commande (il choisit l'un ou l'autre).
 */
export const JOURS_OFFRE_POULET_2E: readonly string[] = ["2026-12-02"];
export const TAUX_REMISE_2E_POULET = 0.5;

export function offrePoulet2eActive(jour: string): boolean {
  return JOURS_OFFRE_POULET_2E.includes(jour);
}

/** Une remise par paire de formules : 2 → 1, 3 → 1, 4 → 2. */
export function nombrePairesPoulet(nbFormules: number): number {
  return Math.floor(nbFormules / 2);
}

/** Montant de la remise sur une formule : la moitié de son prix (13 € → 6,50 €). */
export function remiseUnitairePoulet2e(prixUnitaire: number): number {
  return Math.round(prixUnitaire * TAUX_REMISE_2E_POULET * 100) / 100;
}

/**
 * Applique l'offre aux lignes d'une commande : une formule par paire passe à moitié prix et est marquée `remise2e`. Elle reste une ligne à part
 * entière pour que la cuisine prépare bien toutes les formules.
 */
export function appliquerPoulet2e(lignes: LigneCommande[]): { lignes: LigneCommande[]; nbPaires: number } {
  const resultat = lignes.map((l) => ({ ...l }));
  const nbFormules = resultat.filter((l) => l.nom === NOM_PRODUIT_FORMULE_POULET && !l.remise2e).reduce((t, l) => t + l.quantite, 0);
  const nbPaires = nombrePairesPoulet(nbFormules);
  for (let i = 0; i < nbPaires; i++) {
    let index = -1;
    resultat.forEach((l, k) => {
      if (l.nom !== NOM_PRODUIT_FORMULE_POULET || l.remise2e || l.quantite < 1) return;
      if (index === -1 || l.prixUnitaire < resultat[index].prixUnitaire) index = k;
    });
    if (index === -1) break;
    const ligne = resultat[index];
    const prixRemise = Math.round((ligne.prixUnitaire - remiseUnitairePoulet2e(ligne.prixUnitaire)) * 100) / 100;
    if (ligne.quantite === 1) {
      resultat[index] = { ...ligne, prixUnitaire: prixRemise, remise2e: true };
    } else {
      ligne.quantite -= 1;
      resultat.splice(index + 1, 0, { ...ligne, quantite: 1, prixUnitaire: prixRemise, remise2e: true });
    }
  }
  return { lignes: resultat, nbPaires };
}
