import type { Canal, Categorie, ModePaiement } from "@3sauces/supabase";

/**
 * Sous-ensemble public de `produits` : jamais de cout_matiere / est_desactivable
 * (données internes) envoyés au navigateur d'un client anonyme.
 *
 * Les produits à prix libre (plat du jour, prix = null) sont exclus du menu
 * public — on ne peut pas laisser un visiteur anonyme saisir son propre prix
 * sur un formulaire non authentifié (contrairement à la caisse, tenue par un
 * employé de confiance).
 */
export interface ProduitPublic {
  id: string;
  nom: string;
  categorie: Categorie;
  prix: number;
  description: string | null;
  nbViandesMax: number;
  /** Si renseigné, viande fixe imposée (ex: Menu Collégien = Poulet) : pas de sélecteur de viande. */
  viandeImposee: string | null;
  /** Nombre max de sauces incluses sans supplément dans le configurateur (0 = pas de sauces proposées). */
  nbSaucesIncluses: number;
  /** Si vrai, le configurateur propose des ajouts payants illimités (viande/sauce supplémentaire). */
  autoriseExtras: boolean;
  /** Nombre de saveurs à choisir avant ajout au panier (0 = ajout direct, 1 = choix obligatoire, ex: Canette 33cl). */
  nbSaveursMax: number;
  /** Si vrai, une canette est incluse dans le prix (ex: Tacos, Barquette, Bowl, Menu Étudiant) : le configurateur propose alors le choix de sa saveur. */
  canetteIncluse: boolean;
  /** Si vrai, la salade est incluse dans la recette mais le client doit choisir explicitement de la garder ou non (ex: Barquettes). */
  saladeIncluse: boolean;
  /** Si renseigné, le configurateur propose une case "+ Salade (X€)" facultative (ex: Tacos, Tacos Bowl). Null = non proposée. */
  saladePrixOption: number | null;
  /** Si vrai, le configurateur propose un choix gratuit obligatoire parmi les accompagnements actifs aujourd'hui (ex: Plats du jour) — jamais la "Salade" elle-même, incluse automatiquement sans choix quand elle fait partie de la recette. */
  accompagnementInclus: boolean;
  /** Si vrai, le client choisit une salade OU une boisson, incluse dans le prix (ex: Poisson grillé) — jamais les deux, jamais de supplément. */
  saladeOuBoisson: boolean;
  /** Famille d'une boisson (canette, 2L, 50cl, eau), null pour un produit qui n'est pas une boisson ou pas encore classé. */
  familleBoisson: "canette" | "boisson_2l" | "boisson_50cl" | "eau" | null;
  /** Quantité restante aujourd'hui (plats du jour) — null = illimité. */
  stockJour: number | null;
  /** Heure limite (Mayotte) pour commander ce produit le jour même (ex: 11 = avant 11 h) ; null = aucune limite. */
  commandeAvantHeure?: number | null;
}

/**
 * Sous-ensemble des champs de `ProduitPublic` réellement utilisés par les
 * configurateurs (ViandeModalPublique, SaveurModalPublique,
 * QuantiteModalPublique) — `prix` y est nullable pour permettre la
 * réutilisation telle quelle de ces mêmes fenêtres à la caisse (produits à
 * prix libre du jour, ex: "Plat du jour"), jamais le cas côté site public
 * (déjà exclus de `listerProduitsPublics`). `ProduitPublic` (prix non
 * nullable) satisfait ce type sans aucune adaptation.
 */
export type ProduitConfigurable = Omit<ProduitPublic, "prix"> & { prix: number | null };

export interface ViandePublique {
  id: string;
  nom: string;
}

export interface SaucePublique {
  id: string;
  nom: string;
}

export interface SaveurPublique {
  id: string;
  nom: string;
}

/** Petite bouteille d'eau proposée, au choix de la canette, dans la formule d'un plat du jour à boisson incluse (ex : Pilaou au poisson). */
export const NOM_EAU_FORMULE_PLAT = "Eau 50cl";

/**
 * Boisson de formule dont le prix est celui de la carte AVEC la boisson (plat du jour à boisson incluse, ex : Pilaou au poisson 13 €) :
 * aucun supplément quand le client en prend une, 1,50 € de moins s'il la refuse. Ailleurs (Tacos, Barquette, Bowl) le prix de la carte
 * est celui SANS boisson, +1,50 € si elle est ajoutée ; le Menu Étudiant n'a jamais de supplément ni de réduction.
 */
/** Formules dont la canette est obligatoire et le prix fixe : jamais de « sans boisson », ni réduction, ni supplément (Menu Étudiant, 1/2 poulet grillé). */
export function boissonObligatoire(nom: string): boolean {
  return nom === NOM_PRODUIT_MENU_ETUDIANT || nom === NOM_PRODUIT_FORMULE_POULET;
}

/**
 * Cette ligne apporte-t-elle une boisson déjà incluse dans son prix ? Menu Étudiant et ½ poulet : toujours. Plat du jour à boisson incluse :
 * sauf « sans boisson ». Tacos / Barquette / Bowl et plats « salade ou boisson » : seulement si le client a ajouté sa boisson (prix de carte SANS boisson).
 * Sert à refuser la canette offerte (offre « 1 canette par tranche de 10 € ») sur une commande qui contient déjà une boisson incluse.
 */
