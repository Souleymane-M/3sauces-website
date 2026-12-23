import { debutTranche, messageCreneauFerme, trancheFermee } from "@/lib/commande-publique/creneaux-fermes";
import { chargerCreneauxFermes } from "@/lib/commande-publique/creneaux-fermes-base";
import { NextResponse } from "next/server";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import { requireRole } from "@/lib/auth/get-session";
import { chargerCaisseOuverte } from "@/lib/patron/parametres";
import { normaliserTelephone } from "@/lib/telephone";
import { resoudreTelephoneClient } from "@/lib/telephone-client";
import { lireProfilClient } from "@/lib/profil-client";
import { enregistrerProfilClient } from "@/lib/profil-client-serveur";
import { normaliserEmail } from "@/lib/email";
import { demanderConfirmationEmail, emailEstConfirme, poserEmailNonConfirme } from "@/lib/fidelite/email-confirme";
import { notifierPaiementConfirme, notifierCommandeRecue, notifierCommandeModifiee } from "@/lib/notifications/paiement";
import { messageTempsFort } from "@/lib/commande-publique/temps-forts";
import { TAUX_POINTS_AVEC_CANETTE, nombreCanettesOffertes, nombreCanettesOffertesComptoir } from "@/lib/commande-publique/offre-canette";
import { chargerLieuxDesactives } from "@/lib/commande-publique/lieux-desactives";
import { lieuDeLAdresse, lieuOuvert, messageLieuIndisponible, minimumLivraison } from "@/lib/commande-publique/lieux-livraison";
import { suiviOffresCommande } from "@/lib/commande-publique/offres-commande";
import {
  NOM_PRODUIT_VIANDE_SUPPLEMENTAIRE,
  MONTANT_OIGNONS_FRITS,
  NOM_PRODUIT_SAUCE_SUPPLEMENTAIRE,
  ajustementBoissonFormule, ligneAvecBoissonIncluse,
  NOM_EAU_FORMULE_PLAT,
  MONTANT_SUPPLEMENT_SALADE_ET_BOISSON,
  NOM_PRODUIT_MENU_ETUDIANT,
  boissonObligatoire,
} from "@/lib/commande-publique/types";
import {
  construireHeureSouhaiteeUtc,
  creneauDansPlage,
  dateIsoValide,
  dateMayotteIso,
  prochainesDatesOuvertes,
  jourSemaineIso,
} from "@/lib/commande-publique/creneau";
import type { CreerCommandePayload, LigneCommande, LigneCommandePayload, ModifierCommandePayload } from "@/lib/caisse/types";
import { STATUTS_MODIFIABLES } from "@/lib/caisse/modification";
import { compterPlatsGroupes, SEUIL_MINIMUM_GROUPE, SEUIL_MINIMUM_PLAT, totauxParPlat } from "@/lib/plats";
import { MONTANT_RECOMPENSE } from "@/lib/fidelite/regles";
import { compterTamponsDisponibles, calculerTamponsPourTicket } from "@/lib/fidelite/tampons";
import { chargerMessageDuMoment } from "@/lib/patron/parametres";
import { MONTANT_REMISE_LANCEMENT, SEUIL_REMISE_LANCEMENT, remiseLancementActive } from "@/lib/commande-publique/remise-lancement";
import {
  NOM_PRODUIT_BOISSON_OFFERTE,
  palierGroupeActif,
  compterPlatsPourPalier,
  nombreBoissonsOffertes,
  type PalierGroupe,
} from "@/lib/commande-publique/groupe-priorite";

const CANAUX_CAISSE = ["sur_place", "emporter", "livraison"] as const;
const MODES_PAIEMENT_CAISSE = ["especes", "cb", "mixte"] as const;
const TOLERANCE_ARRONDI_PAIEMENT = 0.01;

/**
 * Nom + prénom sont désormais tous les deux optionnels sur place/à
 * emporter (seul le téléphone reste obligatoire, demande explicite du
 * patron le 2026-10-22 pour fluidifier la file au comptoir) — `null`
 * quand aucun des deux n'est renseigné, pour que l'impression affiche le
 * numéro de commande à la place plutôt qu'une ligne vide.
 */
function nomClientAffiche(prenom: string, nom: string): string | null {
  return [prenom, nom].filter(Boolean).join(" ") || null;
}

/**
 * "Mixte" n'est jamais une valeur de `paiements.mode` (toujours especes/cb
 * individuellement) — seulement de `commandes.mode_paiement`. Revérifie que
 * chaque part est positive, d'un mode réel, et que leur somme correspond
 * exactement au montant dû (± arrondi) : jamais confiance dans le total
 * calculé côté client.
 */
function validerPaiementsMixte(
  paiementsBruts: unknown,
  montantAttendu: number
): { mode: "especes" | "cb"; montant: number }[] | null {
  if (!Array.isArray(paiementsBruts) || paiementsBruts.length === 0) return null;
  const paiements: { mode: "especes" | "cb"; montant: number }[] = [];
  for (const p of paiementsBruts) {
    const mode = (p as { mode?: unknown })?.mode;
    const montant = Number((p as { montant?: unknown })?.montant);
    if ((mode !== "especes" && mode !== "cb") || !Number.isFinite(montant) || montant <= 0) {
      return null;
    }
    paiements.push({ mode, montant: Math.round(montant * 100) / 100 });
  }
  const somme = Math.round(paiements.reduce((t, p) => t + p.montant, 0) * 100) / 100;
  if (Math.abs(somme - Math.round(montantAttendu * 100) / 100) > TOLERANCE_ARRONDI_PAIEMENT) {
    return null;
  }
  return paiements;
}

// Plafond de lignes repris du site public (cf. /api/commande) — jamais
// atteint en caisse en pratique. La quantité par ligne, en revanche, DOIT
// être plus large qu'au public : un article à 2€ (ex: Brochettes bœuf x3)
// dépasse vite 20 paquets sur une grosse commande groupée au comptoir
// (50€ = 25 paquets, cas réel bloqué le 2026-10-19, sans aucun message
// expliquant pourquoi). Le personnel de caisse est de confiance — rien à
// protéger ici comme sur le site public, qui garde son propre plafond à 20.
// Caisse = employé connecté, pas ouverte à internet : plafonds très larges, simple filet contre une saisie aberrante.
const MAX_LIGNES_PAR_COMMANDE = 2000;
const MAX_QUANTITE_PAR_LIGNE = 9999;

/**
 * Après un refus de stock : dit QUEL plat manque et combien il en reste.
 * `dejaReserve` = quantités de la commande en cours de modification, qui lui restent acquises.
 */
async function nommerProduitsEnRupture(
  supabase: ReturnType<typeof createServiceSupabaseClient>,
  demandes: Map<string, number>,
  dejaReserve: Map<string, number> = new Map()
): Promise<string> {
  const { data } = await supabase.from("produits").select("id, nom, stock_jour").in("id", [...demandes.keys()]);
  const manquants = (data ?? []).flatMap((p) => {
    if (p.stock_jour === null) return [];
    const disponible = p.stock_jour + (dejaReserve.get(p.id) ?? 0);
    if ((demandes.get(p.id) ?? 0) <= disponible) return [];
    return [disponible > 0 ? `« ${p.nom} » : il n'en reste que ${disponible}.` : `« ${p.nom} » est épuisé.`];
  });
  return manquants.length > 0 ? manquants.join(" ") : "Un plat du jour vient d'être épuisé.";
}

/** Levée par `validerLignesCommande` pour toute erreur imputable au client (400) — jamais une erreur serveur. */
class ErreurValidation extends Error {}

interface LignesValidees {
  lignes: LigneCommande[];
  montantBrut: number;
  nbPlats: number;
  palierGroupe: PalierGroupe;
  coutMatiereTotal: number;
  coutIncomplet: boolean;
  produitParId: Map<string, { id: string; stock_jour: number | null }>;
  /** Canettes offertes ajoutées par l'offre en cours (une par tranche de 10 € payés) : le taux de points de la commande passe à 0,5. */
  nbCanettesOffertes: number;
}

/**
 * Cœur de validation partagé entre la création (POST) et la modification
 * (PATCH) d'une commande caisse : reconstruit et revalide chaque ligne à
 * partir de la carte en base (jamais de confiance dans ce qu'envoie le
 * navigateur), calcule le montant brut, le nombre de plats et le palier
 * "commande groupée" (boisson 2L offerte). Lève `ErreurValidation` pour
 * toute erreur imputable au client — jamais un throw générique, pour que
 * l'appelant puisse toujours répondre 400 avec un message clair.
 *
 * `lignesExistantes` (PATCH uniquement) : quantités déjà réservées par la
 * commande qu'on modifie, à "rendre" avant de vérifier le stock du jour —
 * sinon un plat déjà entièrement réservé par CETTE commande (donc à
 * `stock_jour: 0` depuis sa création) semble en rupture dès qu'on touche
 * à n'importe quelle autre ligne, même en ne retirant qu'une boisson. Bug
 * réel constaté le 2026-10-22 : retirer une boisson d'une commande avec
 * poisson bloquait la modification en annonçant le poisson épuisé, alors
 * qu'il était déjà dans le panier du client.
 */
