/** Tous les jours de `debut` à `fin` inclus (AAAA-MM-JJ), sans dépendre du fuseau horaire. */
function joursEntre(debut: string, fin: string): string[] {
  const jours: string[] = [];
  for (let t = Date.parse(`${debut}T00:00:00Z`); t <= Date.parse(`${fin}T00:00:00Z`); t += 86_400_000) {
    jours.push(new Date(t).toISOString().slice(0, 10));
  }
  return jours;
}

/** Jours isolés déjà faits, puis l'opération « affiche au restaurant » : du mercredi 25/11/2026 jusqu'à la fin des vacances de fin d'année (12/12/2026 au 11/01/2027, dates confirmées par le patron le 2026-12-01). */
export const FIN_OFFRE_CANETTE = "2027-01-11";
/** Date de fin écrite dans les textes clients (bandeau, ticket, confirmation, flyer) : à changer avec `FIN_OFFRE_CANETTE`. */
export const LIBELLE_FIN_OFFRE_CANETTE = "11 janvier";
/**
 * Offre du jour « 1 canette offerte par tranche de N € d'achats », site public uniquement (demande du
 * patron, vendredi 2026-11-13). Aucune base de données : on ajoute les jours concernés à `JOURS_OFFRE_CANETTE`.
 * Calculée sur le montant réellement payé (après points de fidélité ou remise : pas de cumul d'offres), et
 * seulement pour les commandes SERVIES un jour de l'offre (pas celles passées ce jour-là pour un autre jour).
 */
export const JOURS_OFFRE_CANETTE: readonly string[] = ["2026-11-13", "2026-11-23", ...joursEntre("2026-11-25", FIN_OFFRE_CANETTE)];
/** Seuil : 10 € jusqu'au 13/12/2026, puis 15 € à partir du lundi 14/12/2026 (demande du patron, 2026-12-10), selon le jour où la commande est servie. */
export const DEBUT_SEUIL_CANETTE_15 = "2026-12-14";

export function montantParCanette(dateService: string): number {
  return dateService >= DEBUT_SEUIL_CANETTE_15 ? 15 : 10;
}
/** Une commande avec canette offerte compte la moitié de son montant pour les points de fidélité : 20 € payés = 1 point (le patron, 2026-11-26). */
export const TAUX_POINTS_AVEC_CANETTE = 0.5;

export function offreCanetteActive(dateService: string): boolean {
  return JOURS_OFFRE_CANETTE.includes(dateService);
}

/**
 * Règle du lundi 14/12/2026 (demande du patron) : une commande qui contient une ligne avec une boisson RÉELLEMENT incluse (Menu Étudiant, ½ poulet,
 * plat du jour avec boisson, ou snack / plat auquel le client a ajouté sa boisson ; voir `ligneAvecBoissonIncluse`) ne donne PAS de canette offerte, même si le panier atteint 10 € (offres non cumulables).
 * Les offres à prix réduit (menu offert, 2ᵉ à -50 %) et les points de fidélité utilisés l'excluent déjà.
 */
export const DEBUT_REGLE_BOISSON_INCLUSE = "2026-12-14";

export function regleBoissonIncluseActive(dateService: string): boolean {
  return dateService >= DEBUT_REGLE_BOISSON_INCLUSE;
}

/** Au comptoir (caisse), l'offre ne démarre qu'avec les vacances : 12/12/2026, jusqu'au 11/01/2027 (le site l'a déjà depuis le 25/11). */
export const DEBUT_OFFRE_CANETTE_COMPTOIR = "2026-12-12";

export function offreCanetteComptoirActive(dateService: string): boolean {
  return dateService >= DEBUT_OFFRE_CANETTE_COMPTOIR && offreCanetteActive(dateService);
}

/** Canettes offertes d'une commande de la caisse : même règle que le site, mais seulement à partir du début des vacances. */
export function nombreCanettesOffertesComptoir(montantPaye: number, dateService: string, boissonDejaIncluse = false): number {
  if (!offreCanetteComptoirActive(dateService)) return 0;
  if (boissonDejaIncluse && regleBoissonIncluseActive(dateService)) return 0;
  return Math.floor(montantPaye / montantParCanette(dateService));
}

/** Une canette par tranche complète (voir `montantParCanette`) : avec 15 €, 15 € → 1, 29,90 € → 1, 30 € → 2. */
export function nombreCanettesOffertes(montantPaye: number, dateService: string, boissonDejaIncluse = false): number {
  if (!offreCanetteActive(dateService)) return 0;
  if (boissonDejaIncluse && regleBoissonIncluseActive(dateService)) return 0;
  return Math.floor(montantPaye / montantParCanette(dateService));
}