export function ligneAvecBoissonIncluse(
  produit: { categorie: string; canetteIncluse: boolean; nom: string },
  boissonIncluse: string | null | undefined,
  sansBoisson: boolean | null | undefined
): boolean {
  if (sansBoisson === true) return false;
  if (boissonObligatoire(produit.nom)) return true;
  if (produit.categorie === "plat_du_jour" && produit.canetteIncluse) return true;
  return typeof boissonIncluse === "string" && boissonIncluse !== "";
}

export function ajustementBoissonFormule(
  produit: { categorie: string; canetteIncluse: boolean; nom: string },
  sansBoisson: boolean,
  boissonIncluse: string | null = null,
  boissons50cl: { nom: string; prix: number }[] = []
): number {
  if (!produit.canetteIncluse || boissonObligatoire(produit.nom)) return 0;
  if (produit.categorie === "plat_du_jour") return sansBoisson ? -MONTANT_REDUCTION_SANS_BOISSON : 0;
  return sansBoisson ? 0 : supplementBoissonFormule(boissonIncluse, boissons50cl);
}

/** Boissons au choix de la formule d'un produit : les canettes, plus la petite eau pour un plat du jour à boisson incluse. */
export function saveursFormule(produit: { categorie: string; canetteIncluse: boolean }, saveurs: SaveurPublique[]): SaveurPublique[] {
  return produit.canetteIncluse && produit.categorie === "plat_du_jour"
    ? [...saveurs, { id: "eau-formule", nom: NOM_EAU_FORMULE_PLAT }]
    : saveurs;
}

/**
 * Produits "supplément" utilisés à l'intérieur du configurateur
 * Tacos/Barquette/Bowl (viande et sauce en plus, avec supplément de prix),
 * jamais affichés comme catégorie autonome sur la page principale — cf.
 * commande-publique-app.tsx qui filtre `categorie === "supplement"`.
 */
export const NOM_PRODUIT_VIANDE_SUPPLEMENTAIRE = "Viande supplémentaire";
export const NOM_PRODUIT_SAUCE_SUPPLEMENTAIRE = "Sauce supplémentaire";
export const NOM_PRODUIT_SALADE_SUPPLEMENTAIRE = "Salade supplémentaire";
/** Réduction pour une formule à canette incluse (Tacos, Barquette, Bowl) commandée sans la canette. */
export const MONTANT_REDUCTION_SANS_BOISSON = 1.5;
/** Supplément quand le client prend la salade ET la boisson d'un plat "salade ou boisson" (ex: Poisson grillé 13 € → 15 €). */
export const MONTANT_SUPPLEMENT_SALADE_ET_BOISSON = 2;
/** Supplément « Oignons frits » (snacks), par plat — prix fixe, jamais envoyé par le client. */
export const MONTANT_OIGNONS_FRITS = 1;
/** Une boisson 50 cl choisie dans une formule snack coûte son prix de la carte moins ce montant (ex. 2,50 € → 2,00 €). */
export const REMISE_BOISSON_50CL_EN_FORMULE = 0.5;

/** Supplément de la boisson incluse dans une formule : 1,50 € la canette, prix 50 cl − 0,50 € pour une 50 cl. */
export function supplementBoissonFormule(boissonIncluse: string | null, boissons50cl: { nom: string; prix: number }[]): number {
  const b = boissons50cl.find((x) => x.nom === boissonIncluse);
  return b ? Math.round((b.prix - REMISE_BOISSON_50CL_EN_FORMULE) * 100) / 100 : MONTANT_REDUCTION_SANS_BOISSON;
}
/** Seule formule à canette incluse jamais éligible à "Sans boisson" — décision explicite du patron. */
export const NOM_PRODUIT_MENU_ETUDIANT = "Menu Étudiant";
/** Formule test « 1/2 poulet grillé + frites + salade + 1 canette » à 13 € (commande avant 12 h, 20 par jour). */
export const NOM_PRODUIT_FORMULE_POULET = "1/2 poulet grillé";

export interface ParametresLivraisonPublic {
  heureDebut: string; // "HH:MM:SS"
  heureFin: string;
  minimumCommande: number;
  zonesActives: string[]; // communes autorisées, ex: ["Dembéni"]
  siteOuvert: boolean;
  /** Interrupteur dédié livraison, distinct de siteOuvert et des zones — configuré depuis /patron. */
  livraisonActive: boolean;
  /** Ids des lieux de livraison coupés un par un (voir lieux-livraison.ts) ; l'interrupteur général reste prioritaire. */
  lieuxDesactives: string[];
  /** Créneaux de livraison fermés (voir creneaux-fermes.ts). */
  creneauxFermes: string[];
  /** Jours de fermeture hebdomadaire (0 = dimanche ... 6 = samedi), configurés depuis /patron. */
  joursFermeture: number[];
  /** Remise de lancement (-2€ dès 10€) active aujourd'hui — dates configurées depuis /patron. */
  remiseLancementActive: boolean;
  /** "9 octobre" — pré-formaté, uniquement renseigné si remiseLancementActive. */
  remiseLancementFinLibelle: string | null;
}