async function validerLignesCommande(
  supabase: ReturnType<typeof createServiceSupabaseClient>,
  lignesBrutes: unknown,
  boissonOfferteSaveursBrut: unknown,
  lignesExistantes?: { produitId?: string; quantite?: number }[],
  /** Points de fidélité (10 € chacun) que le client veut utiliser : la boisson 2 L offerte se calcule sur ce qu'il PAIE vraiment. */
  nbTamponsDemandes = 0,
  /** Saveurs choisies pour les canettes offertes de l'offre en cours (une par tranche de 10 € payés), comme sur le site. */
  canetteOfferteSaveursBrut: unknown = undefined,
  /** Jour de service de la commande (AAAA-MM-JJ) : l'offre canette ne vaut que les jours de l'offre. */
  dateService: string = dateMayotteIso(),
  /** Commande d'origine publique (site) modifiée ici : elle garde la règle du site (offre active depuis le 25/11), pas celle du comptoir. */
  commandeDuSite = false
): Promise<LignesValidees> {
  if (!Array.isArray(lignesBrutes) || lignesBrutes.length === 0) {
    throw new ErreurValidation("Requête invalide : au moins une ligne de commande est requise.");
  }
  if (lignesBrutes.length > MAX_LIGNES_PAR_COMMANDE) {
    throw new ErreurValidation("Panier trop volumineux.");
  }

  const produitIds = [...new Set((lignesBrutes as LigneCommandePayload[]).map((l) => l.produitId))];
  const { data: produits, error: erreurProduits } = await supabase
    .from("produits")
    .select(
      "id, nom, categorie, prix, cout_matiere, canette_incluse, nb_viandes_max, viande_imposee, nb_sauces_incluses, nb_saveurs_max, actif, salade_incluse, salade_prix_option, accompagnement_inclus, salade_ou_boisson, stock_jour"
    )
    .in("id", produitIds);
  if (erreurProduits) {
    throw new Error("Erreur serveur (produits).");
  }

  const dejaReserveParProduit = new Map<string, number>();
  for (const l of lignesExistantes ?? []) {
    if (l.produitId && l.quantite) {
      dejaReserveParProduit.set(l.produitId, (dejaReserveParProduit.get(l.produitId) ?? 0) + l.quantite);
    }
  }

  const { data: viandesActives, error: erreurViandes } = await supabase.from("viandes").select("nom").eq("actif", true);
  if (erreurViandes) throw new Error("Erreur serveur (viandes).");
  const nomsViandesValides = new Set((viandesActives ?? []).map((v) => v.nom));

  const { data: saucesActives, error: erreurSauces } = await supabase.from("sauces").select("nom").eq("actif", true);
  if (erreurSauces) throw new Error("Erreur serveur (sauces).");
  const nomsSaucesValides = new Set((saucesActives ?? []).map((s) => s.nom));

  const { data: saveursActives, error: erreurSaveurs } = await supabase.from("saveurs").select("nom").eq("actif", true);
  if (erreurSaveurs) throw new Error("Erreur serveur (saveurs).");
  const nomsSaveursValides = new Set((saveursActives ?? []).map((s) => s.nom));

  // Parfums Boisson 2L : référentiel indépendant de `saveurs` (canettes),
  // uniquement pour ce produit (cf. NOM_PRODUIT_BOISSON_OFFERTE).
  const { data: parfums2lActifs, error: erreurParfums2l } = await supabase.from("parfums_2l").select("nom").eq("actif", true);
  if (erreurParfums2l) throw new Error("Erreur serveur (parfums Boisson 2L).");
  const nomsParfums2lValides = new Set((parfums2lActifs ?? []).map((s) => s.nom));

  // Accompagnements proposables en choix gratuit inclus (Plats du jour) —
  // jamais "Salade", incluse automatiquement sans choix (mécanisme distinct).
  const { data: accompagnementsActifs, error: erreurAccompagnements } = await supabase
    .from("produits")
    .select("nom, prix")
    .eq("categorie", "accompagnement")
    .eq("actif", true)
    .neq("nom", "Salade");
  if (erreurAccompagnements) throw new Error("Erreur serveur (accompagnements).");
  const nomsAccompagnementsValides = new Set((accompagnementsActifs ?? []).map((a) => a.nom));
  const prixAccompagnement = new Map((accompagnementsActifs ?? []).map((a) => [a.nom, Number(a.prix ?? 0)]));

  // Mêmes règles que le site public : prix des suppléments (viande / sauce en plus) et boissons 50 cl lus en base.
  const { data: produitsSupplements, error: erreurSupplements } = await supabase
    .from("produits")
    .select("nom, prix")
    .in("nom", [NOM_PRODUIT_VIANDE_SUPPLEMENTAIRE, NOM_PRODUIT_SAUCE_SUPPLEMENTAIRE])
    .eq("actif", true);
  if (erreurSupplements) throw new Error("Erreur serveur (suppléments).");
  const prixViandeSupplementaire = (produitsSupplements ?? []).find((p) => p.nom === NOM_PRODUIT_VIANDE_SUPPLEMENTAIRE)?.prix ?? null;
  const prixSauceSupplementaire = (produitsSupplements ?? []).find((p) => p.nom === NOM_PRODUIT_SAUCE_SUPPLEMENTAIRE)?.prix ?? null;
  const { data: boissons50clActives, error: erreurBoissons50cl } = await supabase
    .from("produits")
    .select("nom, prix")
    .eq("categorie", "boisson")
    .eq("famille_boisson", "boisson_50cl")
    .eq("actif", true);
  if (erreurBoissons50cl) throw new Error("Erreur serveur (boissons 50 cl).");
  const boissons50cl = (boissons50clActives ?? []).map((b) => ({ nom: b.nom, prix: Number(b.prix ?? 0) }));

  const produitParId = new Map((produits ?? []).map((p) => [p.id, p]));
  const lignes: LigneCommande[] = [];

  for (const ligneBrute of lignesBrutes as LigneCommandePayload[]) {
    const produit = produitParId.get(ligneBrute.produitId);
    if (!produit) {
      throw new ErreurValidation("Un produit du panier n'existe plus dans la carte. Vide le panier et recommence.");
    }
    if (!produit.actif) {
      throw new ErreurValidation(`« ${produit.nom} » n'est plus disponible : retire-le du panier.`);
    }

    const quantite = Number(ligneBrute.quantite);
    if (!Number.isInteger(quantite) || quantite < 1 || quantite > MAX_QUANTITE_PAR_LIGNE) {
      throw new ErreurValidation(
        `Quantité invalide pour ${produit.nom} : maximum ${MAX_QUANTITE_PAR_LIGNE} par ligne.`
      );
    }

    // Pré-check informatif (stock du jour, ex: plats du jour) — le vrai
    // garde-fou contre la concurrence est le décrément/ajustement atomique
    // juste avant l'insertion/mise à jour de la commande (cf. plus bas). En
    // modification, on rend d'abord la quantité déjà réservée par CETTE
    // commande : sinon un plat qu'elle a déjà entièrement épuisé (stock_jour
    // à 0 depuis sa création) semble en rupture dès qu'on retouche la
    // commande, même pour une ligne sans rapport (ex: retirer une boisson).
    if (produit.stock_jour !== null) {
      const stockDisponiblePourCetteCommande = produit.stock_jour + (dejaReserveParProduit.get(produit.id) ?? 0);
      if (quantite > stockDisponiblePourCetteCommande) {
        throw new ErreurValidation(
          `Il ne reste que ${stockDisponiblePourCetteCommande} ${produit.nom} disponible(s) aujourd'hui.`
        );
      }
    }

    const viandes = Array.isArray(ligneBrute.viandes) ? ligneBrute.viandes : [];
    if (viandes.length !== produit.nb_viandes_max) {
      throw new ErreurValidation(`${produit.nom} nécessite exactement ${produit.nb_viandes_max} viande(s) sélectionnée(s).`);
    }
    const viandeAbsente = viandes.find((v) => !nomsViandesValides.has(v));
    if (viandeAbsente !== undefined) {
      throw new ErreurValidation(`La viande « ${viandeAbsente} » n'est plus disponible : retire la ligne ${produit.nom} du panier et refais-la.`);
    }

    // Produit "verrouillé" (ex: Menu Collégien) : la viande envoyée doit
    // correspondre à la viande imposée en base.
    if (produit.viande_imposee && viandes[0] !== produit.viande_imposee) {
      throw new ErreurValidation(`${produit.nom} est disponible uniquement en ${produit.viande_imposee}.`);
    }

    // Sauces : même double régime que /api/commande — "Sauce supplémentaire"
    // exige exactement 1 sauce par ligne, sinon le maximum vient de
    // `nb_sauces_incluses` du produit lui-même. Doublons autorisés (ex:
    // "double mayo"), même mécanique que les viandes.
    const sauces = Array.isArray(ligneBrute.sauces) ? ligneBrute.sauces : [];
    const estSauceSupplementaire = produit.nom === NOM_PRODUIT_SAUCE_SUPPLEMENTAIRE;
    // "Sans sauce" : choix explicite du client, jamais déduit d'une liste vide.
    const sansSauce = ligneBrute.sansSauce === true;
    if (estSauceSupplementaire) {
      if (sauces.length !== 1) {
        throw new ErreurValidation("Sélectionne exactement une sauce supplémentaire.");
      }
    } else {
      const maxSaucesIncluses = produit.nb_sauces_incluses ?? 0;
      if (sauces.length > maxSaucesIncluses) {
        throw new ErreurValidation(
          maxSaucesIncluses === 0 ? `Sauces non disponibles sur ${produit.nom}.` : `Maximum ${maxSaucesIncluses} sauces sur ${produit.nom}.`
        );
      }
      if (sansSauce && (maxSaucesIncluses === 0 || sauces.length > 0)) {
        throw new ErreurValidation(`Choix "sans sauce" incohérent sur ${produit.nom}.`);
      }
      if (maxSaucesIncluses > 0 && sauces.length === 0 && !sansSauce) {
        throw new ErreurValidation(`Choisis au moins 1 sauce sur ${produit.nom}.`);
      }
    }
    const sauceAbsente = sauces.find((s) => !nomsSaucesValides.has(s));
    if (sauceAbsente !== undefined) {
      throw new ErreurValidation(`La sauce « ${sauceAbsente} » n'est plus disponible : retire la ligne ${produit.nom} du panier et refais-la.`);
    }

    // Saveur (produit vendu directement à la saveur, ex: Canette 33cl) : un
    // choix exact et obligatoire dès que `nb_saveurs_max > 0`.
    const saveurs = Array.isArray(ligneBrute.saveurs) ? ligneBrute.saveurs : [];
    if (saveurs.length !== produit.nb_saveurs_max) {
      throw new ErreurValidation(
        produit.nb_saveurs_max === 0
          ? `Pas de choix de saveur sur ${produit.nom}.`
          : `${produit.nom} nécessite exactement ${produit.nb_saveurs_max} saveur(s) sélectionnée(s).`
      );
    }
    // La Boisson 2L a son propre référentiel de parfums, indépendant de
    // `saveurs` (canettes) — cf. lib/patron/options.ts.
    const listeSaveursValides = produit.nom === NOM_PRODUIT_BOISSON_OFFERTE ? nomsParfums2lValides : nomsSaveursValides;
    const saveurAbsente = saveurs.find((s) => !listeSaveursValides.has(s));
    if (saveurAbsente !== undefined) {
      throw new ErreurValidation(`Le parfum « ${saveurAbsente} » n'est plus disponible : retire la ligne ${produit.nom} du panier et refais-la.`);
    }

    // Boisson incluse (Tacos/Barquette/Bowl/Menu Étudiant) : n'a de sens que
    // si le produit inclut effectivement une canette.
    const boissonIncluse = typeof ligneBrute.boissonIncluse === "string" ? ligneBrute.boissonIncluse : null;
    if (boissonIncluse !== null) {
      if (!produit.canette_incluse && !produit.salade_ou_boisson) {
        throw new ErreurValidation(`Pas de canette incluse sur ${produit.nom}.`);
      }
      const eauAutorisee = boissonIncluse === NOM_EAU_FORMULE_PLAT && produit.categorie === "plat_du_jour" && produit.canette_incluse;
      const est50cl = boissons50cl.some((b) => b.nom === boissonIncluse);
      if (!eauAutorisee && !est50cl && !nomsSaveursValides.has(boissonIncluse)) {
        throw new ErreurValidation(`La boisson « ${boissonIncluse} » n'est plus disponible : retire la ligne ${produit.nom} du panier et refais-la.`);
      }
    }

    // Sans boisson (-1,50€) : le client refuse explicitement la canette
    // incluse de cette formule — jamais déduit de `boissonIncluse === null`.
    const sansBoisson = ligneBrute.sansBoisson === true;
    if (sansBoisson) {
      if (!produit.canette_incluse) {
        throw new ErreurValidation(`Pas de canette incluse sur ${produit.nom}, rien à retirer.`);
      }
      if (boissonObligatoire(produit.nom)) {
        throw new ErreurValidation(`"Sans boisson" n'est pas proposé sur ${produit.nom}.`);
      }
      if (boissonIncluse !== null) {
        throw new ErreurValidation(`Choix incohérent (saveur + sans boisson) sur ${produit.nom}.`);
      }
    }

    // Différence caisse : un produit à prix libre (ex: "Plat du jour") est
    // autorisé ici (jamais côté public), avec un prix du jour saisi par
    // l'employé plutôt qu'un rejet.
    let prixUnitaire = produit.prix;
    if (prixUnitaire === null) {
      const prixSaisi = Number(ligneBrute.prixSaisi);
      if (!Number.isFinite(prixSaisi) || prixSaisi <= 0) {
        throw new ErreurValidation(`${produit.nom} est à prix libre : indique un prix du jour.`);
      }
      prixUnitaire = prixSaisi;
    }
    // La canette n'est plus incluse dans le prix de base des formules
    // (Tacos/Barquette/Bowl) — elle se rajoute en option, jamais l'inverse.
    // Le Menu Étudiant fait exception : sa boisson est incluse
    // obligatoirement dans son prix de base, jamais de supplément.
    if (produit.canette_incluse && produit.nom !== NOM_PRODUIT_MENU_ETUDIANT) {
      const ajustement = ajustementBoissonFormule({ categorie: produit.categorie, canetteIncluse: true, nom: produit.nom }, sansBoisson, boissonIncluse, boissons50cl);
      prixUnitaire = Math.round((prixUnitaire + ajustement) * 100) / 100;
    }

    // Salade en supplément payant (Tacos/Bowl) : intégrée à la ligne du produit.
    const saladeOption = ligneBrute.saladeOption === true;
    if (saladeOption && produit.salade_prix_option === null) {
      throw new ErreurValidation(`Salade en supplément non proposée sur ${produit.nom}.`);
    }
    if (saladeOption) prixUnitaire = Math.round((prixUnitaire + Number(produit.salade_prix_option)) * 100) / 100;

    // Salade incluse (Barquettes) : choix obligatoire, gratuit — même règle
    // qu'au site public. La salade en option payante (Tacos/Bowl) est un
    // produit "Salade supplémentaire" comme un autre, pas de champ dédié ici.
    let saladeIncluse: boolean | null = null;
    if (produit.salade_incluse || produit.salade_ou_boisson) {
      if (typeof ligneBrute.saladeIncluse !== "boolean") {
        throw new ErreurValidation(`Choix salade requis sur ${produit.nom}.`);
      }
      saladeIncluse = ligneBrute.saladeIncluse;
      // "Salade OU boisson" : au moins l'un des deux (les deux = supplément).
      if (produit.salade_ou_boisson && !saladeIncluse && boissonIncluse === null) {
        throw new ErreurValidation(`Choisis la salade ou la boisson sur ${produit.nom}.`);
      }
      if (produit.salade_ou_boisson && saladeIncluse && boissonIncluse !== null) {
        prixUnitaire = Math.round((prixUnitaire + MONTANT_SUPPLEMENT_SALADE_ET_BOISSON) * 100) / 100;
      }
    } else if (ligneBrute.saladeIncluse !== undefined && ligneBrute.saladeIncluse !== null) {
      throw new ErreurValidation(`Salade non proposée sur ${produit.nom}.`);
    }

    // Accompagnement(s) inclus (Plats du jour) : choix obligatoire, gratuit,
    // parmi les accompagnements actifs ET disponibles aujourd'hui pour ce
    // produit précis — jamais "Salade", incluse automatiquement sans choix.
    // Groupes de combinaison revérifiés ici, jamais confiance dans la seule
    // validation client.
    let accompagnementsInclus: string[] = [];
    if (produit.accompagnement_inclus) {
      const brut = Array.isArray(ligneBrute.accompagnementsInclus) ? ligneBrute.accompagnementsInclus : null;
      if (!brut || brut.length === 0 || brut.length > 6 || brut.some((n) => typeof n !== "string") || new Set(brut).size !== brut.length) {
        throw new ErreurValidation(`Choix d'accompagnement invalide sur ${produit.nom}.`);
      }
      // 2 accompagnements inclus, le 3e et les suivants au prix de l'accompagnement (comme sur le site).
      prixUnitaire = Math.round((prixUnitaire + brut.slice(2).reduce((t, n) => t + (prixAccompagnement.get(n) ?? 0), 0)) * 100) / 100;
      if (brut.some((n) => !nomsAccompagnementsValides.has(n))) {
        throw new ErreurValidation(`Accompagnement non disponible sur ${produit.nom}.`);
      }
      accompagnementsInclus = brut;
    } else if (
      ligneBrute.accompagnementsInclus !== undefined &&
      Array.isArray(ligneBrute.accompagnementsInclus) &&
      ligneBrute.accompagnementsInclus.length > 0
    ) {
      throw new ErreurValidation(`Accompagnement non proposé sur ${produit.nom}.`);
    }

    // Viandes / sauces en plus et oignons frits (snacks) : rattachés à la ligne du produit, comme sur le site.
    const viandesSupplementaires = Array.isArray(ligneBrute.viandesSupplementaires) ? ligneBrute.viandesSupplementaires : [];
    const saucesSupplementaires = Array.isArray(ligneBrute.saucesSupplementaires) ? ligneBrute.saucesSupplementaires : [];
    if (viandesSupplementaires.length > 0 || saucesSupplementaires.length > 0) {
      if (produit.categorie !== "snacking") throw new ErreurValidation(`Suppléments non proposés sur ${produit.nom}.`);
      if (viandesSupplementaires.length > 20 || saucesSupplementaires.length > 20) throw new ErreurValidation(`Trop de suppléments sur ${produit.nom}.`);
      const viandeEnPlusAbsente = viandesSupplementaires.find((v) => typeof v !== "string" || !nomsViandesValides.has(v));
      if (viandeEnPlusAbsente !== undefined) throw new ErreurValidation(`La viande en plus « ${String(viandeEnPlusAbsente)} » n'est plus disponible : retire la ligne ${produit.nom} du panier et refais-la.`);
      const sauceEnPlusAbsente = saucesSupplementaires.find((v) => typeof v !== "string" || !nomsSaucesValides.has(v));
      if (sauceEnPlusAbsente !== undefined) throw new ErreurValidation(`La sauce en plus « ${String(sauceEnPlusAbsente)} » n'est plus disponible : retire la ligne ${produit.nom} du panier et refais-la.`);
      if (viandesSupplementaires.length > 0 && prixViandeSupplementaire === null) throw new ErreurValidation("La viande supplémentaire n'est pas disponible.");
      if (saucesSupplementaires.length > 0 && prixSauceSupplementaire === null) throw new ErreurValidation("La sauce supplémentaire n'est pas disponible.");
    }
    const oignonsFrits = ligneBrute.oignonsFrits === true;
    if (oignonsFrits && produit.categorie !== "snacking") throw new ErreurValidation(`Oignons frits non proposés sur ${produit.nom}.`);
    prixUnitaire =
      Math.round(
        (prixUnitaire +
          (oignonsFrits ? MONTANT_OIGNONS_FRITS : 0) +
          viandesSupplementaires.length * Number(prixViandeSupplementaire ?? 0) +
          saucesSupplementaires.length * Number(prixSauceSupplementaire ?? 0)) *
          100
      ) / 100;

    const pourQuiBrut = typeof ligneBrute.pourQui === "string" ? ligneBrute.pourQui.trim() : "";
    const pourQui = pourQuiBrut ? pourQuiBrut.slice(0, 60) : null;

    // Index du plat-conteneur (mode "Commande groupée" pris au téléphone) —
    // donnée déclarative de l'employé, aucune validation métier au-delà du
    // type.
    const platIndex = typeof ligneBrute.platIndex === "number" ? ligneBrute.platIndex : null;

    lignes.push({
      produitId: produit.id,
      nom: produit.nom,
      categorie: produit.categorie,
      quantite,
      prixUnitaire,
      coutMatiereUnitaire: produit.cout_matiere,
      viandes,
      sauces,
      sansSauce,
      saladeOption,
      viandesSupplementaires,
      saucesSupplementaires,
      oignonsFrits,
      quantiteSuggeree: Math.min(quantite, Math.max(0, Math.floor(Number(ligneBrute.quantiteSuggeree) || 0))) || undefined,
      saveurs,
      boissonIncluse,
      sansBoisson,
      canetteIncluse: produit.canette_incluse,
      saladeIncluse,
      accompagnementsInclus,
      pourQui,
      platIndex,
    });
  }

  const montantBrut = lignes.reduce((total, l) => total + l.prixUnitaire * l.quantite, 0);
  const nbPlats = compterPlatsGroupes(lignes);
  const modeGroupe = lignes.some((l) => l.platIndex !== null);
  if (modeGroupe && nbPlats < SEUIL_MINIMUM_GROUPE) {
    throw new ErreurValidation("Une commande groupée doit contenir au moins 2 plats.");
  }
  if (modeGroupe && [...totauxParPlat(lignes).values()].some((t) => t < SEUIL_MINIMUM_PLAT)) {
    throw new ErreurValidation(`Chaque plat doit atteindre au moins ${SEUIL_MINIMUM_PLAT}€ pour être validé.`);
  }

  // Offre "commande groupée" : même règle que le site public (/api/commande)
  // — calculée une seule fois ici, sur le montant brut. Nombre de plats
  // distinct de `nbPlats` (nb_plats stocké) : voir `compterPlatsPourPalier`.
  // Demande du patron (2026-11-20) : calculée sur le montant que le client paie réellement, après ses points de fidélité.
  const nbPlatsPalier = compterPlatsPourPalier(lignes);
  const montantPourOffres =
    Math.round((montantBrut - Math.min(Math.max(0, nbTamponsDemandes), Math.floor(montantBrut / MONTANT_RECOMPENSE)) * MONTANT_RECOMPENSE) * 100) / 100;
  const palierGroupe = palierGroupeActif(nbPlatsPalier, montantPourOffres);
  if (palierGroupe === "GROUPE_4" && nombreBoissonsOffertes(nbPlatsPalier, montantPourOffres) > 0) {
    const nbOffertes = nombreBoissonsOffertes(nbPlatsPalier, montantPourOffres);
    const saveursBrutes = Array.isArray(boissonOfferteSaveursBrut) ? boissonOfferteSaveursBrut : [];
    const saveursValidees = saveursBrutes.filter(
      (s: unknown): s is string => typeof s === "string" && nomsParfums2lValides.has(s)
    );
    if (saveursValidees.length !== nbOffertes) {
      throw new ErreurValidation(
        nbOffertes > 1
          ? `Choisis un parfum pour chacune des ${nbOffertes} boissons 2L offertes.`
          : "Choisis un parfum disponible pour la boisson 2L offerte."
      );
    }

    const { data: boissonOfferte, error: erreurBoissonOfferte } = await supabase
      .from("produits")
      .select("id, nom, cout_matiere")
      .eq("nom", NOM_PRODUIT_BOISSON_OFFERTE)
      .eq("actif", true)
      .maybeSingle();
    if (erreurBoissonOfferte) throw new Error("Erreur serveur (boisson offerte).");
    if (boissonOfferte) {
      for (const saveur of saveursValidees) {
        lignes.push({
          produitId: boissonOfferte.id,
          nom: `${boissonOfferte.nom} (offerte — commande groupée)`,
          categorie: "boisson",
          quantite: 1,
          prixUnitaire: 0,
          coutMatiereUnitaire: boissonOfferte.cout_matiere ?? null,
          viandes: [],
          saveurs: [saveur],
          canetteIncluse: false,
          platIndex: null,
        });
      }
    }
  }

  // Offre « 1 canette offerte par tranche de 10 € payés » (au comptoir comme sur le site, prolongée pendant les vacances, décision du
  // patron 2026-12-01). Calculée sur ce que le client PAIE vraiment ; jamais avec des points de fidélité utilisés (pas de cumul d'offres).
  // Dès le 14/12/2026 : un plat/snack/menu avec boisson déjà incluse exclut la canette offerte (règle du patron, offres non cumulables).
  const boissonDejaIncluse = (lignesBrutes as LigneCommandePayload[]).some((l) => {
    const p = produitParId.get(l.produitId);
    return !!p && ligneAvecBoissonIncluse({ categorie: p.categorie, canetteIncluse: p.canette_incluse, nom: p.nom }, typeof l.boissonIncluse === "string" ? l.boissonIncluse : null, l.sansBoisson === true);
  });
  const nbCanettesOffertes =
    nbTamponsDemandes > 0
      ? 0
      : commandeDuSite
        ? nombreCanettesOffertes(montantPourOffres, dateService, boissonDejaIncluse)
        : nombreCanettesOffertesComptoir(montantPourOffres, dateService, boissonDejaIncluse);
  if (nbCanettesOffertes > 0) {
    const saveursBrutes = Array.isArray(canetteOfferteSaveursBrut) ? canetteOfferteSaveursBrut : [];
    const saveursValidees = saveursBrutes.filter((s: unknown): s is string => typeof s === "string" && nomsSaveursValides.has(s));
    if (saveursValidees.length !== nbCanettesOffertes) {
      throw new ErreurValidation(
        nbCanettesOffertes > 1
          ? `Choisis une saveur pour chacune des ${nbCanettesOffertes} canettes offertes.`
          : "Choisis une saveur disponible pour la canette offerte."
      );
    }
    const { data: produitsCanette, error: erreurCanette } = await supabase
      .from("produits")
      .select("id, nom, cout_matiere")
      .eq("categorie", "boisson")
      .eq("actif", true)
      .gt("nb_saveurs_max", 0)
      .neq("nom", NOM_PRODUIT_BOISSON_OFFERTE)
      .order("prix", { ascending: true })
      .limit(1);
    if (erreurCanette) throw new Error("Erreur serveur (canette offerte).");
    const canette = produitsCanette?.[0];
    if (canette) {
      for (const saveur of saveursValidees) {
        lignes.push({
          produitId: canette.id,
          nom: `${canette.nom} (offerte — offre du jour)`,
          categorie: "boisson",
          quantite: 1,
          prixUnitaire: 0,
          coutMatiereUnitaire: canette.cout_matiere ?? null,
          viandes: [],
          saveurs: [saveur],
          canetteIncluse: false,
          platIndex: null,
        });
      }
    }
  }

  const coutIncomplet = lignes.some((l) => l.coutMatiereUnitaire === null);
  const coutMatiereTotal = lignes.reduce((total, l) => total + (l.coutMatiereUnitaire ?? 0) * l.quantite, 0);

  return { lignes, montantBrut, nbPlats, palierGroupe, coutMatiereTotal, coutIncomplet, produitParId, nbCanettesOffertes };
}

