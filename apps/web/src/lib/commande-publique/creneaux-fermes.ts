/**
 * Créneaux de livraison d'une demi-heure, que l'équipe ferme ou rouvre : pour tous les lieux ou pour un seul.
 * Une fermeture s'écrit « tous|12:00 » ou « universite|13:00 » (début du créneau).
 */

export const DUREE_TRANCHE = 30;
export const TOUS_LIEUX = "tous";

const versMinutes = (heure: string) => {
  const [h, m] = heure.split(":").map(Number);
  return h * 60 + m;
};
const versHeure = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Débuts des créneaux de la journée ("10:30", "11:00", …) ; le dernier se termine à `heureFin`. */
export function tranchesDeLaJournee(heureDebut: string, heureFin: string): string[] {
  const tranches: string[] = [];
  for (let m = versMinutes(heureDebut); m < versMinutes(heureFin); m += DUREE_TRANCHE) tranches.push(versHeure(m));
  return tranches;
}

/** Début du créneau qui contient cette heure. L'heure de fermeture appartient au dernier créneau. */
export function debutTranche(heure: string, heureFin: string): string {
  const m = Math.min(versMinutes(heure), versMinutes(heureFin) - 1);
  return versHeure(m - (m % DUREE_TRANCHE));
}

export function cleFermeture(lieuId: string, debut: string): string {
  return `${lieuId}|${debut}`;
}

export function trancheFermee(fermes: string[], lieuId: string | null, debut: string): boolean {
  return fermes.includes(cleFermeture(TOUS_LIEUX, debut)) || (!!lieuId && fermes.includes(cleFermeture(lieuId, debut)));
}

/** Retire les heures qui tombent dans un créneau fermé pour ce lieu. */
export function sansCreneauxFermes(heures: string[], fermes: string[], lieuId: string | null, heureFin: string): string[] {
  return fermes.length === 0 ? heures : heures.filter((h) => !trancheFermee(fermes, lieuId, debutTranche(h, heureFin)));
}

const court = (minutes: number) =>
  minutes % 60 === 0 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`;

/** « 11h30 – 12h » */
export function libelleTranche(debut: string): string {
  return `${court(versMinutes(debut))} – ${court(versMinutes(debut) + DUREE_TRANCHE)}`;
}

/** « entre 11h30 et 12h » */
export function phraseTranche(debut: string): string {
  return `entre ${court(versMinutes(debut))} et ${court(versMinutes(debut) + DUREE_TRANCHE)}`;
}

export function messageCreneauFerme(debut: string, nomLieu: string | null): string {
  return `La livraison ${phraseTranche(debut)}${nomLieu ? ` (${nomLieu})` : ""} est fermée. Choisis un autre créneau, ou le retrait.`;
}
