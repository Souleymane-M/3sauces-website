/**
 * « On reste ouverts pendant les vacances » (demande du patron, 2026-12-08) : bandeau du site, e-mail de confirmation de commande et
 * ticket client. Disparaît tout seul après `FIN_MESSAGE_VACANCES` (date à ajuster à la fin réelle des vacances).
 */
export const FIN_MESSAGE_VACANCES = "2027-01-11";

export function messageVacancesActif(jour: string): boolean {
  return jour <= FIN_MESSAGE_VACANCES;
}

export const VACANCES_TITRE = "Pendant les vacances, on reste ouverts !";
export const VACANCES_PLAGE = "Direction la plage ? Commande, on prépare, tu passes la prendre.";
export const VACANCES_TICKET = "Vacances : 3 Sauces reste OUVERT ! Reviens nous voir ou commande sur 3sauces.fr";