/**
 * Crée une commande caisse (Module 1) : mêmes règles de validation que le
 * site public (/api/commande) — viandes/sauces à choix multiples, extras
 * illimités, choix de saveur de boisson, canette incluse, créneau souhaité
 * pour tous les canaux, et les mêmes règles de livraison (adresse/zone/
 * minimum de commande) pour une livraison prise au téléphone par la caisse —
 * recalculées côté serveur à partir de la carte en base (jamais de confiance
 * aveugle dans ce qu'envoie le navigateur). Une différence volontaire avec
 * le site public : un produit à prix libre (`prix IS NULL`, ex: "Plat du
 * jour") est ici autorisé, avec un prix du jour saisi par l'employé
 * (`prixSaisi`) au lieu d'être rejeté.
 *
 * Le créneau est demandé, validé et enregistré dans `heure_souhaitee` pour
 * tous les canaux : la page cuisine /commandes (suivi
 * en_attente/en_préparation/prêt/remise) en a besoin quel que soit le
 * canal, pas seulement pour une livraison.
 *
 * Nom et téléphone sont obligatoires pour tous les canaux (même règle que
 * /api/commande) : jamais de vente anonyme, y compris au comptoir.
 *
 * Sur place/à emporter : payé immédiatement au comptoir, `paiement_statut`
 * = 'paye' et paiement enregistré tout de suite. Livraison : le client
 * paie le livreur à la remise, pas la caisse à la prise de commande —
 * `paiement_statut` reste 'non_paye' (comme une livraison passée sur le
 * site public) jusqu'à être régularisée depuis /caisse/encaissements ou
 * /patron ("Encaissements livraison", cf. lib/encaissements-livraison.ts)
 * au retour du livreur. Dans les deux cas, c'est le trigger DB
 * `commandes_appliquer_fidelite` (déclenché sur INSERT ou sur passage de
 * `paiement_statut` à 'paye') qui gère l'accumulation/récompense fidélité
 * au bon moment.
 *
 * Hors scope volontaire de cette itération : déduction du stock (lots /
 * lot_mouvements) — la carte n'a pas encore de table de "recette" reliant un
 * produit à ses articles de stock consommés, ça viendra avec le Module 3.
 *
 * Renvoie `numero` (numéro de commande lisible) et `qrCode` (uniquement en
 * livraison, cf. table `livraisons`) pour que /caisse imprime le ticket
 * immédiatement après un "Encaisser" réussi, sans requête supplémentaire.
 */
