/**
 * Plan d'accès montré automatiquement à TOUT NOUVEAU CLIENT (sa 1re commande, quel que soit le canal : livraison, à emporter, sur place)
 * sur la page de confirmation et dans l'email de confirmation (demande du patron, 2026-12-02). Limité dans le temps : jusqu'à la fin des
 * vacances de fin d'année. On prolonge en changeant cette date.
 */
export const FIN_PLAN_ACCES_NOUVEAUX = "2027-01-11";

export function planAccesPourNouveauxActif(jour: string): boolean {
  return jour <= FIN_PLAN_ACCES_NOUVEAUX;
}
