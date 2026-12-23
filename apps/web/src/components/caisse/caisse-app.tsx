"use client";

import { sansCreneauxFermes } from "@/lib/commande-publique/creneaux-fermes";
import { MessageErreur } from "@/components/message-erreur";
import { ProfilClientChoix } from "@/components/profil-client-choix";
import { PROFILS_CLIENT, type ProfilClient } from "@/lib/profil-client";
import { FAMILLES_BOISSON } from "@/lib/boissons";
import { suspendreVerrou } from "@/lib/verrou-appareil";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Canal, ModePaiement, ModePaiementCommande } from "@3sauces/supabase";
import type { ProduitCaisse, ViandeCaisse, SauceCaisse, SaveurCaisse, LigneCommande } from "@/lib/caisse/types";
import type { CommandeAModifier } from "@/lib/caisse/modification";
import type { ParametresLivraisonPublic } from "@/lib/commande-publique/types";
import {
  NOM_PRODUIT_VIANDE_SUPPLEMENTAIRE,
  NOM_PRODUIT_SAUCE_SUPPLEMENTAIRE,
  MONTANT_REDUCTION_SANS_BOISSON,
  saveursFormule,
  ajustementBoissonFormule, ligneAvecBoissonIncluse,
  boissonObligatoire,
  MONTANT_SUPPLEMENT_SALADE_ET_BOISSON,
  MONTANT_OIGNONS_FRITS,
} from "@/lib/commande-publique/types";
import {
  prochainCreneauValide,
  creneauxPourDate,
  prochainesDatesOuvertes,
  jourSemaineIso,
  genererCreneaux,
  dateMayotteIso,
} from "@/lib/commande-publique/creneau";
import { ConfigurateurNouveau } from "@/components/commande-publique/configurateur-nouveau";
import { SaveurModalPublique } from "@/components/commande-publique/saveur-modal-publique";
import { QuantiteModalPublique } from "@/components/commande-publique/quantite-modal-publique";
import { CreneauPicker } from "@/components/commande-publique/creneau-picker";
import { LIEUX_PRINCIPAUX, PLAGES, TOUS_LES_LIEUX, VILLAGES, lieuOuvert, minimumLivraison, libelleCreneauLieu, nomsLieux, trouverLieu } from "@/lib/commande-publique/lieux-livraison";
import { DatePicker } from "@/components/commande-publique/date-picker";
import type { CommandePourImpression } from "@/lib/impression/types";
import { jouerAlerteSonore } from "@/lib/impression/alerte-sonore";
import { SEUIL_MINIMUM_GROUPE, SEUIL_MINIMUM_PLAT } from "@/lib/plats";
import {
  MONTANT_RECOMPENSE,
  MESSAGE_GENERIQUE_FIDELITE,
  messageSoldeFidelite,
  calculerProgressionCommande,
  texteProgressionCommande,
} from "@/lib/fidelite/regles";
import { MONTANT_REMISE_LANCEMENT, SEUIL_REMISE_LANCEMENT } from "@/lib/commande-publique/remise-lancement";
import { piecesParPaquet, nomSansMultiplicateur, nomPluriel } from "@/lib/pieces-produit";
import { normaliserTelephone } from "@/lib/telephone";
import { normaliserEmail } from "@/lib/email";
import {
  SEUIL_GROUPE_4_MONTANT,
  NOM_PRODUIT_BOISSON_OFFERTE,
  palierGroupeActif,
  nombreBoissonsOffertes,
} from "@/lib/commande-publique/groupe-priorite";
import { LIBELLE_FIN_OFFRE_CANETTE, montantParCanette, nombreCanettesOffertes, nombreCanettesOffertesComptoir } from "@/lib/commande-publique/offre-canette";

interface LignePanier {
  id: string;
  produit: ProduitCaisse;
  quantite: number;
  viandes: string[];
  sauces: string[];
  saveurs: string[];
  boissonIncluse: string | null;
  sansBoisson: boolean;
  sansSauce: boolean;
  saladeOption: boolean;
  prixSaisi?: number;
  saladeIncluse: boolean | null;
  accompagnementsInclus: string[];
  /** Unités ajoutées depuis « Et avec ça ? » (suivi des ventes complémentaires). */
  quantiteSuggeree?: number;
  /** Viandes / sauces en plus et oignons frits, rattachés à la ligne (comme sur le site). */
  viandesSupp?: string[];
  saucesSupp?: string[];
  oignonsFrits?: boolean;
}

/** Un "plat" en mode Commande groupée : conteneur explicite dans lequel l'employé range tout ce que le client décrit pour une personne — jamais déduit automatiquement du contenu. */
interface PlatGroupeCaisse {
  id: string;
  pourQui: string;
  lignes: LignePanier[];
}

type ModeCommande = "simple" | "groupee" | null;

interface CaisseAppProps {
  produits: ProduitCaisse[];
  viandes: ViandeCaisse[];
  sauces: SauceCaisse[];
  saveurs: SaveurCaisse[];
  /** Parfums de la Boisson 2L — référentiel indépendant de `saveurs` (canettes), cf. lib/patron/options.ts. */
  parfums2l: SaveurCaisse[];
  parametres: ParametresLivraisonPublic;
  nomEmploye: string;
  /** Présent uniquement quand /caisse est ouvert via `?modifier=<id>` — bascule tout l'écran en mode édition d'une commande déjà "en_attente" plutôt qu'en prise de commande. */
  commandeExistante?: CommandeAModifier | null;
  /** Où aller une fois la modification annulée/terminée — par défaut `/commandes` (usage historique `/caisse`) ; `/equipe` passe un retour à sa propre liste plutôt que de naviguer hors de l'appli unifiée. */
  onTerminerModification?: () => void;
}

// Clés localStorage du polling des commandes en ligne : persistées pour que
// le fil ne se coupe pas à chaque rechargement/veille de l'iPad (sinon soit
// on republierait tout l'historique du matin, soit on raterait les
// commandes arrivées pendant la coupure).
const CLE_CURSEUR = "caisse_impression_depuis";
const CLE_IMPRIMES = "caisse_impression_imprimes";
const MAX_IDS_MEMORISES = 200;
const INTERVALLE_POLLING_MS = 7000;

interface Section {
  key: string;
  titre: string;
  couleur: "rouge" | "vert";
  /** Courte légende sous le bandeau : ce que le client reçoit dans l'assiette. */
  sousTitre?: string;
  produits: ProduitCaisse[];
}

const ROUGE = "#8B2020";
const VERT = "#2D5A27";

/**
 * Ces trois sections n'ont jamais rien à configurer (pas de viande, pas de
 * sauce, au plus une saveur) — +/- directement sur la page, ajout immédiat
 * au panier à chaque clic, jamais de fenêtre à ouvrir. Tacos/Barquettes/
 * Bowls gardent leur configurateur dédié (viande, sauces, canette).
 */
const SECTIONS_AJOUT_DIRECT = new Set(["grillade", "accompagnement", "boisson"]);

/**
 * sessionStorage (pas localStorage) : le panier en cours doit survivre à un
 * rechargement accidentel de l'iPad, mais jamais réapparaître le lendemain
 * ou dans un autre onglet.
 */
const CLE_PANIER_CAISSE = "3sauces_caisse_panier";

/**
 * Instantané complet d'une commande "mise en attente" — demande explicite
 * du patron, 2026-10-25 : pouvoir servir un autre client sans perdre ce
 * qui a déjà été saisi. Capture tous les champs du formulaire (jamais les
 * états purement transitoires comme `envoiEnCours`/`erreur`), enregistré en
 * base et partagé entre tous les appareils de la caisse. Illimité, pas de
 * plafond.
 */
interface CommandeEnAttente {
  id: string;
  libelle: string;
  creeLe: string;
  modeCommande: ModeCommande;
  panierSimple: LignePanier[];
  plats: PlatGroupeCaisse[];
  platDeplie: string | null;
  platActifId: string;
  canal: Canal | null;
  boissonOfferteSaveurs: string[];
  modePaiement: ModePaiementCommande;
  montantEspecesMixte: string;
  telephone: string;
  clientInfo: ClientInfo | null;
  nbTamponsAUtiliser: number;
  dateCommande: string;
  creneauHeure: string;
  encaisserMaintenant: boolean;
  choixImpressionTicket: boolean | null;
  nom: string;
  prenom: string;
  email: string;
  adresse: string;
  zone: string;
  montantRecuEspeces: string;
}

interface ClientInfo {
  existe: boolean;
  telephone: string;
  nom?: string | null;
  prenom?: string | null;
  email?: string | null;
  tamponsDisponibles?: number;
  /** Points de fidélité du client verrouillés car son email n'est pas confirmé (compte non activé). */
  tamponsBloques?: number;
  emailConfirme?: boolean;
  prochaineExpiration?: string | null;
  montantCumule?: number;
  profil?: string | null;
}

function platVide(numero: number): PlatGroupeCaisse {
  return { id: `plat-${numero}-${Date.now()}-${Math.random()}`, pourQui: "", lignes: [] };
}

/**
 * Prise de commande caisse (Module 1) : mêmes règles, mêmes fenêtres de
 * configuration et même thème visuel clair que le site public (/commander)
 * — viandes/sauces à choix multiples, extras illimités, choix de saveur de
 * boisson, canette incluse, créneau souhaité et flux de livraison complet —
 * réutilisés tels quels (ViandeModalPublique/SaveurModalPublique/
 * QuantiteModalPublique/CreneauPicker) pour garantir un comportement
 * identique, jamais une copie parallèle qui pourrait diverger. Seule
 * différence caisse : un produit à prix libre (`prix === null`, ex: "Plat du
 * jour") demande un prix du jour dans QuantiteModalPublique, cas qui
 * n'existe jamais côté public.
 *
 * Le téléphone est seul obligatoire pour encaisser sur place/à emporter
 * (le nom l'est toujours sur le site public, mais pas ici : la file au
 * comptoir ne doit jamais attendre sur un champ superflu, demande
 * explicite du patron, 2026-10-22). En livraison, le prénom redevient
 * obligatoire (le livreur a besoin d'un nom à annoncer), tout comme
 * l'adresse — le nom de famille, lui, reste facultatif partout.
 *
 * Même écran de choix "Commande simple / Commande groupée" qu'au site
 * public, systématique : un client au comptoir peut tout aussi bien
 * commander pour un groupe et se faire livrer — ce n'est jamais une
 * question de canal de prise de commande, seulement du nombre de plats.
 */