export async function POST(request: Request) {
  const session = await requireRole(["employe"]);
  if (!session) {
    return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  }

  if (!(await chargerCaisseOuverte())) {
    return NextResponse.json(
      { error: "Caisse fermée : aucune nouvelle vente. Elle se rouvre depuis l'espace Patron ou Équipe." },
      { status: 403 }
    );
  }

  const body = (await request.json().catch(() => null)) as CreerCommandePayload | null;
  if (!body) {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  if (!CANAUX_CAISSE.includes(body.canal as (typeof CANAUX_CAISSE)[number])) {
    return NextResponse.json({ error: "Canal invalide." }, { status: 400 });
  }

  if (!MODES_PAIEMENT_CAISSE.includes(body.modePaiement as (typeof MODES_PAIEMENT_CAISSE)[number])) {
    return NextResponse.json({ error: "Mode de paiement invalide." }, { status: 400 });
  }

  // Choix fait en caisse uniquement : le ticket client peut être sauté
  // (ex: client qui ne veut pas de papier), mais jamais le bon de cuisine.
  // Absent/mal formé = imprimé par défaut, aucun changement de comportement.
  const imprimerTicketClient = body.imprimerTicketClient !== false;

  // Nom de famille jamais obligatoire en caisse (contrairement au site
  // public) : rien n'en est fait d'utile pour une vente rapide au
  // comptoir. Le prénom, lui, n'est requis qu'en livraison (le livreur a
  // besoin d'un nom à annoncer à la porte) — sur place/à emporter, le
  // numéro de commande suffit à appeler le client. Le téléphone reste
  // obligatoire partout : c'est la seule donnée qui permet de retrouver
  // le client et de suivre sa fidélité. Demande explicite du patron,
  // 2026-10-22 : la queue au comptoir ne doit jamais attendre sur des
  // champs superflus.
  const nom = (body.nom ?? "").trim();
  const prenom = (body.prenom ?? "").trim();
  if (body.canal === "livraison" && !prenom) {
    return NextResponse.json({ error: "Le prénom est requis pour une livraison." }, { status: 400 });
  }
  const clientTelephoneSaisi = normaliserTelephone(body.clientTelephone ?? "");
  if (!clientTelephoneSaisi) {
    return NextResponse.json({ error: "Numéro de téléphone invalide — vérifie que tu l'as bien saisi (ex: 0639123456)." }, { status: 400 });
  }

  // Email : optionnel en caisse (contrairement au site public) — jamais
  // bloquant pour un encaissement rapide au comptoir. Un email vide ne
  // touche jamais celui déjà enregistré sur ce numéro, voir plus bas
  // `...(email ? { email } : {})`.
  const emailSaisiBrut = (body.email ?? "").trim();
  let email: string | null = null;
  if (emailSaisiBrut) {
    email = normaliserEmail(emailSaisiBrut);
    if (!email) {
      return NextResponse.json({ error: "Adresse email invalide." }, { status: 400 });
    }
  }

  const supabase = createServiceSupabaseClient();
  // Même numéro écrit en +262 ou en +33 : on retrouve la fiche client existante.
  const clientTelephone = await resoudreTelephoneClient(supabase, clientTelephoneSaisi);

  // --- Paramètres de livraison (mêmes règles que le site public, cf.
  // /api/commande) : une livraison prise au téléphone par la caisse a
  // besoin des mêmes informations qu'une livraison passée en ligne. ---
  const [{ data: parametres, error: erreurParametres }, { data: zones, error: erreurZones }] = await Promise.all([
    supabase
      .from("parametres_livraison")
      .select("heure_debut, heure_fin, minimum_commande, jours_fermeture, livraison_active")
      .eq("id", true)
      .single(),
    supabase.from("zones_livraison").select("commune").eq("actif", true),
  ]);

  if (erreurParametres || !parametres) {
    return NextResponse.json({ error: "Erreur serveur (paramètres livraison)." }, { status: 500 });
  }
  if (erreurZones) {
    return NextResponse.json({ error: "Erreur serveur (zones livraison)." }, { status: 500 });
  }
  const communesActives = new Set((zones ?? []).map((z) => z.commune));

  // Le créneau est demandé et enregistré pour tous les canaux (comme le
  // site public : "Heure de passage souhaitée" pour sur place/à emporter,
  // "Créneau de livraison souhaité" pour la livraison) — la page cuisine
  // /commandes en a besoin pour toutes les commandes, pas seulement les
  // livraisons (suivi recue/en_préparation/prêt/remise, quel que soit le
  // canal).
  const creneauHeure = body.creneauHeure;
  if (typeof creneauHeure !== "string" || !creneauHeure) {
    return NextResponse.json({ error: "Créneau horaire requis." }, { status: 400 });
  }
  if (!creneauDansPlage(creneauHeure, parametres.heure_debut, parametres.heure_fin)) {
    return NextResponse.json(
      {
        error: `Créneau invalide : choisis une heure entre ${parametres.heure_debut.slice(0, 5)} et ${parametres.heure_fin.slice(0, 5)}.`,
      },
      { status: 400 }
    );
  }

  // Commande à l'avance prise par téléphone (ex: pour vendredi) : la caisse
  // n'exige jamais de prépaiement en ligne contrairement au site public
  // (/api/commande) — c'est l'équipe elle-même qui encaisse, en personne ou
  // plus tard, donc rien à sécuriser par Stripe. Par défaut (pas de `date`
  // envoyée), on reste sur aujourd'hui, comme avant ce changement.
  const dateCommande = typeof body.date === "string" && body.date ? body.date : dateMayotteIso();
  const datesOuvertes = prochainesDatesOuvertes(parametres.jours_fermeture, parametres.heure_debut, parametres.heure_fin);
  // La caisse peut toujours prendre une commande pour aujourd'hui, même après l'heure de fermeture (client qui appelle à 14h55 et finit à 15h) :
  // seul un jour de fermeture hebdomadaire reste refusé.
  const aujourdHuiOuvert = dateCommande === dateMayotteIso() && !parametres.jours_fermeture.includes(jourSemaineIso(dateCommande));
  if (!dateIsoValide(dateCommande) || !(datesOuvertes.includes(dateCommande) || aujourdHuiOuvert)) {
    return NextResponse.json(
      { error: "Date de retrait indisponible : choisis une date parmi les prochains jours d'ouverture." },
      { status: 400 }
    );
  }
  // Pas de contrôle « créneau passé » en caisse : l'équipe saisit parfois une commande juste après l'heure du créneau.

  const heureSouhaitee = construireHeureSouhaiteeUtc(creneauHeure, dateCommande);
  if (!heureSouhaitee) {
    return NextResponse.json({ error: "Créneau horaire invalide." }, { status: 400 });
  }

  let validation;
  try {
    validation = await validerLignesCommande(
      supabase,
      body.lignes,
      body.boissonOfferteSaveurs,
      undefined,
      typeof body.nbTampons === "number" ? Math.floor(body.nbTampons) : 0,
      body.canetteOfferteSaveurs,
      dateCommande
    );
  } catch (e) {
    if (e instanceof ErreurValidation) {
      return NextResponse.json({ error: e.message }, { status: 400 });
    }
    console.error("[/api/caisse/commandes] échec validation :", e);
    return NextResponse.json({ error: "Erreur serveur, réessaie." }, { status: 500 });
  }
  const { lignes, montantBrut, nbPlats, palierGroupe, coutMatiereTotal, coutIncomplet, produitParId, nbCanettesOffertes } = validation;
  const suiviOffres = suiviOffresCommande(lignes, dateCommande);

  let tamponsUtilises = 0;
  let montant = Math.round(montantBrut * 100) / 100;

  // --- Règles spécifiques à la livraison (mêmes que /api/commande) ---
  let adresse: string | null = null;
  let zone: string | null = null;

  if (body.canal === "livraison") {
    adresse = (body.adresse ?? "").trim();
    zone = (body.zone ?? "").trim();

    if (!adresse) {
      return NextResponse.json({ error: "Adresse de livraison requise." }, { status: 400 });
    }
    if (!parametres.livraison_active || !zone || !communesActives.has(zone)) {
      return NextResponse.json({ error: "Livraison indisponible pour le moment." }, { status: 400 });
    }
    const lieuCaisse = lieuDeLAdresse(adresse);
    if (lieuCaisse && !lieuOuvert(lieuCaisse, dateMayotteIso())) {
      return NextResponse.json({ error: messageLieuIndisponible(lieuCaisse.nom) }, { status: 400 });
    }
    if (lieuCaisse && (await chargerLieuxDesactives(supabase)).includes(lieuCaisse.id)) {
      return NextResponse.json({ error: messageLieuIndisponible(lieuCaisse.nom) }, { status: 400 });
    }
    const tranche = debutTranche(creneauHeure, parametres.heure_fin);
    if (trancheFermee(await chargerCreneauxFermes(supabase), lieuCaisse?.id ?? null, tranche)) {
      return NextResponse.json({ error: messageCreneauFerme(tranche, lieuCaisse?.nom ?? null) }, { status: 400 });
    }
  }

  const nbTamponsDemandes = typeof body.nbTampons === "number" ? Math.floor(body.nbTampons) : 0;
  if (nbTamponsDemandes > 0) {
    // Récompense verrouillée tant que le client n'a pas confirmé son email (compte non activé).
    if (!(await emailEstConfirme(supabase, clientTelephone))) {
      return NextResponse.json(
        { error: "Compte fidélité non activé : le client doit d'abord confirmer son email (QR du ticket) pour utiliser sa récompense." },
        { status: 403 }
      );
    }
    const { nombre: tamponsDisponibles } = await compterTamponsDisponibles(supabase, clientTelephone);
    const maxUtilisable = Math.min(tamponsDisponibles, Math.floor(montantBrut / MONTANT_RECOMPENSE));
    if (nbTamponsDemandes > maxUtilisable) {
      return NextResponse.json({ error: "Ce client n'a pas assez de points de fidélité disponibles pour ce montant." }, { status: 400 });
    }
    tamponsUtilises = nbTamponsDemandes;
    montant = Math.round((montantBrut - tamponsUtilises * MONTANT_RECOMPENSE) * 100) / 100;
  }

  // Minimum de commande pour la livraison : vérifié sur le montant RÉEL à
  // payer (après tampons), jamais sur le montant brut du panier — même
  // correctif que /api/commande, cf. commande #509, 2026-10-21.
  const minimumLieu = minimumLivraison(lieuDeLAdresse(adresse), parametres.minimum_commande);
  if (body.canal === "livraison" && montant < minimumLieu) {
    return NextResponse.json(
      {
        error: `Minimum de commande pour la livraison : ${minimumLieu.toFixed(2)} € (après utilisation d'éventuels points de fidélité).`,
      },
      { status: 400 }
    );
  }

  // Le trigger DB `commandes_appliquer_fidelite` crée le client automatiquement,
  // mais seulement après l'insertion de la commande (AFTER INSERT) — trop tard
  // pour satisfaire la contrainte de clé étrangère `commandes_client_telephone_fkey`
  // au moment de l'insert. On s'assure donc ici que le client existe déjà.
  // Le profil du nouveau client est exigé par l'écran de la caisse ; ici on ne bloque jamais une commande déjà prête (ancien écran resté ouvert).
  const { error: erreurUpsertClient } = await supabase
    .from("clients")
    .upsert({ telephone: clientTelephone }, { onConflict: "telephone", ignoreDuplicates: true });

  if (erreurUpsertClient) {
    console.error("[/api/caisse/commandes] échec upsert client :", erreurUpsertClient.message);
    return NextResponse.json({ error: "Erreur serveur, réessaie." }, { status: 500 });
  }
  // Profil du nouveau client (étudiant, lycéen…) saisi en caisse : sans jamais bloquer la commande.
  await enregistrerProfilClient(supabase, clientTelephone, lireProfilClient((body as { profil?: unknown }).profil));

  // Identité (nom/prénom) toujours rafraîchie avec la commande la plus
  // récente — distinct des colonnes fidélité (montant_cumule, tampons...)
  // qui restent exclusivement écrites par le trigger de paiement.
  await supabase.from("clients").update({ nom, prenom }).eq("telephone", clientTelephone);
  // Email saisi en caisse : posé seulement si la fiche n'en a aucun (jamais d'écrasement), NON confirmé ; le client reçoit un lien.
  if (email && (await poserEmailNonConfirme(supabase, clientTelephone, email))) {
    await demanderConfirmationEmail(clientTelephone, email, false);
  }

  // Décrément atomique du stock du jour (plats du jour) — dernier garde-fou
  // contre la concurrence, en plus du pré-check informatif ci-dessus.
  const stockAVerifier = new Map<string, number>();
  for (const l of lignes) {
    const produit = produitParId.get(l.produitId);
    if (produit?.stock_jour !== null && produit?.stock_jour !== undefined) {
      stockAVerifier.set(l.produitId, (stockAVerifier.get(l.produitId) ?? 0) + l.quantite);
    }
  }
  if (stockAVerifier.size > 0) {
    const { error: erreurStock } = await supabase.rpc("decrementer_stocks_produits", {
      items: [...stockAVerifier.entries()].map(([produitId, quantite]) => ({ produitId, quantite })),
    });
    if (erreurStock) {
      const manquants = await nommerProduitsEnRupture(supabase, stockAVerifier);
      return NextResponse.json({ error: `${manquants} Retire-le du panier ou baisse la quantité.` }, { status: 400 });
    }
  }

  // `nom_livraison` sert de nom client pour tous les canaux, pas
  // seulement pour la livraison (même convention que /api/commande) —
  // mais contrairement au site public, nom et prénom peuvent être tous
  // les deux absents sur place/à emporter : `nomClientAffiche` renvoie
  // alors `null`, et l'impression retombe sur le numéro de commande.
  //
  // Une livraison n'est jamais payée à cet instant (le client paie le
  // livreur à la remise), jamais le choix de la caissière. Pour les deux
  // autres canaux en revanche, ce n'est PAS automatique : un client présent
  // au comptoir qui commande pour aujourd'hui peut payer tout de suite,
  // mais une commande prise par téléphone (ou réservée pour un autre jour,
  // où personne ne peut physiquement remettre des espèces maintenant) doit
  // rester "non_paye" jusqu'à l'encaissement réel — régularisée plus tard
  // depuis /caisse/encaissements (repéré le 2026-10-07 : jusqu'ici tout
  // sur_place/à emporter était marqué payé immédiatement à la création,
  // même une simple réservation téléphonique). Jamais pour une commande à
  // l'avance, quel que soit ce que la caissière a coché côté client.
  const encaisserMaintenant = body.canal !== "livraison" && dateCommande === dateMayotteIso() && body.encaisserMaintenant === true;
  const paiementStatut = encaisserMaintenant ? "paye" : "non_paye";

  let paiementsMixte: { mode: "especes" | "cb"; montant: number }[] | null = null;
  if (body.modePaiement === "mixte") {
    paiementsMixte = validerPaiementsMixte(body.paiements, montant);
    if (!paiementsMixte) {
      return NextResponse.json(
        { error: "Paiement mixte invalide : vérifie que les montants espèces + carte correspondent au total." },
        { status: 400 }
      );
    }
  }

  // Comptoir ou téléphone : enregistré seulement si la colonne existe (migration « mode_prise »), jamais bloquant.
  const modePrise = body.modePrise === "comptoir" || body.modePrise === "telephone" ? body.modePrise : null;
  const colonneModePrise = modePrise ? !(await supabase.from("commandes").select("mode_prise" as never).limit(1)).error : false;
  const { data: commande, error: erreurCommande } = await supabase
    .from("commandes")
    .insert({
      canal: body.canal,
      contenu: lignes,
      ...(colonneModePrise ? { mode_prise: modePrise } : {}),
      // Suivi des offres (comme le site) ; canette offerte : 20 € payés = 1 point de fidélité (taux 0,5).
      offres_disponibles: suiviOffres.disponibles,
      offres_appliquees: suiviOffres.appliquees,
      nb_canettes_offertes: suiviOffres.nbCanettesOffertes,
      ...(nbCanettesOffertes > 0 ? { taux_points: TAUX_POINTS_AVEC_CANETTE } : {}),
      montant,
      paiement_statut: paiementStatut,
      mode_paiement: body.modePaiement,
      client_telephone: clientTelephone,
      commande_par: session.profilId,
      cout_matiere_total: coutMatiereTotal,
      tampons_utilises: tamponsUtilises,
      nom_livraison: nomClientAffiche(prenom, nom),
      prenom,
      adresse_livraison: adresse,
      zone_livraison: zone,
      heure_souhaitee: heureSouhaitee.toISOString(),
      nb_plats: nbPlats,
      palier_groupe: palierGroupe,
      imprimer_ticket_client: imprimerTicketClient,
    })
    .select("id, numero")
    .single();

  if (erreurCommande || !commande) {
    console.error("[/api/caisse/commandes] échec insertion commande :", erreurCommande?.message);
    return NextResponse.json({ error: "Erreur serveur, réessaie." }, { status: 500 });
  }

  // Verrouille les tampons demandés au profit de CETTE commande — jamais
  // nécessaire si elle est payée immédiatement (`encaisserMaintenant`) :
  // le trigger de fidélité consomme alors déjà les bons tampons de façon
  // atomique dans la même transaction que l'insertion, rien à protéger
  // d'une commande concurrente puisqu'il n'y a aucun délai d'attente.
  // Cf. migration 20261021090000, commande #509, 2026-10-21.
  if (tamponsUtilises > 0 && paiementStatut === "non_paye") {
    const { data: nbReserves, error: erreurReservation } = await supabase.rpc("reserver_tampons_fidelite", {
      p_telephone: clientTelephone,
      p_nombre: tamponsUtilises,
      p_commande_id: commande.id,
    });
    if (erreurReservation || nbReserves !== tamponsUtilises) {
      console.error(
        "[/api/caisse/commandes] échec réservation tampons, annulation de la commande :",
        erreurReservation?.message ?? `réservés: ${nbReserves}/${tamponsUtilises}`
      );
      await supabase.from("commandes").delete().eq("id", commande.id);
      if (stockAVerifier.size > 0) {
        await supabase.rpc("incrementer_stocks_produits", {
          items: [...stockAVerifier.entries()].map(([produitId, quantite]) => ({ produitId, quantite })),
        });
      }
      return NextResponse.json(
        { error: "Les points de fidélité de ce client viennent d'être utilisés ailleurs — relance la commande." },
        { status: 409 }
      );
    }
  }

  // QR de suivi livreur (Module 2) : même logique que /api/commande — posé
  // ici pour que le ticket imprimé ait un vrai QR pour une livraison prise
  // au téléphone par la caisse, jamais un jeton décoratif. Un échec ici ne
  // doit jamais faire échouer une commande déjà enregistrée.
  let qrCode: string | null = null;
  if (body.canal === "livraison") {
    const { data: livraison, error: erreurLivraison } = await supabase
      .from("livraisons")
      .insert({ commande_id: commande.id, heure_souhaitee: heureSouhaitee.toISOString() })
      .select("qr_code")
      .single();

    if (erreurLivraison) {
      console.error("[/api/caisse/commandes] échec insertion livraison :", erreurLivraison.message);
    } else {
      qrCode = livraison.qr_code;
    }
  }

  // Pas d'enregistrement de paiement ici pour une livraison : elle n'est pas
  // encore payée (cf. plus haut) — le paiement sera inséré au moment de
  // l'encaissement réel, depuis /patron.
  if (paiementStatut === "paye") {
    const lignesPaiement = paiementsMixte ?? [{ mode: body.modePaiement as "especes" | "cb", montant }];
    const { error: erreurPaiement } = await supabase
      .from("paiements")
      .insert(lignesPaiement.map((p) => ({ commande_id: commande.id, montant: p.montant, mode: p.mode })));

    if (erreurPaiement) {
      console.error("[/api/caisse/commandes] échec insertion paiement :", erreurPaiement.message);
      return NextResponse.json(
        {
          error: "Commande enregistrée mais échec de l'enregistrement du paiement. Préviens le patron.",
          commandeId: commande.id,
        },
        { status: 500 }
      );
    }

    await notifierPaiementConfirme(commande.id);
  } else {
    // Livraison prise par téléphone, non payée à cet instant : même
    // confirmation immédiate que sur le site public (notifierCommandeRecue),
    // sinon le client n'a aucune nouvelle avant l'encaissement réel par le
    // livreur, potentiellement des heures plus tard.
    await notifierCommandeRecue(commande.id).catch((e) =>
      console.error("[/api/caisse/commandes] échec notification réception :", e)
    );
  }

  // Pour l'impression immédiate côté navigateur (pas d'accès Supabase
  // direct là-bas) : le trigger fidélité a déjà tourné au-dessus (insertion
  // du paiement), ce compte reflète donc déjà cette commande.
  const [soldeTicket, messageMoment] = await Promise.all([
    clientTelephone ? calculerTamponsPourTicket(supabase, clientTelephone) : null,
    chargerMessageDuMoment(),
  ]);

  return NextResponse.json({
    ok: true,
    commandeId: commande.id,
    numero: commande.numero,
    montant,
    coutMatiereTotal,
    coutIncomplet,
    qrCode,
    tamponsAffiches: soldeTicket?.tampons ?? null,
    resteAvantProchainPoint: soldeTicket?.resteAvantProchainPoint ?? null,
    recompenseDisponible: soldeTicket?.recompenseDisponible ?? false,
    messageDuMoment: messageMoment.actif && messageMoment.texte ? messageMoment.texte : messageTempsFort(dateMayotteIso()),
  });
}

/**
 * Modifie le contenu d'une commande existante encore "en_attente" — mêmes
 * règles de validation que la création (POST), via `validerLignesCommande`.
 * `tampons_utilises` reste toujours inchangé (jamais togglable ici).
 * Le canal peut changer, sauf vers "livraison" depuis un canal déjà payé
 * (sur place/à emporter) — refusé explicitement, ça impliquerait de
 * "dépayer" et reverser la fidélité déjà créditée, trop risqué depuis cet
 * écran (annule et recrée dans ce cas précis). L'autre sens (livraison non
 * payée -> sur place/à emporter) est permis : le paiement est alors
 * collecté immédiatement (`paiement_statut` passe à "paye", ce qui
 * déclenche le trigger DB `commandes_appliquer_fidelite` au bon moment).
 * Si la commande était déjà payée et reste sur le même canal, ce même
 * trigger ajuste simplement l'accumulation déjà créditée par la différence
 * de montant. Le stock du jour déjà décompté est ajusté atomiquement
 * (restitution des anciennes quantités + décompte des nouvelles, annulé en
 * bloc si le stock est insuffisant pour la nouvelle composition).
 */
export async function PATCH(request: Request) {
  const session = await requireRole(["employe"]);
  if (!session) {
    return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as ModifierCommandePayload | null;
  if (!body?.commandeId || typeof body.commandeId !== "string") {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }
  if (!MODES_PAIEMENT_CAISSE.includes(body.modePaiement as (typeof MODES_PAIEMENT_CAISSE)[number])) {
    return NextResponse.json({ error: "Mode de paiement invalide." }, { status: 400 });
  }

  // Nom jamais requis, prénom requis seulement en livraison — même règle
  // qu'à la création (POST), vérifiée plus bas une fois le canal final
  // connu (il peut changer via cette modification).
  const nom = (body.nom ?? "").trim();
  const prenom = (body.prenom ?? "").trim();
  const clientTelephoneSaisi = normaliserTelephone(body.clientTelephone ?? "");
  if (!clientTelephoneSaisi) {
    return NextResponse.json({ error: "Numéro de téléphone invalide — vérifie que tu l'as bien saisi (ex: 0639123456)." }, { status: 400 });
  }

  // Email optionnel ici aussi — voir le même commentaire au POST ci-dessus.
  const emailSaisiBrut = (body.email ?? "").trim();
  let email: string | null = null;
  if (emailSaisiBrut) {
    email = normaliserEmail(emailSaisiBrut);
    if (!email) {
      return NextResponse.json({ error: "Adresse email invalide." }, { status: 400 });
    }
  }

  const supabase = createServiceSupabaseClient();
  // Même numéro écrit en +262 ou en +33 : on retrouve la fiche client existante.
  const clientTelephone = await resoudreTelephoneClient(supabase, clientTelephoneSaisi);

  const { data: commandeExistante, error: erreurExistante } = await supabase
    .from("commandes")
    .select("id, canal, statut, contenu, montant, paiement_statut, tampons_utilises, commande_par, heure_souhaitee")
    .eq("id", body.commandeId)
    .maybeSingle();
  if (erreurExistante || !commandeExistante) {
    return NextResponse.json({ error: "Commande introuvable." }, { status: 404 });
  }
  if (!STATUTS_MODIFIABLES.includes(commandeExistante.statut as (typeof STATUTS_MODIFIABLES)[number])) {
    return NextResponse.json(
      { error: "Cette commande ne peut plus être modifiée (déjà enlevée/remise/annulée)." },
      { status: 400 }
    );
  }
  if (commandeExistante.tampons_utilises > 0) {
    return NextResponse.json(
      { error: "Cette commande a utilisé des points de fidélité et ne peut pas être modifiée ici." },
      { status: 400 }
    );
  }

  // Quantités déjà réservées par cette commande (avant modification) — à
  // rendre avant de revalider le stock du jour, cf. commentaire sur
  // `validerLignesCommande`. Réutilisé plus bas pour l'ajustement atomique.
  const anciennesLignes = Array.isArray(commandeExistante.contenu)
    ? (commandeExistante.contenu as { produitId?: string; quantite?: number }[])
    : [];

  const [{ data: parametres, error: erreurParametres }, { data: zones, error: erreurZones }] = await Promise.all([
    supabase
      .from("parametres_livraison")
      .select("heure_debut, heure_fin, minimum_commande, jours_fermeture, remise_lancement_debut, remise_lancement_fin")
      .eq("id", true)
      .single(),
    supabase.from("zones_livraison").select("commune").eq("actif", true),
  ]);
  if (erreurParametres || !parametres) {
    return NextResponse.json({ error: "Erreur serveur (paramètres livraison)." }, { status: 500 });
  }
  if (erreurZones) {
    return NextResponse.json({ error: "Erreur serveur (zones livraison)." }, { status: 500 });
  }
  const communesActives = new Set((zones ?? []).map((z) => z.commune));

  const creneauHeure = body.creneauHeure;
  if (typeof creneauHeure !== "string" || !creneauHeure) {
    return NextResponse.json({ error: "Créneau horaire requis." }, { status: 400 });
  }
  const dateCommande = typeof body.date === "string" && body.date ? body.date : dateMayotteIso();
  // Date et heure inchangées par rapport à la commande enregistrée : on ne
  // re-vérifie ni la plage d'ouverture ni "créneau passé" ni "jour ouvert" —
  // modifier une commande dont le créneau est dépassé ne doit jamais être
  // refusé pour ça (retour du patron, 2026-10-28).
  const heureCandidate = construireHeureSouhaiteeUtc(creneauHeure, dateCommande);
  const creneauInchange =
    heureCandidate !== null &&
    commandeExistante.heure_souhaitee !== null &&
    heureCandidate.getTime() === new Date(commandeExistante.heure_souhaitee).getTime();
  if (!creneauInchange && !creneauDansPlage(creneauHeure, parametres.heure_debut, parametres.heure_fin)) {
    return NextResponse.json(
      {
        error: `Créneau invalide : choisis une heure entre ${parametres.heure_debut.slice(0, 5)} et ${parametres.heure_fin.slice(0, 5)}.`,
      },
      { status: 400 }
    );
  }

  const datesOuvertes = prochainesDatesOuvertes(parametres.jours_fermeture, parametres.heure_debut, parametres.heure_fin);
  const aujourdHuiOuvert = dateCommande === dateMayotteIso() && !parametres.jours_fermeture.includes(jourSemaineIso(dateCommande));
  if (!dateIsoValide(dateCommande) || (!creneauInchange && !datesOuvertes.includes(dateCommande) && !aujourdHuiOuvert)) {
    return NextResponse.json(
      { error: "Date de retrait indisponible : choisis une date parmi les prochains jours d'ouverture." },
      { status: 400 }
    );
  }

  const heureSouhaitee = construireHeureSouhaiteeUtc(creneauHeure, dateCommande);
  if (!heureSouhaitee) {
    return NextResponse.json({ error: "Créneau horaire invalide." }, { status: 400 });
  }
  // Créneau fermé : refusé seulement si l'heure change ou si la commande devient une livraison (une commande déjà prise ne bouge pas).
  if (body.canal === "livraison" && (!creneauInchange || commandeExistante.canal !== "livraison")) {
    const lieuModifie = lieuDeLAdresse((body.adresse ?? "").trim());
    const tranche = debutTranche(creneauHeure, parametres.heure_fin);
    if (trancheFermee(await chargerCreneauxFermes(supabase), lieuModifie?.id ?? null, tranche)) {
      return NextResponse.json({ error: messageCreneauFerme(tranche, lieuModifie?.nom ?? null) }, { status: 400 });
    }
  }

  let validation;
  try {
    validation = await validerLignesCommande(
      supabase,
      body.lignes,
      body.boissonOfferteSaveurs,
      anciennesLignes,
      0, // une commande qui a utilisé des points de fidélité n'est jamais modifiable ici (voir plus haut)
      body.canetteOfferteSaveurs,
      dateCommande,
      commandeExistante.commande_par === null
    );
  } catch (e) {
    if (e instanceof ErreurValidation) {
      return NextResponse.json({ error: e.message }, { status: 400 });
    }
    console.error("[/api/caisse/commandes PATCH] échec validation :", e);
    return NextResponse.json({ error: "Erreur serveur, réessaie." }, { status: 500 });
  }
  const { lignes, montantBrut, nbPlats, palierGroupe, coutMatiereTotal, coutIncomplet, produitParId, nbCanettesOffertes } = validation;
  const suiviOffres = suiviOffresCommande(lignes, dateCommande);

  // La remise de lancement doit survivre à une modification : sans ça, un
  // employé qui corrige juste une commande passée sur le site public en
  // ferait perdre le bénéfice au client, sans que rien ne le signale.
  // Jamais recréée sur une commande créée en caisse (`commande_par` non
  // nul) — jamais éligible à la remise, comme à la création.
  let montant = Math.round(montantBrut * 100) / 100;
  if (
    commandeExistante.commande_par === null &&
    remiseLancementActive(parametres.remise_lancement_debut, parametres.remise_lancement_fin, dateMayotteIso()) &&
    montant >= SEUIL_REMISE_LANCEMENT
  ) {
    montant = Math.round((montant - MONTANT_REMISE_LANCEMENT) * 100) / 100;
  }

  // Le canal peut changer, sauf dans un sens : une commande sur place/à
  // emporter DÉJÀ PAYÉE (paiement_statut="paye" — ce n'est PAS automatique
  // depuis le 2026-10-07, cf. `encaisserMaintenant` plus bas : une
  // réservation par téléphone ou pour un autre jour reste "non_paye") ne
  // peut pas devenir une livraison depuis cet écran : ça impliquerait de
  // "dépayer" et reverser la fidélité déjà créditée, trop risqué ici.
  // Toujours vérifié sur le VRAI statut de paiement, jamais déduit du
  // canal — bug réel constaté le 2026-10-23, commande #570 : une commande
  // à emporter jamais payée (réservation) se voyait bloquée en pensant à
  // tort qu'elle était déjà payée. Les trois autres cas restent libres :
  // sur place/à emporter non payé -> livraison, et livraison (jamais
  // payée avant remise, cf. plus bas) -> sur place/à emporter.
  const ancienCanal = commandeExistante.canal;
  const canalDemande = typeof body.canal === "string" ? body.canal : ancienCanal;
  if (!CANAUX_CAISSE.includes(canalDemande as (typeof CANAUX_CAISSE)[number])) {
    return NextResponse.json({ error: "Canal invalide." }, { status: 400 });
  }
  const canal = canalDemande as (typeof CANAUX_CAISSE)[number];
  if (canal === "livraison" && !prenom) {
    return NextResponse.json({ error: "Le prénom est requis pour une livraison." }, { status: 400 });
  }
  if (canal === "livraison" && ancienCanal !== "livraison" && commandeExistante.paiement_statut === "paye") {
    return NextResponse.json(
      {
        error:
          "Cette commande est déjà payée — impossible de la transformer en livraison depuis cet écran. Annule-la et recrée-la si besoin.",
      },
      { status: 400 }
    );
  }
  const passageVersRetrait = ancienCanal === "livraison" && canal !== "livraison";
  const passageVersLivraison = canal === "livraison" && ancienCanal !== "livraison";

  let adresse: string | null = null;
  let zone: string | null = null;
  if (canal === "livraison") {
    adresse = (body.adresse ?? "").trim();
    zone = (body.zone ?? "").trim();
    if (!adresse) {
      return NextResponse.json({ error: "Adresse de livraison requise." }, { status: 400 });
    }
    if (!zone || !communesActives.has(zone)) {
      return NextResponse.json({ error: "Zone de livraison invalide." }, { status: 400 });
    }
    const minimumLieu = minimumLivraison(lieuDeLAdresse(adresse), parametres.minimum_commande);
    if (montant < minimumLieu) {
      return NextResponse.json(
        { error: `Minimum de commande pour la livraison : ${minimumLieu.toFixed(2)} €.` },
        { status: 400 }
      );
    }
  }

  // Une livraison n'est payée qu'à la remise (cf. POST plus haut) : son
  // mode de paiement ne peut donc pas être "mixte" ici, aucun paiement
  // n'existe encore à ce stade pour cette commande.
  let paiementsMixte: { mode: "especes" | "cb"; montant: number }[] | null = null;
  if (body.modePaiement === "mixte") {
    if (canal === "livraison") {
      return NextResponse.json({ error: "Le paiement mixte ne s'applique pas à une livraison non encore payée." }, { status: 400 });
    }
    paiementsMixte = validerPaiementsMixte(body.paiements, montant);
    if (!paiementsMixte) {
      return NextResponse.json(
        { error: "Paiement mixte invalide : vérifie que les montants espèces + carte correspondent au total." },
        { status: 400 }
      );
    }
  }

  const { error: erreurUpsertClient } = await supabase
    .from("clients")
    .upsert({ telephone: clientTelephone }, { onConflict: "telephone", ignoreDuplicates: true });
  if (erreurUpsertClient) {
    console.error("[/api/caisse/commandes PATCH] échec upsert client :", erreurUpsertClient.message);
    return NextResponse.json({ error: "Erreur serveur, réessaie." }, { status: 500 });
  }
  await supabase.from("clients").update({ nom, prenom }).eq("telephone", clientTelephone);
  // Email saisi en caisse : posé seulement si la fiche n'en a aucun (jamais d'écrasement), NON confirmé ; le client reçoit un lien.
  if (email && (await poserEmailNonConfirme(supabase, clientTelephone, email))) {
    await demanderConfirmationEmail(clientTelephone, email, false);
  }

  // Ajustement atomique du stock du jour : restitue les anciennes quantités
  // (contenu avant modification, déjà extraites plus haut) puis décompte
  // les nouvelles, dans la même transaction — jamais de stock à moitié
  // ajusté si la nouvelle composition dépasse ce qu'il reste.
  const anciensAVerifier = new Map<string, number>();
  for (const l of anciennesLignes) {
    if (l.produitId && l.quantite) {
      anciensAVerifier.set(l.produitId, (anciensAVerifier.get(l.produitId) ?? 0) + l.quantite);
    }
  }
  const nouveauxAVerifier = new Map<string, number>();
  for (const l of lignes) {
    const produit = produitParId.get(l.produitId);
    if (produit?.stock_jour !== null && produit?.stock_jour !== undefined) {
      nouveauxAVerifier.set(l.produitId, (nouveauxAVerifier.get(l.produitId) ?? 0) + l.quantite);
    }
  }
  if (anciensAVerifier.size > 0 || nouveauxAVerifier.size > 0) {
    const { error: erreurStock } = await supabase.rpc("ajuster_stocks_produits", {
      anciens: [...anciensAVerifier.entries()].map(([produitId, quantite]) => ({ produitId, quantite })),
      nouveaux: [...nouveauxAVerifier.entries()].map(([produitId, quantite]) => ({ produitId, quantite })),
    });
    if (erreurStock) {
      const manquants = await nommerProduitsEnRupture(supabase, nouveauxAVerifier, anciensAVerifier);
      return NextResponse.json({ error: `${manquants} Retire-le de la commande ou baisse la quantité.` }, { status: 400 });
    }
  }

  // Passage sur place/à emporter -> livraison : crée le suivi livreur
  // (même logique qu'à la création, cf. POST plus haut) — AVANT de rendre
  // la commande de nouveau imprimable (ci-dessous) : sinon une course est
  // possible avec le sondage de l'imprimante (Server Direct Print, ~5s) —
  // si elle imprime entre les deux, le ticket "LIVRAISON" sort sans QR,
  // pour de bon (rien ne la remet jamais dans la file après ça). Bug réel
  // constaté deux fois le 2026-10-23 : d'abord un suivi jamais créé du
  // tout (commande #570), puis cette course une fois corrigé (commande
  // #580, suivi bien créé mais après l'impression). Best effort, même
  // raison qu'à la création : ne doit jamais faire échouer la commande
  // déjà enregistrée.
  if (passageVersLivraison) {
    const { error: erreurCreationLivraison } = await supabase
      .from("livraisons")
      .insert({ commande_id: body.commandeId, heure_souhaitee: heureSouhaitee.toISOString() });
    if (erreurCreationLivraison) {
      console.error("[/api/caisse/commandes PATCH] échec création suivi livraison :", erreurCreationLivraison.message);
    }
  }

  const { error: erreurMaj } = await supabase
    .from("commandes")
    .update({
      canal,
      contenu: lignes,
      montant,
      // Passage livraison -> sur place/à emporter : le paiement est
      // collecté maintenant (cf. bloc paiements plus bas), donc "paye" dès
      // cette mise à jour — déclenche au passage le trigger de fidélité
      // (jamais touché dans les autres cas, pour ne pas perturber un statut
      // déjà correct).
      ...(passageVersRetrait ? { paiement_statut: "paye" as const } : {}),
      mode_paiement: body.modePaiement,
      client_telephone: clientTelephone,
      cout_matiere_total: coutMatiereTotal,
      nom_livraison: nomClientAffiche(prenom, nom),
      prenom,
      adresse_livraison: adresse,
      zone_livraison: zone,
      heure_souhaitee: heureSouhaitee.toISOString(),
      nb_plats: nbPlats,
      palier_groupe: palierGroupe,
      // Suivi des offres recalculé avec le nouveau contenu ; canette offerte : taux de points 0,5, sinon 1.
      offres_disponibles: suiviOffres.disponibles,
      offres_appliquees: suiviOffres.appliquees,
      nb_canettes_offertes: suiviOffres.nbCanettesOffertes,
      taux_points: nbCanettesOffertes > 0 ? TAUX_POINTS_AVEC_CANETTE : 1,
      // Remis à zéro pour que le ticket (déjà imprimé ou pas) reparte dans
      // la file de Server Direct Print avec le contenu à jour — sans ça,
      // une commande modifiée après son premier passage à l'impression ne
      // ressortait jamais avec les changements.
      ticket_imprime_le: null,
      ticket_remis_le: null,
      // Une livraison sort TOUJOURS avec son ticket complet (adresse, QR du livreur) : sans ça, une commande à emporter dont le client
      // avait refusé le reçu repartait en livraison avec le seul bon de cuisine. Jamais « ticket client seul » après une modification.
      ticket_client_seul: false,
      ...(canal === "livraison" ? { imprimer_ticket_client: true } : {}),
    })
    .eq("id", body.commandeId);
  if (erreurMaj) {
    console.error("[/api/caisse/commandes PATCH] échec mise à jour :", erreurMaj.message);
    return NextResponse.json({ error: "Erreur serveur, réessaie." }, { status: 500 });
  }

  // Passage livraison -> sur place/à emporter : supprime le suivi livreur
  // devenu sans objet (plus de QR à flasher pour une commande qui n'est
  // plus livrée). Best effort, comme à la création — ne doit jamais faire
  // échouer une modification déjà enregistrée.
  if (passageVersRetrait) {
    const { error: erreurSuppressionLivraison } = await supabase.from("livraisons").delete().eq("commande_id", body.commandeId);
    if (erreurSuppressionLivraison) {
      console.error("[/api/caisse/commandes PATCH] échec suppression suivi livraison :", erreurSuppressionLivraison.message);
    }
  }

  // Sur place/à emporter DÉJÀ PAYÉ (à la création, ou à l'instant via
  // `passageVersRetrait`) : la modification peut changer le mode et/ou le
  // montant, donc les lignes de `paiements` déjà enregistrées sont
  // remplacées pour rester cohérentes. Jamais pour une livraison (le
  // paiement n'existe pas encore) NI pour une réservation sur place/à
  // emporter jamais payée (`paiement_statut !== "paye"`, possible depuis
  // le 2026-10-07) — sinon une commande jamais encaissée se retrouvait
  // avec une ligne `paiements` fictive, qui aurait fini en double le jour
  // de sa régularisation réelle. Bug de la même famille que le blocage
  // livraison constaté sur la commande #570, 2026-10-23.
  if (canal !== "livraison" && (passageVersRetrait || commandeExistante.paiement_statut === "paye")) {
    const { error: erreurSuppressionPaiements } = await supabase.from("paiements").delete().eq("commande_id", body.commandeId);
    if (erreurSuppressionPaiements) {
      console.error("[/api/caisse/commandes PATCH] échec suppression anciens paiements :", erreurSuppressionPaiements.message);
      return NextResponse.json(
        { error: "Commande modifiée mais échec de la mise à jour du paiement. Préviens le patron.", commandeId: body.commandeId },
        { status: 500 }
      );
    }
    const lignesPaiement = paiementsMixte ?? [{ mode: body.modePaiement as "especes" | "cb", montant }];
    const { error: erreurPaiement } = await supabase
      .from("paiements")
      .insert(lignesPaiement.map((p) => ({ commande_id: body.commandeId, montant: p.montant, mode: p.mode })));
    if (erreurPaiement) {
      console.error("[/api/caisse/commandes PATCH] échec insertion paiement :", erreurPaiement.message);
      return NextResponse.json(
        { error: "Commande modifiée mais échec de la mise à jour du paiement. Préviens le patron.", commandeId: body.commandeId },
        { status: 500 }
      );
    }
  }

  // Le paiement vient d'être confirmé (passage livraison -> retrait) : même
  // notification qu'un paiement comptoir classique, avec le bloc fidélité à
  // jour (le trigger a tourné sur la mise à jour de paiement_statut
  // ci-dessus) — pas la notification générique de modification, qui ne
  // reflèterait pas cette confirmation de paiement.
  if (passageVersRetrait) {
    await notifierPaiementConfirme(body.commandeId).catch((e) =>
      console.error("[/api/caisse/commandes PATCH] échec notification paiement :", e)
    );
  } else {
    await notifierCommandeModifiee(body.commandeId).catch((e) =>
      console.error("[/api/caisse/commandes PATCH] échec notification modification :", e)
    );
  }

  return NextResponse.json({ ok: true, commandeId: body.commandeId, montant, coutMatiereTotal, coutIncomplet });
}
