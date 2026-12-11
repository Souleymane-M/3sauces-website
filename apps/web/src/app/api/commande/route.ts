import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import { normaliserTelephone } from "@/lib/telephone";
import { resoudreTelephoneClient } from "@/lib/telephone-client";
import { normaliserEmail } from "@/lib/email";
import { poserEmailNonConfirme } from "@/lib/fidelite/email-confirme";
import { getClientConnecte } from "@/lib/compte/get-client";
import {
  construireHeureSouhaiteeUtc,
  creneauDansPlage,
  dateIsoValide,
  dateMayotteIso,
  heureActuelleMayotteMinutes,
  heureDebutLivraison,
  prochainesDatesOuvertes,
} from "@/lib/commande-publique/creneau";
import { composerAdresseLivraison, lieuDeLAdresse, lieuOuvert, messageLieuIndisponible, minimumLivraison, trouverLieu } from "@/lib/commande-publique/lieux-livraison";
import { chargerLieuxDesactives } from "@/lib/commande-publique/lieux-desactives";
import { limiterDebit } from "@/lib/auth/rate-limit";
import type {
  CanalPublic,
  CreerCommandePubliquePayload,
  LigneCommandePubliquePayload,
} from "@/lib/commande-publique/types";
import {
  NOM_PRODUIT_VIANDE_SUPPLEMENTAIRE,
  NOM_PRODUIT_SAUCE_SUPPLEMENTAIRE,
  MONTANT_OIGNONS_FRITS,
  ajustementBoissonFormule, ligneAvecBoissonIncluse,
  NOM_EAU_FORMULE_PLAT,
  MONTANT_SUPPLEMENT_SALADE_ET_BOISSON,
  NOM_PRODUIT_MENU_ETUDIANT,
  boissonObligatoire,
} from "@/lib/commande-publique/types";
import type { LigneCommande } from "@/lib/caisse/types";
import { compterPlatsGroupes, SEUIL_MINIMUM_GROUPE, SEUIL_MINIMUM_PLAT, totauxParPlat } from "@/lib/plats";
import { MONTANT_RECOMPENSE } from "@/lib/fidelite/regles";
import { compterTamponsDisponibles } from "@/lib/fidelite/tampons";
import { nombreCanettesOffertes, TAUX_POINTS_AVEC_CANETTE } from "@/lib/commande-publique/offre-canette";
import { lireProfilClient } from "@/lib/profil-client";
import { pointsDoublesApplicables } from "@/lib/fidelite/points-doubles";
import { offreMenuEtudiantOuverte, offrirMenusEtudiant } from "@/lib/commande-publique/offre-menu-etudiant";
import { appliquerPoulet2e, offrePoulet2eActive } from "@/lib/commande-publique/offre-poulet-2e";
import { appliquerSnack2e, offreSnack2eActive } from "@/lib/commande-publique/offre-snack-2e";
import { suiviOffresCommande } from "@/lib/commande-publique/offres-commande";
import { enregistrerProfilClient } from "@/lib/profil-client-serveur";
import { nombreBoxOffertes, NB_SAUCES_CADEAU, NOM_AILES_CADEAU, NOM_FRITES_CADEAU, NOM_SALADE_CADEAU } from "@/lib/commande-publique/offre-cadeau";
import { normaliserSourceCampagne } from "@/lib/campagne";
import { enregistrerParrainage, normaliserCodeParrainage } from "@/lib/parrainage";
import { MONTANT_REMISE_LANCEMENT, SEUIL_REMISE_LANCEMENT, remiseLancementActive } from "@/lib/commande-publique/remise-lancement";
import {
  NOM_PRODUIT_BOISSON_OFFERTE,
  palierGroupeActif,
  compterPlatsPourPalier,
  nombreBoissonsOffertes,
} from "@/lib/commande-publique/groupe-priorite";
import { notifierCommandeRecue } from "@/lib/notifications/paiement";

const CANAUX_PUBLICS = ["sur_place", "emporter", "livraison"] as const;
const MODES_PAIEMENT_PUBLICS = ["especes", "cb", "stripe"] as const;

// Anti-spam : cette route est publique, sans authentification. Limite large
// (pas un login) pour ne pas gêner un client qui corrige une erreur de
// formulaire, mais bloque un script qui inonderait la table `commandes`.
// Comptée par IP (`x-forwarded-for`) — à Mayotte, plusieurs clients mobiles
// distincts partagent très souvent la même IP publique (NAT opérateur) :
// un seuil trop bas bloque de vrais clients lors d'un simple coup de feu,
// jamais un seul spammeur isolé. Découvert en session de tests le
// 2026-10-01 (seuil à 10 atteint en ~2 minutes avec une poignée de tests
// manuels) suite à des retours clients de difficultés à commander.
const MAX_COMMANDES_PAR_FENETRE = 30;
const FENETRE_RATE_LIMIT_MS = 5 * 60 * 1000; // 5 minutes

// Anti-abus sur le contenu du panier : un panier "normal" ne dépasse jamais
// ça ; au-delà, ça ne peut venir que d'une requête trafiquée. Même plafond
// de quantité par ligne que la caisse (demande explicite du patron,
// 2026-10-19) : un article à 2€ (ex: Brochettes bœuf x3) dépasse vite 20
// paquets sur une grosse commande groupée, même passée depuis le site.
const MAX_LIGNES_PAR_COMMANDE = 300;
const MAX_QUANTITE_PAR_LIGNE = 99;

/**
 * Création d'une commande depuis le site public (client anonyme, sans
 * authentification — cf. cahier des charges MVP du 2026-09-01).
 *
 * Sécurité : on ne fait JAMAIS confiance à ce qu'envoie le navigateur pour
 * les prix, la validité de la zone ou du créneau — tout est recalculé /
 * revérifié ici à partir de la base. `paiement_statut` reste toujours
 * "non_paye" à l'insertion, y compris pour `mode_paiement: "stripe"` : le
 * paiement en ligne est finalisé dans un second temps par
 * /api/commande/paiement (création de la session Stripe) puis confirmé de
 * façon autoritaire par /api/webhooks/stripe, jamais côté client.
 */