export function CaisseApp({
  produits,
  viandes,
  sauces,
  saveurs,
  parfums2l,
  parametres,
  nomEmploye,
  commandeExistante,
  onTerminerModification,
}: CaisseAppProps) {
  const router = useRouter();
  const enModeEdition = commandeExistante != null;
  const terminerModification = onTerminerModification ?? (() => router.push("/commandes"));

  /**
   * Convertit une ligne persistée (`commandes.contenu`) en ligne de panier en
   * retrouvant le produit courant du catalogue. La ligne "Boisson 2L
   * (offerte)" est exclue : elle est régénérée automatiquement côté serveur
   * selon le palier groupée recalculé, jamais éditée à la main.
   */
  function ligneDepuisCommande(l: LigneCommande): LignePanier | null {
    if (l.nom === NOM_PRODUIT_BOISSON_OFFERTE) return null;
    // Canette offerte de l'offre en cours : régénérée par le serveur (saveur choisie dans le bloc dédié), jamais reprise comme ligne payante.
    if (l.nom.includes("(offerte — offre du jour)")) return null;
    const produit = produits.find((p) => p.id === l.produitId);
    if (!produit) return null;
    return {
      id: `${l.produitId}-${Date.now()}-${Math.random()}`,
      produit,
      quantite: l.quantite,
      viandes: l.viandes,
      sauces: l.sauces ?? [],
      saveurs: l.saveurs ?? [],
      boissonIncluse: l.boissonIncluse ?? null,
      sansBoisson: l.sansBoisson ?? false,
      sansSauce: l.sansSauce ?? false,
      saladeOption: l.saladeOption ?? false,
      prixSaisi: produit.prix === null ? l.prixUnitaire : undefined,
      saladeIncluse: l.saladeIncluse ?? null,
      accompagnementsInclus: l.accompagnementsInclus ?? [],
      quantiteSuggeree: l.quantiteSuggeree,
      viandesSupp: l.viandesSupplementaires ?? [],
      saucesSupp: l.saucesSupplementaires ?? [],
      oignonsFrits: l.oignonsFrits === true,
    };
  }

  const [modeCommande, setModeCommande] = useState<ModeCommande>(() => {
    if (!enModeEdition) return null;
    return commandeExistante.lignes.some((l) => l.platIndex !== null) ? "groupee" : "simple";
  });
  const [panierSimple, setPanierSimple] = useState<LignePanier[]>(() => {
    if (!enModeEdition) return [];
    return commandeExistante.lignes
      .filter((l) => l.platIndex === null)
      .map(ligneDepuisCommande)
      .filter((l): l is LignePanier => l !== null);
  });
  const [plats, setPlats] = useState<PlatGroupeCaisse[]>(() => {
    if (enModeEdition) {
      const parIndex = new Map<number, LigneCommande[]>();
      for (const l of commandeExistante.lignes) {
        if (l.platIndex === null) continue;
        const liste = parIndex.get(l.platIndex) ?? [];
        liste.push(l);
        parIndex.set(l.platIndex, liste);
      }
      if (parIndex.size > 0) {
        return [...parIndex.entries()]
          .sort(([a], [b]) => a - b)
          .map(([index, lignesBrutes]) => ({
            id: `plat-${index}-${Date.now()}-${Math.random()}`,
            pourQui: lignesBrutes[0]?.pourQui ?? "",
            lignes: lignesBrutes.map(ligneDepuisCommande).filter((l): l is LignePanier => l !== null),
          }));
      }
    }
    return [platVide(1)];
  });
  const [platDeplie, setPlatDeplie] = useState<string | null>(plats[0]?.id ?? null);
  const [platActifId, setPlatActifId] = useState<string>(plats[0].id);

  // Articles d'une commande en cours de modification dont le produit a
  // depuis été désactivé/supprimé du catalogue : `ligneDepuisCommande` les
  // exclut silencieusement du panier rechargé (rien à éditer dessus, le
  // produit n'existe plus) — sans cet avertissement explicite, l'employé ne
  // se rend compte de rien et peut valider une commande qui a perdu des
  // articles par rapport à ce que le client avait commandé.
  const articlesDisparus = useMemo(() => {
    if (!enModeEdition) return [];
    return commandeExistante.lignes
      .filter((l) => l.nom !== NOM_PRODUIT_BOISSON_OFFERTE && !produits.some((p) => p.id === l.produitId))
      .map((l) => l.nom);
  }, [enModeEdition, commandeExistante, produits]);

  const [produitEnSelection, setProduitEnSelection] = useState<ProduitCaisse | null>(null);
  // Ligne du panier en cours de modification (rouvre le même écran de choix, déjà rempli).
  const [ligneEnEdition, setLigneEnEdition] = useState<{ ligne: LignePanier; platId: string | null } | null>(null);
  const [produitEnQuantite, setProduitEnQuantite] = useState<ProduitCaisse | null>(null);
  // Ligne du panier pour laquelle le client vient de changer d'avis sur une
  // formule passée en "Sans boisson" : ouvre un choix de saveur si plusieurs
  // sont possibles, sinon appliqué directement.
  const [ligneCorrectionBoisson, setLigneCorrectionBoisson] = useState<LignePanier | null>(null);
  // Pas de canal présélectionné pour une nouvelle commande, même raison que
  // /commander : la caissière doit cliquer explicitement un choix plutôt
  // que de laisser "Sur place" coché sans le remarquer (2026-10-07). En
  // modification, on garde le canal déjà enregistré.
  const [canal, setCanal] = useState<Canal | null>(() => commandeExistante?.canal ?? null);
  // Canal au chargement de la modification — jamais réassigné ensuite, sert
  // uniquement à savoir d'où on part pour décider ce qui reste interdit
  // (passer à "livraison" une commande qui était sur place/à emporter,
  // donc déjà payée : il faudrait "dépayer" et reverser la fidélité déjà
  // créditée, trop risqué depuis cet écran — annule et recrée dans ce
  // seul cas). L'autre sens (livraison non payée -> sur place/à emporter,
  // paiement collecté maintenant) est sans risque et donc autorisé.
  const [canalOriginalEdition] = useState<Canal | null>(() => commandeExistante?.canal ?? null);
  // Vrai blocage : seulement si la commande est RÉELLEMENT déjà payée,
  // jamais déduit du seul canal (cf. `CommandeAModifier.dejaPayee`) — bug
  // réel constaté le 2026-10-23, commande #570, bloquée à tort alors
  // qu'elle n'avait jamais été payée.
  const livraisonBloqueeParPaiement =
    enModeEdition && canalOriginalEdition !== "livraison" && (commandeExistante?.dejaPayee ?? false);
  const [boissonOfferteSaveurs, setBoissonOfferteSaveurs] = useState<string[]>([]);
  /** Saveurs des canettes offertes de l'offre en cours (une par tranche de 10 € payés). */
  const [canetteOfferteSaveurs, setCanetteOfferteSaveurs] = useState<string[]>(() =>
    commandeExistante ? commandeExistante.lignes.filter((l) => l.nom.includes("(offerte — offre du jour)")).flatMap((l) => l.saveurs ?? []) : []
  );

  // Restauration du panier après un rechargement accidentel de l'iPad : on
  // ne persiste qu'après cette première lecture (`pretPourPersistance`),
  // sinon le tout premier effet d'écriture, qui s'exécute avant que les
  // `setState` de restauration ci-dessous n'aient été pris en compte,
  // écraserait le panier sauvegardé avec un panier vide. En mode édition, on
  // ignore entièrement ce mécanisme : ni lecture (le panier vient de la
  // commande à modifier, jamais d'un panier comptoir resté en session), ni
  // écriture (on ne veut pas polluer le panier comptoir normal avec le
  // contenu en cours d'édition).
  const [pretPourPersistance, setPretPourPersistance] = useState(false);
  useEffect(() => {
    if (enModeEdition) return;
    // Différé en microtâche : lire sessionStorage et restaurer l'état sont
    // deux opérations distinctes, jamais un simple calcul synchrone de
    // rendu — le report en microtâche évite les rendus en cascade au
    // montage tout en gardant la restauration quasi instantanée.
    queueMicrotask(() => {
      try {
        const brut = sessionStorage.getItem(CLE_PANIER_CAISSE);
        if (brut) {
          const etat = JSON.parse(brut);
          if (etat.modeCommande !== undefined) setModeCommande(etat.modeCommande);
          if (Array.isArray(etat.panierSimple)) setPanierSimple(etat.panierSimple);
          if (Array.isArray(etat.plats) && etat.plats.length > 0) setPlats(etat.plats);
          if (etat.platDeplie !== undefined) setPlatDeplie(etat.platDeplie);
          if (etat.platActifId) setPlatActifId(etat.platActifId);
          // `canal` n'est jamais restauré, volontairement — même raison que
          // /commander : la caissière doit recliquer à chaque nouvelle
          // commande, jamais un choix resté "collé" en session.
          if (Array.isArray(etat.boissonOfferteSaveurs)) setBoissonOfferteSaveurs(etat.boissonOfferteSaveurs);
        }
      } catch {
        // sessionStorage indisponible ou contenu corrompu : on repart d'un panier vide, jamais bloquant.
      }
      setPretPourPersistance(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (enModeEdition || !pretPourPersistance) return;
    try {
      sessionStorage.setItem(
        CLE_PANIER_CAISSE,
        JSON.stringify({ modeCommande, panierSimple, plats, platDeplie, platActifId, boissonOfferteSaveurs })
      );
    } catch {
      // Stockage plein ou indisponible : la session continue simplement sans persistance.
    }
  }, [
    enModeEdition,
    pretPourPersistance,
    modeCommande,
    panierSimple,
    plats,
    platDeplie,
    platActifId,
    boissonOfferteSaveurs,
  ]);

  // Commandes mises de côté pendant la saisie (demande explicite du
  // patron, 2026-10-25) : jamais en mode édition (modifier une commande
  // déjà soumise est un flux à part). Depuis le 2026-10-26 la liste vit en
  // base et se synchronise toutes les 4 s : une commande mise en attente
  // sur un appareil apparaît sur tous les autres.
  const [commandesEnAttente, setCommandesEnAttente] = useState<CommandeEnAttente[]>([]);
  // Incrémenté à chaque action locale terminée : une réponse de synchro
  // partie avant elle est périmée et ignorée (sinon une commande qu'on
  // vient d'ajouter pourrait disparaître une seconde).
  const versionEnAttente = useRef(0);
  useEffect(() => {
    if (enModeEdition) return;
    let annule = false;
    const synchroniser = () => {
      const version = versionEnAttente.current;
      fetch("/api/caisse/en-attente")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (annule || !d?.commandes || version !== versionEnAttente.current) return;
          setCommandesEnAttente(d.commandes as CommandeEnAttente[]);
        })
        .catch(() => {});
    };
    synchroniser();
    const intervalle = setInterval(synchroniser, 4000);
    return () => {
      annule = true;
      clearInterval(intervalle);
    };
  }, [enModeEdition]);

  const [modePaiement, setModePaiement] = useState<ModePaiementCommande>(() => commandeExistante?.modePaiement ?? "especes");
  // Le mode de paiement n'est JAMAIS présélectionné : la caissière doit choisir (espèces / carte / mixte), sinon on ne sait pas comment le client a payé.
  const [modePaiementChoisi, setModePaiementChoisi] = useState(() => commandeExistante != null);
  const [montantEspecesMixte, setMontantEspecesMixte] = useState("");
  // Pur calcul d'appoint à l'écran, jamais envoyé au serveur ni enregistré —
  // seul le montant réellement dû (totalApresRemises / part espèces du
  // mixte) compte pour l'encaissement, ce champ n'existe que pour éviter le
  // calcul mental de la monnaie à rendre.
  const [montantRecuEspeces, setMontantRecuEspeces] = useState("");
  const [telephone, setTelephone] = useState(() => commandeExistante?.telephone ?? "");
  const [clientInfo, setClientInfo] = useState<ClientInfo | null>(null);
  // Profil du client (étudiant, lycéen…) : obligatoire pour un nouveau client, jamais redemandé ensuite.
  const [profilCaisse, setProfilCaisse] = useState<ProfilClient | null>(null);
  // Comment la commande est arrivée : au comptoir (client présent) ou par téléphone — à choisir à chaque commande.
  const [modePrise, setModePrise] = useState<"comptoir" | "telephone" | null>(null);
  const [rechercheEnCours, setRechercheEnCours] = useState(false);
  // Dernier numéro (normalisé) déjà recherché automatiquement — évite de
  // relancer la recherche à chaque frappe une fois le client trouvé.
  const dernierTelephoneAutoRecherche = useRef<string | null>(null);
  const [nbTamponsAUtiliser, setNbTamponsAUtiliser] = useState(0);
  const [envoiEnCours, setEnvoiEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  // Erreur spécifique à la navigation entre plats (seuil de 5€ non atteint) —
  // séparée de `erreur` (formulaire, tout en bas) pour s'afficher juste
  // au-dessus du bouton "Plat suivant".
  const [erreurPlat, setErreurPlat] = useState<string | null>(null);
  // Commande groupée : plat choisi pour les ajouts du bloc « Et avec ça ? » (jamais déduit).
  const [platEtAvecCaId, setPlatEtAvecCaId] = useState<string | null>(null);
  // Onglets de produits (même organisation que le site /commander).
  const [ongletCaisse, setOngletCaisse] = useState<string | null>(null);
  // Blocs repliés par défaut pour garder l'écran court : « Et avec ça ? » et le profil du client.
  const [etAvecCaOuvert, setEtAvecCaOuvert] = useState(false);
  const [profilOuvert, setProfilOuvert] = useState(false);
  const [confirmation, setConfirmation] = useState<{ commandeId: string; montant: number; canal: Canal; encaisse: boolean } | null>(
    null
  );

  // Date de retrait/livraison : aujourd'hui par défaut, mais modifiable —
  // une commande prise par téléphone pour un autre jour (ex: un groupe qui
  // réserve pour vendredi) doit pouvoir être saisie à l'avance, sans jamais
  // exiger de prépaiement en ligne contrairement au site public : c'est
  // l'équipe elle-même qui encaisse, en personne ou plus tard (2026-10-07).
  const aujourdHui = useMemo(() => dateMayotteIso(), []);
  // Aujourd'hui reste toujours proposé (sauf jour de fermeture), même passée l'heure de fermeture : un client qui appelle à 14h55 doit pouvoir être saisi à 15h01.
  const datesOuvertes = useMemo(() => {
    const dates = prochainesDatesOuvertes(parametres.joursFermeture, parametres.heureDebut, parametres.heureFin);
    const ouvertAujourdhui = !parametres.joursFermeture.includes(jourSemaineIso(aujourdHui));
    return ouvertAujourdhui && !dates.includes(aujourdHui) ? [aujourdHui, ...dates] : dates;
  }, [parametres.joursFermeture, parametres.heureDebut, parametres.heureFin, aujourdHui]);
  // En modification, on garde la date ET l'heure déjà enregistrées, même
  // si elles sont dépassées (retour du patron, 2026-10-28 : modifier une
  // commande dont le créneau est passé était refusé).
  const [dateCommande, setDateCommande] = useState(() => commandeExistante?.date || (datesOuvertes[0] ?? aujourdHui));
  const dateOrigine = commandeExistante?.date ?? "";
  const creneauOrigine = commandeExistante?.creneauHeure ?? "";
  const datesAffichees = useMemo(
    () => (dateOrigine && !datesOuvertes.includes(dateOrigine) ? [dateOrigine, ...datesOuvertes] : datesOuvertes),
    [dateOrigine, datesOuvertes]
  );

  // Créneau souhaité pour tous les canaux (comme le site public : "Heure de
  // passage souhaitée" pour sur place/à emporter, "Créneau de livraison
  // souhaité" pour la livraison) ; adresse/zone restent propres à la
  // livraison. Voir `infosClientIncompletes` plus bas pour les champs
  // réellement obligatoires (moins stricts qu'au site public).
  const [adresse, setAdresse] = useState(() => commandeExistante?.adresse ?? "");
  /** En livraison, retire les heures des créneaux fermés (partout, ou pour le lieu écrit dans l'adresse). */
  const ouvertes = (heures: string[]) =>
    canal === "livraison"
      ? sansCreneauxFermes(heures, parametres.creneauxFermes, TOUS_LES_LIEUX.find((l) => adresse.trim().startsWith(l.nom))?.id ?? null, parametres.heureFin)
      : heures;
  const creneauxProposes = useMemo(() => {
    const toutes = creneauxPourDate(dateCommande, parametres.heureDebut, parametres.heureFin);
    // Après la fermeture, il ne reste aucun créneau à venir : on garde le dernier créneau de la journée.
    const dernier = genererCreneaux(parametres.heureDebut, parametres.heureFin).at(-1);
    const base = toutes.length === 0 && dernier ? [dernier] : toutes;
    // Le créneau d'origine reste toujours proposé (jamais de "créneau passé" imposé en modification).
    return creneauOrigine && dateCommande === dateOrigine && !base.includes(creneauOrigine)
      ? [creneauOrigine, ...base]
      : base;
  }, [dateCommande, parametres.heureDebut, parametres.heureFin, creneauOrigine, dateOrigine]);
  // Le créneau d'origine d'une commande modifiée reste proposé même s'il a été fermé depuis.
  const creneauxValides = creneauxProposes.filter((c) => (c === creneauOrigine && dateCommande === dateOrigine) || ouvertes([c]).length > 0);
  const [creneauHeure, setCreneauHeure] = useState(
    () => commandeExistante?.creneauHeure || prochainCreneauValide(creneauxValides)
  );
  const commandeAvance = dateCommande !== aujourdHui;

  // Un client présent au comptoir, pour aujourd'hui, peut payer tout de
  // suite ("Encaisser") — mais une commande prise par téléphone ou
  // réservée pour un autre jour doit rester non payée jusqu'à
  // l'encaissement réel, personne ne pouvant remettre des espèces à
  // distance ou pour plus tard (repéré le 2026-10-07 : jusqu'ici TOUT
  // sur place/à emporter était marqué payé dès la création, y compris une
  // simple réservation téléphonique). Jamais pour une livraison, qui
  // reste toujours payée à la remise, pas à la prise de commande.
  const [encaisserMaintenant, setEncaisserMaintenant] = useState(true);
  const paiementImmediatPossible = canal !== null && canal !== "livraison" && !commandeAvance;
  const encaisserEffectif = paiementImmediatPossible && encaisserMaintenant;

  // Choix du client au comptoir : certains ne veulent pas de papier. Le
  // bon de cuisine, lui, n'est jamais concerné par ce choix. `null` tant
  // que la caissière n'a pas explicitement tranché (Oui/Non) — jamais de
  // case précochée, pour forcer un choix actif à chaque commande (demande
  // explicite du patron, 2026-10-25). Obligatoire (toujours imprimé, choix
  // jamais proposé) pour une livraison ou une commande encaissée plus
  // tard (réservation téléphonique) : personne n'est en face pour décider,
  // et le ticket sert alors de preuve/suivi. `!encaisserEffectif` couvre
  // déjà les deux cas : une livraison a toujours `encaisserEffectif`
  // faux (jamais payée à la prise de commande, cf. `paiementImmediatPossible`
  // juste au-dessus), inutile de re-tester `canal === "livraison"` à part.
  // Sur place / à emporter encaissé plus tard (réservation téléphonique, commande à l'avance) : seul le bon de cuisine
  // s'imprime maintenant ; le ticket client sort à la remise, avec le vrai mode de paiement (demande du patron, 2026-11-15).
  const ticketClientALaRemise = !encaisserEffectif && canal !== null && canal !== "livraison";
  // Client avec des points de fidélité dont le compte n'est pas activé : un petit ticket d'activation (QR) s'imprime
  // automatiquement quand aucun ticket client complet n'est imprimé (le ticket complet porte déjà le QR).
  // Tout client dont le compte n'est pas activé (avec ou sans points de fidélité, nouveau client compris).
  const compteAActiver = clientInfo !== null && clientInfo.emailConfirme !== true;
  const impressionTicketObligatoire = !encaisserEffectif && !ticketClientALaRemise;
  const [choixImpressionTicket, setChoixImpressionTicket] = useState<boolean | null>(null);
  const imprimerTicketClient = ticketClientALaRemise ? false : impressionTicketObligatoire ? true : choixImpressionTicket;

  function changerDate(nouvelleDate: string) {
    setDateCommande(nouvelleDate);
    const toutesCreneaux = creneauxPourDate(nouvelleDate, parametres.heureDebut, parametres.heureFin);
    const dernierCreneau = genererCreneaux(parametres.heureDebut, parametres.heureFin).at(-1);
    const creneaux = ouvertes(toutesCreneaux.length === 0 && dernierCreneau ? [dernierCreneau] : [...toutesCreneaux]);
    if (nouvelleDate === dateOrigine && creneauOrigine) creneaux.unshift(creneauOrigine);
    setCreneauHeure(creneaux.includes(creneauHeure) ? creneauHeure : (creneaux[0] ?? ""));
  }
  const [nom, setNom] = useState(() => commandeExistante?.nom ?? "");
  const [prenom, setPrenom] = useState(() => commandeExistante?.prenom ?? "");
  const [email, setEmail] = useState("");
  const [zone, setZone] = useState(() => commandeExistante?.zone ?? parametres.zonesActives[0] ?? "");

  /** Vrai dès que quoi que ce soit a été saisi pour la commande en cours — sert à décider si on doit la mettre de côté automatiquement avant d'en reprendre une autre. */
  function saisieEnCours(): boolean {
    return (
      panierSimple.length > 0 ||
      plats.some((p) => p.lignes.length > 0) ||
      nom.trim() !== "" ||
      prenom.trim() !== "" ||
      telephone.trim() !== "" ||
      canal !== null
    );
  }

  function capturerCommandeEnAttente(libelle: string): CommandeEnAttente {
    return {
      id: crypto.randomUUID(),
      libelle,
      creeLe: new Date().toISOString(),
      modeCommande,
      panierSimple,
      plats,
      platDeplie,
      platActifId,
      canal,
      boissonOfferteSaveurs,
      modePaiement,
      montantEspecesMixte,
      telephone,
      clientInfo,
      nbTamponsAUtiliser,
      dateCommande,
      creneauHeure,
      encaisserMaintenant,
      choixImpressionTicket,
      nom,
      prenom,
      email,
      adresse,
      zone,
      montantRecuEspeces,
    };
  }

  /** Vide intégralement le formulaire — réutilisé après un encaissement réussi et avant de mettre une commande de côté. */
  function reinitialiserFormulaire() {
    setModeCommande(null);
    setProfilCaisse(null);
    setModePrise(null);
    setPanierSimple([]);
    setPlats([platVide(1)]);
    setPlatDeplie(null);
    setBoissonOfferteSaveurs([]);
    setCanetteOfferteSaveurs([]);
    setModePaiement("especes");
    setModePaiementChoisi(false);
    setMontantEspecesMixte("");
    setTelephone("");
    setClientInfo(null);
    setNbTamponsAUtiliser(0);
    setNom("");
    setPrenom("");
    setEmail("");
    setAdresse("");
    setZone(parametres.zonesActives[0] ?? "");
    setMontantRecuEspeces("");
    setCanal(null);
    setDateCommande(datesOuvertes[0] ?? aujourdHui);
    setEncaisserMaintenant(true);
    setChoixImpressionTicket(null);
  }

  function appliquerCommandeEnAttente(c: CommandeEnAttente) {
    setModeCommande(c.modeCommande);
    setPanierSimple(c.panierSimple);
    setPlats(c.plats);
    setPlatDeplie(c.platDeplie);
    setPlatActifId(c.platActifId);
    setCanal(c.canal);
    setBoissonOfferteSaveurs(c.boissonOfferteSaveurs);
    setModePaiement(c.modePaiement);
    setModePaiementChoisi(true);
    setMontantEspecesMixte(c.montantEspecesMixte);
    setTelephone(c.telephone);
    setClientInfo(c.clientInfo);
    setNbTamponsAUtiliser(c.nbTamponsAUtiliser);
    setDateCommande(c.dateCommande);
    setCreneauHeure(c.creneauHeure);
    setEncaisserMaintenant(c.encaisserMaintenant);
    setChoixImpressionTicket(c.choixImpressionTicket);
    setNom(c.nom);
    setPrenom(c.prenom);
    setEmail(c.email);
    setAdresse(c.adresse);
    setZone(c.zone);
    setMontantRecuEspeces(c.montantRecuEspeces);
  }

  // Sans nom ni téléphone : "Client 1", "Client 2"… (premier numéro libre),
  // pour que plusieurs clients en attente restent distinguables — avec en
  // plus l'heure et le contenu du panier sur le bouton de reprise.
  function libelleEnAttente(deja: CommandeEnAttente[]): string {
    const nomSaisi = `${prenom.trim()} ${nom.trim()}`.trim() || telephone.trim();
    if (nomSaisi) return nomSaisi;
    const pris = new Set(deja.map((c) => c.libelle));
    let n = 1;
    while (pris.has(`Client ${n}`)) n += 1;
    return `Client ${n}`;
  }

  function resumeEnAttente(c: CommandeEnAttente): string {
    const lignes = c.modeCommande === "groupee" ? c.plats.flatMap((p) => p.lignes) : c.panierSimple;
    const texte = lignes.map((l) => `${l.quantite}× ${l.produit.nom}`).join(", ");
    const heure = new Date(c.creeLe).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Indian/Mayotte" });
    const contenu = texte.length > 34 ? `${texte.slice(0, 33)}…` : texte;
    return contenu ? `${heure} · ${contenu}` : heure;
  }

  async function appelEnAttente(methode: "POST" | "DELETE", c: CommandeEnAttente) {
    const res =
      methode === "POST"
        ? await fetch("/api/caisse/en-attente", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(c) })
        : await fetch(`/api/caisse/en-attente?id=${encodeURIComponent(c.id)}`, { method: "DELETE" });
    if (!res.ok) throw new Error("Échec de la synchronisation.");
    const d = (await res.json()) as { commandes: CommandeEnAttente[]; supprimee?: boolean };
    versionEnAttente.current += 1;
    setCommandesEnAttente(d.commandes);
    return d;
  }

  // La saisie n'est effacée qu'une fois la commande bien enregistrée côté
  // serveur : en cas d'échec réseau, rien n'est perdu.
  async function mettreEnAttente() {
    try {
      await appelEnAttente("POST", capturerCommandeEnAttente(libelleEnAttente(commandesEnAttente)));
      reinitialiserFormulaire();
    } catch {
      window.alert("Impossible de mettre la commande en attente (connexion ?). Elle est toujours à l'écran.");
    }
  }

  // Suppression définitive d'une commande mise de côté (client parti) :
  // toujours confirmée, rien ne se perd par un simple appui involontaire.
  async function supprimerEnAttente(c: CommandeEnAttente) {
    if (!window.confirm(`Supprimer la commande en attente "${c.libelle}" ? Son contenu sera perdu.`)) return;
    try {
      await appelEnAttente("DELETE", c);
    } catch {
      window.alert("Suppression impossible (connexion ?).");
    }
  }

  async function reprendreCommande(id: string) {
    const cible = commandesEnAttente.find((c) => c.id === id);
    if (!cible) return;
    try {
      // Reprise = retrait côté serveur : un seul appareil peut la récupérer.
      const { supprimee, commandes } = await appelEnAttente("DELETE", cible);
      if (!supprimee) {
        window.alert("Cette commande vient d'être reprise sur un autre appareil.");
        return;
      }
      // Si une saisie est déjà en cours (non sauvegardée), on la met de
      // côté à son tour plutôt que de l'écraser silencieusement — jamais
      // rien perdu, demande explicite du patron, 2026-10-25.
      if (saisieEnCours()) {
        try {
          await appelEnAttente("POST", capturerCommandeEnAttente(libelleEnAttente(commandes)));
        } catch {
          // Remise de la commande reprise en attente : on ne perd ni l'une ni l'autre.
          await appelEnAttente("POST", cible).catch(() => {});
          window.alert("Impossible de mettre la saisie en cours de côté (connexion ?). Rien n'a été changé.");
          return;
        }
      }
      appliquerCommandeEnAttente(cible);
    } catch {
      window.alert("Reprise impossible (connexion ?).");
    }
  }

  // Impression thermique (comptoir + cuisine) : la config réseau est
  // re-récupérée juste avant chaque impression (pas seulement au chargement)
  // pour qu'un changement d'IP fait depuis /patron en plein service prenne
  // effet sans recharger l'onglet.
  const depuisRef = useRef<string | null>(null);
  const idsImprimesRef = useRef<Set<string>>(new Set());

  // Détecte les commandes reçues depuis le site public (jamais celles
  // prises au comptoir, cf. lib/caisse/nouvelles-commandes.ts) pour les
  // imprimer + jouer une alerte sonore, sans que l'employé ait à faire quoi
  // que ce soit. Curseur + ids déjà imprimés persistés en localStorage :
  // seul le tout premier chargement (rien en localStorage) démarre le
  // curseur à "maintenant", pour ne jamais imprimer en rafale l'historique
  // du matin ; un rechargement/veille reprend ensuite exactement où il en
  // était, sans trou ni doublon.
  useEffect(() => {
    try {
      depuisRef.current = localStorage.getItem(CLE_CURSEUR);
      const imprimesStockes = localStorage.getItem(CLE_IMPRIMES);
      if (imprimesStockes) idsImprimesRef.current = new Set(JSON.parse(imprimesStockes));
    } catch {
      // localStorage indisponible (navigation privée, etc.) : on continue
      // sans persistance, juste avec le comportement "démarre à maintenant".
    }

    let annule = false;

    async function verifier() {
      try {
        const params = depuisRef.current ? `?depuis=${encodeURIComponent(depuisRef.current)}` : "";
        const reponse = await fetch(`/api/caisse/nouvelles-commandes${params}`, { cache: "no-store" });
        if (!reponse.ok || annule) return;
        const data = await reponse.json();
        const nouvelles: CommandePourImpression[] = (data.commandes ?? []).filter(
          (c: CommandePourImpression) => !idsImprimesRef.current.has(c.id)
        );

        depuisRef.current = data.curseurSuivant;
        try {
          localStorage.setItem(CLE_CURSEUR, data.curseurSuivant);
        } catch {
          // ignore
        }

        if (nouvelles.length > 0 && !annule) {
          // Depuis le 2026-10-10, l'impression des commandes du site public
          // est entièrement prise en charge par le relais d'impression
          // (scripts/relais-impression/), qui tourne en continu sur le
          // réseau du resto et ne dépend d'aucun onglet ouvert — /caisse
          // n'imprime donc plus lui-même ici (ça aurait créé un risque de
          // double impression si les deux tournent en même temps), juste
          // l'alerte sonore pour prévenir l'équipe présente.
          jouerAlerteSonore();
          for (const commande of nouvelles) {
            idsImprimesRef.current.add(commande.id);
          }
          try {
            const ids = [...idsImprimesRef.current].slice(-MAX_IDS_MEMORISES);
            idsImprimesRef.current = new Set(ids);
            localStorage.setItem(CLE_IMPRIMES, JSON.stringify(ids));
          } catch {
            // ignore
          }
        }
      } catch {
        // Erreur réseau ponctuelle : sans conséquence, le prochain passage
        // de polling réessaiera.
      }

      // Second volet, indépendant du curseur ci-dessus : commandes à
      // l'avance dont le jour de retrait est arrivé, jamais encore
      // imprimées — juste l'alerte sonore, même raison que ci-dessus
      // (impression déléguée au relais).
      try {
        const reponseDifferees = await fetch(
          `/api/caisse/commandes-a-imprimer?heureDebut=${encodeURIComponent(parametres.heureDebut)}`,
          { cache: "no-store" }
        );
        if (!reponseDifferees.ok || annule) return;
        const dataDifferees = await reponseDifferees.json();
        const differees: CommandePourImpression[] = dataDifferees.commandes ?? [];
        if (differees.length === 0 || annule) return;
        jouerAlerteSonore();
      } catch {
        // Erreur réseau ponctuelle : sans conséquence, le prochain passage
        // de polling réessaiera.
      }
    }

    verifier();
    const intervalle = setInterval(verifier, INTERVALLE_POLLING_MS);
    return () => {
      annule = true;
      clearInterval(intervalle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Même construction de sections que commande-publique-app.tsx (Tacos vs
  // Barquettes/Bowls distingués par nom, alternance rouge/vert par position,
  // "supplement" jamais affiché comme catégorie autonome — uniquement
  // accessible via les extras du configurateur).
  const sections = useMemo<Section[]>(() => {
    const snacking = produits.filter((p) => p.categorie === "snacking");
    // Insensible à la casse : un nom saisi tout en majuscules depuis /patron
    // (ex: "TACOS DU CHEF") ne doit jamais disparaître silencieusement de
    // toute la page faute de correspondance exacte.
    const nomMinuscule = (p: (typeof snacking)[number]) => p.nom.toLowerCase();
    const tacos = snacking.filter((p) => nomMinuscule(p).includes("tacos") && !nomMinuscule(p).includes("bowl"));
    const barquettes = snacking.filter((p) => nomMinuscule(p).includes("barquette"));
    const bowls = snacking.filter((p) => nomMinuscule(p).includes("bowl"));

    const liste: Omit<Section, "couleur">[] = [
      {
        key: "petit_dejeuner",
        titre: "Petit déjeuner",
        produits: produits.filter((p) => p.categorie === "petit_dejeuner"),
      },
      { key: "menus", titre: "Menus spéciaux", produits: produits.filter((p) => p.categorie === "menu_special") },
      {
        key: "plat_du_jour",
        titre: "Plats du jour",
        produits: produits.filter((p) => p.categorie === "plat_du_jour"),
      },
      { key: "tacos", titre: "Tacos", produits: tacos },
      { key: "barquettes", titre: "Barquettes", sousTitre: "Frites, salade, sauces et viande", produits: barquettes },
      { key: "bowls", titre: "Tacos Bowls", sousTitre: "Frites, sauce fromagère, sauces et viande", produits: bowls },
      { key: "grillade", titre: "Grillades", produits: produits.filter((p) => p.categorie === "grillade") },
      {
        key: "accompagnement",
        titre: "Accompagnements",
        produits: produits.filter((p) => p.categorie === "accompagnement"),
      },
      { key: "boisson", titre: "Boissons", produits: produits.filter((p) => p.categorie === "boisson") },
    ];
    return liste
      .filter((s) => s.produits.length > 0)
      .map((s, i) => ({ ...s, couleur: i % 2 === 0 ? "rouge" : "vert" }));
  }, [produits]);

  const produitViandeSupplementaire = useMemo(
    () => produits.find((p) => p.nom === NOM_PRODUIT_VIANDE_SUPPLEMENTAIRE) ?? null,
    [produits]
  );
  const produitSauceSupplementaire = useMemo(
    () => produits.find((p) => p.nom === NOM_PRODUIT_SAUCE_SUPPLEMENTAIRE) ?? null,
    [produits]
  );
  // Accompagnements proposés en choix gratuit inclus (Plats du jour) —
  // jamais "Salade", qui est incluse automatiquement sans choix quand elle
  // fait partie de la recette (pas le même mécanisme que ce choix libre).
  const accompagnements = useMemo(
    () => produits.filter((p) => p.categorie === "accompagnement" && p.nom !== "Salade"),
    [produits]
  );
  // Boisson en ajout rapide dans la fenêtre "Plats du jour" (jamais la
  // Boisson 2L offerte, un produit synthétique distinct) — identifié par
  // structure (boisson à choix de saveur), jamais par nom en dur.
  const produitCanetteRapide = useMemo(
    () => produits.find((p) => p.categorie === "boisson" && p.nbSaveursMax > 0 && p.nom !== NOM_PRODUIT_BOISSON_OFFERTE) ?? null,
    [produits]
  );

  const enModeGroupe = modeCommande === "groupee";
  // « Et avec ça ? » : mêmes suggestions que sur le site.
  const SUGGESTIONS_ET_AVEC_CA = ["Frites", "Ailes de poulet", "Brochettes bœuf", "Croupion", "Salade"];
  const accompagnementsSuggeres = SUGGESTIONS_ET_AVEC_CA.map((debut) =>
    produits.find((p) => p.nom.startsWith(debut) && p.nbSaveursMax === 0 && p.nbViandesMax === 0 && p.prix !== null)
  ).filter((p): p is ProduitCaisse => !!p);
  const platActif = plats.find((p) => p.id === platActifId) ?? plats[plats.length - 1];
  const platEtAvecCaCible = enModeGroupe ? (plats.find((p) => p.id === platEtAvecCaId) ?? null) : null;
  const etAvecCaBloque = enModeGroupe && platEtAvecCaCible === null;
  // Prix effectif d'une ligne : prix catalogue (ou saisi pour un plat du jour
  // à prix libre), plus la boisson formule si demandée — uniquement pour les
  // produits à canette INCLUSE MAIS OPTIONNELLE (Tacos/Barquette/Bowl). Le
  // Menu Étudiant a sa boisson incluse obligatoirement dans son prix de
  // base — jamais de supplément, exactement comme `proposeSansBoisson`
  // dans ViandeModalPublique.
  const boissons50cl = produits.filter((p) => p.familleBoisson === "boisson_50cl" && p.prix !== null).map((p) => ({ nom: p.nom, prix: p.prix as number }));
  const prixLigne = (l: LignePanier) =>
    (l.produit.prix ?? l.prixSaisi ?? 0) +
    ajustementBoissonFormule(l.produit, l.sansBoisson === true, l.boissonIncluse, boissons50cl) +
    (l.saladeOption === true ? (l.produit.saladePrixOption ?? 0) : 0) +
    (l.produit.saladeOuBoisson && l.saladeIncluse === true && l.boissonIncluse ? MONTANT_SUPPLEMENT_SALADE_ET_BOISSON : 0) +
    // Accompagnements : 2 inclus au choix, le 3e et les suivants au prix de l'accompagnement (comme sur le site).
    l.accompagnementsInclus.slice(2).reduce((t, nomAcc) => t + (produits.find((p) => p.nom === nomAcc)?.prix ?? 0), 0) +
    (l.viandesSupp?.length ?? 0) * (produitViandeSupplementaire?.prix ?? 0) +
    (l.saucesSupp?.length ?? 0) * (produitSauceSupplementaire?.prix ?? 0) +
    (l.oignonsFrits === true ? MONTANT_OIGNONS_FRITS : 0);
  const totalPlat = (plat: PlatGroupeCaisse) => plat.lignes.reduce((acc, l) => acc + prixLigne(l) * l.quantite, 0);
  const nbPlatsValides = plats.filter((p) => p.lignes.length > 0).length;

  const panierActuel = enModeGroupe ? plats.flatMap((p) => p.lignes) : panierSimple;
  const total = panierActuel.reduce((acc, l) => acc + prixLigne(l) * l.quantite, 0);
  // Quantité totale, peu importe le mode simple/groupé — jamais `nbPlatsValides`
  // (plats-conteneurs du seul mode groupé, toujours 0 en mode simple) pour évaluer
  // les paliers ci-dessous. Voir `compterPlatsPourPalier` côté serveur.
  const nbArticles = panierActuel.reduce((acc, l) => acc + l.quantite, 0);
  const livraisonPossible = parametres.livraisonActive && parametres.zonesActives.length > 0;
  // Boisson 2 L offerte : calculée sur ce que le client PAIE RÉELLEMENT, après ses points de fidélité (demande du patron, 2026-11-20).
  const montantNetPourOffres = Math.max(
    0,
    total - Math.min(nbTamponsAUtiliser, Math.min(clientInfo?.tamponsDisponibles ?? 0, Math.floor(total / MONTANT_RECOMPENSE))) * MONTANT_RECOMPENSE
  );
  const palierGroupeReel = palierGroupeActif(nbArticles, montantNetPourOffres);
  // Panier suffisant en quantité/montant mais avantage bloqué par l'heure
  // (après 11h) — message dédié, distinct de "il manque des plats/€".
  const nbBoissonsOffertes = nombreBoissonsOffertes(nbArticles, montantNetPourOffres);
  // Boissons 2L offertes dont le parfum n'est pas encore choisi : bloque
  // "Encaisser" tant que > 0 — rendu très visible (bandeau, bouton, barre du
  // bas) car un simple message se noyait dans le panier (4 pilaou poulpe,
  // 2026-10-27 : la caissière ne comprenait pas pourquoi elle ne pouvait pas valider).
  const boissonsOffertesAChoisir =
    nbBoissonsOffertes > 0
      ? Math.max(0, nbBoissonsOffertes - boissonOfferteSaveurs.slice(0, nbBoissonsOffertes).filter(Boolean).length)
      : 0;
  // Saisie en cours : le verrouillage automatique de l'appareil (45 s sans
  // toucher l'écran) est suspendu — il coupait la session en pleine commande.
  const saisieActive =
    panierActuel.length > 0 || nom.trim() !== "" || prenom.trim() !== "" || telephone.trim() !== "" || canal !== null;
  useEffect(() => {
    if (!saisieActive) return;
    return suspendreVerrou();
  }, [saisieActive]);
  const alerteBoissonRef = useRef(false);
  useEffect(() => {
    const maintenant = boissonsOffertesAChoisir > 0;
    // Dès que la boisson offerte se débloque, on amène la caissière dessus.
    if (maintenant && !alerteBoissonRef.current) {
      document.getElementById("boisson-offerte")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    alerteBoissonRef.current = maintenant;
  }, [boissonsOffertesAChoisir]);

  // Dérivé plutôt que synchronisé par effet : si le panier repasse sous le
  // nombre de tampons choisis (ex: article retiré), le nombre effectif
  // redescend sans attendre un second rendu.
  const maxTamponsUtilisables = Math.min(clientInfo?.tamponsDisponibles ?? 0, Math.floor(total / MONTANT_RECOMPENSE));
  const nbTamponsEffectif = Math.min(nbTamponsAUtiliser, maxTamponsUtilisables);
  // Canette offerte (offre en cours, comme sur le site) : une par tranche de 10 € PAYÉS, jamais si des points de fidélité sont utilisés.
  // Dès le 14/12/2026 : un plat, snack ou menu avec boisson déjà incluse exclut la canette offerte (règle du patron).
  const boissonDejaIncluse = panierActuel.some((l) => ligneAvecBoissonIncluse(l.produit, l.boissonIncluse, l.sansBoisson));
  const nbCanettesOffertes =
    nbTamponsEffectif > 0
      ? 0
      : commandeExistante?.commandePar === null
        ? nombreCanettesOffertes(montantNetPourOffres, dateCommande, boissonDejaIncluse)
        : nombreCanettesOffertesComptoir(montantNetPourOffres, dateCommande, boissonDejaIncluse);
  const canettesOffertesAChoisir =
    nbCanettesOffertes > 0 ? Math.max(0, nbCanettesOffertes - canetteOfferteSaveurs.slice(0, nbCanettesOffertes).filter(Boolean).length) : 0;
  // Objectif le plus proche à pousser au client : prochain point de fidélité ou prochaine boisson 2 L offerte.
  const reliquatFidelite = clientInfo?.existe ? (clientInfo.montantCumule ?? 0) : 0;
  const montantAPayerFidelite = Math.max(0, total - nbTamponsEffectif * MONTANT_RECOMPENSE);
  const resteProchainPoint = MONTANT_RECOMPENSE - ((reliquatFidelite + montantAPayerFidelite) % MONTANT_RECOMPENSE);
  const resteProchaineBoisson = SEUIL_GROUPE_4_MONTANT - (montantAPayerFidelite % SEUIL_GROUPE_4_MONTANT);
  const viseBoisson2L = nbBoissonsOffertes > 0 && resteProchaineBoisson < resteProchainPoint;
  const pointsGagnesCommande =
    Math.floor((reliquatFidelite + montantAPayerFidelite) / MONTANT_RECOMPENSE) - Math.floor(reliquatFidelite / MONTANT_RECOMPENSE);
  // Nom jamais requis en caisse. Prénom requis seulement en livraison (le
  // livreur a besoin d'un nom à annoncer) — sur place/à emporter, seul le
  // téléphone est obligatoire : le numéro de commande suffit à appeler le
  // client. Demande explicite du patron, 2026-10-22, pour fluidifier la
  // file au comptoir.

  // Remise de lancement : jamais pour une commande créée ici (toujours
  // `commande_par` non nul dès la création) — ne peut survivre que lors de
  // la modification d'une commande d'origine publique qui l'avait déjà
  // obtenue, exactement comme recalculé côté serveur (cf. /api/caisse/commandes).
  // Affichée ici pour que la caissière ne découvre pas un montant final
  // différent de ce qu'elle a sous les yeux pendant la saisie.
  const remiseLancementEligible =
    commandeExistante?.commandePar === null && parametres.remiseLancementActive && total >= SEUIL_REMISE_LANCEMENT;
  const remiseRecompenseEffective = nbTamponsEffectif * MONTANT_RECOMPENSE;
  const totalApresRemises =
    total - (remiseLancementEligible ? MONTANT_REMISE_LANCEMENT : 0) - remiseRecompenseEffective;
  // Sur le montant réellement encaissé (après tampons/remise), jamais le
  // panier brut — même correctif que /api/commande et /api/caisse/commandes,
  // cf. commande #509, 2026-10-21.
  const minimumLieu = minimumLivraison(TOUS_LES_LIEUX.find((l) => adresse.trim().startsWith(l.nom)), parametres.minimumCommande);
  const minimumAtteint = totalApresRemises >= minimumLieu;
  // Pourquoi on ne peut pas valider : toujours dit à la caissière, jamais un bouton muet (retour du patron, 2026-11-16 :
  // lieu de livraison sans précision, aucun message, commande impossible à valider).
  const raisonBlocage: string | null =
    panierActuel.length === 0
      ? "le panier est vide : ajoute au moins un produit."
      : !enModeEdition && !modePrise
        ? "indique si la commande est prise au comptoir ou par téléphone (colonne client)."
      : canal === "livraison" && !livraisonPossible
        ? "la livraison n'est pas disponible pour le moment."
        : canal === "livraison" && !minimumAtteint
          ? `minimum ${minimumLieu.toFixed(2)} € pour la livraison : ajoute des articles ou choisis un autre mode.`
          : canal === "livraison" && !adresse.trim()
            ? "choisis le lieu de livraison."
            : canal === "livraison" && /—\s*$/.test(adresse.trim())
              ? "précise l'endroit de livraison dans le champ « Précision » (mairie, CCAS, rue…)."
              : !telephone.trim()
                ? "saisis le numéro de téléphone du client."
                : encaisserEffectif && !enModeEdition && !modePaiementChoisi
                  ? "choisis comment le client paie (espèces, carte ou mixte) dans la colonne Paiement."
                : canal === "livraison" && !prenom.trim()
                  ? "saisis le prénom du client (obligatoire pour une livraison)."
                  : !enModeEdition && !impressionTicketObligatoire && !ticketClientALaRemise && choixImpressionTicket === null
                    ? "choisis si le client veut son ticket (Oui ou Non)."
                    : enModeGroupe && nbPlatsValides < SEUIL_MINIMUM_GROUPE
                      ? "une commande groupée doit contenir au moins 2 plats."
                      : nbBoissonsOffertes > 0 &&
                          boissonOfferteSaveurs.slice(0, nbBoissonsOffertes).filter(Boolean).length < nbBoissonsOffertes
                        ? "choisis le parfum de la boisson 2L offerte."
                        : nbCanettesOffertes > 0 &&
                            canetteOfferteSaveurs.slice(0, nbCanettesOffertes).filter(Boolean).length < nbCanettesOffertes
                          ? "choisis la saveur de la canette offerte."
                          : null;

  /** Revient à l'écran de choix "Commande simple / Commande groupée" — vide le panier en cours (avec confirmation s'il n'est pas vide) puisque les deux modes ne partagent pas la même structure de panier. */
  function retourChoixMode() {
    if (panierActuel.length > 0 && !window.confirm("Changer de mode videra le panier en cours. Continuer ?")) {
      return;
    }
    setModeCommande(null);
    setPanierSimple([]);
    const initial = platVide(1);
    setPlats([initial]);
    setPlatActifId(initial.id);
    setPlatDeplie(null);
    setErreurPlat(null);
  }

  /**
   * Point d'entrée unique pour ajouter un article — écrit dans les lignes
   * du plat ciblé par `platActifId` en mode "Commande groupée" (pas
   * forcément le dernier du tableau : "Modifier" peut rediriger vers un
   * plat déjà fermé), ou dans le panier plat sinon (mode "Commande
   * simple"). Aucun article ne peut jamais "flotter" hors d'un plat en
   * mode groupé.
   */
  function ajouterAuPanier(
    produit: ProduitCaisse,
    viandesChoisies: string[],
    saucesChoisies: string[] = [],
    saveursChoisies: string[] = [],
    boissonIncluse: string | null = null,
    quantite: number = 1,
    prixSaisi?: number,
    saladeIncluse: boolean | null = null,
    accompagnementsInclus: string[] = [],
    sansBoisson: boolean = false,
    sansSauce: boolean = false,
    saladeOption: boolean = false,
    platCibleId?: string,
    viaSuggestion: boolean = false,
    viandesSupp: string[] = [],
    saucesSupp: string[] = [],
    oignonsFrits: boolean = false
  ) {
    const cle = (l: LignePanier) =>
      l.produit.id === produit.id &&
      l.prixSaisi === prixSaisi &&
      JSON.stringify([...l.viandes].sort()) === JSON.stringify([...viandesChoisies].sort()) &&
      JSON.stringify([...l.sauces].sort()) === JSON.stringify([...saucesChoisies].sort()) &&
      JSON.stringify([...l.saveurs].sort()) === JSON.stringify([...saveursChoisies].sort()) &&
      l.boissonIncluse === boissonIncluse &&
      l.sansBoisson === sansBoisson &&
      (l.sansSauce === true) === sansSauce &&
      (l.saladeOption === true) === saladeOption &&
      l.saladeIncluse === saladeIncluse &&
      JSON.stringify([...l.accompagnementsInclus].sort()) === JSON.stringify([...accompagnementsInclus].sort()) &&
      JSON.stringify([...(l.viandesSupp ?? [])].sort()) === JSON.stringify([...viandesSupp].sort()) &&
      JSON.stringify([...(l.saucesSupp ?? [])].sort()) === JSON.stringify([...saucesSupp].sort()) &&
      (l.oignonsFrits === true) === oignonsFrits;
    const nouvelleLigne = (): LignePanier => ({
      id: `${produit.id}-${Date.now()}-${Math.random()}`,
      produit,
      quantite,
      viandes: viandesChoisies,
      sauces: saucesChoisies,
      saveurs: saveursChoisies,
      boissonIncluse,
      sansBoisson,
      sansSauce,
      saladeOption,
      prixSaisi,
      saladeIncluse,
      accompagnementsInclus,
      quantiteSuggeree: viaSuggestion ? quantite : undefined,
      viandesSupp,
      saucesSupp,
      oignonsFrits,
    });

    // Avertit plutôt que d'ajuster silencieusement — un ajout refusé ou
    // réduit sans explication ressemblerait à un bug côté caisse.
    const stockRestantAvantAjout = produit.stockJour !== null ? plafonnerQuantite(produit, null, produit.stockJour) : null;
    if (stockRestantAvantAjout !== null && quantite > stockRestantAvantAjout) {
      window.alert(
        stockRestantAvantAjout > 0
          ? `Il ne reste que ${stockRestantAvantAjout} ${produit.nom} disponible(s) aujourd'hui (déjà dans le panier compris).`
          : `${produit.nom} est épuisé pour aujourd'hui, ou déjà entièrement dans le panier.`
      );
    }

    if (enModeGroupe) {
      setErreurPlat(null);
      setPlats((precedent) => {
        const index = precedent.findIndex((p) => p.id === (platCibleId ?? platActifId));
        const cible = index === -1 ? precedent.length - 1 : index;
        const copie = [...precedent];
        const actif = copie[cible];
        const existante = actif.lignes.find(cle);
        let lignes: LignePanier[];
        if (existante) {
          lignes = actif.lignes.map((l) =>
            l === existante
              ? {
                  ...l,
                  quantite: plafonnerQuantite(l.produit, l.id, l.quantite + quantite),
                  quantiteSuggeree: viaSuggestion ? (l.quantiteSuggeree ?? 0) + quantite : l.quantiteSuggeree,
                }
              : l
          );
        } else {
          const quantiteAjoutee = plafonnerQuantite(produit, null, quantite);
          lignes = quantiteAjoutee > 0 ? [...actif.lignes, { ...nouvelleLigne(), quantite: quantiteAjoutee }] : actif.lignes;
        }
        copie[cible] = { ...actif, lignes };
        return copie;
      });
      setPlatDeplie(platCibleId ?? platActif.id);
      return;
    }

    setPanierSimple((precedent) => {
      const existante = precedent.find(cle);
      if (existante) {
        return precedent.map((l) =>
          l === existante
            ? {
                ...l,
                quantite: plafonnerQuantite(l.produit, l.id, l.quantite + quantite),
                quantiteSuggeree: viaSuggestion ? (l.quantiteSuggeree ?? 0) + quantite : l.quantiteSuggeree,
              }
            : l
        );
      }
      const quantiteAjoutee = plafonnerQuantite(produit, null, quantite);
      return quantiteAjoutee > 0 ? [...precedent, { ...nouvelleLigne(), quantite: quantiteAjoutee }] : precedent;
    });
  }

  function surClicProduit(produit: ProduitCaisse) {
    const besoinConfigurateur =
      (!produit.viandeImposee && produit.nbViandesMax > 0) ||
      produit.nbSaucesIncluses > 0 ||
      produit.autoriseExtras ||
      produit.nbSaveursMax > 0 ||
      produit.accompagnementInclus ||
      (produit.canetteIncluse && produit.categorie === "plat_du_jour");

    if (besoinConfigurateur) {
      setProduitEnSelection(produit);
      return;
    }
    // Sinon (Grillades, Accompagnements, boisson à choix unique, "Plat du
    // jour" à prix libre) : QuantiteModalPublique demande le prix du jour
    // si besoin et laisse choisir la quantité, jamais d'ajout direct.
    setProduitEnQuantite(produit);
  }

  /** La ligne du panier correspondant à ce produit (+ cette saveur, s'il y en a une), pour afficher/ajuster sa quantité directement sur la page — sections `SECTIONS_AJOUT_DIRECT` uniquement, jamais de viande/sauce/salade sur ces produits. */
  function ligneAuPanierDirect(produitId: string, saveur: string | null) {
    // En commande groupée, uniquement les lignes du plat ACTIF : les + / −
    // agissent sur le plat en cours, jamais sur celui d'avant (bug : la
    // quantité du plat précédent restait affichée sur le plat suivant).
    const lignes = enModeGroupe ? platActif.lignes : panierSimple;
    return lignes.find((l) => l.produit.id === produitId && (l.saveurs[0] ?? null) === saveur);
  }

  /**
   * Plafonne une quantité au stock du jour RÉELLEMENT restant, en tenant
   * compte de TOUTES les lignes déjà au panier pour ce produit — pas
   * seulement la ligne en cours. Indispensable pour un produit à choix
   * (ex: Poisson grillé + Frites, puis + Bananes) : sans ça, chaque variante
   * repart d'un plafond individuel à 10 et leur somme dépasse largement le
   * stock réel. `ligneId` exclut la ligne elle-même du décompte "déjà au
   * panier" quand on l'augmente (sinon elle se compterait deux fois).
   */
  function plafonnerQuantite(produit: { id: string; stockJour: number | null }, ligneId: string | null, quantiteVoulue: number): number {
    if (produit.stockJour === null) return quantiteVoulue;
    const dejaAuPanier = panierActuel
      .filter((l) => l.produit.id === produit.id && l.id !== ligneId)
      .reduce((total, l) => total + l.quantite, 0);
    return Math.max(0, Math.min(quantiteVoulue, produit.stockJour - dejaAuPanier));
  }

  function modifierQuantite(id: string, delta: number) {
    if (enModeGroupe) {
      setPlats((precedent) =>
        precedent.map((plat) => ({
          ...plat,
          lignes: plat.lignes
            .map((l) => (l.id === id ? { ...l, quantite: plafonnerQuantite(l.produit, l.id, l.quantite + delta) } : l))
            .filter((l) => l.quantite > 0),
        }))
      );
      return;
    }
    setPanierSimple((precedent) =>
      precedent
        .map((l) => (l.id === id ? { ...l, quantite: plafonnerQuantite(l.produit, l.id, l.quantite + delta) } : l))
        .filter((l) => l.quantite > 0)
    );
  }

  /** Ligne configurable à rouvrir pour la modifier (viande, sauces, boisson…) — sans la supprimer d'abord. */
  function ligneModifiable(l: LignePanier): boolean {
    const p = l.produit;
    return (
      p.nbSaveursMax === 0 &&
      ((!p.viandeImposee && p.nbViandesMax > 0) || p.nbSaucesIncluses > 0 || p.accompagnementInclus || p.canetteIncluse || p.saladeOuBoisson)
    );
  }

  function modifierLigne(l: LignePanier) {
    const plat = plats.find((p) => p.lignes.some((x) => x.id === l.id));
    setLigneEnEdition({ ligne: l, platId: enModeGroupe ? (plat?.id ?? null) : null });
    setProduitEnSelection(l.produit);
  }

  function retirerLigne(id: string) {
    if (enModeGroupe) {
      setPlats((precedent) => precedent.map((plat) => ({ ...plat, lignes: plat.lignes.filter((l) => l.id !== id) })));
      return;
    }
    setPanierSimple((precedent) => precedent.filter((l) => l.id !== id));
  }

  /**
   * Une ligne d'une section `SECTIONS_AJOUT_DIRECT` : +/- directement sur la
   * page, ajout/retrait immédiat au panier à chaque clic (pas de fenêtre).
   * `saveur` distingue les parfums d'un même produit (Canette 33cl,
   * Boisson 2L) — chacun a sa propre ligne et son propre compteur.
   */
  function ligneAjoutDirect(produit: ProduitCaisse, saveur: string | null) {
    const cleItem = saveur ? `${produit.id}::${saveur}` : produit.id;
    const ligne = ligneAuPanierDirect(produit.id, saveur);
    const q = ligne?.quantite ?? 0;
    const pieces = piecesParPaquet(produit.nom);
    const epuise = produit.stockJour === 0;
    const prix = produit.prix ?? 0;
    const sousLigne = `${prix.toFixed(2)} €`;
    return (
      <div key={cleItem} className="flex items-center justify-between gap-2 border-b border-gray-100 px-3 py-2 last:border-0">
        <div className="min-w-0 flex-1">
          <p className={`text-sm font-medium leading-tight ${epuise ? "text-gray-600" : "text-gray-900"}`}>
            {saveur ?? produit.nom}
          </p>
          <p className={`mt-0.5 text-sm font-semibold ${epuise ? "text-red-700" : "text-gray-900"}`}>{epuise ? "Épuisé aujourd'hui" : sousLigne}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {q > 0 && (
            <span className="min-w-[3.5rem] text-right text-sm font-extrabold text-[#8B2020]">
              {(prix * q).toFixed(2)} €
            </span>
          )}
          <button
            type="button"
            onClick={() => ligne && modifierQuantite(ligne.id, -1)}
            disabled={q <= 0}
            aria-label={`Retirer ${saveur ?? produit.nom}`}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-gray-300 text-lg font-bold text-gray-700 disabled:opacity-30"
          >
            −
          </button>
          <span className="w-6 text-center text-base font-bold text-gray-900">{q * pieces}</span>
          <button
            type="button"
            onClick={() => !epuise && ajouterAuPanier(produit, [], [], saveur ? [saveur] : [])}
            disabled={epuise}
            aria-label={`Ajouter ${saveur ?? produit.nom}`}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-gray-300 text-lg font-bold text-gray-700 disabled:opacity-30"
          >
            +
          </button>
        </div>
      </div>
    );
  }

  /** Rendu d'une section générique (bandeau de titre + grille de produits ou liste +/-) — réutilisé pour afficher deux sections côte à côte. */
  function afficherSection(section: Section, produitsAAfficher: ProduitCaisse[] = section.produits) {
    return (
      <div key={section.key}>
        <div
          className="mb-2 rounded px-3 py-1.5 text-sm font-bold uppercase tracking-wide text-white"
          style={{ backgroundColor: section.couleur === "rouge" ? ROUGE : VERT }}
        >
          {section.titre}
        </div>
        {section.sousTitre && <p className="mb-2 text-xs font-medium text-gray-700">{section.sousTitre}</p>}

        {SECTIONS_AJOUT_DIRECT.has(section.key) ? (
          afficherGroupeAjoutDirect(produitsAAfficher, `${section.key}-liste`)
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {produitsAAfficher.map((produit) => (
              <button
                key={produit.id}
                onClick={() => produit.stockJour !== 0 && surClicProduit(produit)}
                disabled={produit.stockJour === 0}
                className={`rounded-lg border p-3 text-left text-sm shadow-sm ${
                  produit.stockJour === 0
                    ? "border-gray-200 bg-gray-100 opacity-60"
                    : "border-gray-200 bg-white active:bg-gray-50"
                }`}
              >
                <div className="font-medium text-gray-900">{produit.nom}</div>
                {produit.description && <div className="mt-0.5 text-xs text-gray-700">{produit.description}</div>}
                <div className="mt-1 font-semibold text-gray-900">
                  {produit.prix !== null ? `${produit.prix.toFixed(2)} €` : "Prix du jour"}
                </div>
                {produit.stockJour === 0 && <div className="mt-1 text-xs font-bold text-red-600">Épuisé aujourd&apos;hui</div>}
                {produit.stockJour !== null && produit.stockJour > 0 && produit.stockJour <= 3 && (
                  <div className="mt-1 text-xs font-semibold text-orange-600">Plus que {produit.stockJour} !</div>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  /** Liste "+/-" (grillades, accompagnements, boissons) — un bandeau orange par produit à choix de saveur (ex: "Boisson 2L"), sinon une simple ligne. */
  function afficherGroupeAjoutDirect(produits: ProduitCaisse[], cle: string, titreFamille?: string) {
    return (
      <div key={cle} className="rounded-lg border border-gray-200 bg-white">
        {titreFamille && (
          <div className="px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-white" style={{ backgroundColor: "#C2540C" }}>
            {titreFamille}
          </div>
        )}
        {produits.flatMap((produit) =>
          produit.nbSaveursMax > 0
            ? [
                ...(titreFamille
                  ? []
                  : [
                      <div
                        key={`${produit.id}-titre`}
                        className="px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-white"
                        style={{ backgroundColor: "#C2540C" }}
                      >
                        {produit.nom}
                      </div>,
                    ]),
                ...(produit.nom === NOM_PRODUIT_BOISSON_OFFERTE ? parfums2l : saveurs).map((s) => ligneAjoutDirect(produit, s.nom)),
              ]
            : [ligneAjoutDirect(produit, null)]
        )}
      </div>
    );
  }

  /**
   * Complète une formule passée en "Sans boisson" : remet `sansBoisson` à
   * false et fixe la saveur choisie, sans jamais créer de nouvelle ligne —
   * c'est la même canette que celle déjà comptée dans le prix de la
   * formule, jamais un article distinct facturé plein tarif.
   */
  function appliquerBoisson(id: string, saveur: string | null) {
    if (enModeGroupe) {
      setPlats((precedent) =>
        precedent.map((plat) => ({
          ...plat,
          lignes: plat.lignes.map((l) => (l.id === id ? { ...l, sansBoisson: false, boissonIncluse: saveur } : l)),
        }))
      );
    } else {
      setPanierSimple((precedent) =>
        precedent.map((l) => (l.id === id ? { ...l, sansBoisson: false, boissonIncluse: saveur } : l))
      );
    }
    setLigneCorrectionBoisson(null);
  }

  /** Ouvre le choix de saveur si plusieurs sont possibles, sinon applique directement l'unique saveur disponible. */
  function completerBoisson(ligne: LignePanier) {
    if (saveurs.length > 1) {
      setLigneCorrectionBoisson(ligne);
      return;
    }
    appliquerBoisson(ligne.id, saveurs[0]?.nom ?? null);
  }

  /** Symétrique de `appliquerBoisson` : repasse une ligne en "Sans boisson" sans recomposer toute la formule. */
  function retirerBoisson(id: string) {
    if (enModeGroupe) {
      setPlats((precedent) =>
        precedent.map((plat) => ({
          ...plat,
          lignes: plat.lignes.map((l) => (l.id === id ? { ...l, sansBoisson: true, boissonIncluse: null } : l)),
        }))
      );
      return;
    }
    setPanierSimple((precedent) =>
      precedent.map((l) => (l.id === id ? { ...l, sansBoisson: true, boissonIncluse: null } : l))
    );
  }

  /**
   * Avance au plat suivant : si un plat existe déjà après l'actif (ex.
   * après un retour en arrière via "Plat précédent"), on y navigue tel
   * quel ; sinon on en crée un nouveau. Dans les deux cas, le plat quitté
   * doit d'abord atteindre le seuil minimum.
   */
  function platSuivant() {
    if (totalPlat(platActif) < SEUIL_MINIMUM_PLAT) {
      setErreurPlat(`Ce plat doit atteindre au moins ${SEUIL_MINIMUM_PLAT}€ pour être validé — ajoutez un accompagnement ou une boisson.`);
      return;
    }
    setErreurPlat(null);
    const index = plats.findIndex((p) => p.id === platActifId);
    if (index !== -1 && index < plats.length - 1) {
      const suivant = plats[index + 1];
      setPlatActifId(suivant.id);
      setPlatDeplie(suivant.id);
      return;
    }
    setPlats((precedent) => {
      const nouveau = platVide(precedent.length + 1);
      setPlatActifId(nouveau.id);
      setPlatDeplie(nouveau.id);
      return [...precedent, nouveau];
    });
  }

  /** Revient au plat juste avant l'actif, pour le corriger sans attendre la vue panier finale — jamais bloqué par le seuil (on ne fait que naviguer, pas fermer). */
  function platPrecedent() {
    const index = plats.findIndex((p) => p.id === platActifId);
    if (index <= 0) return;
    setErreurPlat(null);
    const precedent = plats[index - 1];
    setPlatActifId(precedent.id);
    setPlatDeplie(precedent.id);
  }

  /** Rouvre un plat déjà "fermé" comme cible des prochains ajouts, tout en conservant son contenu existant. */
  function modifierPlat(platId: string) {
    setErreurPlat(null);
    setPlatActifId(platId);
    setPlatDeplie(platId);
  }

  function modifierPourQuiPlat(platId: string, valeur: string) {
    setPlats((precedent) => precedent.map((p) => (p.id === platId ? { ...p, pourQui: valeur } : p)));
  }

  function supprimerPlat(platId: string) {
    setPlats((precedent) => {
      if (precedent.length <= 1) return precedent;
      const suivant = precedent.filter((p) => p.id !== platId);
      if (platActifId === platId) setPlatActifId(suivant[suivant.length - 1].id);
      return suivant;
    });
  }

  async function rechercherClient(silencieux = false) {
    if (!telephone.trim()) return;
    const telephoneComplet = normaliserTelephone(telephone);
    if (!telephoneComplet) {
      // En automatique (frappe en cours), un numéro pas encore complet est
      // normal et ne doit jamais afficher d'erreur — seul le clic manuel sur
      // 🔍 le signale.
      if (!silencieux) setErreur("Numéro de téléphone invalide — vérifie que tu l'as bien saisi (ex: 0639123456).");
      return;
    }
    setRechercheEnCours(true);
    setClientInfo(null);
    setNbTamponsAUtiliser(0);
    try {
      const reponse = await fetch(`/api/caisse/clients?telephone=${encodeURIComponent(telephoneComplet)}`);
      const data = await reponse.json();
      if (!reponse.ok) {
        setErreur(data.error ?? "Numéro invalide.");
        return;
      }
      setClientInfo(data);
      setErreur(null);
      // Préremplit identité/email pour un client déjà connu — jamais
      // n'écrase une saisie déjà commencée par la caissière.
      if (data.existe) {
        if (!prenom.trim() && data.prenom) setPrenom(data.prenom);
        if (!nom.trim() && data.nom) setNom(data.nom);
        if (!email.trim() && data.email) setEmail(data.email);
      }
    } finally {
      setRechercheEnCours(false);
    }
  }

  // Recherche automatique dès qu'un numéro complet et valide est saisi —
  // ne plus dépendre du clic sur 🔍 (facilement oublié pendant un coup de
  // feu, cf. retour du 2026-10-20 : coordonnées et tampons d'un client déjà
  // enregistré non récupérés faute d'avoir cliqué). Débounce 400ms pour ne
  // pas lancer une requête à chaque chiffre tapé ; le bouton 🔍 reste
  // disponible pour relancer manuellement (ex: après correction du numéro).
  useEffect(() => {
    const telephoneComplet = normaliserTelephone(telephone);
    if (!telephoneComplet || telephoneComplet === dernierTelephoneAutoRecherche.current) return;
    const delai = setTimeout(() => {
      dernierTelephoneAutoRecherche.current = telephoneComplet;
      rechercherClient(true);
    }, 400);
    return () => clearTimeout(delai);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- volontairement sur `telephone` seul, cf. commentaire ci-dessus.
  }, [telephone]);

  /** Vérifications communes à l'encaissement et à la modification — jamais de commande groupée sous le seuil, ni de plat sous 5€. */
  function validerPanierAvantEnvoi(): string | null {
    if (enModeGroupe && nbPlatsValides < SEUIL_MINIMUM_GROUPE) {
      return "Ajoutez au moins 2 plats pour une commande groupée, ou repassez en commande simple.";
    }
    if (enModeGroupe) {
      const platsValides = plats.filter((p) => p.lignes.length > 0);
      const indexPlatSousLeSeuil = platsValides.findIndex((p) => totalPlat(p) < SEUIL_MINIMUM_PLAT);
      if (indexPlatSousLeSeuil !== -1) {
        return `Plat ${indexPlatSousLeSeuil + 1} : doit atteindre au moins ${SEUIL_MINIMUM_PLAT}€ pour être validé — ajoutez un accompagnement ou une boisson.`;
      }
    }
    return null;
  }

  /** Même transformation panier → payload pour la création (POST) et la modification (PATCH) — seule la requête HTTP diffère ensuite. */
  function construireLignesPayload() {
    return enModeGroupe
      ? plats.flatMap((plat, index) =>
          plat.lignes.map((l) => ({
            produitId: l.produit.id,
            quantite: l.quantite,
            viandes: l.viandes,
            sauces: l.sauces,
            saveurs: l.saveurs,
            boissonIncluse: l.boissonIncluse,
            sansBoisson: l.sansBoisson,
            sansSauce: l.sansSauce === true,
            saladeOption: l.saladeOption === true,
            prixSaisi: l.prixSaisi,
            saladeIncluse: l.saladeIncluse,
            accompagnementsInclus: l.accompagnementsInclus,
            quantiteSuggeree: l.quantiteSuggeree,
            viandesSupplementaires: l.viandesSupp,
            saucesSupplementaires: l.saucesSupp,
            oignonsFrits: l.oignonsFrits === true ? true : undefined,
            platIndex: index,
            pourQui: plat.pourQui.trim() || null,
          }))
        )
      : panierSimple.map((l) => ({
          produitId: l.produit.id,
          quantite: l.quantite,
          viandes: l.viandes,
          sauces: l.sauces,
          saveurs: l.saveurs,
          boissonIncluse: l.boissonIncluse,
          sansBoisson: l.sansBoisson,
            sansSauce: l.sansSauce === true,
            saladeOption: l.saladeOption === true,
          prixSaisi: l.prixSaisi,
          saladeIncluse: l.saladeIncluse,
          accompagnementsInclus: l.accompagnementsInclus,
          quantiteSuggeree: l.quantiteSuggeree,
          viandesSupplementaires: l.viandesSupp,
          saucesSupplementaires: l.saucesSupp,
          oignonsFrits: l.oignonsFrits === true ? true : undefined,
          platIndex: null,
          pourQui: null,
        }));
  }

  /**
   * "Mixte" n'est jamais stocké sur une ligne de paiement individuelle —
   * seulement sur `commandes.mode_paiement`. On ne demande que la part
   * espèces ; la part carte se déduit du total, jamais saisie à la main
   * (évite tout écart d'arrondi entre les deux montants).
   */
  function construirePaiementsMixte(total: number): { mode: ModePaiement; montant: number }[] | null {
    const especes = Number(montantEspecesMixte.replace(",", "."));
    if (!Number.isFinite(especes) || especes < 0 || especes > total) {
      setErreur("Montant espèces invalide.");
      return null;
    }
    const cb = Math.round((total - especes) * 100) / 100;
    const paiements: { mode: ModePaiement; montant: number }[] = [];
    if (especes > 0) paiements.push({ mode: "especes", montant: especes });
    if (cb > 0) paiements.push({ mode: "cb", montant: cb });
    if (paiements.length === 0) {
      setErreur("Renseigne au moins un montant.");
      return null;
    }
    return paiements;
  }

  /**
   * Bloque l'encaissement tant que la caissière n'a pas saisi ce que le
   * client lui a donné en espèces — c'est justement le but du champ
   * "Reçu du client" : si on le laisse facultatif, personne ne s'en sert et
   * le calcul mental reste nécessaire. Pour "mixte", seule la part espèces
   * compte (la part CB n'a pas de monnaie à rendre).
   *
   * Jamais quand ce n'est pas encaissé tout de suite (livraison, commande
   * à l'avance, ou "Valider sans encaisser" choisi explicitement) : le mode
   * de paiement choisi ici n'est alors qu'une déclaration, rien n'est
   * remis à la caissière à cette étape.
   */
  function validerMontantRecuEspeces(): boolean {
    if (!encaisserEffectif) return true;
    if (modePaiement !== "especes" && modePaiement !== "mixte") return true;
    const du = modePaiement === "mixte" ? Number(montantEspecesMixte.replace(",", ".")) || 0 : totalApresRemises;
    if (du <= 0) return true;
    const recu = Number(montantRecuEspeces.replace(",", "."));
    if (!montantRecuEspeces.trim() || !Number.isFinite(recu)) {
      setErreur("Indique le montant reçu du client en espèces.");
      return false;
    }
    if (recu < du) {
      setErreur(`Montant insuffisant, il manque ${(du - recu).toFixed(2)} €.`);
      return false;
    }
    return true;
  }

  /**
   * Optionnel en caisse (contrairement au site public) — jamais bloquant
   * pour un encaissement rapide au comptoir. `null` = pas saisi (laisse
   * l'email déjà enregistré sur ce numéro tel quel) ; seule une saisie non
   * vide mais invalide bloque.
   */
  function validerEmailSaisi(): { email: string | null } | null {
    const saisie = email.trim();
    if (!saisie) {
      return { email: null };
    }
    const normalise = normaliserEmail(saisie);
    if (!normalise) {
      setErreur("Adresse email invalide.");
      return null;
    }
    return { email: normalise };
  }

  async function encaisser() {
    if (panierActuel.length === 0) return;
    const erreurValidation = validerPanierAvantEnvoi();
    if (erreurValidation) {
      setErreur(erreurValidation);
      return;
    }
    if (!canal) {
      setErreur("Choisis comment le client récupère sa commande : sur place, à emporter ou en livraison.");
      return;
    }
    const telephoneComplet = normaliserTelephone(telephone);
    if (!telephoneComplet) {
      setErreur("Numéro de téléphone invalide — vérifie que tu l'as bien saisi (ex: 0639123456).");
      return;
    }
    const resultatEmail = validerEmailSaisi();
    if (!resultatEmail) return;
    let paiementsMixte: { mode: ModePaiement; montant: number }[] | undefined;
    if (modePaiement === "mixte") {
      const resultat = construirePaiementsMixte(totalApresRemises);
      if (!resultat) return;
      paiementsMixte = resultat;
    }
    if (!validerMontantRecuEspeces()) return;
    setEnvoiEnCours(true);
    setErreur(null);
    try {
      const lignesPayload = construireLignesPayload();

      const reponse = await fetch("/api/caisse/commandes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          canal,
          modePaiement,
          paiements: paiementsMixte,
          clientTelephone: telephoneComplet,
          nbTampons: nbTamponsEffectif,
          boissonOfferteSaveurs: nbBoissonsOffertes > 0 ? boissonOfferteSaveurs.slice(0, nbBoissonsOffertes) : undefined,
          canetteOfferteSaveurs: nbCanettesOffertes > 0 ? canetteOfferteSaveurs.slice(0, nbCanettesOffertes) : undefined,
          date: dateCommande,
          encaisserMaintenant: encaisserEffectif,
          creneauHeure,
          nom: nom.trim(),
          prenom: prenom.trim(),
          email: resultatEmail.email,
          adresse: canal === "livraison" ? adresse.trim() : undefined,
          zone: canal === "livraison" ? zone : undefined,
          lignes: lignesPayload,
          imprimerTicketClient: imprimerTicketClient ?? true,
          profil: profilCaisse ?? undefined,
          modePrise: modePrise ?? undefined,
        }),
      });
      const data = await reponse.json();
      if (!reponse.ok) {
        setErreur(
          reponse.status === 401
            ? "Tu as été déconnecté (session expirée). Recharge la page et retape ton code : ta commande est gardée."
            : (data.error ?? "Échec de l'encaissement.")
        );
        // Recharge la carte (sans toucher au panier) : un plat épuisé entre-temps apparaît grisé.
        if (reponse.status === 400) router.refresh();
        return;
      }
      setConfirmation({ commandeId: data.commandeId, montant: data.montant, canal, encaisse: encaisserEffectif });

      // Impression désormais entièrement gérée côté serveur : l'imprimante
      // va elle-même chercher cette commande via Server Direct Print dans
      // les secondes qui suivent (cf. lib/caisse/nouvelles-commandes.ts,
      // app/api/print/epson/[token]) — plus aucun appel depuis le
      // navigateur, plus de dépendance au relais local.
      reinitialiserFormulaire();
    } catch {
      setErreur("Erreur réseau, réessaie.");
    } finally {
      setEnvoiEnCours(false);
    }
  }

  /**
   * Enregistre les modifications d'une commande existante (PATCH). Le canal
   * peut changer (sauf vers "livraison" depuis un canal déjà payé, verrouillé
   * côté UI et revérifié côté serveur) ; la récompense fidélité, elle,
   * reste toujours hors payload (jamais togglable via une modification, cf.
   * lib/caisse/modification.ts). Pas d'impression ni d'écran de confirmation
   * avec ticket : on revient simplement sur /commandes une fois enregistré.
   */
  async function enregistrerModification() {
    if (!commandeExistante || panierActuel.length === 0) return;
    const erreurValidation = validerPanierAvantEnvoi();
    if (erreurValidation) {
      setErreur(erreurValidation);
      return;
    }
    if (!canal) {
      setErreur("Choisis comment le client récupère sa commande : sur place, à emporter ou en livraison.");
      return;
    }
    const telephoneComplet = normaliserTelephone(telephone);
    if (!telephoneComplet) {
      setErreur("Numéro de téléphone invalide — vérifie que tu l'as bien saisi (ex: 0639123456).");
      return;
    }
    const resultatEmail = validerEmailSaisi();
    if (!resultatEmail) return;
    let paiementsMixte: { mode: ModePaiement; montant: number }[] | undefined;
    if (modePaiement === "mixte") {
      const resultat = construirePaiementsMixte(totalApresRemises);
      if (!resultat) return;
      paiementsMixte = resultat;
    }
    if (!validerMontantRecuEspeces()) return;
    setEnvoiEnCours(true);
    setErreur(null);
    try {
      const lignesPayload = construireLignesPayload();

      const reponse = await fetch("/api/caisse/commandes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          commandeId: commandeExistante.id,
          canal,
          modePaiement,
          paiements: paiementsMixte,
          clientTelephone: telephoneComplet,
          boissonOfferteSaveurs: nbBoissonsOffertes > 0 ? boissonOfferteSaveurs.slice(0, nbBoissonsOffertes) : undefined,
          canetteOfferteSaveurs: nbCanettesOffertes > 0 ? canetteOfferteSaveurs.slice(0, nbCanettesOffertes) : undefined,
          date: dateCommande,
          creneauHeure,
          nom: nom.trim(),
          prenom: prenom.trim(),
          email: resultatEmail.email,
          adresse: canal === "livraison" ? adresse.trim() : undefined,
          zone: canal === "livraison" ? zone : undefined,
          lignes: lignesPayload,
        }),
      });
      const data = await reponse.json();
      if (!reponse.ok) {
        setErreur(data.error ?? "Échec de la modification.");
        if (reponse.status === 400) router.refresh();
        return;
      }
      terminerModification();
    } catch {
      setErreur("Erreur réseau, réessaie.");
    } finally {
      setEnvoiEnCours(false);
    }
  }

  if (confirmation) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
        <p className="text-2xl font-bold text-gray-900">
          {confirmation.encaisse ? "Commande encaissée ✅" : "Commande enregistrée ✅"}
        </p>
        <p className="text-gray-600">
          {confirmation.encaisse
            ? `Montant : ${confirmation.montant.toFixed(2)} €`
            : confirmation.canal === "livraison"
              ? `À encaisser au retour du livreur : ${confirmation.montant.toFixed(2)} €`
              : `À encaisser plus tard : ${confirmation.montant.toFixed(2)} €`}
        </p>
        <button
          onClick={() => setConfirmation(null)}
          className="rounded bg-[#8B2020] px-4 py-2 text-sm font-semibold text-white"
        >
          Nouvelle commande
        </button>
      </div>
    );
  }

  /** Rendu d'une ligne de panier — identique en mode comptoir/simple et à l'intérieur d'un plat déplié en mode groupé. */
  function ligneJsx(l: LignePanier) {
    return (
      <li key={l.id} className="text-sm">
        <div className="flex items-center justify-between">
          <span className="text-gray-900">{l.produit.nom}</span>
          <span className="flex items-center gap-3">
            {ligneModifiable(l) && (
              <button type="button" onClick={() => modifierLigne(l)} className="text-sm font-bold text-[#1E3A8A] underline">
                ✎ Modifier
              </button>
            )}
            <button onClick={() => retirerLigne(l.id)} className="text-gray-600 hover:text-gray-700">
              ✕
            </button>
          </span>
        </div>
        {l.viandes.length > 0 && <div className="text-xs text-gray-700">{l.viandes.join(", ")}</div>}
        {l.saveurs.length > 0 && <div className="text-xs text-gray-700">{l.saveurs.join(", ")}</div>}
        {l.sauces.length > 0 && <div className="text-xs text-gray-600">Sauces : {l.sauces.join(", ")}</div>}
        {l.sansSauce === true && <div className="text-xs font-semibold text-gray-700">Sans sauce</div>}
        {(l.viandesSupp?.length ?? 0) > 0 && (
          <div className="text-xs font-bold text-[#8B2020]">+ Viande en plus : {(l.viandesSupp ?? []).join(", ")}</div>
        )}
        {(l.saucesSupp?.length ?? 0) > 0 && (
          <div className="text-xs font-bold text-[#8B2020]">+ Sauce en plus : {(l.saucesSupp ?? []).join(", ")}</div>
        )}
        {l.oignonsFrits === true && <div className="text-xs font-bold text-[#8B2020]">+ Oignons frits</div>}
        {l.saladeOption === true && <div className="text-xs text-gray-600">+ Salade (+{(l.produit.saladePrixOption ?? 0).toFixed(2)} €)</div>}
        {l.boissonIncluse && (
          <div className="text-xs text-gray-600">
            <div>Boisson incluse : {l.boissonIncluse}</div>
            {!boissonObligatoire(l.produit.nom) && l.produit.canetteIncluse && (
              <button
                type="button"
                onClick={() => retirerBoisson(l.id)}
                className="mt-0.5 text-orange-600 underline decoration-dotted"
              >
                − Retirer la boisson (-{MONTANT_REDUCTION_SANS_BOISSON.toFixed(2)} €)
              </button>
            )}
          </div>
        )}
        {l.sansBoisson && (
          <div className="text-xs font-semibold text-orange-600">
            <div>Sans boisson (-{MONTANT_REDUCTION_SANS_BOISSON.toFixed(2)} €)</div>
            <button
              type="button"
              onClick={() => completerBoisson(l)}
              className="mt-0.5 underline decoration-dotted"
            >
              + Ajouter la boisson (+{MONTANT_REDUCTION_SANS_BOISSON.toFixed(2)} €)
            </button>
          </div>
        )}
        {l.accompagnementsInclus.length > 0 && (
          <div className="text-xs text-gray-600">
            Accompagnement : {l.accompagnementsInclus.map(nomSansMultiplicateur).join(" + ")}
          </div>
        )}
        {l.saladeIncluse !== null && (
          <div className="text-xs text-gray-600">{l.saladeIncluse ? "Avec salade" : "Sans salade"}</div>
        )}
        {piecesParPaquet(l.produit.nom) > 1 && (
          <div className="text-xs text-gray-600">
            = {l.quantite * piecesParPaquet(l.produit.nom)}{" "}
            {nomPluriel(nomSansMultiplicateur(l.produit.nom).toLowerCase(), l.quantite * piecesParPaquet(l.produit.nom))}{" "}
            au total
          </div>
        )}
        <div className="mt-1 flex items-center gap-2">
          <button
            onClick={() => modifierQuantite(l.id, -1)}
            className="rounded border border-gray-300 px-2 text-gray-700"
          >
            -
          </button>
          <span className="text-gray-900">{l.quantite}</span>
          <button
            onClick={() => modifierQuantite(l.id, 1)}
            className="rounded border border-gray-300 px-2 text-gray-700"
          >
            +
          </button>
          <span className="ml-auto font-medium text-gray-900">{(prixLigne(l) * l.quantite).toFixed(2)} €</span>
        </div>
      </li>
    );
  }

  return (
    <div className={`space-y-4 ${modeCommande !== null ? (enModeGroupe ? "pb-56" : "pb-32") : ""}`}>
      {!enModeEdition && commandesEnAttente.length > 0 && (
        <div className="rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 p-3">
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-700">
            {commandesEnAttente.length} commande{commandesEnAttente.length > 1 ? "s" : ""} en attente
          </p>
          <div className="flex flex-wrap gap-2">
            {commandesEnAttente.map((c) => (
              <div key={c.id} className="flex items-stretch overflow-hidden rounded-2xl border border-[#8B2020] bg-white">
                <button type="button" onClick={() => reprendreCommande(c.id)} className="px-3 py-1.5 text-left text-[#8B2020]">
                  <span className="block text-sm font-semibold">▶ {c.libelle}</span>
                  <span className="block text-xs font-normal text-gray-600">{resumeEnAttente(c)}</span>
                </button>
                <button
                  type="button"
                  aria-label={`Supprimer la commande en attente ${c.libelle}`}
                  onClick={() => supprimerEnAttente(c)}
                  className="border-l border-[#8B2020]/30 px-3 text-lg font-bold text-gray-700 active:bg-gray-100"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {modeCommande === null ? (
        <div className="space-y-3 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
          <p className="text-center font-semibold text-gray-900">Le client commande pour lui, ou pour un groupe ?</p>
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => setModeCommande("simple")}
              className="bouton-choix-mode rounded py-3 text-sm font-bold uppercase text-white"
              style={{ backgroundColor: VERT }}
            >
              Commande simple
            </button>
            <button
              onClick={() => setModeCommande("groupee")}
              className="bouton-choix-mode rounded bg-[#8B2020] py-3 text-sm font-bold uppercase text-white"
              style={{ animationDelay: "0.3s" }}
            >
              Commande groupée
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {enModeEdition ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between rounded-lg border border-[#8B2020] bg-[#8B2020]/5 px-3 py-2">
                <p className="text-sm font-semibold text-[#8B2020]">
                  ✏️ Modification de la commande n°{commandeExistante.numero}
                </p>
                <button
                  type="button"
                  onClick={() => terminerModification()}
                  className="text-sm font-semibold text-gray-700 underline"
                >
                  Annuler la modification
                </button>
              </div>
              {articlesDisparus.length > 0 && (
                <p className="rounded-lg border border-orange-400 bg-orange-50 px-3 py-2 text-sm text-orange-700">
                  ⚠️ {articlesDisparus.length > 1 ? "Ces articles ne sont" : "Cet article n'est"} plus dans la carte
                  et {articlesDisparus.length > 1 ? "ont" : "a"} été retiré{articlesDisparus.length > 1 ? "s" : ""} du
                  panier : {articlesDisparus.join(", ")}. Ajoute un équivalent si besoin avant d&apos;enregistrer.
                </p>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={retourChoixMode}
              className="text-sm font-semibold text-gray-700 underline"
            >
              ← Changer de mode ({enModeGroupe ? "commande groupée" : "commande simple"})
            </button>
          )}

          <div className="space-y-6">
          <div className="space-y-6">
            {(() => {
              const parKey = new Map(sections.map((s) => [s.key, s]));
              const tacos = parKey.get("tacos");
              const barquettes = parKey.get("barquettes");
              const bowls = parKey.get("bowls");
              const grillade = parKey.get("grillade");
              const accompagnement = parKey.get("accompagnement");
              const boisson = parKey.get("boisson");

              // Même principe que sur /commander : deux sections côte à
              // côte pour que la caissière voie tout d'un coup d'œil.
              // grid-cols-1 : les listes compactes (+/-) tronquent les noms
              // en 2 colonnes sur petit écran, contrairement aux grandes
              // cartes Tacos/Barquettes — 2 colonnes à partir de sm:.
              const groupesBoisson = [
    ...FAMILLES_BOISSON.map((f) => ({
      cle: `boisson-${f.valeur}`,
      titre: f.libelle,
      produits: boisson?.produits.filter((p) => p.familleBoisson === f.valeur) ?? [],
    })),
    {
      cle: "boisson-autres",
      titre: "Autres boissons",
      produits: boisson?.produits.filter((p) => !p.familleBoisson) ?? [],
    },
  ].filter((g) => g.produits.length > 0);

              const onglets: { cle: string; titre: string; contenu: React.ReactNode }[] = [];
              if (grillade || accompagnement)
                onglets.push({
                  cle: "grillades",
                  titre: "Grillades & acc.",
                  contenu: (
                    <div className={grillade && accompagnement ? "grid grid-cols-1 gap-3 sm:grid-cols-2" : ""}>
                      {grillade && afficherSection(grillade)}
                      {accompagnement && afficherSection(accompagnement)}
                    </div>
                  ),
                });
              const menus = parKey.get("menus");
              if (tacos || menus)
                onglets.push({
                  cle: "tacos",
                  titre: "Tacos & Menu étudiant",
                  contenu: (
                    <div className="space-y-6">
                      {tacos && afficherSection(tacos)}
                      {menus && afficherSection(menus)}
                    </div>
                  ),
                });
              if (barquettes || bowls)
                onglets.push({
                  cle: "barquettes",
                  titre: "Barquettes & Bowls",
                  contenu: (
                    <div className="space-y-6">
                      {barquettes && afficherSection(barquettes)}
                      {bowls && afficherSection(bowls)}
                    </div>
                  ),
                });
              const platDuJour = parKey.get("plat_du_jour");
              if (platDuJour) onglets.push({ cle: "plats", titre: "Plats du jour", contenu: afficherSection(platDuJour) });
              const petitDej = parKey.get("petit_dejeuner");
              if (petitDej) onglets.push({ cle: "petit_dej", titre: "Petit déj.", contenu: afficherSection(petitDej) });
              if (boisson)
                onglets.push({
                  cle: "boissons",
                  titre: "Boissons",
                  contenu: (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {groupesBoisson.map((g) => afficherGroupeAjoutDirect(g.produits, g.cle, g.titre))}
                    </div>
                  ),
                });
              const actif = onglets.find((o) => o.cle === ongletCaisse) ?? onglets[0];

              return (
                <>
                  <div className="flex gap-2">
                    {onglets.map((o) => (
                      <button
                        key={o.cle}
                        type="button"
                        onClick={() => setOngletCaisse(o.cle)}
                        className={`flex-1 rounded-xl border-2 px-2 py-3 text-center text-sm font-extrabold leading-tight sm:text-base ${
                          actif?.cle === o.cle ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-400 bg-white text-gray-900"
                        }`}
                      >
                        {o.titre}
                      </button>
                    ))}
                  </div>
                  {actif?.contenu}
                </>
              );
            })()}
          </div>

          <div id="panier-caisse" className="grid grid-cols-1 gap-4 rounded-lg border border-gray-200 bg-white p-4 shadow-sm md:grid-cols-2 xl:grid-cols-3">
            {/* Colonne 1 : le panier */}
            <div className="space-y-4">
            <p className="text-sm text-gray-700">Caissier·e : {nomEmploye}</p>

            {enModeGroupe && (
              <div className="rounded-lg border border-[#8B2020] p-3">
                <p className="text-sm font-semibold text-gray-900">
                  Plat actif :{" "}
                  <span className="text-[#8B2020]">
                    Plat {plats.findIndex((p) => p.id === platActifId) + 1}
                  </span>
                  {platActif.pourQui ? ` (${platActif.pourQui})` : ""}
                </p>
                <div className="mt-2"><MessageErreur message={erreurPlat} /></div>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={platPrecedent}
                    disabled={plats.findIndex((p) => p.id === platActifId) <= 0}
                    className="flex-1 rounded border border-gray-300 py-2 text-sm font-semibold text-gray-700 disabled:opacity-40"
                  >
                    ← Plat précédent
                  </button>
                </div>
              </div>
            )}

            <div>
              <h3 className="font-semibold text-gray-900">Panier</h3>

              {!enModeGroupe ? (
                <>
                  {panierSimple.length === 0 && <p className="mt-2 text-sm text-gray-600">Vide.</p>}
                  <ul className="mt-2 space-y-2">{panierSimple.map(ligneJsx)}</ul>
                </>
              ) : (
                <>
                  {panierActuel.length === 0 && <p className="mt-2 text-sm text-gray-600">Vide.</p>}
                  <ul className="mt-2 space-y-2">
                    {plats.map((plat, index) => {
                      if (plat.lignes.length === 0) return null;
                      const totalPlat = plat.lignes.reduce((acc, l) => acc + prixLigne(l) * l.quantite, 0);
                      const nbArticlesPlat = plat.lignes.reduce((acc, l) => acc + l.quantite, 0);
                      const deplie = platDeplie === plat.id;
                      return (
                        <li key={plat.id} className="rounded-lg border border-gray-200 bg-gray-50 p-2">
                          <button
                            type="button"
                            onClick={() => setPlatDeplie(deplie ? null : plat.id)}
                            className="flex w-full items-center justify-between gap-2 text-left text-sm font-semibold text-gray-900"
                          >
                            <span>
                              Plat {index + 1}
                              {plat.pourQui ? ` — ${plat.pourQui}` : ""} — {nbArticlesPlat} article
                              {nbArticlesPlat > 1 ? "s" : ""} — {totalPlat.toFixed(2)} €
                            </span>
                            <span className="text-gray-600">{deplie ? "▲" : "▼"}</span>
                          </button>

                          {deplie && (
                            <div className="mt-2 space-y-2 border-t border-gray-200 pt-2">
                              <input
                                value={plat.pourQui}
                                onChange={(e) => modifierPourQuiPlat(plat.id, e.target.value)}
                                placeholder="Pour qui ? (optionnel)"
                                className="w-full rounded border border-gray-200 bg-white px-2 py-1 text-xs text-gray-700"
                              />
                              <ul className="space-y-2">{plat.lignes.map(ligneJsx)}</ul>
                              <div className="flex items-center gap-3">
                                {platActifId !== plat.id && (
                                  <button
                                    type="button"
                                    onClick={() => modifierPlat(plat.id)}
                                    className="text-xs font-semibold text-[#8B2020] underline"
                                  >
                                    Modifier
                                  </button>
                                )}
                                {plats.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => supprimerPlat(plat.id)}
                                    className="text-xs text-red-500 underline"
                                  >
                                    Supprimer ce plat
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>

                  {nbPlatsValides > 0 && nbPlatsValides < SEUIL_MINIMUM_GROUPE && (
                    <p className="texte-alerte-pulsant mt-2 text-sm font-bold text-[#8B2020]">
                      Plus qu&apos;un plat pour valider la commande groupée.
                    </p>
                  )}
                </>
              )}

              {/* Progression vers priorité/boisson(s) offerte(s) — commune aux deux modes
                  depuis le 2026-10-14 (avant, invisible en mode simple même à montant
                  largement suffisant, ex: 90€ de grillades jamais reconnues). */}
              {nbArticles > 0 &&
                (nbBoissonsOffertes > 0 ? (
                  <p className="mt-2 text-sm font-bold text-[#2D5A27]">
                    🎁 {nbBoissonsOffertes} boisson{nbBoissonsOffertes > 1 ? "s" : ""} 2L offerte
                    {nbBoissonsOffertes > 1 ? "s" : ""} activée{nbBoissonsOffertes > 1 ? "s" : ""} !
                  </p>
                ) : null)}
              {nbArticles > 0 && (
                <div className="mt-2 rounded-lg border-2 border-[#2D5A27] bg-white p-2">
                  <p className="text-sm font-extrabold text-gray-900">
                    {viseBoisson2L
                      ? `Plus que ${resteProchaineBoisson.toFixed(2).replace(".", ",")} € : ${nbBoissonsOffertes > 0 ? "une autre" : "une"} boisson 2 L offerte`
                      : `Ajoute encore ${resteProchainPoint.toFixed(2).replace(".", ",")} € : +1 point de fidélité`}
                  </p>
                  {pointsGagnesCommande > 0 && (
                    <p className="mt-0.5 text-sm font-bold text-[#2D5A27]">
                      🎁 +{pointsGagnesCommande} point{pointsGagnesCommande > 1 ? "s" : ""} de fidélité avec cette commande
                    </p>
                  )}
                </div>
              )}
              {nbArticles > 0 && (accompagnementsSuggeres.length > 0 || (produitCanetteRapide && saveurs.length > 0)) && (
                <div className="mt-3 rounded-xl border-4 border-[#8B2020] bg-[#FFF1E0] p-3">
                  <button type="button" onClick={() => setEtAvecCaOuvert((v) => !v)} aria-expanded={etAvecCaOuvert} className="flex w-full items-center justify-between gap-2 text-left">
                    <span className="text-xl font-extrabold leading-tight" style={{ color: ROUGE }}>
                      Et avec ça ?
                      <span className="ml-2 text-xs font-semibold text-gray-800">frites, ailes, canette… ajout en un clic</span>
                    </span>
                    <span className="text-sm font-extrabold text-gray-900">{etAvecCaOuvert ? "▲" : "▼"}</span>
                  </button>
                  {etAvecCaOuvert && (<div>
                  {enModeGroupe && (
                    <div className="mt-2 rounded-lg border-2 border-[#1E3A8A] bg-white p-2">
                      <p className="text-xs font-extrabold uppercase tracking-wide text-[#1E3A8A]">① Pour quel plat ?</p>
                      <div className="mt-1 grid grid-cols-2 gap-2">
                        {plats.map((plat, i) => (
                          <button
                            key={plat.id}
                            type="button"
                            onClick={() => setPlatEtAvecCaId(plat.id)}
                            className={`rounded-lg border-2 px-2 py-2 text-sm font-extrabold ${
                              platEtAvecCaCible?.id === plat.id
                                ? "border-[#1E3A8A] bg-[#1E3A8A] text-white"
                                : "border-dashed border-[#1E3A8A] bg-[#EEF2FF] text-[#1E3A8A]"
                            }`}
                          >
                            <span className="block">
                              {platEtAvecCaCible?.id === plat.id ? "✓ " : ""}
                              {plat.pourQui.trim() || `Plat ${i + 1}`}
                            </span>
                            <span className="block text-base">{totalPlat(plat).toFixed(2).replace(".", ",")} €</span>
                          </button>
                        ))}
                      </div>
                      {etAvecCaBloque && <p className="mt-1 text-xs font-bold text-amber-900">Choisis d&apos;abord le plat concerné.</p>}
                    </div>
                  )}
                  {enModeGroupe && (
                    <p className="mt-2 text-xs font-extrabold uppercase tracking-wide" style={{ color: ROUGE }}>
                      ② Que veux-tu ajouter{platEtAvecCaCible ? ` à ${platEtAvecCaCible.pourQui.trim() || `Plat ${plats.indexOf(platEtAvecCaCible) + 1}`}` : ""} ?
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {accompagnementsSuggeres.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        disabled={etAvecCaBloque}
                        onClick={() => ajouterAuPanier(p, [], [], [], null, 1, undefined, null, [], false, false, false, platEtAvecCaCible?.id, true)}
                        className="rounded-full border-2 border-[#8B2020] bg-white px-3 py-2 text-sm font-extrabold text-gray-900 active:scale-95 disabled:opacity-40"
                      >
                        {p.nom} + {(p.prix ?? 0).toFixed(2).replace(".", ",")} €
                        {!viseBoisson2L && (p.prix ?? 0) >= resteProchainPoint ? " · +1 point de fidélité" : ""}
                      </button>
                    ))}
                  </div>
                  {produitCanetteRapide && saveurs.length > 0 && (
                    <>
                      <p className="mt-2 text-xs font-extrabold text-gray-900">
                        Une canette ? + {(produitCanetteRapide.prix ?? 0).toFixed(2).replace(".", ",")} €
                        {!viseBoisson2L && (produitCanetteRapide.prix ?? 0) >= resteProchainPoint ? " · +1 point de fidélité" : ""}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-2">
                        {saveurs.map((sv) => (
                          <button
                            key={sv.id}
                            type="button"
                            disabled={etAvecCaBloque}
                            onClick={() => ajouterAuPanier(produitCanetteRapide, [], [], [sv.nom], null, 1, undefined, null, [], false, false, false, platEtAvecCaCible?.id, true)}
                            className="rounded-full border-2 border-[#8B2020] bg-white px-3 py-2 text-sm font-bold text-gray-900 active:scale-95 disabled:opacity-40"
                          >
                            {sv.nom}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  </div>)}
                </div>
              )}
              {nbCanettesOffertes > 0 && (
                <div
                  id="canette-offerte"
                  className={`mt-2 rounded-lg border-2 p-3 ${
                    canettesOffertesAChoisir > 0 ? "bordure-urgence-clignotante border-red-600 bg-red-50" : "border-[#2D5A27] bg-green-50"
                  }`}
                >
                  <p className={`text-base font-extrabold ${canettesOffertesAChoisir > 0 ? "text-red-700" : "text-[#2D5A27]"}`}>
                    {canettesOffertesAChoisir > 0
                      ? `🎁 À FAIRE : choisis la saveur de la canette offerte${nbCanettesOffertes > 1 ? " (×" + nbCanettesOffertes + ")" : ""}`
                      : `✅ Canette${nbCanettesOffertes > 1 ? "s" : ""} offerte${nbCanettesOffertes > 1 ? "s" : ""} choisie${nbCanettesOffertes > 1 ? "s" : ""}`}
                  </p>
                  <p className={`text-sm font-semibold ${canettesOffertesAChoisir > 0 ? "text-red-700" : "text-gray-800"}`}>
                    {canettesOffertesAChoisir > 0
                      ? `1 canette offerte par tranche de ${montantParCanette(dateCommande)} € payés (offre jusqu'au ${LIBELLE_FIN_OFFRE_CANETTE}) : sans ce choix, impossible de valider.`
                      : `Offre « canette offerte » jusqu'au ${LIBELLE_FIN_OFFRE_CANETTE} (20 € payés = 1 point de fidélité).`}
                  </p>
                  {Array.from({ length: nbCanettesOffertes }, (_, index) => (
                    <div key={index} className="mt-1">
                      {nbCanettesOffertes > 1 && <p className="text-[11px] font-semibold text-gray-700">Canette n°{index + 1}</p>}
                      <div className="mt-0.5 flex flex-wrap gap-1.5">
                        {saveurs.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() =>
                              setCanetteOfferteSaveurs((prev) => {
                                const suivant = [...prev];
                                suivant[index] = s.nom;
                                return suivant;
                              })
                            }
                            className={`rounded-full border px-3 py-2 text-sm font-semibold ${
                              canetteOfferteSaveurs[index] === s.nom ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-300 text-gray-700"
                            }`}
                          >
                            {s.nom}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {nbBoissonsOffertes > 0 && (
                <div
                  id="boisson-offerte"
                  className={`mt-2 rounded-lg border-2 p-3 ${
                    boissonsOffertesAChoisir > 0
                      ? "bordure-urgence-clignotante border-red-600 bg-red-50"
                      : "border-[#2D5A27] bg-green-50"
                  }`}
                >
                  <p className={`text-base font-extrabold ${boissonsOffertesAChoisir > 0 ? "text-red-700" : "text-[#2D5A27]"}`}>
                    {boissonsOffertesAChoisir > 0
                      ? `🎁 À FAIRE : choisis le parfum de la boisson 2L offerte${nbBoissonsOffertes > 1 ? " (×" + nbBoissonsOffertes + ")" : ""}`
                      : "✅ Boisson 2L offerte choisie"}
                  </p>
                  {boissonsOffertesAChoisir > 0 && (
                    <p className="text-sm font-semibold text-red-700">
                      La commande donne droit à une boisson offerte : sans ce choix, impossible de valider.
                    </p>
                  )}
                  {Array.from({ length: nbBoissonsOffertes }, (_, index) => (
                    <div key={index} className="mt-1">
                      {nbBoissonsOffertes > 1 && (
                        <p className="text-[11px] font-semibold text-gray-700">Boisson n°{index + 1}</p>
                      )}
                      <div className="mt-0.5 flex flex-wrap gap-1.5">
                        {parfums2l.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() =>
                              setBoissonOfferteSaveurs((prev) => {
                                const suivant = [...prev];
                                suivant[index] = s.nom;
                                return suivant;
                              })
                            }
                            className={`rounded-full border px-3 py-2 text-sm font-semibold ${
                              boissonOfferteSaveurs[index] === s.nom
                                ? "border-[#8B2020] bg-[#8B2020] text-white"
                                : "border-gray-300 text-gray-700"
                            }`}
                          >
                            {s.nom}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            </div>
            {/* Colonne 2 : le client et le retrait */}
            <div className="space-y-4">
            {!enModeEdition && (
              <div>
                <label className="text-xs font-bold text-gray-900">La commande est prise…</label>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  {(
                    [
                      ["comptoir", "🏪 Au comptoir"],
                      ["telephone", "📞 Par téléphone"],
                    ] as const
                  ).map(([valeur, libelle]) => (
                    <button
                      key={valeur}
                      type="button"
                      onClick={() => setModePrise(valeur)}
                      className={`rounded-lg border-2 py-3 text-base font-extrabold ${
                        modePrise === valeur
                          ? "border-[#8B2020] bg-[#8B2020] text-white"
                          : modePrise === null
                            ? "border-[#8B2020] bg-[#FFF8F0] text-gray-900"
                            : "border-gray-300 bg-white text-gray-900"
                      }`}
                    >
                      {libelle}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="border-t border-gray-200 pt-3 grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs text-gray-700">
                  Prénom{canal === "livraison" ? "" : " (facultatif)"}
                </label>
                <input
                  value={prenom}
                  onChange={(e) => setPrenom(e.target.value)}
                  className="mt-1 w-full rounded border border-gray-300 bg-white p-2 text-sm text-gray-900"
                />
              </div>
              <div>
                <label className="text-xs text-gray-700">Nom (facultatif)</label>
                <input
                  value={nom}
                  onChange={(e) => setNom(e.target.value)}
                  className="mt-1 w-full rounded border border-gray-300 bg-white p-2 text-sm text-gray-900"
                />
              </div>
            </div>

            <div>
              <label className="text-xs text-gray-700">Téléphone</label>
              <div className="mt-1.5 flex gap-2">
                <input
                  value={telephone}
                  onChange={(e) => setTelephone(e.target.value)}
                  placeholder="0639123456"
                  className="w-full rounded border border-gray-300 bg-white p-2 text-sm text-gray-900"
                />
                <button
                  onClick={() => rechercherClient()}
                  disabled={rechercheEnCours}
                  className="rounded border border-gray-300 px-3 text-sm text-gray-700"
                >
                  🔍
                </button>
              </div>
              {clientInfo && (
                <div className="mt-2 text-sm text-gray-700">
                  {clientInfo.existe ? (
                    <>
                      <p className="font-semibold">
                        {messageSoldeFidelite(clientInfo.montantCumule ?? 0, {
                          nombre: (clientInfo.tamponsDisponibles ?? 0) + (clientInfo.tamponsBloques ?? 0),
                          prochaineExpiration: clientInfo.prochaineExpiration ?? null,
                        })}
                      </p>
                      {(clientInfo.tamponsBloques ?? 0) > 0 && (
                        <div className="mt-2 rounded border border-orange-300 bg-orange-50 p-2 text-sm font-bold text-orange-800">
                          🔒 Récompense verrouillée : compte non activé. Le client scanne le QR de son ticket pour confirmer son email, puis la récompense se débloque (pas besoin de le faire au comptoir).
                        </div>
                      )}
                      {(clientInfo.tamponsDisponibles ?? 0) > 0 && (
                        <div className="mt-2 rounded border border-red-300 bg-red-50 p-2 text-sm font-bold text-red-700">
                          <p>
                            🎁 RÉCOMPENSE DISPONIBLE : {(clientInfo.tamponsDisponibles ?? 0) * MONTANT_RECOMPENSE} € — demande au client
                            s&apos;il veut l&apos;utiliser. Réduction à appliquer :
                          </p>
                          <div className="mt-1 flex items-center gap-2 font-normal">
                            <button
                              type="button"
                              onClick={() => setNbTamponsAUtiliser((n) => Math.max(0, n - 1))}
                              disabled={nbTamponsEffectif === 0}
                              className="flex h-7 w-7 items-center justify-center rounded-full border border-red-400 text-red-700 disabled:opacity-30"
                            >
                              -
                            </button>
                            <span className="w-20 text-center">{(nbTamponsEffectif * MONTANT_RECOMPENSE).toFixed(2)} €</span>
                            <button
                              type="button"
                              onClick={() => setNbTamponsAUtiliser((n) => Math.min(maxTamponsUtilisables, n + 1))}
                              disabled={nbTamponsEffectif >= maxTamponsUtilisables}
                              className="flex h-7 w-7 items-center justify-center rounded-full border border-red-400 text-red-700 disabled:opacity-30"
                            >
                              +
                            </button>
                          </div>
                          {total < MONTANT_RECOMPENSE && (
                            <p className="text-xs font-normal text-red-600">
                              Commande d&apos;au moins {MONTANT_RECOMPENSE}€ requise pour utiliser une réduction.
                            </p>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-xs text-gray-700">Nouveau client (sera créé au paiement).</p>
                  )}
                </div>
              )}
              {!enModeEdition && (!clientInfo?.existe || !clientInfo.profil) && (
                <div className="mt-2 rounded-lg border border-gray-300 bg-white">
                  <button type="button" onClick={() => setProfilOuvert((v) => !v)} aria-expanded={profilOuvert} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left">
                    <span className="text-sm font-bold text-gray-900">
                      Profil du client (facultatif)
                      {profilCaisse && <span className="ml-2 text-[#2D5A27]">✓ {PROFILS_CLIENT.find((p) => p.valeur === profilCaisse)?.libelle}</span>}
                    </span>
                    <span className="text-sm font-extrabold text-gray-900">{profilOuvert ? "▲" : "▼"}</span>
                  </button>
                  {profilOuvert && (
                    <div className="px-3 pb-3">
                      <ProfilClientChoix valeur={profilCaisse} onChange={setProfilCaisse} obligatoire={false} titre="Il est…" />
                    </div>
                  )}
                </div>
              )}
              {!clientInfo && <p className="mt-2 text-xs text-gray-700">{MESSAGE_GENERIQUE_FIDELITE} Valables 3 mois.</p>}
            </div>

            <div>
              <label className="text-xs text-gray-700">Email (optionnel)</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={
                  clientInfo?.existe && clientInfo.email ? "Laisse vide pour garder l'email déjà enregistré" : "client@exemple.com"
                }
                className="mt-1 w-full rounded border border-gray-300 bg-white p-2 text-sm text-gray-900"
              />
              {clientInfo?.existe && clientInfo.email && (
                <p className="mt-1 text-xs text-[#2D5A27]">✅ Email déjà enregistré pour ce numéro — laisse vide pour le garder.</p>
              )}
            </div>

            <div className="border-t border-gray-200 pt-3">
              <label className="text-xs text-gray-700">Comment récupérer la commande ?</label>
              <div className={`mt-1 grid grid-cols-3 gap-2 rounded-lg ${canal ? "" : "ring-2 ring-[#8B2020]/40"}`}>
                <button
                  type="button"
                  onClick={() => setCanal("sur_place")}
                  className={`rounded border py-2 text-xs font-bold uppercase disabled:opacity-40 ${
                    canal === "sur_place" ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-300 text-gray-700"
                  }`}
                >
                  Sur place
                </button>
                <button
                  type="button"
                  onClick={() => setCanal("emporter")}
                  className={`rounded border py-2 text-xs font-bold uppercase disabled:opacity-40 ${
                    canal === "emporter" ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-300 text-gray-700"
                  }`}
                >
                  À emporter
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCanal("livraison");
                  }}
                  disabled={!livraisonPossible || livraisonBloqueeParPaiement}
                  className={`rounded border py-2 text-xs font-bold uppercase disabled:opacity-40 ${
                    canal === "livraison" ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-300 text-gray-700"
                  }`}
                >
                  Livraison
                </button>
              </div>
              {!canal && <p className="mt-2 text-xs text-[#8B2020]">👆 Choisis une option avant d&apos;encaisser.</p>}
              {livraisonBloqueeParPaiement && (
                <p className="mt-2 text-xs text-gray-600">
                  Passage à &quot;Livraison&quot; impossible ici (commande déjà payée) — annule et recrée-la si besoin.
                </p>
              )}
              {enModeEdition && canalOriginalEdition === "livraison" && canal !== "livraison" && (
                <p className="mt-2 text-xs text-[#2D5A27]">
                  Le paiement sera encaissé maintenant pour ce nouveau mode de récupération.
                </p>
              )}
              {canal === "livraison" && !minimumAtteint && (
                <p className="mt-2 text-xs text-orange-600">
                  Minimum {minimumLieu.toFixed(2)} € pour la livraison — ajoute des articles ou choisis
                  un autre canal.
                </p>
              )}
            </div>

            {canal === "livraison" && (
              <div className="space-y-3 border-t border-gray-200 pt-3">
                <div>
                  <label className="text-xs text-gray-700">Lieu</label>
                  <select
                    value={TOUS_LES_LIEUX.find((l) => adresse.trim().startsWith(l.nom))?.id ?? ""}
                    onChange={(e) => {
                      const choisi = trouverLieu(e.target.value);
                      // Le lieu remplit l'adresse (modifiable ensuite) ; un village attend sa précision (mairie, CCAS, rue…).
                      setAdresse(choisi ? (choisi.village ? `${choisi.nom} — ` : choisi.nom) : "");
                      // Lieu à créneaux fixes : on retombe sur son premier créneau si l'heure actuelle n'en fait pas partie.
                      if (choisi?.creneaux && !choisi.creneaux.includes(creneauHeure)) setCreneauHeure(choisi.creneaux[0]);
                      // Heure fermée pour ce lieu : on passe à la première heure encore ouverte.
                      const pourCeLieu = sansCreneauxFermes(creneauxProposes, parametres.creneauxFermes, choisi?.id ?? null, parametres.heureFin);
                      if (pourCeLieu.length > 0 && !pourCeLieu.includes(creneauHeure)) setCreneauHeure(prochainCreneauValide(pourCeLieu));
                    }}
                    className="mt-1 w-full rounded border border-gray-300 bg-white p-2 text-sm text-gray-900"
                  >
                    <option value="" disabled>
                      Choisis le lieu…
                    </option>
                    <optgroup label="Lieux principaux">
                      {LIEUX_PRINCIPAUX.map((l) => (
                        <option key={l.id} value={l.id} disabled={parametres.lieuxDesactives.includes(l.id)}>
                          {parametres.lieuxDesactives.includes(l.id) ? `${l.nom} — indisponible` : l.nom}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Villages">
                      {VILLAGES.map((l) => (
                        <option key={l.id} value={l.id} disabled={parametres.lieuxDesactives.includes(l.id)}>
                          {parametres.lieuxDesactives.includes(l.id) ? `${l.nom} — indisponible` : l.nom}
                        </option>
                      ))}
                    </optgroup>
                    {PLAGES.some((l) => lieuOuvert(l, dateMayotteIso())) && (
                    <optgroup label="Plage">
                      {PLAGES.filter((l) => lieuOuvert(l, dateMayotteIso())).map((l) => (
                        <option key={l.id} value={l.id} disabled={parametres.lieuxDesactives.includes(l.id)}>
                          {parametres.lieuxDesactives.includes(l.id) ? `${l.nom} — indisponible` : `${l.nom} (dès ${l.minimum} €)`}
                        </option>
                      ))}
                    </optgroup>
                    )}
                  </select>
                  {parametres.lieuxDesactives.length > 0 && (
                    <p className="mt-1 text-xs font-semibold text-orange-700">Livraison indisponible pour le moment : {nomsLieux(parametres.lieuxDesactives)}.</p>
                  )}
                </div>
                {/* Précision demandée seulement pour un village (mairie, CCAS, rue…) ; une ancienne adresse libre reste visible et modifiable. */}
                {(() => {
                  const lieuChoisi = TOUS_LES_LIEUX.find((l) => adresse.trim().startsWith(l.nom));
                  if (lieuChoisi && !lieuChoisi.village) return null;
                  if (!lieuChoisi && adresse.trim() === "") return null;
                  return (
                    <div>
                      <label className="text-xs text-gray-700">{lieuChoisi ? "Précision (mairie, CCAS, rue…)" : "Adresse"}</label>
                      <input
                        value={adresse}
                        onChange={(e) => setAdresse(e.target.value)}
                        className="mt-1 w-full rounded border border-gray-300 bg-white p-2 text-sm text-gray-900"
                      />
                    </div>
                  );
                })()}
              </div>
            )}

            {/* « Dès que possible » : aujourd'hui, prochain créneau libre (ou le dernier de la journée après la fermeture). */}
            {!enModeEdition && (
              <button
                type="button"
                onClick={() => {
                  const aujourdhuiCreneaux = creneauxPourDate(aujourdHui, parametres.heureDebut, parametres.heureFin);
                  const dernier = genererCreneaux(parametres.heureDebut, parametres.heureFin).at(-1);
                  const liste = aujourdhuiCreneaux.length > 0 ? aujourdhuiCreneaux : dernier ? [dernier] : [];
                  setDateCommande(aujourdHui);
                  setCreneauHeure(prochainCreneauValide(ouvertes(liste)));
                }}
                className={`w-full rounded-xl border-2 px-4 py-3 text-left text-base font-extrabold ${
                  dateCommande === aujourdHui && creneauHeure === prochainCreneauValide(creneauxValides)
                    ? "border-[#8B2020] bg-[#8B2020] text-white"
                    : "border-gray-400 bg-white text-gray-900"
                }`}
              >
                Dès que possible
                <span className="block text-sm font-semibold">Aujourd&apos;hui, prochain créneau ({prochainCreneauValide(creneauxValides) || "—"})</span>
              </button>
            )}

            <DatePicker
              dates={datesAffichees}
              aujourdHui={aujourdHui}
              valeur={dateCommande}
              onChange={changerDate}
              label={canal === "livraison" ? "Date de livraison souhaitée" : "Date de retrait souhaitée"}
            />

            {(() => {
              const lieuCaisse = canal === "livraison" ? TOUS_LES_LIEUX.find((l) => adresse.trim().startsWith(l.nom)) : undefined;
              if (!lieuCaisse?.creneaux) {
                return (
                  <CreneauPicker
                    creneauxValides={creneauxValides}
                    valeur={creneauHeure}
                    onChange={setCreneauHeure}
                    label={canal === "livraison" ? "Créneau de livraison souhaité" : "Heure de passage souhaitée"}
                  />
                );
              }
              // Même créneaux que sur le site pour ce lieu (la caissière garde la main : aucun n'est grisé).
              return (
                <div>
                  <p className="text-xs text-gray-700">Créneau de livraison — {lieuCaisse.nom}</p>
                  <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {lieuCaisse.creneaux.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setCreneauHeure(c)}
                        className={`rounded border-2 px-3 py-3 text-base font-bold ${
                          creneauHeure === c ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-300 text-gray-900"
                        }`}
                      >
                        {libelleCreneauLieu(lieuCaisse, c)}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}

            <div>
              <label className="text-xs text-gray-700">Paiement</label>
              <select
                value={modePaiementChoisi ? modePaiement : ""}
                onChange={(e) => {
                  setModePaiement(e.target.value as ModePaiementCommande);
                  setModePaiementChoisi(true);
                }}
                className={`mt-1 w-full rounded border-2 p-2 text-sm text-gray-900 ${
                  encaisserEffectif && !modePaiementChoisi ? "border-[#8B2020] bg-[#FFF8F0] font-bold" : "border-gray-300 bg-white"
                }`}
              >
                <option value="" disabled>
                  — Choisis : espèces ou carte —
                </option>
                <option value="especes">Espèces</option>
                <option value="cb">Carte (SumUp)</option>
                <option value="mixte">Mixte (espèces + carte)</option>
              </select>
              {modePaiement === "mixte" && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-gray-700">
                  <label className="flex items-center gap-1">
                    Espèces
                    <input
                      value={montantEspecesMixte}
                      onChange={(e) => setMontantEspecesMixte(e.target.value)}
                      inputMode="decimal"
                      placeholder="0.00"
                      className="w-24 rounded border border-gray-300 p-2 text-sm text-gray-900"
                    />
                  </label>
                  <span>
                    Carte :{" "}
                    {Math.max(
                      0,
                      Math.round((totalApresRemises - (Number(montantEspecesMixte.replace(",", ".")) || 0)) * 100) / 100
                    ).toFixed(2)}{" "}
                    € (calculé)
                  </span>
                </div>
              )}
              {encaisserEffectif && (modePaiement === "especes" || modePaiement === "mixte") && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-gray-700">
                  <label className="flex items-center gap-1">
                    Reçu du client (espèces)
                    <input
                      value={montantRecuEspeces}
                      onChange={(e) => setMontantRecuEspeces(e.target.value)}
                      inputMode="decimal"
                      placeholder="0.00"
                      className="w-24 rounded border border-gray-300 p-2 text-sm text-gray-900"
                    />
                  </label>
                  {montantRecuEspeces.trim() &&
                    (() => {
                      const du =
                        modePaiement === "mixte" ? Number(montantEspecesMixte.replace(",", ".")) || 0 : totalApresRemises;
                      const recu = Number(montantRecuEspeces.replace(",", ".")) || 0;
                      const rendu = Math.round((recu - du) * 100) / 100;
                      return rendu >= 0 ? (
                        <span className="font-bold text-[#2D5A27]">Monnaie à rendre : {rendu.toFixed(2)} €</span>
                      ) : (
                        <span className="font-bold text-red-600">Il manque {(-rendu).toFixed(2)} €</span>
                      );
                    })()}
                </div>
              )}
            </div>
            {canal !== null && canal !== "livraison" && (
              <div>
                <label className="text-xs text-gray-700">Quand ce paiement est-il encaissé ?</label>
                {paiementImmediatPossible ? (
                  <div className="mt-1 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setEncaisserMaintenant(true)}
                      className={`rounded border py-2 text-xs font-bold uppercase ${
                        encaisserMaintenant ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-300 text-gray-700"
                      }`}
                    >
                      Maintenant (client présent)
                    </button>
                    <button
                      type="button"
                      onClick={() => setEncaisserMaintenant(false)}
                      className={`rounded border py-2 text-xs font-bold uppercase ${
                        !encaisserMaintenant ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-300 text-gray-700"
                      }`}
                    >
                      Plus tard
                    </button>
                  </div>
                ) : (
                  <p className="mt-1 rounded bg-gray-100 p-2 text-xs text-gray-600">
                    {commandeAvance
                      ? "Commande réservée pour un autre jour : le paiement sera encaissé plus tard."
                      : "Le paiement sera encaissé plus tard."}
                  </p>
                )}
              </div>
            )}

            </div>
            {/* Colonne 3 : le paiement et la validation */}
            <div className="space-y-4">
            <div className="border-t border-gray-200 pt-3 text-lg font-bold text-gray-900">
              {remiseLancementEligible && (
                <p className="text-sm font-semibold text-[#2D5A27]">
                  🎁 Remise lancement conservée : -{MONTANT_REMISE_LANCEMENT.toFixed(2)} €
                </p>
              )}
              {remiseRecompenseEffective > 0 && (
                <p className="text-sm font-semibold text-[#2D5A27]">
                  🎁 Récompense fidélité : -{remiseRecompenseEffective.toFixed(2)} €
                </p>
              )}
              Total : {totalApresRemises.toFixed(2)} €
              {total > 0 && (
                <p className="mt-1 text-xs font-semibold text-gray-700">
                  {texteProgressionCommande(
                    calculerProgressionCommande(total, 0, clientInfo?.tamponsDisponibles ?? 0, nbTamponsEffectif)
                  )}
                </p>
              )}
            </div>

            {!enModeEdition && (
              <div>
                {ticketClientALaRemise ? (
                  <p className="text-sm text-gray-700">
                    🖨️ Seul le bon de cuisine s&apos;imprime maintenant. Le ticket client sortira à la remise de la commande, avec le vrai
                    mode de paiement.
                  </p>
                ) : impressionTicketObligatoire ? (
                  <p className="text-sm text-gray-700">
                    🖨️ Ticket client imprimé automatiquement pour cette commande (bon de cuisine toujours imprimé).
                  </p>
                ) : (
                  <>
                    <p className="text-sm font-semibold text-gray-700">Imprimer le ticket client ?</p>
                    {compteAActiver && (
                      <p className="text-xs text-gray-600">
                        🔑 Compte fidélité pas encore activé : si tu choisis « Non », un petit ticket d&apos;activation (QR) sort automatiquement. Avec « Oui », le QR est sur le ticket complet.
                      </p>
                    )}
                    <div className="mt-1 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setChoixImpressionTicket(true)}
                        className={`rounded border py-2 text-sm font-bold uppercase ${
                          choixImpressionTicket === true
                            ? "border-[#8B2020] bg-[#8B2020] text-white"
                            : "border-gray-300 text-gray-700"
                        }`}
                      >
                        Oui
                      </button>
                      <button
                        type="button"
                        onClick={() => setChoixImpressionTicket(false)}
                        className={`rounded border py-2 text-sm font-bold uppercase ${
                          choixImpressionTicket === false
                            ? "border-[#8B2020] bg-[#8B2020] text-white"
                            : "border-gray-300 text-gray-700"
                        }`}
                      >
                        Non
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {!enModeEdition && panierActuel.length > 0 && (
              <button
                type="button"
                onClick={mettreEnAttente}
                className="w-full rounded border border-gray-400 py-2 text-sm font-semibold text-gray-700"
              >
                ⏸ Mettre cette commande en attente
              </button>
            )}

            <MessageErreur message={erreur} />

            {canettesOffertesAChoisir > 0 && (
              <button
                type="button"
                onClick={() => document.getElementById("canette-offerte")?.scrollIntoView({ behavior: "smooth", block: "center" })}
                className="w-full rounded-lg border-2 border-red-600 bg-red-50 py-2 text-sm font-bold text-red-700"
              >
                🎁 Choisis d&apos;abord la saveur de la canette offerte pour pouvoir valider ↑
              </button>
            )}

            {boissonsOffertesAChoisir > 0 && (
              <button
                type="button"
                onClick={() => document.getElementById("boisson-offerte")?.scrollIntoView({ behavior: "smooth", block: "center" })}
                className="w-full rounded-lg border-2 border-red-600 bg-red-50 py-2 text-sm font-bold text-red-700"
              >
                🎁 Choisis d&apos;abord la boisson 2L offerte pour pouvoir valider ↑
              </button>
            )}

            {raisonBlocage && panierActuel.length > 0 && (
              <div role="status" className="rounded-lg border-2 border-amber-500 bg-amber-50 p-3 text-sm font-bold text-amber-900">
                ⚠️ Pour valider : {raisonBlocage}
              </div>
            )}

            <button
              onClick={() => {
                // Le bouton n'est plus « mort » : s'il manque quelque chose, on le dit en grand au lieu de ne rien faire.
                if (raisonBlocage) {
                  setErreur(`Impossible de valider : ${raisonBlocage}`);
                  return;
                }
                (enModeEdition ? enregistrerModification : encaisser)();
              }}
              disabled={envoiEnCours}
              className={`w-full rounded bg-[#8B2020] py-3 font-semibold text-white disabled:opacity-40 ${raisonBlocage ? "opacity-60" : ""}`}
            >
              {envoiEnCours
                ? "Envoi…"
                : boissonsOffertesAChoisir > 0
                  ? "Choisis la boisson 2L offerte"
                  : enModeEdition
                  ? "Enregistrer les modifications"
                  : encaisserEffectif
                    ? "Encaisser"
                    : "Valider la commande"}
            </button>
            </div>
          </div>
          </div>
        </div>
      )}

      {modeCommande !== null && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-white/95 px-4 py-3 shadow-[0_-4px_12px_rgba(0,0,0,0.08)] backdrop-blur">
          <div className="mx-auto max-w-5xl space-y-2">
            {enModeGroupe &&
              (totalPlat(platActif) < SEUIL_MINIMUM_PLAT ? (
                <div className="rounded-xl border-2 border-gray-500 bg-white px-4 py-2 text-center">
                  <p className="text-sm font-extrabold text-gray-900">
                    {platActif.lignes.length === 0
                      ? `Choisis les produits du plat ${plats.findIndex((p) => p.id === platActifId) + 1}`
                      : `Ajoute encore ${(SEUIL_MINIMUM_PLAT - totalPlat(platActif)).toFixed(2).replace(".", ",")} € pour passer au plat suivant`}
                  </p>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={platSuivant}
                  className="flex w-full items-center justify-between rounded-xl border-4 border-white px-5 py-3 text-left text-white shadow-2xl ring-4 ring-[#1E3A8A]/40 active:scale-[0.99]"
                  style={{ backgroundColor: "#1E3A8A" }}
                >
                  <span>
                    <span className="block text-xs font-bold uppercase tracking-wide">
                      Plat {plats.findIndex((p) => p.id === platActifId) + 1} complet ✓
                    </span>
                    <span className="block text-xl font-extrabold">Passer au plat {plats.findIndex((p) => p.id === platActifId) + 2}</span>
                  </span>
                  <span className="text-4xl font-extrabold leading-none" aria-hidden="true">
                    →
                  </span>
                </button>
              ))}
            {raisonBlocage && panierActuel.length > 0 && (
              <p className="rounded-lg bg-amber-100 px-3 py-1.5 text-sm font-bold text-amber-900">⚠️ Pour valider : {raisonBlocage}</p>
            )}
            <div className="flex items-center justify-between gap-3">
              {panierActuel.length === 0 ? (
                <span className="text-sm text-gray-600">Panier vide</span>
              ) : (
                <>
                  <div>
                    <div className="text-sm font-semibold text-gray-900">
                      {enModeGroupe
                        ? `Plat ${plats.findIndex((p) => p.id === platActifId) + 1} : ${totalPlat(platActif).toFixed(2)} €`
                        : `${nbArticles} article${nbArticles > 1 ? "s" : ""}`}
                    </div>
                    <div className="text-lg font-extrabold text-gray-900">Total {totalApresRemises.toFixed(2)} €</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => document.getElementById("panier-caisse")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                      className="rounded-full border-2 border-[#8B2020] px-4 py-2.5 text-sm font-bold text-[#8B2020]"
                    >
                      Panier ↓
                    </button>
                    {boissonsOffertesAChoisir > 0 ? (
                      <button
                        type="button"
                        onClick={() => document.getElementById("boisson-offerte")?.scrollIntoView({ behavior: "smooth", block: "center" })}
                        className="rounded-full bg-red-600 px-5 py-2.5 text-sm font-bold text-white"
                      >
                        🎁 Choisir la boisson offerte
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={envoiEnCours}
                        onClick={() => {
                          if (raisonBlocage) {
                            setErreur(`Impossible de valider : ${raisonBlocage}`);
                            return;
                          }
                          (enModeEdition ? enregistrerModification : encaisser)();
                        }}
                        className={`rounded-full bg-[#2D5A27] px-6 py-2.5 text-base font-extrabold text-white disabled:opacity-40 ${raisonBlocage ? "opacity-60" : ""}`}
                      >
                        {envoiEnCours ? "Envoi…" : enModeEdition ? "Enregistrer" : encaisserEffectif ? "Encaisser" : "Valider"}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {produitEnSelection && produitEnSelection.nbSaveursMax > 0 && (
        <SaveurModalPublique
          produit={produitEnSelection}
          saveurs={produitEnSelection.nom === NOM_PRODUIT_BOISSON_OFFERTE ? parfums2l : saveurs}
          onAnnuler={() => setProduitEnSelection(null)}
          onValider={(saveursChoisies) => {
            for (const nom of saveursChoisies) {
              ajouterAuPanier(produitEnSelection, [], [], [nom]);
            }
            setProduitEnSelection(null);
          }}
        />
      )}

      {produitEnSelection && produitEnSelection.nbSaveursMax === 0 && (
        <ConfigurateurNouveau
          produit={produitEnSelection}
          viandes={viandes}
          sauces={sauces}
          saveurs={saveursFormule(produitEnSelection, saveurs)}
          accompagnements={accompagnements}
          produitViandeSupplementaire={produitViandeSupplementaire}
          produitSauceSupplementaire={produitSauceSupplementaire}
          canetteRapideProduit={produitEnSelection.categorie === "plat_du_jour" ? produitCanetteRapide : null}
          canetteRapideSaveurs={saveurs}
          boissons50cl={boissons50cl}
          quantiteMax={
            produitEnSelection.stockJour !== null
              ? plafonnerQuantite(produitEnSelection, null, produitEnSelection.stockJour)
              : undefined
          }
          initial={
            ligneEnEdition
              ? {
                  quantite: ligneEnEdition.ligne.quantite,
                  viandes: [...ligneEnEdition.ligne.viandes, ...(ligneEnEdition.ligne.viandesSupp ?? [])],
                  sauces: [...ligneEnEdition.ligne.sauces, ...(ligneEnEdition.ligne.saucesSupp ?? [])],
                  sansSauce: ligneEnEdition.ligne.sansSauce === true,
                  oignonsFrits: ligneEnEdition.ligne.oignonsFrits === true,
                  boisson: ligneEnEdition.ligne.boissonIncluse,
                  saladeGardee: ligneEnEdition.ligne.saladeIncluse,
                  saladeOption: ligneEnEdition.ligne.saladeOption === true,
                  accompagnements: ligneEnEdition.ligne.accompagnementsInclus,
                }
              : undefined
          }
          onAnnuler={() => {
            setProduitEnSelection(null);
            setLigneEnEdition(null);
          }}
          onValider={(
            viandesChoisies,
            saucesChoisies,
            extras,
            boissonIncluse,
            saladeIncluse,
            saladeOption,
            accompagnementsInclus,
            sansBoisson,
            quantite,
            canettesRapidesChoisies,
            sansSauce
          ) => {
            // Les suppléments font partie du tacos / de la barquette lui-même ; avec plusieurs exemplaires,
            // ils vont sur UN seul (jamais répétés sur chaque exemplaire).
            const aDesSupplements =
              extras.viandesSupplementaires.length > 0 || extras.saucesSupplementaires.length > 0 || extras.oignonsFrits === true;
            const platCible = ligneEnEdition?.platId ?? undefined;
            // Modification : l'ancienne version de la ligne est remplacée (dans le même plat en commande groupée).
            if (ligneEnEdition) retirerLigne(ligneEnEdition.ligne.id);
            ajouterAuPanier(
              produitEnSelection,
              viandesChoisies,
              saucesChoisies,
              [],
              boissonIncluse,
              aDesSupplements ? 1 : quantite,
              undefined,
              saladeIncluse,
              accompagnementsInclus,
              sansBoisson,
              sansSauce,
              saladeOption,
              platCible,
              false,
              extras.viandesSupplementaires,
              extras.saucesSupplementaires,
              extras.oignonsFrits === true
            );
            if (aDesSupplements && quantite > 1) {
              ajouterAuPanier(
                produitEnSelection,
                viandesChoisies,
                saucesChoisies,
                [],
                boissonIncluse,
                quantite - 1,
                undefined,
                saladeIncluse,
                accompagnementsInclus,
                sansBoisson,
                sansSauce,
                saladeOption,
                platCible
              );
            }
            setLigneEnEdition(null);
            if (produitCanetteRapide) {
              for (const saveur of canettesRapidesChoisies) {
                ajouterAuPanier(produitCanetteRapide, [], [], [saveur], null, 1);
              }
            }
            setProduitEnSelection(null);
          }}
        />
      )}

      {produitEnQuantite && (
        <QuantiteModalPublique
          produit={{
            ...produitEnQuantite,
            // Stock affiché/plafonné dans le sélecteur = ce qu'il reste
            // VRAIMENT compte tenu de ce que ce produit occupe déjà dans le
            // panier (toutes variantes confondues) — jamais le stock brut.
            stockJour:
              produitEnQuantite.stockJour !== null
                ? plafonnerQuantite(produitEnQuantite, null, produitEnQuantite.stockJour)
                : null,
          }}
          canetteProduit={produitEnQuantite.categorie === "plat_du_jour" ? produitCanetteRapide : null}
          canetteSaveurs={saveurs}
          onAnnuler={() => setProduitEnQuantite(null)}
          onValider={(quantite, prixSaisi, canettesChoisies) => {
            ajouterAuPanier(
              produitEnQuantite,
              produitEnQuantite.viandeImposee ? [produitEnQuantite.viandeImposee] : [],
              [],
              [],
              null,
              quantite,
              prixSaisi
            );
            if (produitCanetteRapide) {
              for (const saveur of canettesChoisies ?? []) {
                ajouterAuPanier(produitCanetteRapide, [], [], [saveur], null, 1);
              }
            }
            setProduitEnQuantite(null);
          }}
        />
      )}


      {ligneCorrectionBoisson && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
          <div className="w-full max-w-sm rounded-t-2xl border border-gray-200 bg-white p-5 sm:rounded-2xl">
            <h2 className="text-lg font-bold text-gray-900">Choisis ta canette</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {saveurs.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => appliquerBoisson(ligneCorrectionBoisson.id, s.nom)}
                  className="rounded-full border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
                >
                  {s.nom}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setLigneCorrectionBoisson(null)}
              className="mt-4 text-sm text-gray-700 underline"
            >
              Annuler
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
