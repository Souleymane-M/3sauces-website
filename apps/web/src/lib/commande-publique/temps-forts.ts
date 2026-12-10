/**
 * Calendrier des temps forts : le message mis en avant sur les tickets, jour après jour, SANS que le patron ait à y penser.
 * Le « message du moment » saisi dans /patron garde la priorité quand il est actif ; sinon le ticket imprime le temps fort du jour.
 * Un message tient sur 2 lignes de 42 caractères (80 au plus). On ajoute une entrée (période AAAA-MM-JJ, heure de Mayotte) ; sans entrée, rien.
 */
import { LIBELLE_FIN_OFFRE_CANETTE } from "./offre-canette";

export type TempsFort = {
  debut: string;
  fin: string;
  /** Texte imprimé sur le ticket client (80 caractères au plus). */
  ticket: string;
};

export const TEMPS_FORTS: readonly TempsFort[] = [
  { debut: "2026-11-30", fin: "2026-12-11", ticket: "NOUVEAU : 1/2 poulet grillé + frites + salade + canette = 13 €" },
  { debut: "2026-12-12", fin: "2026-12-13", ticket: `VACANCES : 1 canette offerte dès 10 € d'achat, jusqu'au ${LIBELLE_FIN_OFFRE_CANETTE}` },
  { debut: "2026-12-14", fin: "2027-01-11", ticket: `VACANCES : 1 canette offerte dès 15 € d'achat, jusqu'au ${LIBELLE_FIN_OFFRE_CANETTE}` },
];

/** Message du temps fort de ce jour (heure de Mayotte), ou null. */
export function messageTempsFort(jour: string): string | null {
  return TEMPS_FORTS.find((t) => jour >= t.debut && jour <= t.fin)?.ticket ?? null;
}