export interface LigneCommandePubliquePayload {
  produitId: string;
  quantite: number;
  /** Unités ajoutées depuis le bloc « Et avec ça ? » du panier (suivi des ventes complémentaires), revérifié côté serveur. */
  quantiteSuggeree?: number;
  viandes: string[];
  sauces: string[];
  saveurs: string[];
  /** Saveur choisie pour la canette incluse dans la formule (Tacos/Barquette/Bowl/Menu Étudiant), null si sans objet. */
  boissonIncluse: string | null;
  /** Client a explicitement refusé la canette incluse (-1,50€) — jamais déduit de `boissonIncluse === null`. */
  sansBoisson?: boolean;
  /** Le client ne veut aucune sauce (produit à sauces incluses). */
  sansSauce?: boolean;
  /** Salade en supplément payant (Tacos/Bowl), intégrée à la ligne. */
  saladeOption?: boolean;
  /** Viandes en supplément payant (une entrée par unité), intégrées à la ligne (snacks uniquement). */
  viandesSupplementaires?: string[];
  /** Sauces en supplément payant (une entrée par unité), intégrées à la ligne (snacks uniquement). */
  saucesSupplementaires?: string[];
  /** Oignons frits en supplément (snacks) — prix fixe `MONTANT_OIGNONS_FRITS`. */
  oignonsFrits?: boolean;
  /** Choix explicite "garder la salade" (true/false) sur un produit à salade incluse obligatoire, null si sans objet. */
  saladeIncluse: boolean | null;
  /** Accompagnements gratuits choisis parmi la liste (ex: Plat du jour), tableau vide si sans objet — jusqu'à 2 si combinables, exactement 1 si exclusif. */
  accompagnementsInclus: string[];
  /** Nom optionnel du convive ("Pour Rachid"), porté par toutes les lignes d'un même plat en mode groupé, null en mode simple. */
  pourQui: string | null;
  /** Index du plat-conteneur en mode "Commande groupée" (0, 1, 2...), null en mode "Commande simple" — décision explicite du client, jamais déduite du contenu. */
  platIndex: number | null;
}

export type CanalPublic = Extract<Canal, "sur_place" | "emporter" | "livraison">;

export interface CreerCommandePubliquePayload {
  canal: CanalPublic;
  nom: string;
  prenom: string;
  /** `null` = laissé vide par un client déjà connu de ce numéro (garde l'email déjà enregistré), jamais pour un nouveau client. */
  email: string | null;
  telephone: string;
  modePaiement: ModePaiement;
  lignes: LigneCommandePubliquePayload[];
  // Livraison uniquement :
  adresse?: string;
  zone?: string;
  /** Nouveau site : lieu de livraison (cf. lieux-livraison.ts) + précision (mairie, CCAS, rue…). */
  lieuId?: string;
  precision?: string;
  // Créneau souhaité (heure de passage ou de livraison), "HH:MM".
  creneauHeure: string;
  /** Date de retrait/livraison souhaitée, "YYYY-MM-DD" (heure de Mayotte). Peut être un jour futur (commande à l'avance). */
  date: string;
  /** Case "J'accepte les CGV et la politique de confidentialité" — obligatoire, revérifié serveur. */
  consentementCgv: boolean;
  /** Téléphone + email tels que saisis dans la carte fidélité pour voir le solde — requis si nbTampons > 0, revérifiés contre la fiche client côté serveur. */
  fideliteTelephone?: string;
  fideliteEmail?: string;
  /** Nombre de tampons fidélité (10€ chacun) à utiliser sur cette commande — revérifié intégralement côté serveur (disponibilité réelle, FIFO). */
  nbTampons?: number;
  /** Un parfum par boisson 2L offerte (palier GROUPE_4, une par tranche de 40€) — longueur revérifiée côté serveur. */
  boissonOfferteSaveurs?: string[];
  /** Un parfum par canette offerte (offre du jour, une par tranche de 10 €) — longueur revérifiée côté serveur. */
  canetteOfferteSaveurs?: string[];
  /** Le panier affiché au client comptait un menu étudiant offert : le serveur répond 409 si l'offre n'est plus applicable (après 12 h, points de fidélité utilisés). */
  menuEtudiantOffert?: boolean;
  /** Code du lien de parrainage (3sauces.fr/?parrain=CODE) mémorisé par le navigateur — le serveur vérifie tout (code connu, numéro jamais vu). */
  codeParrain?: string;
  /** Profil déclaré par le client (étudiant, lycéen, enseignant, salarié, autre) — voir lib/profil-client.ts. */
  profil?: string;
  /** Les 2 sauces choisies pour le cadeau « ailes + frites » (offre du jour dès 20 €) — revérifiées côté serveur. */
  cadeauSauces?: string[];
  /** Étiquette de campagne (lien ?src=) mémorisée à l'arrivée sur le site — nettoyée côté serveur. */
  sourceCampagne?: string;
}