export async function POST(request: Request) {
  const headersList = await headers();
  const ip = headersList.get("x-forwarded-for") ?? "local";

  if (limiterDebit(`commande:${ip}`, MAX_COMMANDES_PAR_FENETRE, FENETRE_RATE_LIMIT_MS)) {
    return NextResponse.json(
      { error: "Trop de commandes envoyées depuis cette connexion. Réessaie dans quelques minutes." },
      { status: 429 }
    );
  }

  const body = (await request.json().catch(() => null)) as CreerCommandePubliquePayload | null;
  if (!body || !Array.isArray(body.lignes) || body.lignes.length === 0) {
    return NextResponse.json(
      { error: "Requête invalide : au moins une ligne de commande est requise." },
      { status: 400 }
    );
  }
  if (body.lignes.length > MAX_LIGNES_PAR_COMMANDE) {
    return NextResponse.json({ error: "Panier trop volumineux." }, { status: 400 });
  }

  if (!CANAUX_PUBLICS.includes(body.canal as CanalPublic)) {
    return NextResponse.json({ error: "Canal invalide." }, { status: 400 });
  }
  if (!MODES_PAIEMENT_PUBLICS.includes(body.modePaiement as (typeof MODES_PAIEMENT_PUBLICS)[number])) {
    return NextResponse.json({ error: "Mode de paiement invalide." }, { status: 400 });
  }

  const nom = (body.nom ?? "").trim();
  if (!nom) {
    return NextResponse.json({ error: "Le nom est requis." }, { status: 400 });
  }
  const prenom = (body.prenom ?? "").trim();
  if (!prenom) {
    return NextResponse.json({ error: "Le prénom est requis." }, { status: 400 });
  }

  const telephoneSaisi = normaliserTelephone(body.telephone ?? "");
  if (!telephoneSaisi) {
    return NextResponse.json({ error: "Numéro de téléphone invalide — vérifie que tu l'as bien saisi (ex: 0639123456)." }, { status: 400 });
  }

  // Email : requis, sauf si ce numéro a déjà un email enregistré et que le
  // client a volontairement laissé le champ vide pour le garder — jamais
  // une saisie non vide mais invalide, toujours rejetée.
  const emailSaisiBrut = (body.email ?? "").trim();
  let email: string | null = null;
  if (emailSaisiBrut) {
    email = normaliserEmail(emailSaisiBrut);
    if (!email) {
      return NextResponse.json({ error: "Adresse email invalide." }, { status: 400 });
    }
  }

  const creneauHeure = body.creneauHeure;
  if (typeof creneauHeure !== "string" || !creneauHeure) {
    return NextResponse.json({ error: "Créneau horaire requis." }, { status: 400 });
  }

  // RGPD : consentement CGV/politique de confidentialité obligatoire avant
  // toute commande — jamais de confiance dans le seul état du bouton
  // désactivé côté client.
  if (body.consentementCgv !== true) {
    return NextResponse.json(
      { error: "Tu dois accepter les CGV et la politique de confidentialité." },
      { status: 400 }
    );
  }

  const supabase = createServiceSupabaseClient();
  // Même numéro écrit en +262 ou en +33 : la commande va sur la fiche client existante (jamais de doublon, points de fidélité conservés).
  const telephone = await resoudreTelephoneClient(supabase, telephoneSaisi);

  if (!email) {
    const { data: clientExistant } = await supabase.from("clients").select("email").eq("telephone", telephone).maybeSingle();
    if (!clientExistant?.email) {
      return NextResponse.json({ error: "Adresse email requise." }, { status: 400 });
    }
  }

  // --- Paramètres de livraison (source de vérité : jamais codés en dur) ---
  const [{ data: parametres, error: erreurParametres }, { data: zones, error: erreurZones }] =
    await Promise.all([
      supabase
        .from("parametres_livraison")
        .select(
          "heure_debut, heure_fin, minimum_commande, site_ouvert, livraison_active, jours_fermeture, remise_lancement_debut, remise_lancement_fin"
        )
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

  // Site en pause : rejet strict serveur, jamais une simple restriction
  // visuelle côté client.
  if (!parametres.site_ouvert) {
    return NextResponse.json({ error: "Le site est actuellement fermé aux commandes." }, { status: 403 });
  }

  const communesActives = new Set((zones ?? []).map((z) => z.commune));

  // --- Date de retrait (commandes à l'avance) ---
  // Les jours de fermeture hebdomadaire ne bloquent JAMAIS l'accès au site
  // (contrairement à site_ouvert, juste au-dessus) : ils restreignent
  // seulement les dates de retrait proposées. Un seul contrôle couvre à la
  // fois la date passée, le jour de fermeture, la fenêtre de réservation et
  // le cas où la cuisine a déjà fermé pour aujourd'hui.
  const dateCommande = typeof body.date === "string" ? body.date : "";
  const datesOuvertes = prochainesDatesOuvertes(
    parametres.jours_fermeture,
    parametres.heure_debut,
    parametres.heure_fin
  );
  if (!dateIsoValide(dateCommande) || !datesOuvertes.includes(dateCommande)) {
    return NextResponse.json(
      { error: "Date de retrait indisponible : choisis une date parmi les prochains jours d'ouverture." },
      { status: 400 }
    );
  }

  // Commande à l'avance : personne ne peut garantir un encaissement en
  // personne à une date future — le paiement en ligne est la seule façon de
  // sécuriser la réservation. Revérifié ici, jamais seulement masqué dans
  // le sélecteur côté client.
  const commandeAvance = dateCommande !== dateMayotteIso();
  if (commandeAvance && body.modePaiement !== "stripe") {
    return NextResponse.json(
      { error: "Commande à l'avance : le paiement en ligne est requis pour confirmer votre réservation." },
      { status: 400 }
    );
  }

  // On applique la même plage horaire d'ouverture (10h30–15h00) aux deux
  // canaux : la table `parametres_livraison` est la seule source d'horaires
  // disponible en base, et rien dans le cahier des charges n'indique des
  // horaires différents pour le retrait sur place.
  if (!creneauDansPlage(creneauHeure, parametres.heure_debut, parametres.heure_fin)) {
    return NextResponse.json(
      {
        error: `Créneau invalide : choisis une heure entre ${parametres.heure_debut.slice(0, 5)} et ${parametres.heure_fin.slice(0, 5)}.`,
      },
      { status: 400 }
    );
  }

  // Restriction exceptionnelle d'un jour donné (cf. creneau.ts) : pas de livraison avant l'heure fixée.
  if (body.canal === "livraison") {
    const debutLivraison = heureDebutLivraison(dateCommande);
    if (debutLivraison && creneauHeure < debutLivraison) {
      return NextResponse.json(
        { error: `Pas de livraison avant ${debutLivraison.replace(":", "h")}.` },
        { status: 400 }
      );
    }
  }

  // Le menu déroulant du client filtre déjà les créneaux déjà passés pour
  // aujourd'hui, mais rien n'empêche un panier resté ouvert longtemps de
  // soumettre un créneau qui vient d'expirer entre-temps — jamais de
  // confiance dans la seule validation côté client pour une info qui
  // dépend du temps.
  if (dateCommande === dateMayotteIso()) {
    const [heureCreneau, minuteCreneau] = creneauHeure.split(":").map(Number);
    if (heureCreneau * 60 + minuteCreneau < heureActuelleMayotteMinutes()) {
      return NextResponse.json(
        { error: "Ce créneau vient de passer. Choisis une heure à venir." },
        { status: 400 }
      );
    }
  }

  // --- Validation des lignes / produits (jamais de confiance dans les prix envoyés) ---
  const produitIds = [...new Set(body.lignes.map((l) => l.produitId))];
  const { data: produits, error: erreurProduits } = await supabase
    .from("produits")
    .select(
      "id, nom, categorie, prix, nb_viandes_max, actif, viande_imposee, nb_sauces_incluses, nb_saveurs_max, canette_incluse, salade_incluse, salade_prix_option, accompagnement_inclus, salade_ou_boisson, stock_jour, commande_avant_heure"
    )
    .in("id", produitIds);

  if (erreurProduits) {
    return NextResponse.json({ error: "Erreur serveur (produits)." }, { status: 500 });
  }

  const { data: viandesActives, error: erreurViandes } = await supabase
    .from("viandes")
    .select("nom")
    .eq("actif", true);

  if (erreurViandes) {
    return NextResponse.json({ error: "Erreur serveur (viandes)." }, { status: 500 });
  }
  const nomsViandesValides = new Set((viandesActives ?? []).map((v) => v.nom));

  const { data: saucesActives, error: erreurSauces } = await supabase
    .from("sauces")
    .select("nom")
    .eq("actif", true);

  if (erreurSauces) {
    return NextResponse.json({ error: "Erreur serveur (sauces)." }, { status: 500 });
  }
  const nomsSaucesValides = new Set((saucesActives ?? []).map((s) => s.nom));

  const { data: saveursActives, error: erreurSaveurs } = await supabase
    .from("saveurs")
    .select("nom")
    .eq("actif", true);

  if (erreurSaveurs) {
    return NextResponse.json({ error: "Erreur serveur (saveurs)." }, { status: 500 });
  }
  const nomsSaveursValides = new Set((saveursActives ?? []).map((s) => s.nom));

  // Boissons 50 cl proposables dans une formule snack (prix de la carte − 0,50 €), lues en base.
  const { data: boissons50clActives, error: erreurBoissons50cl } = await supabase
    .from("produits")
    .select("nom, prix")
    .eq("categorie", "boisson")
    .eq("famille_boisson", "boisson_50cl")
    .eq("actif", true);
  if (erreurBoissons50cl) {
    return NextResponse.json({ error: "Erreur serveur (boissons 50 cl)." }, { status: 500 });
  }
  const boissons50cl = (boissons50clActives ?? []).map((b) => ({ nom: b.nom, prix: Number(b.prix ?? 0) }));

  // Parfums Boisson 2L : référentiel indépendant de `saveurs` (canettes),
  // uniquement pour ce produit (cf. NOM_PRODUIT_BOISSON_OFFERTE).
  const { data: parfums2lActifs, error: erreurParfums2l } = await supabase
    .from("parfums_2l")
    .select("nom")
    .eq("actif", true);

  if (erreurParfums2l) {
    return NextResponse.json({ error: "Erreur serveur (parfums Boisson 2L)." }, { status: 500 });
  }
  const nomsParfums2lValides = new Set((parfums2lActifs ?? []).map((s) => s.nom));

  // Accompagnements proposables en choix gratuit inclus (Plats du jour) —
  // jamais "Salade", qui reste incluse automatiquement sans choix quand
  // elle fait partie de la recette (mécanisme distinct de celui-ci).
  const { data: accompagnementsActifs, error: erreurAccompagnements } = await supabase
    .from("produits")
    .select("nom, prix")
    .eq("categorie", "accompagnement")
    .eq("actif", true)
    .neq("nom", "Salade");

  if (erreurAccompagnements) {
    return NextResponse.json({ error: "Erreur serveur (accompagnements)." }, { status: 500 });
  }
  const nomsAccompagnementsValides = new Set((accompagnementsActifs ?? []).map((a) => a.nom));
  const prixAccompagnement = new Map((accompagnementsActifs ?? []).map((a) => [a.nom, Number(a.prix ?? 0)]));

  // Prix des suppléments payants (viande / sauce en plus) rattachés à une ligne de snack —
  // lus en base, jamais envoyés par le client.
  const { data: produitsSupplements, error: erreurSupplements } = await supabase
    .from("produits")
    .select("nom, prix")
    .in("nom", [NOM_PRODUIT_VIANDE_SUPPLEMENTAIRE, NOM_PRODUIT_SAUCE_SUPPLEMENTAIRE])
    .eq("actif", true);
  if (erreurSupplements) {
    return NextResponse.json({ error: "Erreur serveur (suppléments)." }, { status: 500 });
  }
  const prixViandeSupplementaire =
    (produitsSupplements ?? []).find((p) => p.nom === NOM_PRODUIT_VIANDE_SUPPLEMENTAIRE)?.prix ?? null;
  const prixSauceSupplementaire =
    (produitsSupplements ?? []).find((p) => p.nom === NOM_PRODUIT_SAUCE_SUPPLEMENTAIRE)?.prix ?? null;

  const produitParId = new Map((produits ?? []).map((p) => [p.id, p]));
  const lignes: LigneCommande[] = [];

  for (const ligneBrute of body.lignes as LigneCommandePubliquePayload[]) {
    const produit = produitParId.get(ligneBrute.produitId);
    // Le site public n'affiche que des produits actifs à prix fixe (prix non
    // null) : un produit inactif ou à prix libre ici ne peut venir que d'une
    // requête trafiquée.
    if (!produit || !produit.actif || produit.prix === null) {
      return NextResponse.json(
        { error: `Produit indisponible : ${ligneBrute.produitId}` },
        { status: 400 }
      );
    }

    const quantite = Number(ligneBrute.quantite);
    if (!Number.isInteger(quantite) || quantite < 1 || quantite > MAX_QUANTITE_PAR_LIGNE) {
      return NextResponse.json(
        { error: `Quantité invalide pour ${produit.nom} : maximum ${MAX_QUANTITE_PAR_LIGNE} par ligne.` },
        { status: 400 }
      );
    }

    // Heure limite d'un produit (ex: formule poulet grillé, avant 11 h) : refusée le jour même une fois l'heure passée (heure de Mayotte).
    if (produit.commande_avant_heure && dateCommande === dateMayotteIso() && heureActuelleMayotteMinutes() >= produit.commande_avant_heure * 60) {
      return NextResponse.json(
        { error: `${produit.nom} ne se commande plus aujourd'hui (commande avant ${produit.commande_avant_heure} h). Retire-le de ton panier.` },
        { status: 400 }
      );
    }

    // Pré-check informatif (stock du jour, ex: plats du jour) — le vrai
    // garde-fou contre la concurrence est le décrément atomique juste avant
    // l'insertion de la commande (cf. plus bas).
    if (produit.stock_jour !== null && quantite > produit.stock_jour) {
      return NextResponse.json(
        { error: `Il ne reste que ${produit.stock_jour} ${produit.nom} disponible(s) aujourd'hui.` },
        { status: 400 }
      );
    }

    const viandes = Array.isArray(ligneBrute.viandes) ? ligneBrute.viandes : [];
    if (viandes.length !== produit.nb_viandes_max) {
      return NextResponse.json(
        {
          error: `${produit.nom} nécessite exactement ${produit.nb_viandes_max} viande(s) sélectionnée(s).`,
        },
        { status: 400 }
      );
    }
    if (viandes.some((v) => !nomsViandesValides.has(v))) {
      return NextResponse.json({ error: `Viande invalide sur la ligne ${produit.nom}.` }, { status: 400 });
    }

    // Produit "verrouillé" (ex: Menu Collégien) : la viande envoyée doit
    // impérativement correspondre à la viande imposée en base — toute autre
    // valeur ne peut venir que d'une requête trafiquée.
    if (produit.viande_imposee && viandes[0] !== produit.viande_imposee) {
      return NextResponse.json(
        { error: `${produit.nom} est disponible uniquement en ${produit.viande_imposee}.` },
        { status: 400 }
      );
    }

    // Sauces : deux régimes distincts.
    //  - "Sauce supplémentaire" (produit dédié, +0,50€/unité) : exactement 1
    //    sauce par ligne (le client en ajoute plusieurs lignes pour plusieurs
    //    unités — cf. commande-publique-app.tsx).
    //  - Sinon, sauces incluses sans supplément : le maximum vient du produit
    //    lui-même (`nb_sauces_incluses`, en base) — 0 pour un produit qui n'en
    //    propose pas (rejet strict de toute sauce envoyée), 2 pour le Menu
    //    Collégien, 3 pour le Menu Étudiant et les Tacos/Barquette/Bowl. Ça
    //    évite de coder en dur une liste de catégories : chaque produit porte
    //    sa propre règle.
    // Doublons autorisés pour les sauces incluses (ex: "double mayo"), même
    // mécanique que les viandes — jamais rejetés comme "en double".
    const sauces = Array.isArray(ligneBrute.sauces) ? ligneBrute.sauces : [];
    const estSauceSupplementaire = produit.nom === NOM_PRODUIT_SAUCE_SUPPLEMENTAIRE;
    // "Sans sauce" : choix explicite du client, jamais déduit d'une liste vide.
    const sansSauce = ligneBrute.sansSauce === true;
    if (estSauceSupplementaire) {
      if (sauces.length !== 1) {
        return NextResponse.json(
          { error: "Sélectionne exactement une sauce supplémentaire." },
          { status: 400 }
        );
      }
    } else {
      const maxSaucesIncluses = produit.nb_sauces_incluses ?? 0;
      if (sauces.length > maxSaucesIncluses) {
        return NextResponse.json(
          {
            error:
              maxSaucesIncluses === 0
                ? `Sauces non disponibles sur ${produit.nom}.`
                : `Maximum ${maxSaucesIncluses} sauces sur ${produit.nom}.`,
          },
          { status: 400 }
        );
      }
      // Choix d'au moins 1 sauce obligatoire dès que le produit en propose
      // (Tacos/Barquette/Bowl/Menu Étudiant/Menu Collégien) — jamais une
      // commande sans sauce précisée pour la cuisine.
      if (sansSauce && (maxSaucesIncluses === 0 || sauces.length > 0)) {
        return NextResponse.json({ error: `Choix "sans sauce" incohérent sur ${produit.nom}.` }, { status: 400 });
      }
      if (maxSaucesIncluses > 0 && sauces.length === 0 && !sansSauce) {
        return NextResponse.json({ error: `Choisis au moins 1 sauce sur ${produit.nom}.` }, { status: 400 });
      }
    }
    if (sauces.some((s) => !nomsSaucesValides.has(s))) {
      return NextResponse.json({ error: `Sauce invalide sur la ligne ${produit.nom}.` }, { status: 400 });
    }

    // Saveur (site public uniquement, ex: Canette 33cl) : même régime que les
    // viandes, un choix exact et obligatoire dès que `nb_saveurs_max > 0`.
    const saveurs = Array.isArray(ligneBrute.saveurs) ? ligneBrute.saveurs : [];
    if (saveurs.length !== produit.nb_saveurs_max) {
      return NextResponse.json(
        {
          error:
            produit.nb_saveurs_max === 0
              ? `Pas de choix de saveur sur ${produit.nom}.`
              : `${produit.nom} nécessite exactement ${produit.nb_saveurs_max} saveur(s) sélectionnée(s).`,
        },
        { status: 400 }
      );
    }
    // La Boisson 2L a son propre référentiel de parfums, indépendant de
    // `saveurs` (canettes) — cf. lib/patron/options.ts.
    const listeSaveursValides = produit.nom === NOM_PRODUIT_BOISSON_OFFERTE ? nomsParfums2lValides : nomsSaveursValides;
    if (saveurs.some((s) => !listeSaveursValides.has(s))) {
      return NextResponse.json({ error: `Saveur invalide sur la ligne ${produit.nom}.` }, { status: 400 });
    }

    // Boisson incluse (Tacos/Barquette/Bowl/Menu Étudiant) : la saveur de la
    // canette comprise dans le prix, choisie dans le même configurateur que
    // la/les viande(s) et sauce(s) — jamais une ligne de panier séparée.
    // N'a de sens que si le produit inclut effectivement une canette.
    const boissonIncluse = typeof ligneBrute.boissonIncluse === "string" ? ligneBrute.boissonIncluse : null;
    if (boissonIncluse !== null) {
      if (!produit.canette_incluse && !produit.salade_ou_boisson) {
        return NextResponse.json({ error: `Pas de canette incluse sur ${produit.nom}.` }, { status: 400 });
      }
      const est50cl = boissons50cl.some((b) => b.nom === boissonIncluse);
      if (est50cl && (produit.categorie !== "snacking" || produit.nom === NOM_PRODUIT_MENU_ETUDIANT || produit.salade_ou_boisson)) {
        return NextResponse.json({ error: `Boisson 50 cl non proposée sur ${produit.nom}.` }, { status: 400 });
      }
      const eauAutorisee = boissonIncluse === NOM_EAU_FORMULE_PLAT && produit.categorie === "plat_du_jour" && produit.canette_incluse;
      if (!est50cl && !eauAutorisee && !nomsSaveursValides.has(boissonIncluse)) {
        return NextResponse.json(
          { error: `Saveur de canette invalide sur la ligne ${produit.nom}.` },
          { status: 400 }
        );
      }
    }

    // Sans boisson (-1,50€) : le client refuse explicitement la canette
    // incluse de cette formule — jamais déduit de `boissonIncluse === null`.
    const sansBoisson = ligneBrute.sansBoisson === true;
    if (sansBoisson) {
      if (!produit.canette_incluse || boissonObligatoire(produit.nom)) {
        return NextResponse.json(
          { error: `Pas de canette incluse sur ${produit.nom}, rien à retirer.` },
          { status: 400 }
        );
      }
      if (produit.nom === NOM_PRODUIT_MENU_ETUDIANT) {
        return NextResponse.json(
          { error: `"Sans boisson" n'est pas proposé sur ${produit.nom}.` },
          { status: 400 }
        );
      }
      if (boissonIncluse !== null) {
        return NextResponse.json(
          { error: `Choix incohérent (saveur + sans boisson) sur ${produit.nom}.` },
          { status: 400 }
        );
      }
    }

    // Salade incluse (Barquettes) : choix obligatoire, gratuit — le client
    // doit trancher explicitement, jamais de valeur par défaut silencieuse.
    // La salade en option payante (Tacos/Bowl) n'a pas besoin de champ ici :
    // c'est un produit "Salade supplémentaire" comme un autre, poussé en
    // ligne de panier séparée, déjà couvert par cette même boucle.
    let saladeIncluse: boolean | null = null;
    if (produit.salade_incluse || produit.salade_ou_boisson) {
      if (typeof ligneBrute.saladeIncluse !== "boolean") {
        return NextResponse.json({ error: `Choix salade requis sur ${produit.nom}.` }, { status: 400 });
      }
      saladeIncluse = ligneBrute.saladeIncluse;
      // "Salade OU boisson" : au moins l'un des deux (les deux = supplément).
      if (produit.salade_ou_boisson && !saladeIncluse && boissonIncluse === null) {
        return NextResponse.json({ error: `Choisis la salade ou la boisson sur ${produit.nom}.` }, { status: 400 });
      }
    } else if (ligneBrute.saladeIncluse !== undefined && ligneBrute.saladeIncluse !== null) {
      return NextResponse.json({ error: `Salade non proposée sur ${produit.nom}.` }, { status: 400 });
    }

    // Accompagnement(s) inclus (Plats du jour) : choix obligatoire, gratuit,
    // parmi les accompagnements actifs ET disponibles aujourd'hui pour ce
    // produit précis — jamais "Salade", qui reste incluse automatiquement
    // sans choix. Groupes de combinaison (jusqu'à 2 combinables, jamais
    // mélangés avec un exclusif) revérifiés ici, jamais confiance dans la
    // seule validation client.
    // Règle du site public depuis le 2026-11-03 (demande du patron) : 2 accompagnements
    // inclus, au choix, sans contrainte de combinaison ; le 3e et les suivants sont
    // facturés au prix de l'accompagnement (lu en base).
    let accompagnementsInclus: string[] = [];
    let supplementAccompagnements = 0;
    if (produit.accompagnement_inclus) {
      const brut = Array.isArray(ligneBrute.accompagnementsInclus) ? ligneBrute.accompagnementsInclus : null;
      if (
        !brut ||
        brut.length === 0 ||
        brut.length > 6 ||
        brut.some((n) => typeof n !== "string") ||
        new Set(brut).size !== brut.length
      ) {
        return NextResponse.json({ error: `Choix d'accompagnement invalide sur ${produit.nom}.` }, { status: 400 });
      }
      supplementAccompagnements = brut.slice(2).reduce((t, n) => t + (prixAccompagnement.get(n) ?? 0), 0);
      if (brut.some((n) => !nomsAccompagnementsValides.has(n))) {
        return NextResponse.json(
          { error: `Accompagnement non disponible sur ${produit.nom}.` },
          { status: 400 }
        );
      }
      accompagnementsInclus = brut;
    } else if (
      ligneBrute.accompagnementsInclus !== undefined &&
      Array.isArray(ligneBrute.accompagnementsInclus) &&
      ligneBrute.accompagnementsInclus.length > 0
    ) {
      return NextResponse.json({ error: `Accompagnement non proposé sur ${produit.nom}.` }, { status: 400 });
    }

    // Nom optionnel du convive ("Pour Rachid") — simple étiquette
    // d'affichage, aucune validation métier au-delà d'une longueur
    // raisonnable et du nettoyage des espaces.
    const pourQuiBrut = typeof ligneBrute.pourQui === "string" ? ligneBrute.pourQui.trim() : "";
    const pourQui = pourQuiBrut ? pourQuiBrut.slice(0, 60) : null;

    // Index du plat-conteneur (mode "Commande groupée") — donnée purement
    // déclarative du client, aucune validation métier au-delà du type :
    // le regroupement n'est jamais déduit du contenu de la ligne.
    const platIndex = typeof ligneBrute.platIndex === "number" ? ligneBrute.platIndex : null;

    // Salade en supplément payant (Tacos/Bowl) : intégrée à la ligne du
    // produit (comme les sauces), jamais une ligne "Salade supplémentaire"
    // à part sur le ticket (demande du patron, 2026-10-29).
    const saladeOption = ligneBrute.saladeOption === true;
    if (saladeOption && produit.salade_prix_option === null) {
      return NextResponse.json({ error: `Salade en supplément non proposée sur ${produit.nom}.` }, { status: 400 });
    }
    const supplementSalade = saladeOption ? Number(produit.salade_prix_option) : 0;

    // Viandes / sauces en plus (snacks) : intégrées à la ligne du produit, jamais
    // des lignes « Suppléments » séparées — demande du patron, 2026-11-03.
    const viandesSupplementaires = Array.isArray(ligneBrute.viandesSupplementaires) ? ligneBrute.viandesSupplementaires : [];
    const saucesSupplementaires = Array.isArray(ligneBrute.saucesSupplementaires) ? ligneBrute.saucesSupplementaires : [];
    if (viandesSupplementaires.length > 0 || saucesSupplementaires.length > 0) {
      if (produit.categorie !== "snacking") {
        return NextResponse.json({ error: `Suppléments non proposés sur ${produit.nom}.` }, { status: 400 });
      }
      if (viandesSupplementaires.length > 20 || saucesSupplementaires.length > 20) {
        return NextResponse.json({ error: `Trop de suppléments sur ${produit.nom}.` }, { status: 400 });
      }
      if (viandesSupplementaires.some((v) => typeof v !== "string" || !nomsViandesValides.has(v))) {
        return NextResponse.json({ error: `Viande supplémentaire invalide sur ${produit.nom}.` }, { status: 400 });
      }
      if (saucesSupplementaires.some((v) => typeof v !== "string" || !nomsSaucesValides.has(v))) {
        return NextResponse.json({ error: `Sauce supplémentaire invalide sur ${produit.nom}.` }, { status: 400 });
      }
      if (viandesSupplementaires.length > 0 && prixViandeSupplementaire === null) {
        return NextResponse.json({ error: "La viande supplémentaire n'est pas disponible." }, { status: 400 });
      }
      if (saucesSupplementaires.length > 0 && prixSauceSupplementaire === null) {
        return NextResponse.json({ error: "La sauce supplémentaire n'est pas disponible." }, { status: 400 });
      }
    }
    const oignonsFrits = ligneBrute.oignonsFrits === true;
    if (oignonsFrits && produit.categorie !== "snacking") {
      return NextResponse.json({ error: `Oignons frits non proposés sur ${produit.nom}.` }, { status: 400 });
    }
    const supplementsPayants =
      (oignonsFrits ? MONTANT_OIGNONS_FRITS : 0) +
      viandesSupplementaires.length * Number(prixViandeSupplementaire ?? 0) +
      saucesSupplementaires.length * Number(prixSauceSupplementaire ?? 0);

    lignes.push({
      produitId: produit.id,
      nom: produit.nom,
      categorie: produit.categorie,
      quantite,
      // La canette n'est plus incluse dans le prix de base des formules
      // (Tacos/Barquette/Bowl) — elle se rajoute en option, jamais l'inverse.
      // Le Menu Étudiant fait exception : sa boisson est incluse
      // obligatoirement dans son prix de base, jamais de supplément.
      prixUnitaire:
        Math.round(
          ((produit.canette_incluse && produit.nom !== NOM_PRODUIT_MENU_ETUDIANT
            ? produit.prix +
              ajustementBoissonFormule({ categorie: produit.categorie, canetteIncluse: true, nom: produit.nom }, sansBoisson, boissonIncluse, boissons50cl)
            : produit.salade_ou_boisson && saladeIncluse === true && boissonIncluse !== null
              ? produit.prix + MONTANT_SUPPLEMENT_SALADE_ET_BOISSON
              : produit.prix) +
            supplementSalade +
            supplementsPayants +
            supplementAccompagnements) *
            100
        ) / 100,
      coutMatiereUnitaire: null, // donnée interne, jamais calculée pour une commande publique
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

  // Offre « menu étudiant offert » (site public, jeudi 26/11 dès 16 h et vendredi 27/11) : un menu offert par groupe de 4, sauf si le client utilise ses
  // points de fidélité sur cette commande (il choisit l'un ou l'autre). Décidée ici, jamais par le navigateur.
  const veutUtiliserPoints = typeof body.nbTampons === "number" && Math.floor(body.nbTampons) > 0;
  let nbMenusOfferts = 0;
  if (offreMenuEtudiantOuverte() && !veutUtiliserPoints) {
    const offre = offrirMenusEtudiant(lignes);
    nbMenusOfferts = offre.nbOfferts;
    lignes.splice(0, lignes.length, ...offre.lignes);
  }
  // Offre « 2ᵉ demi-poulet à -50 % » (site public, test du 02/12/2026) : offre spéciale comme le Menu Étudiant (aucune autre offre, pas de points
  // gagnés) ; refusée si le client utilise ses points de fidélité. Décidée ici, jamais par le navigateur.
  let nbPairesPoulet = 0;
  if (offrePoulet2eActive(dateCommande) && !veutUtiliserPoints && nbMenusOfferts === 0) {
    const offrePoulet = appliquerPoulet2e(lignes);
    nbPairesPoulet = offrePoulet.nbPaires;
    lignes.splice(0, lignes.length, ...offrePoulet.lignes);
  }
  // Offre « 1 snack acheté, le 2ᵉ à -50 % » (site public, vendredi 04/12/2026) : mêmes règles que le 2ᵉ demi-poulet.
  let nbPairesSnack = 0;
  if (offreSnack2eActive(dateCommande) && !veutUtiliserPoints && nbMenusOfferts === 0) {
    const offreSnack = appliquerSnack2e(lignes);
    nbPairesSnack = offreSnack.nbPaires;
    lignes.splice(0, lignes.length, ...offreSnack.lignes);
  }
  const offreSpeciale = nbMenusOfferts > 0 || nbPairesPoulet > 0 || nbPairesSnack > 0;
  if (body.menuEtudiantOffert === true && nbMenusOfferts === 0) {
    return NextResponse.json(
      { error: "L'offre « menu étudiant offert » n'est plus disponible (offre terminée, ou tes points de fidélité sont utilisés). Ton panier est recalculé." },
      { status: 409 }
    );
  }

  const montant = Math.round(lignes.reduce((t, l) => t + l.prixUnitaire * l.quantite, 0) * 100) / 100;
  // Jamais de confiance dans un nombre de plats envoyé par le client :
  // recalculé ici à partir des `platIndex` déjà validés (type uniquement,
  // c'est le regroupement lui-même qui est déclaratif).
  const nbPlats = compterPlatsGroupes(lignes);
  const modeGroupe = lignes.some((l) => l.platIndex !== null);
  if (modeGroupe && nbPlats < SEUIL_MINIMUM_GROUPE) {
    return NextResponse.json(
      { error: "Une commande groupée doit contenir au moins 2 plats." },
      { status: 400 }
    );
  }
  if (modeGroupe && [...totauxParPlat(lignes).values()].some((t) => t < SEUIL_MINIMUM_PLAT)) {
    return NextResponse.json(
      { error: `Chaque plat doit atteindre au moins ${SEUIL_MINIMUM_PLAT}€ pour être validé.` },
      { status: 400 }
    );
  }

  // --- Règles spécifiques à la livraison ---
  let adresse: string | null = null;
  let zone: string | null = null;

  if (body.canal === "livraison") {
    zone = (body.zone ?? "").trim();
    if (body.lieuId) {
      // Nouveau site : lieu choisi dans la liste, adresse composée côté serveur, créneaux fixes imposés.
      const lieu = trouverLieu(body.lieuId);
      if (!lieu || !lieuOuvert(lieu, dateMayotteIso())) {
        return NextResponse.json({ error: "Lieu de livraison invalide." }, { status: 400 });
      }
      if ((await chargerLieuxDesactives(supabase)).includes(lieu.id)) {
        return NextResponse.json({ error: messageLieuIndisponible(lieu.nom) }, { status: 400 });
      }
      if (lieu.creneaux && !lieu.creneaux.includes(creneauHeure)) {
        return NextResponse.json(
          { error: `Pour ${lieu.nom}, choisis un des créneaux proposés.` },
          { status: 400 }
        );
      }
      const composee = composerAdresseLivraison(lieu, typeof body.precision === "string" ? body.precision.slice(0, 200) : "");
      if (!composee) {
        return NextResponse.json({ error: "Précise l'endroit de livraison (mairie, CCAS, rue…)." }, { status: 400 });
      }
      adresse = composee;
    } else {
      adresse = (body.adresse ?? "").trim();
    }

    if (!adresse) {
      return NextResponse.json({ error: "Adresse de livraison requise." }, { status: 400 });
    }
    if (!parametres.livraison_active || !zone || !communesActives.has(zone)) {
      return NextResponse.json(
        { error: "Livraison indisponible pour le moment. Choisis le retrait sur place ou à emporter." },
        { status: 400 }
      );
    }
  }

  const heureSouhaitee = construireHeureSouhaiteeUtc(creneauHeure, dateCommande);
  if (!heureSouhaitee) {
    return NextResponse.json({ error: "Créneau horaire invalide." }, { status: 400 });
  }

  // --- Tampons fidélité (site public uniquement) ---
  // Le solde affiché au client a pu changer entre-temps (passage en caisse,
  // double onglet) : tout est revérifié ici, jamais de confiance dans le
  // seul état affiché côté client. La sélection FIFO réelle des tampons et
  // leur marquage comme utilisés restent différés au trigger de paiement
  // (cf. migration tampons_fidelite) — ici on ne fait que vérifier qu'assez
  // de tampons sont disponibles et poser l'intention sur la commande.
  let tamponsUtilises = 0;
  let montantFinal = montant;
  const nbTamponsDemandes = typeof body.nbTampons === "number" ? Math.floor(body.nbTampons) : 0;
  if (nbTamponsDemandes > 0) {
    // Plus de jeton SMS (abandonné le 2026-10-05) : la preuve d'identité
    // est le couple téléphone + email saisi dans la carte fidélité, revérifié
    // ici contre la fiche client — jamais de confiance dans le seul état
    // affiché côté client. Le téléphone doit être celui de cette commande
    // (comme avant), l'email peut différer de celui du formulaire de
    // commande (ex: client déjà connu qui a laissé ce champ vide).
    const fideliteTelephone =
      typeof body.fideliteTelephone === "string" ? normaliserTelephone(body.fideliteTelephone) : null;
    const fideliteTelephoneResolu = fideliteTelephone ? await resoudreTelephoneClient(supabase, fideliteTelephone) : null;
    const fideliteEmail = typeof body.fideliteEmail === "string" ? normaliserEmail(body.fideliteEmail) : null;
    // Utiliser des points de fidélité : seulement connecté à « Mon espace 3 Sauces », avec le numéro de CETTE commande (demande du patron, 2026-12-07).
    const connecte = await getClientConnecte();
    if (!connecte || connecte.telephone !== fideliteTelephoneResolu) {
      return NextResponse.json({ error: "Connecte-toi à Mon espace 3 Sauces pour utiliser tes points de fidélité." }, { status: 401 });
    }
    if (!fideliteTelephoneResolu || !fideliteEmail || fideliteTelephoneResolu !== telephone) {
      return NextResponse.json(
        { error: "Revérifie ton solde fidélité pour utiliser tes points de fidélité." },
        { status: 401 }
      );
    }

    const { data: client, error: erreurClient } = await supabase
      .from("clients")
      .select("email, email_confirme_le")
      .eq("telephone", telephone)
      .maybeSingle();
    if (erreurClient) {
      console.error("[/api/commande] échec lecture client fidélité :", erreurClient.message);
      return NextResponse.json({ error: "Erreur serveur, réessaie." }, { status: 500 });
    }
    if (!client?.email || client.email.toLowerCase() !== fideliteEmail) {
      return NextResponse.json(
        { error: "Revérifie ton solde fidélité pour utiliser tes points de fidélité." },
        { status: 401 }
      );
    }
    // Compte non activé : les récompenses restent verrouillées tant que l'email n'est pas confirmé (lien reçu par email).
    if (!client.email_confirme_le) {
      return NextResponse.json(
        { error: "Confirme d'abord ton email (lien reçu par email) pour utiliser tes points de fidélité." },
        { status: 403 }
      );
    }

    const { nombre: tamponsDisponibles } = await compterTamponsDisponibles(supabase, telephone);
    const maxUtilisable = Math.min(tamponsDisponibles, Math.floor(montant / MONTANT_RECOMPENSE));
    if (nbTamponsDemandes > maxUtilisable) {
      return NextResponse.json(
        { error: "Tu n'as pas assez de points de fidélité disponibles pour ce montant." },
        { status: 409 }
      );
    }

    tamponsUtilises = nbTamponsDemandes;
    montantFinal = Math.round((montant - tamponsUtilises * MONTANT_RECOMPENSE) * 100) / 100;
  } else if (
    !offreSpeciale &&
    remiseLancementActive(parametres.remise_lancement_debut, parametres.remise_lancement_fin, dateMayotteIso()) &&
    montant >= SEUIL_REMISE_LANCEMENT
  ) {
    // Opération de lancement (site public uniquement, jamais en caisse) —
    // une seule remise à la fois : la récompense fidélité prime toujours
    // si le client l'utilise sur cette commande (branche ci-dessus).
    montantFinal = Math.round((montant - MONTANT_REMISE_LANCEMENT) * 100) / 100;
  }

  // Offre « boisson 2 L offerte » : calculée une seule fois ici, sur le montant que le client PAIE RÉELLEMENT
  // (après points de fidélité ou remise — demande explicite du patron, 2026-11-20), jamais re-dérivée plus tard (cf. migration
  // palier_groupe) — la boisson offerte s'applique quel que soit le canal,
  // sans aucune limite horaire. Seule la priorité (badge affiché côté UI)
  // reste propre à la livraison. Le nombre de plats utilisé ici est
  // volontairement distinct de `nbPlats` (nb_plats stocké) : voir
  // `compterPlatsPourPalier`.
  const nbPlatsPalier = compterPlatsPourPalier(lignes);
  const palierGroupe = palierGroupeActif(nbPlatsPalier, montantFinal);
  if (palierGroupe === "GROUPE_4" && nombreBoissonsOffertes(nbPlatsPalier, montantFinal) > 0) {
    const nbOffertes = nombreBoissonsOffertes(nbPlatsPalier, montantFinal);
    const saveursBrutes = Array.isArray(body.boissonOfferteSaveurs) ? body.boissonOfferteSaveurs : [];
    const saveursValidees = saveursBrutes.filter(
      (s: unknown): s is string => typeof s === "string" && nomsParfums2lValides.has(s)
    );
    if (saveursValidees.length !== nbOffertes) {
      return NextResponse.json(
        {
          error:
            nbOffertes > 1
              ? `Choisis un parfum pour chacune de tes ${nbOffertes} boissons 2L offertes.`
              : "Choisis un parfum disponible pour ta boisson 2L offerte.",
        },
        { status: 400 }
      );
    }

    const { data: boissonOfferte, error: erreurBoissonOfferte } = await supabase
      .from("produits")
      .select("id, nom")
      .eq("nom", NOM_PRODUIT_BOISSON_OFFERTE)
      .eq("actif", true)
      .maybeSingle();

    if (erreurBoissonOfferte) {
      return NextResponse.json({ error: "Erreur serveur (boisson offerte)." }, { status: 500 });
    }
    if (boissonOfferte) {
      for (const saveur of saveursValidees) {
        lignes.push({
          produitId: boissonOfferte.id,
          nom: `${boissonOfferte.nom} (offerte — commande groupée)`,
          categorie: "boisson",
          quantite: 1,
          prixUnitaire: 0,
          coutMatiereUnitaire: null, // donnée interne, jamais calculée pour une commande publique
          viandes: [],
          saveurs: [saveur],
          canetteIncluse: false,
          platIndex: null,
        });
      }
    }
  }

  // Offre du jour : une canette offerte par tranche de 10 € d'achats sur le montant réellement payé (après points de fidélité / remise), pour les commandes servies le jour de l'offre — site uniquement, cf. offre-canette.ts.
  // Menu étudiant offert ou points de fidélité utilisés : pas de canette offerte (les offres ne se cumulent pas).
  // Dès le 14/12/2026 : un plat/snack/menu avec boisson déjà incluse exclut la canette offerte (règle du patron, offres non cumulables).
  const boissonDejaIncluse = (body.lignes as LigneCommandePubliquePayload[]).some((l) => {
    const p = produitParId.get(l.produitId);
    return !!p && ligneAvecBoissonIncluse({ categorie: p.categorie, canetteIncluse: p.canette_incluse, nom: p.nom }, typeof l.boissonIncluse === "string" ? l.boissonIncluse : null, l.sansBoisson === true);
  });
  // Box offerte : ni avec des points de fidélité utilisés, ni avec une autre offre ; elle remplace la canette offerte.
  const nbBox = offreSpeciale || tamponsUtilises > 0 ? 0 : nombreBoxOffertes(montantFinal, dateCommande);
  const nbCanettesOffertes = offreSpeciale || tamponsUtilises > 0 || nbBox > 0 ? 0 : nombreCanettesOffertes(montantFinal, dateCommande, boissonDejaIncluse);
  if (nbCanettesOffertes > 0) {
    const saveursBrutes = Array.isArray(body.canetteOfferteSaveurs) ? body.canetteOfferteSaveurs : [];
    const saveursValidees = saveursBrutes.filter(
      (s: unknown): s is string => typeof s === "string" && nomsSaveursValides.has(s)
    );
    if (saveursValidees.length !== nbCanettesOffertes) {
      return NextResponse.json(
        {
          error:
            nbCanettesOffertes > 1
              ? `Choisis un parfum pour chacune de tes ${nbCanettesOffertes} canettes offertes.`
              : "Choisis un parfum disponible pour ta canette offerte.",
        },
        { status: 400 }
      );
    }
    const { data: produitsCanette, error: erreurCanette } = await supabase
      .from("produits")
      .select("id, nom")
      .eq("categorie", "boisson")
      .eq("actif", true)
      .gt("nb_saveurs_max", 0)
      .neq("nom", NOM_PRODUIT_BOISSON_OFFERTE)
      .order("prix", { ascending: true })
      .limit(1);
    if (erreurCanette) {
      return NextResponse.json({ error: "Erreur serveur (canette offerte)." }, { status: 500 });
    }
    const canette = produitsCanette?.[0];
    if (canette) {
      for (const saveur of saveursValidees) {
        lignes.push({
          produitId: canette.id,
          nom: `${canette.nom} (offerte — offre du jour)`,
          categorie: "boisson",
          quantite: 1,
          prixUnitaire: 0,
          coutMatiereUnitaire: null,
          viandes: [],
          saveurs: [saveur],
          canetteIncluse: false,
          platIndex: null,
        });
      }
    }
  }

  // Offre du jour : une box OFFERTE (3 ailes grillées + frites + salade + 2 sauces au choix), site uniquement, cf. offre-cadeau.ts.
  if (nbBox > 0) {
    const saucesCadeau = (Array.isArray(body.cadeauSauces) ? body.cadeauSauces : []).filter(
      (s: unknown): s is string => typeof s === "string" && nomsSaucesValides.has(s)
    );
    if (saucesCadeau.length !== NB_SAUCES_CADEAU * nbBox) {
      return NextResponse.json(
        { error: nbBox > 1 ? `Choisis les ${NB_SAUCES_CADEAU} sauces de chacune de tes ${nbBox} box offertes.` : `Choisis les ${NB_SAUCES_CADEAU} sauces de ta box offerte.` },
        { status: 400 }
      );
    }
    const { data: produitsCadeau, error: erreurCadeau } = await supabase
      .from("produits")
      .select("id, nom, categorie")
      .eq("actif", true)
      .or(`nom.ilike.${NOM_AILES_CADEAU}%,nom.eq.${NOM_FRITES_CADEAU},nom.eq.${NOM_SALADE_CADEAU}`);
    const ailes = (produitsCadeau ?? []).find((p) => p.nom.startsWith(NOM_AILES_CADEAU));
    const frites = (produitsCadeau ?? []).find((p) => p.nom === NOM_FRITES_CADEAU);
    const salade = (produitsCadeau ?? []).find((p) => p.nom === NOM_SALADE_CADEAU);
    if (erreurCadeau || !ailes || !frites || !salade) {
      return NextResponse.json({ error: "Erreur serveur (box offerte), réessaie ou préviens-nous." }, { status: 500 });
    }
    for (let i = 0; i < nbBox; i++) {
      lignes.push(
        {
          produitId: ailes.id,
          nom: `BOX OFFERTE — ${ailes.nom}`,
          categorie: ailes.categorie,
          quantite: 1,
          prixUnitaire: 0,
          coutMatiereUnitaire: null,
          viandes: [],
          sauces: saucesCadeau.slice(i * NB_SAUCES_CADEAU, (i + 1) * NB_SAUCES_CADEAU),
          canetteIncluse: false,
          platIndex: null,
        },
        {
          produitId: frites.id,
          nom: `BOX OFFERTE — ${frites.nom}`,
          categorie: frites.categorie,
          quantite: 1,
          prixUnitaire: 0,
          coutMatiereUnitaire: null,
          viandes: [],
          canetteIncluse: false,
          platIndex: null,
        },
        {
          produitId: salade.id,
          nom: `BOX OFFERTE — ${salade.nom}`,
          categorie: salade.categorie,
          quantite: 1,
          prixUnitaire: 0,
          coutMatiereUnitaire: null,
          viandes: [],
          canetteIncluse: false,
          platIndex: null,
        }
      );
    }
  }

  // Minimum de commande pour la livraison : vérifié sur le montant RÉEL à
  // payer (après tampons/remise de lancement), jamais sur le montant brut
  // du panier — sinon un client pourrait utiliser ses tampons pour faire
  // tomber une livraison à 4-5€ réellement encaissés tout en gardant un
  // panier brut au-dessus du seuil (bug réel constaté le 2026-10-21,
  // commande #509 : 14,50€ bruts, 4,50€ nets après 10€ de tampons,
  // livraison acceptée alors que le minimum est 8€).
  const minimumLieu = minimumLivraison(lieuDeLAdresse(adresse), parametres.minimum_commande);
  if (body.canal === "livraison" && montantFinal < minimumLieu) {
    return NextResponse.json(
      {
        error: `Minimum de commande pour la livraison : ${minimumLieu.toFixed(2)} € (après utilisation d'éventuels points de fidélité). Choisis le retrait sur place en dessous de ce montant.`,
      },
      { status: 400 }
    );
  }

  // --- Création du client fidélité (idempotent) ---
  // Même contrainte de timing que côté caisse : le trigger DB
  // `commandes_appliquer_fidelite` crée le client, mais seulement après
  // l'insertion (AFTER INSERT) — trop tard pour la FK `commandes.client_telephone`.
  const { error: erreurUpsertClient } = await supabase
    .from("clients")
    .upsert({ telephone }, { onConflict: "telephone", ignoreDuplicates: true });

  if (erreurUpsertClient) {
    console.error("[/api/commande] échec upsert client :", erreurUpsertClient.message);
    return NextResponse.json({ error: "Erreur serveur, réessaie." }, { status: 500 });
  }
  // Profil déclaré par le client (étudiant, lycéen…) : enregistré sans jamais bloquer la commande.
  await enregistrerProfilClient(supabase, telephone, lireProfilClient(body.profil));

  // Identité (nom/prénom) toujours rafraîchie avec la commande la plus
  // récente — distinct des colonnes fidélité (montant_cumule, tampons...)
  // qui restent exclusivement écrites par le trigger de paiement. L'email
  // n'est inclus que s'il a été resaisi : un champ laissé vide par un
  // client déjà connu ne doit jamais effacer l'email déjà enregistré.
  await supabase.from("clients").update({ nom, prenom }).eq("telephone", telephone);
  // Email : posé seulement si la fiche n'en a aucun ET que ce numéro n'a jamais commandé avant (jamais d'écrasement, et
  // jamais de rattachement sur le compte d'un client existant sans preuve). Plus confirmé d'office (demande du patron, 2026-12-07) :
  // rien ne prouve que l'e-mail est celui du client ; il le confirme en cliquant sur le lien de l'e-mail de confirmation de commande.
  if (email) {
    const { count: commandesAvant } = await supabase
      .from("commandes")
      .select("id", { count: "exact", head: true })
      .eq("client_telephone", telephone);
    if ((commandesAvant ?? 0) === 0) {
      await poserEmailNonConfirme(supabase, telephone, email);
    }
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
      return NextResponse.json(
        { error: "Un plat du jour de ta commande n'est plus disponible en quantité suffisante — vérifie ton panier." },
        { status: 400 }
      );
    }
  }

  // Points doublés (clients actifs, jours d'opération) : jamais bloquant.
  const suiviOffres = suiviOffresCommande(lignes, dateCommande);
  const pointsDoubles = offreSpeciale || nbBox > 0 || nbCanettesOffertes > 0 ? false : await pointsDoublesApplicables(supabase, telephone, dateCommande);
  const { data: commande, error: erreurCommande } = await supabase
    .from("commandes")
    .insert({
      canal: body.canal,
      contenu: lignes,
      ...(pointsDoubles ? { points_doubles: true } : {}),
      // Suivi des offres (mesure de leur effet) : disponibles, déclenchées, canettes offertes.
      offres_disponibles: suiviOffres.disponibles,
      offres_appliquees: suiviOffres.appliquees,
      nb_canettes_offertes: suiviOffres.nbCanettesOffertes,
      // Offre spéciale : cette commande ne rapporte aucun point de fidélité (cf. migration 20261126090000).
      ...(offreSpeciale || nbBox > 0 ? { sans_points: true } : {}),
      // Canette offerte : 20 € payés = 1 point de fidélité (la moitié du montant compte, cf. migration 20261127110000).
      ...(nbCanettesOffertes > 0 && nbMenusOfferts === 0 ? { taux_points: TAUX_POINTS_AVEC_CANETTE } : {}),
      montant: montantFinal,
      // "non_paye" à l'insertion dans tous les cas (espèces/CB payés en
      // personne plus tard, ou Stripe confirmé par le webhook) — le trigger
      // de fidélité ne se déclenche qu'au passage à "paye".
      paiement_statut: "non_paye",
      mode_paiement: body.modePaiement,
      client_telephone: telephone,
      nom_livraison: `${prenom} ${nom}`,
      prenom,
      adresse_livraison: adresse,
      zone_livraison: zone,
      heure_souhaitee: heureSouhaitee.toISOString(),
      consentement_cgv_le: new Date().toISOString(),
      nb_plats: nbPlats,
      palier_groupe: palierGroupe,
      tampons_utilises: tamponsUtilises,
      // Sur place / à emporter : seul le bon de cuisine s'imprime à la commande ; le ticket client sort à la remise,
      // une fois le vrai mode de paiement enregistré. Livraison : ticket client avec QR du livreur dès le départ.
      imprimer_ticket_client: body.canal === "livraison",
    })
    .select("id, numero")
    .single();

  if (erreurCommande || !commande) {
    console.error("[/api/commande] échec insertion commande :", erreurCommande?.message);
    return NextResponse.json({ error: "Erreur serveur, réessaie." }, { status: 500 });
  }

  // Origine de la commande (lien ?src= d'une campagne) : enregistrée à part, après coup, pour qu'un souci sur cette
  // colonne (ex: migration pas encore passée) ne fasse jamais échouer une commande.
  const sourceCampagne = normaliserSourceCampagne(body.sourceCampagne);
  if (sourceCampagne) {
    const { error: erreurSource } = await supabase.from("commandes").update({ source_campagne: sourceCampagne }).eq("id", commande.id);
    if (erreurSource) console.error("[/api/commande] source de campagne non enregistrée :", erreurSource.message);
  }

  // Parrainage : si le client est arrivé par le lien d'un ami (et que son numéro n'a jamais commandé), la commande est rattachée à son
  // parrain. Jamais bloquant (migration pas encore passée, code inconnu…) : la commande passe toujours.
  const codeParrain = normaliserCodeParrainage(body.codeParrain);
  if (codeParrain) {
    try {
      await enregistrerParrainage(supabase, { code: codeParrain, filleulTelephone: telephone, commandeId: commande.id });
    } catch (e) {
      console.error("[/api/commande] parrainage non enregistré :", e);
    }
  }

  // Verrouille les tampons demandés au profit de CETTE commande, pour
  // qu'ils ne puissent plus être proposés à une autre pendant que celle-ci
  // attend son paiement (cf. migration 20261021090000, commande #509,
  // 2026-10-21). Échec improbable (course entre deux commandes du même
  // client au même instant) : on annule tout plutôt que de laisser une
  // commande avec moins de tampons que ce qui a été affiché au client.
  if (tamponsUtilises > 0) {
    const { data: nbReserves, error: erreurReservation } = await supabase.rpc("reserver_tampons_fidelite", {
      p_telephone: telephone,
      p_nombre: tamponsUtilises,
      p_commande_id: commande.id,
    });
    if (erreurReservation || nbReserves !== tamponsUtilises) {
      console.error(
        "[/api/commande] échec réservation tampons, annulation de la commande :",
        erreurReservation?.message ?? `réservés: ${nbReserves}/${tamponsUtilises}`
      );
      await supabase.from("commandes").delete().eq("id", commande.id);
      if (stockAVerifier.size > 0) {
        await supabase.rpc("incrementer_stocks_produits", {
          items: [...stockAVerifier.entries()].map(([produitId, quantite]) => ({ produitId, quantite })),
        });
      }
      return NextResponse.json(
        { error: "Tes points de fidélité viennent d'être utilisés ailleurs — recharge la page et réessaie." },
        { status: 409 }
      );
    }
  }

  // QR de suivi livreur (Module 2, flash départ cuisine / flash arrivée
  // client — cf. supabase/migrations/20260830100600_livraisons.sql) : posé
  // ici pour que le ticket imprimé côté caisse ait un vrai QR, jamais un
  // jeton décoratif sans lendemain. Un échec ici ne doit jamais faire
  // échouer une commande déjà enregistrée — même philosophie que
  // l'impression, qui ne bloque jamais non plus.
  let qrCode: string | null = null;
  if (body.canal === "livraison") {
    const { data: livraison, error: erreurLivraison } = await supabase
      .from("livraisons")
      .insert({ commande_id: commande.id, heure_souhaitee: heureSouhaitee.toISOString() })
      .select("qr_code")
      .single();

    if (erreurLivraison) {
      console.error("[/api/commande] échec insertion livraison :", erreurLivraison.message);
    } else {
      qrCode = livraison.qr_code;
    }
  }

  // Confirmation immédiate par email — jamais pour Stripe, où le paiement
  // n'est pas encore acquis à ce stade (webhook séparé une fois payé).
  // Best effort, ne doit jamais faire échouer une commande déjà enregistrée
  // — mais on l'attend (plutôt qu'un fire-and-forget) car une fonction
  // serverless peut être arrêtée dès la réponse envoyée, avant qu'une
  // promesse encore en vol n'ait eu le temps de s'exécuter.
  if (body.modePaiement !== "stripe") {
    await notifierCommandeRecue(commande.id).catch((e) =>
      console.error("[/api/commande] échec notification réception :", e)
    );
  }

  return NextResponse.json({
    ok: true,
    commandeId: commande.id,
    numero: commande.numero,
    montantBrut: montant,
    remise: Math.round((montant - montantFinal) * 100) / 100,
    montant: montantFinal,
    creneauHeure,
    date: dateCommande,
    qrCode,
  });
}
