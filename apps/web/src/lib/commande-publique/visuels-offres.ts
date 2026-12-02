/**
 * Visuels d'offre affichés en haut de l'accueil de 3sauces.fr.
 * On ajoute une entrée (période AAAA-MM-JJ à l'heure de Mayotte) et les deux images dans `public/offres/`.
 * Téléphone (portrait) : le carré ; tablette et ordinateur (paysage) : le format large. Pas de visuel : bandeau texte.
 */
export type VisuelOffre = {
  /** Premier et dernier jour d'affichage (AAAA-MM-JJ, heure de Mayotte). */
  debut: string;
  fin: string;
  /** Si renseigné : le visuel n'est affiché qu'AVANT cette heure (ex. 11 = avant 11 h), pour une offre qui ne se commande plus ensuite. */
  avantHeure?: number;
  carre: string;
  paysage: string;
  /** Vrai = un seul visuel carré (pas de version paysage) : il reste de taille modeste sur ordinateur au lieu de s'étirer. */
  carreSeul?: boolean;
  /** Texte alternatif (lecteurs d'écran, image qui ne charge pas). */
  alt: string;
  /** Produit ouvert directement au clic sur le visuel (nom exact dans la carte) ; absent = le Menu Étudiant. */
  produit?: string;
};

export const VISUELS_OFFRES: readonly VisuelOffre[] = [
  {
    debut: "2026-11-27",
    fin: "2026-11-27",
    carre: "/offres/menu-etudiant-2026-11-27-carre.jpg",
    paysage: "/offres/menu-etudiant-2026-11-27-paysage.jpg",
    alt: "Aujourd'hui seulement : 3 Menus Étudiants achetés, le 4ᵉ est offert. Menu Étudiant à 8 € : mini tacos 1 viande, frites et canette. Commande sur 3sauces.fr.",
  },
  {
    // Offre du mercredi 02/12/2026 (test « 2ᵉ demi-poulet à -50 % ») : affichée avant 12 h seulement ; ensuite, le visuel permanent du poulet reprend.
    debut: "2026-12-02",
    fin: "2026-12-02",
    avantHeure: 12,
    carre: "/offres/poulet-2e-2026-12-02-carre.webp",
    paysage: "/offres/poulet-2e-2026-12-02-carre.webp",
    carreSeul: true,
    alt: "Aujourd'hui : un demi-poulet acheté, le 2ᵉ à -50 %. 1/2 poulet grillé, frites, salade et canette pour 13 €. Commande avant 12 h sur 3sauces.fr, quantité limitée.",
    produit: "1/2 poulet grillé",
  },
  {
    debut: "2026-11-30",
    fin: "2026-12-12",
    carre: "/offres/poulet-grille-carre.jpg",
    paysage: "/offres/poulet-grille-paysage.jpg",
    alt: "Nouveau : 1/2 poulet grillé, frites, salade et une canette pour 13 €. Quantité limitée, commande avant 12 h sur 3sauces.fr.",
    produit: "1/2 poulet grillé",
  },
];

/** Visuel à afficher ce jour-là, à cette heure (minutes depuis minuit, heure de Mayotte). */
export function visuelOffreDuJour(jour: string, minutesMayotte: number = 0): VisuelOffre | null {
  return (
    VISUELS_OFFRES.find((v) => jour >= v.debut && jour <= v.fin && (v.avantHeure === undefined || minutesMayotte < v.avantHeure * 60)) ?? null
  );
}
