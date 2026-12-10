/**
 * Couleur de fond du bloc « Les plats du jour » : elle change chaque jour (demande du patron, 2026-12-10), jamais la même que la veille.
 * Le visuel à publier (affiches/plats-du-jour/faire.py) utilise la même suite de couleurs pour que le site et le visuel soient identiques.
 * Jour 0 = 9 décembre 2026 (bleu clair).
 */
const FONDS = ["#CDEAF0", "#D6EFD8", "#FBE1CF", "#FFF0BF", "#E6DDF5"] as const;
const JOUR_ZERO = Date.UTC(2026, 11, 9);

export function fondPlatsDuJour(dateIso: string): string {
  const [a, m, j] = dateIso.split("-").map(Number);
  const jours = Math.round((Date.UTC(a, m - 1, j) - JOUR_ZERO) / 86_400_000);
  return FONDS[((jours % FONDS.length) + FONDS.length) % FONDS.length];
}
