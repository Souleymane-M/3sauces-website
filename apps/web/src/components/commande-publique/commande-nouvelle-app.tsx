"use client";

import { FAMILLES_BOISSON } from "@/lib/boissons";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { suivreClic, suivreEvenement, suivrePresence, suivreProduitVu, suivreTemps, suivreVisiteDetaillee } from "@/lib/suivi/client";
import type { EtapeVisiteur } from "@/lib/suivi/types";
import { useRouter } from "next/navigation";
import type { ModePaiement } from "@3sauces/supabase";
import type {
  CanalPublic,
  ParametresLivraisonPublic,
  ProduitPublic,
  ViandePublique,
  SaucePublique,
  SaveurPublique,
} from "@/lib/commande-publique/types";
import {
  NOM_PRODUIT_VIANDE_SUPPLEMENTAIRE,
  NOM_PRODUIT_SAUCE_SUPPLEMENTAIRE,
  NOM_PRODUIT_MENU_ETUDIANT,
  NOM_PRODUIT_FORMULE_POULET,
  MONTANT_REDUCTION_SANS_BOISSON,
  MONTANT_SUPPLEMENT_SALADE_ET_BOISSON,
  MONTANT_OIGNONS_FRITS,
  supplementBoissonFormule,
  ajustementBoissonFormule, ligneAvecBoissonIncluse,
  boissonObligatoire,
  saveursFormule,
} from "@/lib/commande-publique/types";
import {
  creneauxPourDate,
  prochainesDatesOuvertes,
  dateMayotteIso,
  heureActuelleMayotteMinutes,
} from "@/lib/commande-publique/creneau";
import { debutTranche, libelleTranche, phraseTranche, sansCreneauxFermes, trancheFermee, tranchesDeLaJournee } from "@/lib/commande-publique/creneaux-fermes";
import {
  SEUIL_GROUPE_4_MONTANT,
  NOM_PRODUIT_BOISSON_OFFERTE,
  palierGroupeActif,
  nombreBoissonsOffertes,
} from "@/lib/commande-publique/groupe-priorite";
import { FooterLegal } from "@/components/legal/footer-legal";
import { PlanAcces } from "@/components/commande-publique/plan-acces";
import { ConfigurateurNouveau } from "./configurateur-nouveau";
import { SaveurModalPublique } from "./saveur-modal-publique";
import { LIEUX_PRINCIPAUX, PLAGES, VILLAGES, creneauxLivraisonPossibles, lieuPrincipalDeAdresse, lieuOuvert, minimumLivraison, nomsLieux, trouverLieu } from "@/lib/commande-publique/lieux-livraison";
import { CreneauPicker } from "./creneau-picker";
import { DatePicker } from "./date-picker";
import { CarteFidelite } from "./carte-fidelite";
import { MONTANT_RECOMPENSE, NB_TAMPONS_RECOMPENSE, calculerProgressionCommande, progressionTampons, texteProgressionCommande } from "@/lib/fidelite/regles";
import { nomsNouveautesDuJour } from "@/lib/commande-publique/nouveautes";
import { nombrePairesPoulet, offrePoulet2eActive, remiseUnitairePoulet2e } from "@/lib/commande-publique/offre-poulet-2e";
import { LIBELLE_SNACKS_2E, estSnack2e, nombrePairesSnack, offreSnack2eActive, remiseUnitaireSnack2e } from "@/lib/commande-publique/offre-snack-2e";
import { MENUS_POUR_UN_OFFERT, REDUCTION_MENU_OFFERT, nombreMenusOfferts, offreMenuEtudiantOuverte } from "@/lib/commande-publique/offre-menu-etudiant";
import { visuelOffreDuJour } from "@/lib/commande-publique/visuels-offres";
import { LIBELLE_FIN_OFFRE_CANETTE, montantParCanette, nombreCanettesOffertes, offreCanetteActive, regleBoissonIncluseActive, TAUX_POINTS_AVEC_CANETTE } from "@/lib/commande-publique/offre-canette";
import { nombreBoxOffertes, NB_SAUCES_CADEAU, offreCadeauActive, SEUIL_OFFRE_CADEAU } from "@/lib/commande-publique/offre-cadeau";
import { CLE_SOURCE_CAMPAGNE, DUREE_SOURCE_CAMPAGNE_MS, normaliserSourceCampagne } from "@/lib/campagne";
import { MessageErreur } from "@/components/message-erreur";
import { fondPlatsDuJour } from "@/lib/commande-publique/fond-plats-du-jour";
import { pointsDoublesPossibles } from "@/lib/fidelite/jours-points-doubles";
import { ProfilClientChoix } from "@/components/profil-client-choix";
import type { ProfilClient } from "@/lib/profil-client";
import { piecesParPaquet, nomSansMultiplicateur } from "@/lib/pieces-produit";
import { SEUIL_MINIMUM_PLAT } from "@/lib/plats";
import { normaliserTelephone } from "@/lib/telephone";
import { normaliserEmail } from "@/lib/email";
import type { CommandeARecommander } from "@/lib/compte/recommander";

interface LignePanierPublique {
  id: string;
  produit: ProduitPublic;
  quantite: number;
  viandes: string[];
  sauces: string[];
  saveurs: string[];
  boissonIncluse: string | null;
  sansBoisson: boolean;
  sansSauce: boolean;
  saladeOption: boolean;
  saladeIncluse: boolean | null;
  accompagnementsInclus: string[];
  /** Viandes / sauces en supplément payant, intégrées à la ligne (jamais des produits à part). */
  viandesSupp: string[];
  saucesSupp: string[];
  oignonsFrits: boolean;
  /** Unités ajoutées depuis le bloc « Et avec ça ? » (suivi des ventes complémentaires). */
  quantiteSuggeree?: number;
  /** Index du plat (0 en commande simple) — jamais déduit du contenu, toujours choisi par le client. */
  plat: number;
}

type ModeCommande = "simple" | "groupee" | null;

interface CommandeNouvelleAppProps {
  produits: ProduitPublic[];
  viandes: ViandePublique[];
  sauces: SaucePublique[];
  saveurs: SaveurPublique[];
  /** Parfums de la Boisson 2L — référentiel indépendant de `saveurs` (canettes). */
  parfums2l: SaveurPublique[];
  parametres: ParametresLivraisonPublic;
  /** Parrain qui a invité ce visiteur (lien `?parrain=CODE`), déjà vérifié côté serveur ; null = aucun. */
  parrain?: { code: string; prenom: string | null } | null;
  /** Commande déjà passée par le client connecté, à remettre dans le panier (espace client : « Recommander la même chose »). */
  recommande?: CommandeARecommander | null;
  /** Client connecté à son espace : ses coordonnées préremplissent la commande (téléphone, prénom, nom, e-mail confirmé). */
  profilConnecte?: { telephone: string; prenom: string; nom: string; email: string } | null;
}

type Onglet = "plats" | "tacos" | "barquettes" | "grillades";
type Vue = "menu" | "panier" | "validation";

const ROUGE = "#8B2020";
const VERT = "#2D5A27";
const FOND_PAGE = "#F5F0E8";

/** Panier en cours : survit à un rechargement de l'onglet, jamais à une nouvelle visite. */
const CLE_PANIER = "3sauces_nouvelle_commande_panier";
/** Copie du panier gardée juste avant la page de paiement : au retour (autre onglet, appli de la banque…), le panier de l'onglet peut être vide. */
const CLE_PANIER_PAIEMENT = "3sauces_panier_avant_paiement";
const DUREE_PANIER_PAIEMENT_MS = 2 * 60 * 60 * 1000;
/** Choix de la commande gardés avant de partir payer. */
interface ChoixAvantPaiement {
  canal: CanalPublic | null;
  lieuId: string;
  precision: string;
  email: string;
  canettesOffertes: string[];
}
/** Identité mémorisée sur l'appareil (jamais envoyée ailleurs que dans la commande). */
const CLE_IDENTITE = "3sauces_identite_client";

/** Étiquette de campagne mémorisée à l'arrivée sur le site (valable 7 jours) ; undefined si aucune ou stockage indisponible. */
function lireSourceCampagne(): string | undefined {
  try {
    const brut = localStorage.getItem(CLE_SOURCE_CAMPAGNE);
    if (!brut) return undefined;
    const { source, le } = JSON.parse(brut) as { source?: unknown; le?: unknown };
    if (typeof le !== "number" || Date.now() - le > DUREE_SOURCE_CAMPAGNE_MS) return undefined;
    return normaliserSourceCampagne(source) ?? undefined;
  } catch {
    return undefined;
  }
}

const euros = (montant: number) => `${montant.toFixed(2).replace(".", ",")} €`;

function Titre({ children, couleur = ROUGE, sousTitre }: { children: string; couleur?: string; sousTitre?: string }) {
  return (
    <div className="rounded-lg px-3 py-2 text-white" style={{ backgroundColor: couleur }}>
      <p className="text-base font-extrabold">{children}</p>
      {sousTitre && <p className="text-sm font-medium text-white">{sousTitre}</p>}
    </div>
  );
}

function BoutonPlus({ onClick, label, disabled }: { onClick: () => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-2xl font-bold leading-none text-white shadow-sm active:scale-95 disabled:opacity-30"
      style={{ backgroundColor: ROUGE }}
    >
      +
    </button>
  );
}

function Stepper({
  quantite,
  onMoins,
  onPlus,
  label,
  plusDesactive,
}: {
  quantite: number;
  onMoins: () => void;
  onPlus: () => void;
  label: string;
  plusDesactive?: boolean;
}) {
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        onClick={onMoins}
        aria-label={`Retirer ${label}`}
        className="flex h-10 w-10 items-center justify-center rounded-full border-2 text-2xl font-bold leading-none active:scale-95"
        style={{ borderColor: ROUGE, color: ROUGE }}
      >
        −
      </button>
      <span className="w-7 text-center text-base font-extrabold text-gray-900">{quantite}</span>
      <BoutonPlus onClick={onPlus} label={`Ajouter ${label}`} disabled={plusDesactive} />
    </div>
  );
}

export function CommandeNouvelleApp({
  produits,
  viandes,
  sauces,
  saveurs,
  parfums2l,
  parametres,
  parrain: parrainUrl,
  recommande,
  profilConnecte,
}: CommandeNouvelleAppProps) {
  const router = useRouter();

  const aujourdHui = useMemo(() => dateMayotteIso(), []);
  // Heure de Mayotte (minutes depuis minuit), rafraîchie chaque minute : heure limite des produits (ex. formule poulet avant 12 h) et visuels du jour.
  const [minutesMayotte, setMinutesMayotte] = useState(() => heureActuelleMayotteMinutes());
  useEffect(() => {
    const t = setInterval(() => setMinutesMayotte(heureActuelleMayotteMinutes()), 30_000);
    return () => clearInterval(t);
  }, []);
  const visuelCandidat = visuelOffreDuJour(aujourdHui, minutesMayotte);
  const visuelDuJour =
    visuelCandidat && (!visuelCandidat.produit || produits.some((p) => p.nom === visuelCandidat.produit && p.stockJour !== 0)) ? visuelCandidat : null;
  // Parrainage : le lien d'un ami est gardé 30 jours dans le navigateur (comme l'étiquette de campagne), pour que la commande lui soit rattachée.
  const [parrainActif, setParrainActif] = useState<{ code: string; prenom: string | null } | null>(parrainUrl ?? null);
  useEffect(() => {
    try {
      if (parrainUrl) {
        localStorage.setItem("3sauces-parrain", JSON.stringify({ code: parrainUrl.code, prenom: parrainUrl.prenom, le: Date.now() }));
        setParrainActif(parrainUrl);
        return;
      }
      const brut = localStorage.getItem("3sauces-parrain");
      if (!brut) return;
      const { code, prenom, le } = JSON.parse(brut) as { code?: unknown; prenom?: unknown; le?: unknown };
      if (typeof code === "string" && typeof le === "number" && Date.now() - le < 30 * 24 * 3600 * 1000) {
        setParrainActif({ code, prenom: typeof prenom === "string" ? prenom : null });
      }
    } catch {
      /* stockage indisponible : on perd seulement le rattachement */
    }
  }, [parrainUrl]);
  const datesOuvertes = useMemo(
    () => prochainesDatesOuvertes(parametres.joursFermeture, parametres.heureDebut, parametres.heureFin),
    [parametres.joursFermeture, parametres.heureDebut, parametres.heureFin]
  );

  const [vue, setVue] = useState<Vue>("menu");
  const [accueilFideliteOuvert, setAccueilFideliteOuvert] = useState(false);
  const [onglet, setOnglet] = useState<Onglet | null>(null);
  const [autresBoissonsOuvert, setAutresBoissonsOuvert] = useState(false);
  const [panier, setPanier] = useState<LignePanierPublique[]>([]);
  // Commande simple ou à plusieurs : la question est posée avant le menu. En mode "plusieurs",
  // chaque personne a son plat (index dans `nomsPlats`), jamais déduit automatiquement.
  const [mode, setMode] = useState<ModeCommande>(null);
  const [platActif, setPlatActif] = useState(0);
  const [nomsPlats, setNomsPlats] = useState<string[]>([""]);
  const [messagePlat, setMessagePlat] = useState<string | null>(null);

  const [produitEnSelection, setProduitEnSelection] = useState<ProduitPublic | null>(null);
  // Ligne du panier en cours de modification (même fenêtre, déjà remplie) — null pour un nouvel ajout.
  const [ligneEnModification, setLigneEnModification] = useState<LignePanierPublique | null>(null);
  const [ligneCorrectionBoisson, setLigneCorrectionBoisson] = useState<LignePanierPublique | null>(null);
  // Aucun canal présélectionné : le client doit cliquer explicitement (cf. ancien site, 2026-10-07).
  const [canal, setCanal] = useState<CanalPublic | null>(null);
  const [boissonOfferteSaveurs, setBoissonOfferteSaveurs] = useState<string[]>([]);
  const [canetteOfferteSaveurs, setCanetteOfferteSaveurs] = useState<string[]>([]);
  const [cadeauSauces, setCadeauSauces] = useState<string[]>([]);

  const [pretPourPersistance, setPretPourPersistance] = useState(false);
  const [choixARetrouver, setChoixARetrouver] = useState<ChoixAvantPaiement | null>(null);
  const [nom, setNom] = useState("");
  const [prenom, setPrenom] = useState("");
  const [email, setEmail] = useState("");
  const [telephone, setTelephone] = useState("");
  const [emailDejaConnu, setEmailDejaConnu] = useState(false);
  // Profil du client (étudiant, lycéen…) : demandé une fois ; déjà connu pour ce numéro = plus redemandé.
  const [profil, setProfil] = useState<ProfilClient | null>(null);
  const [profilDejaConnu, setProfilDejaConnu] = useState(false);

  useEffect(() => {
    queueMicrotask(() => {
      try {
        let brut = sessionStorage.getItem(CLE_PANIER);
        // Retour du paiement en ligne sans avoir payé : on reprend le panier de l'onglet, sinon la copie faite avant de partir payer.
        const retourPaiement = new URLSearchParams(window.location.search).get("paiementAnnule") === "1";
        if (retourPaiement && !(brut && (JSON.parse(brut).panier?.length ?? 0) > 0)) {
          const copie = JSON.parse(localStorage.getItem(CLE_PANIER_PAIEMENT) ?? "null") as { quand?: number; etat?: unknown } | null;
          if (copie?.etat && Date.now() - (copie.quand ?? 0) < DUREE_PANIER_PAIEMENT_MS) brut = JSON.stringify(copie.etat);
        }
        if (brut) {
          const etat = JSON.parse(brut);
          if (Array.isArray(etat.panier)) setPanier(
              etat.panier.map((l: LignePanierPublique) => ({
                ...l,
                plat: l.plat ?? 0,
                viandesSupp: l.viandesSupp ?? [],
                saucesSupp: l.saucesSupp ?? [],
                oignonsFrits: l.oignonsFrits ?? false,
              }))
            );
          if (etat.mode === "simple" || etat.mode === "groupee") setMode(etat.mode);
          if (typeof etat.platActif === "number") setPlatActif(etat.platActif);
          if (Array.isArray(etat.nomsPlats) && etat.nomsPlats.length > 0) setNomsPlats(etat.nomsPlats);
          if (Array.isArray(etat.boissonOfferteSaveurs)) setBoissonOfferteSaveurs(etat.boissonOfferteSaveurs);
          // Au retour du paiement, le client arrive directement sur la validation, ses choix retrouvés.
          if (retourPaiement && Array.isArray(etat.panier) && etat.panier.length > 0) {
            const copie = JSON.parse(localStorage.getItem(CLE_PANIER_PAIEMENT) ?? "null") as { quand?: number; choix?: ChoixAvantPaiement } | null;
            if (copie?.choix && Date.now() - (copie.quand ?? 0) < DUREE_PANIER_PAIEMENT_MS) setChoixARetrouver(copie.choix);
            setVue("validation");
          }
        }
      } catch {
        // sessionStorage indisponible ou corrompu : on repart d'un panier vide.
      }
      try {
        const identite = localStorage.getItem(CLE_IDENTITE);
        if (identite) {
          const i = JSON.parse(identite);
          if (typeof i.telephone === "string") setTelephone(i.telephone);
          if (typeof i.prenom === "string") setPrenom(i.prenom);
          if (typeof i.nom === "string") setNom(i.nom);
        }
      } catch {
        // Identité non mémorisée : le client la saisit simplement.
      }
      setPretPourPersistance(true);
    });
  }, []);

  // Client connecté : ses coordonnées d'abord (elles priment sur celles mémorisées dans ce navigateur), sans rien retaper.
  const profilApplique = useRef(false);
  useEffect(() => {
    if (!pretPourPersistance || !profilConnecte || profilApplique.current) return;
    profilApplique.current = true;
    queueMicrotask(() => {
      setTelephone(profilConnecte.telephone);
      if (profilConnecte.prenom) setPrenom(profilConnecte.prenom);
      if (profilConnecte.nom) setNom(profilConnecte.nom);
      if (profilConnecte.email) setEmail(profilConnecte.email);
    });
  }, [pretPourPersistance, profilConnecte]);

  // Re-commande depuis l'espace client : l'ancienne commande remplace le panier, avec la carte, les prix et les stocks d'aujourd'hui.
  const [avisRecommande, setAvisRecommande] = useState<string | null>(null);
  const recommandeAppliquee = useRef(false);
  const [articlesRetires, setArticlesRetires] = useState("");
  useEffect(() => {
    if (!pretPourPersistance || !recommande || recommandeAppliquee.current) return;
    recommandeAppliquee.current = true;
    queueMicrotask(() => {
    const lignes: LignePanierPublique[] = [];
    const retirees: string[] = [];
    for (const l of recommande.lignes) {
      const produit = produits.find((p) => p.id === l.produitId && p.stockJour !== 0);
      if (!produit) {
        retirees.push(nomSansMultiplicateur(l.nom));
        continue;
      }
      lignes.push({
        id: `${produit.id}-${Date.now()}-${Math.random()}`,
        produit,
        quantite: l.quantite,
        viandes: l.viandes,
        sauces: l.sauces,
        saveurs: l.saveurs,
        boissonIncluse: l.boissonIncluse,
        sansBoisson: l.sansBoisson,
        sansSauce: l.sansSauce,
        saladeOption: l.saladeOption,
        saladeIncluse: l.saladeIncluse,
        accompagnementsInclus: l.accompagnementsInclus,
        viandesSupp: l.viandesSupp,
        saucesSupp: l.saucesSupp,
        oignonsFrits: l.oignonsFrits,
        plat: l.plat,
      });
    }
    const dernierPlat = lignes.reduce((m, l) => Math.max(m, l.plat), 0);
    setPanier(lignes);
    setMode(dernierPlat > 0 ? "groupee" : "simple");
    setNomsPlats(Array.from({ length: dernierPlat + 1 }, () => ""));
    setPlatActif(0);
    // Paiement non passé : pas de panier à retoucher ni de bandeau, la reprise (plus bas) mène droit au paiement.
    if (recommande.reprise && lignes.length > 0) {
      if (retirees.length > 0) setArticlesRetires(retirees.join(", "));
      return;
    }
    if (lignes.length > 0) setVue("panier");
    const prefixe = `Ta commande #${String(recommande.numero).padStart(4, "0")} est dans ton panier, aux prix d'aujourd'hui. Change ce que tu veux avant de valider.`;
    setAvisRecommande(
      lignes.length === 0
        ? `${prefixe} Mais plus aucun de ses articles n'est disponible aujourd'hui.`
        : retirees.length > 0
          ? `${prefixe} Plus disponible aujourd'hui, retiré : ${retirees.join(", ")}.`
          : prefixe
    );
    });
  }, [pretPourPersistance, recommande, produits]);

  useEffect(() => {
    if (!pretPourPersistance) return;
    try {
      sessionStorage.setItem(CLE_PANIER, JSON.stringify({ panier, boissonOfferteSaveurs, mode, platActif, nomsPlats }));
    } catch {
      // Stockage plein ou indisponible : la session continue sans persistance.
    }
  }, [pretPourPersistance, panier, boissonOfferteSaveurs, mode, platActif, nomsPlats]);

  // Un email déjà enregistré pour ce numéro n'est pas redemandé (oui/non seulement, cf. /api/commande/email-connu).
  useEffect(() => {
    let annule = false;
    const telephoneComplet = normaliserTelephone(telephone);
    const minuteur = setTimeout(async () => {
      if (!telephoneComplet) {
        if (!annule) {
          setEmailDejaConnu(false);
          setProfilDejaConnu(false);
        }
        return;
      }
      try {
        const reponse = await fetch(`/api/commande/email-connu?telephone=${encodeURIComponent(telephoneComplet)}`);
        if (annule) return;
        const data = await reponse.json();
        setEmailDejaConnu(Boolean(data.emailConnu));
        setProfilDejaConnu(Boolean(data.profilConnu));
      } catch {
        // Échec silencieux : le pire cas est de redemander l'email.
      }
    }, 400);
    return () => {
      annule = true;
      clearTimeout(minuteur);
    };
  }, [telephone]);

  const [adresse, setAdresse] = useState("");
  const [zone, setZone] = useState(parametres.zonesActives[0] ?? "");
  const [lieuId, setLieuId] = useState("");
  // Dernier lieu de livraison connu du client reconnu : présélectionné dès qu'il choisit la livraison (modifiable en un clic).
  const [dernierLieu, setDernierLieu] = useState<{ lieuId: string; precision: string } | null>(null);
  const lieu = trouverLieu(lieuId);
  const [dateCommande, setDateCommande] = useState(() => datesOuvertes[0] ?? aujourdHui);
  /** Heures de livraison proposables pour un lieu : règles du lieu, moins les créneaux fermés par l'équipe. */
  const possiblesLivraison = useCallback(
    (tous: string[], date: string, pour: ReturnType<typeof trouverLieu>) =>
      sansCreneauxFermes(creneauxLivraisonPossibles(tous, date, pour), parametres.creneauxFermes, pour?.id ?? null, parametres.heureFin),
    [parametres.creneauxFermes, parametres.heureFin]
  );
  const creneauxValides = useMemo(
    () => {
      const tous = creneauxPourDate(dateCommande, parametres.heureDebut, parametres.heureFin);
      return canal === "livraison" ? possiblesLivraison(tous, dateCommande, lieu) : tous;
    },
    [dateCommande, parametres.heureDebut, parametres.heureFin, canal, lieu, possiblesLivraison]
  );
  const [creneauHeure, setCreneauHeure] = useState(() => creneauxValides[0] ?? "");
  // Le client choisit lui-même : « dès que possible » ou une heure précise — jamais présélectionné.
  const [quand, setQuand] = useState<"asap" | "heure" | null>(null);
  const commandeAvance = dateCommande !== aujourdHui;
  const [modePaiement, setModePaiement] = useState<ModePaiement>("especes");
  const [fideliteVerifiee, setFideliteVerifiee] = useState<{ telephone: string; email: string; tamponsDisponibles: number; montantCumule: number } | null>(
    null
  );
  const [nbTampons, setNbTampons] = useState(0);
  // Un client qui a une récompense DOIT dire s'il l'utilise ou non avant de pouvoir commander (jamais appliquée toute seule).
  const [choixRecompenseFait, setChoixRecompenseFait] = useState(false);
  const [envoiEnCours, setEnvoiEnCours] = useState(false);
  const [accepteCgv, setAccepteCgv] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  // Retour de Stripe sans avoir payé (bouton « retour » de la page de paiement) : on le dit au client et on lui garde son panier.
  const [paiementAnnule, setPaiementAnnule] = useState(false);
  useEffect(() => {
    // Retour depuis la page de paiement avec le bouton « précédent » : la page est rendue telle quelle, on débloque le bouton.
    const auRetour = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      setEnvoiEnCours(false);
      setPaiementAnnule(true);
    };
    window.addEventListener("pageshow", auRetour);
    return () => window.removeEventListener("pageshow", auRetour);
  }, []);
  useEffect(() => {
    try {
      if (new URLSearchParams(window.location.search).get("paiementAnnule") === "1") {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setPaiementAnnule(true);
      }
    } catch {
      /* adresse non lisible : pas de message */
    }
  }, []);
  const [pulse, setPulse] = useState(false);

  /** Remet la commande telle qu'elle était : mode de retrait, lieu, canettes, et « dès que possible ». */
  function appliquerChoix(choix: ChoixAvantPaiement) {
    if (choix.canal && (choix.canal !== "livraison" || livraisonPossible)) {
      setCanal(choix.canal);
      if (choix.canal === "livraison" && choix.lieuId) {
        setLieuId(choix.lieuId);
        setAdresse(choix.precision);
      }
    }
    if (choix.email) setEmail(choix.email);
    if (choix.canettesOffertes.length > 0) setCanetteOfferteSaveurs(choix.canettesOffertes);
    setQuand("asap");
    if (dateCommande !== aujourdHui) setModePaiement("stripe");
  }

  function allerAuPaiement() {
    window.setTimeout(() => document.getElementById("paiement")?.scrollIntoView({ behavior: "smooth", block: "start" }), 300);
  }
  // Commande groupée : plat choisi par le client pour les ajouts du bloc « Et avec ça ? » (jamais déduit).
  const [platEtAvecCa, setPlatEtAvecCa] = useState<number | null>(null);

  // Suivi anonyme (voir lib/suivi) : jamais de donnée personnelle, jamais d'effet sur la commande.
  const etapeSuivie: EtapeVisiteur = envoiEnCours ? "validation" : panier.length > 0 ? "panier" : "menu";
  // Lien direct `?offre=menu-etudiant` (WhatsApp, email) : ouvre tout de suite la composition du Menu Étudiant, tant que l'offre est ouverte.
  const lienDirectTraiteRef = useRef(false);
  useEffect(() => {
    if (lienDirectTraiteRef.current || produits.length === 0) return;
    lienDirectTraiteRef.current = true;
    try {
      const offre = new URLSearchParams(window.location.search).get("offre");
      if (offre === "menu-etudiant" && offreMenuEtudiantOuverte()) ouvrirProduitOffre(NOM_PRODUIT_MENU_ETUDIANT, "tacos");
      else if (offre === "poulet-grille") ouvrirProduitOffre(NOM_PRODUIT_FORMULE_POULET, "plats");
    } catch {
      /* lien non lisible : on reste sur l'accueil */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [produits]);
  // Temps passé par étape (accueil, menu, panier, validation) : envoyé au changement d'étape ou quand l'onglet est masqué.
  const etapeTempsCle = vue === "menu" ? (mode === null ? "accueil" : "menu") : vue;
  useEffect(() => {
    let debut = Date.now();
    const vider = () => {
      suivreTemps("temps_etape", etapeTempsCle, Date.now() - debut);
      debut = Date.now();
    };
    const surVisibilite = () => {
      if (document.visibilityState === "hidden") vider();
      else debut = Date.now();
    };
    document.addEventListener("visibilitychange", surVisibilite);
    return () => {
      document.removeEventListener("visibilitychange", surVisibilite);
      if (document.visibilityState === "visible") vider();
    };
  }, [etapeTempsCle]);
  // Produit ouvert (fiche de composition) : compté comme « vu » et chronométré, même s'il n'est pas ajouté au panier.
  const nomProduitOuvert = produitEnSelection?.nom ?? null;
  useEffect(() => {
    if (!nomProduitOuvert) return;
    suivreProduitVu(nomProduitOuvert);
    const debut = Date.now();
    return () => suivreTemps("temps_produit", nomProduitOuvert, Date.now() - debut);
  }, [nomProduitOuvert]);
  const etapeSuivieRef = useRef(etapeSuivie);
  const lignesConnuesSuivi = useRef<Set<string> | null>(null);
  useEffect(() => {
    suivreEvenement("visite");
    suivreVisiteDetaillee();
    const minuteur = setInterval(() => {
      if (document.visibilityState === "visible") suivrePresence(etapeSuivieRef.current);
    }, 20_000);
    return () => clearInterval(minuteur);
  }, []);
  useEffect(() => {
    etapeSuivieRef.current = etapeSuivie;
    suivrePresence(etapeSuivie);
  }, [etapeSuivie]);
  useEffect(() => {
    if (!pretPourPersistance) return;
    const connues = lignesConnuesSuivi.current;
    lignesConnuesSuivi.current = new Set(panier.map((l) => l.id));
    if (!connues) return;
    const nouvelles = panier.filter((l) => !connues.has(l.id));
    if (nouvelles.length === 0) return;
    suivreEvenement("ajout_panier");
    for (const l of nouvelles) suivreEvenement("produit_ajoute", l.produit.nom);
  }, [pretPourPersistance, panier]);

  // ---- Catalogue organisé en 4 onglets -----------------------------------
  const menusSpeciaux = useMemo(() => produits.filter((p) => p.categorie === "menu_special"), [produits]);
  const platsDuJour = useMemo(() => produits.filter((p) => p.categorie === "plat_du_jour"), [produits]);
  const formulePouletBandeau = produits.find((p) => p.nom === NOM_PRODUIT_FORMULE_POULET);
  /** Rubrique « NOUVEAUTÉ » : produits de la carte listés dans `nouveautes.ts` pour la période du jour. */
  const nouveautes = useMemo(() => {
    const noms = nomsNouveautesDuJour(aujourdHui);
    return produits.filter((p) => noms.includes(p.nom));
  }, [produits, aujourdHui]);
  const groupes = useMemo(() => {
    const snacking = produits.filter((p) => p.categorie === "snacking");
    const nomMin = (p: ProduitPublic) => p.nom.toLowerCase();
    return {
      tacos: snacking.filter((p) => nomMin(p).includes("tacos") && !nomMin(p).includes("bowl")),
      barquettes: snacking.filter((p) => nomMin(p).includes("barquette")),
      bowls: snacking.filter((p) => nomMin(p).includes("bowl")),
      grillades: produits.filter((p) => p.categorie === "grillade"),
      accompagnements: produits.filter((p) => p.categorie === "accompagnement"),
      boissons: produits.filter((p) => p.categorie === "boisson"),
    };
  }, [produits]);

  const onglets = useMemo(() => {
    const liste: { cle: Onglet; titre: string }[] = [];
    if (groupes.grillades.length + groupes.accompagnements.length > 0)
      liste.push({ cle: "grillades", titre: "Grillades & acc." });
    if (groupes.tacos.length + menusSpeciaux.length > 0) liste.push({ cle: "tacos", titre: "Tacos & Menu étudiant" });
    if (groupes.barquettes.length + groupes.bowls.length > 0) liste.push({ cle: "barquettes", titre: "Barquettes & Bowls" });
    if (platsDuJour.length > 0) liste.push({ cle: "plats", titre: "Plats du jour" });
    return liste;
  }, [platsDuJour, groupes, menusSpeciaux]);
  const ongletActif: Onglet | null = onglet && onglets.some((o) => o.cle === onglet) ? onglet : (onglets[0]?.cle ?? null);

  const produitViandeSupplementaire = useMemo(
    () => produits.find((p) => p.nom === NOM_PRODUIT_VIANDE_SUPPLEMENTAIRE) ?? null,
    [produits]
  );
  const produitSauceSupplementaire = useMemo(
    () => produits.find((p) => p.nom === NOM_PRODUIT_SAUCE_SUPPLEMENTAIRE) ?? null,
    [produits]
  );
  const accompagnements = useMemo(
    () => produits.filter((p) => p.categorie === "accompagnement" && p.nom !== "Salade"),
    [produits]
  );
  const produitCanetteRapide = useMemo(
    () => produits.find((p) => p.categorie === "boisson" && p.nbSaveursMax > 0 && p.nom !== NOM_PRODUIT_BOISSON_OFFERTE) ?? null,
    [produits]
  );

  // Boissons 50 cl proposables dans une formule snack (prix de la carte − 0,50 €).
  const boissons50cl = useMemo(
    () => produits.filter((p) => p.familleBoisson === "boisson_50cl" && p.prix !== null).map((p) => ({ nom: p.nom, prix: p.prix })),
    [produits]
  );

  // ---- Calculs de prix (identiques à l'ancien site) -------------------------
  const prixLigne = (l: LignePanierPublique) =>
    l.produit.prix +
    ajustementBoissonFormule(l.produit, l.sansBoisson === true, l.boissonIncluse, boissons50cl) +
    (l.saladeOption ? (l.produit.saladePrixOption ?? 0) : 0) +
    (l.produit.saladeOuBoisson && l.saladeIncluse === true && l.boissonIncluse ? MONTANT_SUPPLEMENT_SALADE_ET_BOISSON : 0) +
    // Accompagnements : 2 inclus au choix, le 3e et les suivants au prix de l'accompagnement.
    l.accompagnementsInclus.slice(2).reduce((t, nomAcc) => t + (produits.find((p) => p.nom === nomAcc)?.prix ?? 0), 0) +
    l.viandesSupp.length * (produitViandeSupplementaire?.prix ?? 0) +
    l.saucesSupp.length * (produitSauceSupplementaire?.prix ?? 0) +
    (l.oignonsFrits ? MONTANT_OIGNONS_FRITS : 0);

  const totalBrut = panier.reduce((acc, l) => acc + prixLigne(l) * l.quantite, 0);
  const nbArticles = panier.reduce((acc, l) => acc + l.quantite, 0);
  const enGroupe = mode === "groupee";
  const platCourant = enGroupe ? platActif : 0;
  const totalDuPlat = (index: number) =>
    panier.filter((l) => l.plat === index).reduce((acc, l) => acc + prixLigne(l) * l.quantite, 0);
  const nbPlatsRemplis = nomsPlats.filter((_, i) => panier.some((l) => l.plat === i)).length;
  const totalPlatActif = totalDuPlat(platCourant);
  const resteAuPlatActif = Math.max(0, SEUIL_MINIMUM_PLAT - totalPlatActif);
  const maxTamponsUtilisables = Math.min(fideliteVerifiee?.tamponsDisponibles ?? 0, Math.floor(totalBrut / MONTANT_RECOMPENSE));
  const nbTamponsEffectif = Math.min(nbTampons, maxTamponsUtilisables);
  // Offre « menu étudiant offert » (jeudi dès 16 h et vendredi) : le moins cher des menus par groupe de 4 ; refusée si le client utilise ses points de fidélité.
  const offreMenuOuverte = offreMenuEtudiantOuverte();
  const prixMenusEtudiant = panier
    .filter((l) => l.produit.nom === NOM_PRODUIT_MENU_ETUDIANT)
    .flatMap((l) => Array.from({ length: l.quantite }, () => prixLigne(l)))
    .sort((x, y) => x - y);
  const nbMenusEtudiant = prixMenusEtudiant.length;
  const nbMenusOfferts = offreMenuOuverte && nbTamponsEffectif === 0 ? nombreMenusOfferts(nbMenusEtudiant) : 0;
  const remiseMenusOfferts = prixMenusEtudiant.slice(0, nbMenusOfferts).reduce((t, p) => t + Math.min(p, REDUCTION_MENU_OFFERT), 0);
  // Offre « 2ᵉ demi-poulet à -50 % » (test du mercredi 02/12) : une remise par paire de formules ; refusée si le client utilise ses points de fidélité ;
  // offre spéciale : jamais cumulée avec le Menu Étudiant offert, la canette offerte ni les points de fidélité gagnés.
  const prixFormulesPoulet = panier
    .filter((l) => l.produit.nom === NOM_PRODUIT_FORMULE_POULET)
    .flatMap((l) => Array.from({ length: l.quantite }, () => prixLigne(l)))
    .sort((x, y) => x - y);
  const nbFormulesPoulet = prixFormulesPoulet.length;
  const offrePouletOuverte = offrePoulet2eActive(dateCommande);
  const nbPairesPoulet = offrePouletOuverte && nbTamponsEffectif === 0 && nbMenusOfferts === 0 ? nombrePairesPoulet(nbFormulesPoulet) : 0;
  const remisePoulet2e = prixFormulesPoulet.slice(0, nbPairesPoulet).reduce((t, p) => t + remiseUnitairePoulet2e(p), 0);
  // Offre « 1 snack acheté, le 2ᵉ à -50 % » (vendredi 04/12) : une remise par paire de snacks de la liste ; mêmes règles (points de fidélité, pas de cumul).
  const prixSnacks2e = panier
    .filter((l) => estSnack2e(l.produit.nom))
    .flatMap((l) => Array.from({ length: l.quantite }, () => prixLigne(l)))
    .sort((x, y) => x - y);
  const nbSnacks2e = prixSnacks2e.length;
  const offreSnackOuverte = offreSnack2eActive(dateCommande);
  const nbPairesSnack = offreSnackOuverte && nbTamponsEffectif === 0 && nbMenusOfferts === 0 ? nombrePairesSnack(nbSnacks2e) : 0;
  const remiseSnack2e = prixSnacks2e.slice(0, nbPairesSnack).reduce((t, p) => t + remiseUnitaireSnack2e(p), 0);
  const offreSpecialeActive = nbMenusOfferts > 0 || nbPairesPoulet > 0 || nbPairesSnack > 0;
  const total = totalBrut - remiseMenusOfferts - remisePoulet2e - remiseSnack2e;
  const choixRecompenseRequis = maxTamponsUtilisables > 0 && !choixRecompenseFait;
  const livraisonPossible = parametres.livraisonActive && parametres.zonesActives.length > 0;
  const totalApresTampons = Math.max(0, total - nbTamponsEffectif * MONTANT_RECOMPENSE);
  const minimumLieu = minimumLivraison(lieu, parametres.minimumCommande);
  const minimumAtteint = totalApresTampons >= minimumLieu;
  const montantAPayer = totalApresTampons;

  useEffect(() => {
    if (!choixARetrouver) return;
    queueMicrotask(() => {
      appliquerChoix(choixARetrouver);
      setChoixARetrouver(null);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choixARetrouver]);

  // Arrivée par le bouton de l'e-mail « paiement non passé » : tout est rempli, on descend au choix du paiement.
  const repriseAppliquee = useRef(false);
  useEffect(() => {
    const reprise = recommande?.reprise;
    if (!pretPourPersistance || !reprise || repriseAppliquee.current) return;
    repriseAppliquee.current = true;
    queueMicrotask(() => {
      setTelephone(reprise.telephone);
      setPrenom(reprise.prenom);
      setNom(reprise.nom);
      appliquerChoix(reprise);
      setVue("validation");
      allerAuPaiement();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pretPourPersistance, recommande]);

  const paiementARefaire = paiementAnnule || !!recommande?.reprise;
  // Boisson 2 L offerte : calculée sur le montant que le client PAIE RÉELLEMENT (après ses points de fidélité), comme toutes les offres.
  const palierGroupeReel = palierGroupeActif(nbArticles, montantAPayer);
  const nbBoissonsOffertes = nombreBoissonsOffertes(nbArticles, montantAPayer);
  const boissonsOffertesAChoisir =
    nbBoissonsOffertes > 0
      ? Math.max(0, nbBoissonsOffertes - boissonOfferteSaveurs.slice(0, nbBoissonsOffertes).filter(Boolean).length)
      : 0;
  // Offre du jour : 1 canette offerte par tranche de 10 € PAYÉS (après points de fidélité), commandes servies le jour de l'offre.
  // Dès le 14/12/2026 : un plat, snack ou menu avec boisson déjà incluse exclut la canette offerte (même à 10 € et plus).
  const boissonDejaIncluse = regleBoissonIncluseActive(dateCommande) && panier.some((l) => ligneAvecBoissonIncluse(l.produit, l.boissonIncluse, l.sansBoisson));
  // Box offerte : elle remplace la canette offerte, et la commande ne rapporte pas de points de fidélité.
  const nbBox = offreSpecialeActive || nbTamponsEffectif > 0 ? 0 : nombreBoxOffertes(montantAPayer, dateCommande);
  const nbCanettesOffertes = offreSpecialeActive || nbTamponsEffectif > 0 || nbBox > 0 ? 0 : nombreCanettesOffertes(montantAPayer, dateCommande, boissonDejaIncluse);
  // Avec une canette offerte, 20 € payés = 1 point de fidélité (la moitié du montant compte, comme sur le serveur).
  const tauxPoints = nbCanettesOffertes > 0 ? TAUX_POINTS_AVEC_CANETTE : 1;
  // Offre du jour : 3 ailes + frites + salade offertes dès le seuil (commandes servies le jour de l'offre).
  const offreCadeauJour = offreCadeauActive(dateCommande);
  const offreCanetteJour = offreCanetteActive(dateCommande);
  const cadeauAcquis = nbBox > 0;
  const resteAvantCadeau = SEUIL_OFFRE_CADEAU - (montantAPayer % SEUIL_OFFRE_CADEAU);
  const nbSaucesCadeau = nbBox * NB_SAUCES_CADEAU;
  const saucesCadeauAChoisir = cadeauAcquis
    ? Math.max(0, nbSaucesCadeau - Array.from({ length: nbSaucesCadeau }, (_, i) => cadeauSauces[i]).filter(Boolean).length)
    : 0;
  const canettesOffertesAChoisir = Math.max(0, nbCanettesOffertes - canetteOfferteSaveurs.slice(0, nbCanettesOffertes).filter(Boolean).length);
  // Boisson 2 L offerte tous les 40 € (à toute heure) : progression vers la prochaine tranche.
  const resteAvantProchaineBoisson = SEUIL_GROUPE_4_MONTANT - (montantAPayer % SEUIL_GROUPE_4_MONTANT);
  // Points de fidélité (10 € payés = 1 point), en tenant compte de ce que le client a déjà cumulé s'il est reconnu.
  const reliquatFidelite = fideliteVerifiee?.montantCumule ?? 0;
  const pointsGagnesPour = (montant: number) =>
    Math.floor((reliquatFidelite + montant * tauxPoints) / MONTANT_RECOMPENSE) - Math.floor(reliquatFidelite / MONTANT_RECOMPENSE);
  const resteProchainPoint = (MONTANT_RECOMPENSE - ((reliquatFidelite + montantAPayer * tauxPoints) % MONTANT_RECOMPENSE)) / tauxPoints;
  const pointsProchainPoint = pointsGagnesPour(montantAPayer) + 1;
  // On pousse toujours vers l'objectif le plus proche : prochain point de fidélité ou prochaine boisson 2 L offerte.
  const platEtAvecCaValide = enGroupe ? (platEtAvecCa !== null && platEtAvecCa < nomsPlats.length ? platEtAvecCa : null) : platCourant;
  const etAvecCaBloque = enGroupe && platEtAvecCaValide === null;
  const viseBoisson2L = false; // offre boisson 2 L suspendue (BOISSON_2L_OFFERTE_ACTIVE)
  const pointsAuProchainPalier = pointsGagnesPour(montantAPayer + resteAvantProchaineBoisson);
  const pourcentageProchaineBoisson = viseBoisson2L
    ? Math.round(((montantAPayer % SEUIL_GROUPE_4_MONTANT) / SEUIL_GROUPE_4_MONTANT) * 100)
    : Math.round((((reliquatFidelite + montantAPayer * tauxPoints) % MONTANT_RECOMPENSE) / MONTANT_RECOMPENSE) * 100);

  const pulseTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  function declencherPulse() {
    setPulse(true);
    if (pulseTimeout.current) clearTimeout(pulseTimeout.current);
    pulseTimeout.current = setTimeout(() => setPulse(false), 250);
  }

  function changerDate(nouvelleDate: string) {
    setDateCommande(nouvelleDate);
    const tousCreneaux = creneauxPourDate(nouvelleDate, parametres.heureDebut, parametres.heureFin);
    const creneaux = canal === "livraison" ? possiblesLivraison(tousCreneaux, nouvelleDate, lieu) : tousCreneaux;
    setCreneauHeure(creneaux.includes(creneauHeure) ? creneauHeure : (creneaux[0] ?? ""));
    if (nouvelleDate !== aujourdHui) setModePaiement("stripe");
  }

  function plafonnerQuantite(produit: { id: string; stockJour: number | null }, ligneId: string | null, quantiteVoulue: number): number {
    if (produit.stockJour === null) return quantiteVoulue;
    const dejaAuPanier = panier
      .filter((l) => l.produit.id === produit.id && l.id !== ligneId)
      .reduce((somme, l) => somme + l.quantite, 0);
    return Math.max(0, Math.min(quantiteVoulue, produit.stockJour - dejaAuPanier));
  }

  function ajouterAuPanier(
    produit: ProduitPublic,
    viandesChoisies: string[],
    saucesChoisies: string[] = [],
    saveursChoisies: string[] = [],
    boissonIncluse: string | null = null,
    quantite: number = 1,
    saladeIncluse: boolean | null = null,
    accompagnementsInclus: string[] = [],
    sansBoisson: boolean = false,
    sansSauce: boolean = false,
    saladeOption: boolean = false,
    viandesSupp: string[] = [],
    saucesSupp: string[] = [],
    platForce?: number,
    oignonsFrits: boolean = false,
    viaSuggestion: boolean = false
  ) {
    declencherPulse();
    const platCible = platForce ?? platCourant;
    const memeTri = (a: string[], b: string[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
    const cle = (l: LignePanierPublique) =>
      l.produit.id === produit.id &&
      l.plat === platCible &&
      memeTri(l.viandes, viandesChoisies) &&
      memeTri(l.sauces, saucesChoisies) &&
      memeTri(l.saveurs, saveursChoisies) &&
      l.boissonIncluse === boissonIncluse &&
      l.sansBoisson === sansBoisson &&
      l.sansSauce === sansSauce &&
      l.saladeOption === saladeOption &&
      l.saladeIncluse === saladeIncluse &&
      memeTri(l.viandesSupp, viandesSupp) &&
      memeTri(l.saucesSupp, saucesSupp) &&
      l.oignonsFrits === oignonsFrits &&
      memeTri(l.accompagnementsInclus, accompagnementsInclus);

    const stockRestantAvantAjout = produit.stockJour !== null ? plafonnerQuantite(produit, null, produit.stockJour) : null;
    if (stockRestantAvantAjout !== null && quantite > stockRestantAvantAjout) {
      window.alert(
        stockRestantAvantAjout > 0
          ? `Il ne reste que ${stockRestantAvantAjout} ${produit.nom} disponible(s) aujourd'hui (déjà dans ton panier compris).`
          : `${produit.nom} est épuisé pour aujourd'hui, ou déjà entièrement dans ton panier.`
      );
    }

    setPanier((precedent) => {
      const existante = precedent.find(cle);
      if (existante) {
        return precedent.map((l) => {
          if (l !== existante) return l;
          const nouvelleQuantite = plafonnerQuantite(l.produit, l.id, l.quantite + quantite);
          return {
            ...l,
            quantite: nouvelleQuantite,
            quantiteSuggeree: viaSuggestion ? (l.quantiteSuggeree ?? 0) + (nouvelleQuantite - l.quantite) : l.quantiteSuggeree,
          };
        });
      }
      const quantiteAjoutee = plafonnerQuantite(produit, null, quantite);
      if (quantiteAjoutee <= 0) return precedent;
      return [
        ...precedent,
        {
          id: `${produit.id}-${Date.now()}-${Math.random()}`,
          produit,
          quantite: quantiteAjoutee,
          viandes: viandesChoisies,
          sauces: saucesChoisies,
          saveurs: saveursChoisies,
          boissonIncluse,
          sansBoisson,
          sansSauce,
          saladeOption,
          saladeIncluse,
          accompagnementsInclus,
          viandesSupp,
          saucesSupp,
          oignonsFrits,
          quantiteSuggeree: viaSuggestion ? quantiteAjoutee : undefined,
          plat: platCible,
        },
      ];
    });
    setMessagePlat(null);
  }

  function surClicProduit(produit: ProduitPublic) {
    // Une seule fenêtre pour tous les produits (plat du jour, menu, snack…) : mêmes étapes, même bouton « Ajouter · prix ».
    setProduitEnSelection(produit);
  }

  function modifierQuantite(id: string, delta: number) {
    setPanier((precedent) =>
      precedent
        .map((l) => {
          if (l.id !== id) return l;
          const quantite = plafonnerQuantite(l.produit, l.id, l.quantite + delta);
          return { ...l, quantite, quantiteSuggeree: l.quantiteSuggeree ? Math.min(l.quantiteSuggeree, quantite) : undefined };
        })
        .filter((l) => l.quantite > 0)
    );
  }

  function ligneAuPanierDirect(produitId: string, saveur: string | null) {
    // Uniquement les lignes du plat en cours : les + / − ne touchent jamais le plat d'une autre personne.
    return panier.find((l) => l.produit.id === produitId && l.plat === platCourant && (l.saveurs[0] ?? null) === saveur);
  }

  function quantiteProduit(produitId: string) {
    return panier.filter((l) => l.produit.id === produitId && l.plat === platCourant).reduce((somme, l) => somme + l.quantite, 0);
  }

  function appliquerBoisson(id: string, saveur: string | null) {
    setPanier((precedent) => precedent.map((l) => (l.id === id ? { ...l, sansBoisson: false, boissonIncluse: saveur } : l)));
    setLigneCorrectionBoisson(null);
  }

  function completerBoisson(ligne: LignePanierPublique) {
    if (saveurs.length > 1) {
      setLigneCorrectionBoisson(ligne);
      return;
    }
    appliquerBoisson(ligne.id, saveurs[0]?.nom ?? null);
  }

  function retirerBoisson(id: string) {
    setPanier((precedent) => precedent.map((l) => (l.id === id ? { ...l, sansBoisson: true, boissonIncluse: null } : l)));
  }

  function choisirMode(nouveau: "simple" | "groupee") {
    setMode(nouveau);
    setPlatActif(0);
    setNomsPlats([""]);
    setMessagePlat(null);
    suivreEvenement("mode_choisi");
  }

  /** Heure limite dépassée pour ce produit (commande du jour, ex. formule poulet avant 12 h) : plus commandable aujourd'hui. */
  function produitFerme(produit: ProduitPublic): boolean {
    return !!produit.commandeAvantHeure && dateCommande === aujourdHui && minutesMayotte >= produit.commandeAvantHeure * 60;
  }

  /** Mode « Juste moi » puis fenêtre de composition du produit d'une offre (Menu Étudiant, formule poulet…), comme un clic sur « Ajouter ». */
  function ouvrirProduitOffre(nomProduit: string, onglet: Onglet) {
    choisirMode("simple");
    setOnglet(onglet);
    const produit = produits.find((p) => p.nom === nomProduit);
    if (produit && produit.stockJour !== 0 && !produitFerme(produit)) setProduitEnSelection(produit);
    if (typeof window === "undefined") return;
    if (produit && produitFerme(produit)) {
      // Plus commandable aujourd'hui : on montre la carte NOUVEAUTÉ, qui explique l'heure limite, au lieu de ne rien faire.
      window.setTimeout(() => document.querySelector(".carte-nouveaute")?.scrollIntoView({ behavior: "smooth", block: "center" }), 150);
    } else {
      window.scrollTo({ top: 0 });
    }
  }

  /** Clic sur le bloc « Les plats du jour » : mode « Juste moi », onglet Plats du jour, et on descend jusqu'aux plats. */
  function ouvrirPlatsDuJour() {
    choisirMode("simple");
    setOnglet("plats");
    window.setTimeout(() => document.getElementById("onglets-menu")?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
  }

  function ouvrirMenusDepuisVisuel() {
    if (visuelDuJour?.produit) ouvrirProduitOffre(visuelDuJour.produit, "plats");
    else ouvrirProduitOffre(NOM_PRODUIT_MENU_ETUDIANT, "tacos");
  }

  function changerMode() {
    if (nbArticles > 0 && !window.confirm("Changer de mode videra le panier en cours. Continuer ?")) return;
    setPanier([]);
    setMode(null);
    setPlatActif(0);
    setNomsPlats([""]);
    setMessagePlat(null);
  }

  /** « Plat suivant » : passe à la personne suivante (en crée une si besoin) — bloqué tant que le plat actuel n'atteint pas le minimum. */
  function platSuivant() {
    if (resteAuPlatActif > 0) return;
    const suivant = platActif + 1;
    setNomsPlats((n) => (suivant < n.length ? n : [...n, ""]));
    setPlatActif(suivant);
    setMessagePlat(`Plat ${suivant + 1} : que prend la personne suivante ?`);
    setOnglet(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function ajouterUnPlat() {
    const vide = nomsPlats.findIndex((_, i) => !panier.some((l) => l.plat === i));
    const cible = vide !== -1 ? vide : nomsPlats.length;
    if (vide === -1) setNomsPlats((n) => [...n, ""]);
    setPlatActif(cible);
    setMessagePlat(`Plat ${cible + 1} : que prend la personne suivante ?`);
    aller("menu");
  }

  function modifierPlat(index: number) {
    setPlatActif(index);
    setMessagePlat(null);
    aller("menu");
  }

  function supprimerPlat(index: number) {
    if (nomsPlats.length <= 1) return;
    setPanier((p) => p.filter((l) => l.plat !== index).map((l) => (l.plat > index ? { ...l, plat: l.plat - 1 } : l)));
    setNomsPlats((n) => n.filter((_, i) => i !== index));
    setPlatActif((a) => Math.max(0, a > index ? a - 1 : a === index ? Math.max(0, index - 1) : a));
  }

  /** Changer de lieu : les créneaux changent, on garde l'heure choisie si le nouveau lieu la propose encore. */
  function changerLieu(nouveauId: string) {
    setLieuId(nouveauId);
    const nouveauLieu = trouverLieu(nouveauId);
    const possibles = possiblesLivraison(
      creneauxPourDate(dateCommande, parametres.heureDebut, parametres.heureFin),
      dateCommande,
      nouveauLieu
    );
    if (!possibles.includes(creneauHeure) || quand === "asap") {
      setCreneauHeure(possibles[0] ?? "");
      // Jamais déplacer en silence l'heure choisie par le client : il la rechoisit.
      if (quand === "heure") setQuand(null);
    }
  }

  /** « Dès que possible » : premier créneau de la première date ouverte. */
  function choisirAuPlusTot() {
    // Première date ouverte qui a encore un créneau possible (lieu à créneaux fixes : il peut n'en rester aucun aujourd'hui).
    let date = datesOuvertes[0] ?? aujourdHui;
    let possibles: string[] = [];
    for (const d of datesOuvertes.length > 0 ? datesOuvertes : [aujourdHui]) {
      const tous = creneauxPourDate(d, parametres.heureDebut, parametres.heureFin);
      // Livraison : seule la restriction exceptionnelle éventuelle s'applique (plus de délai minimum).
      possibles = canal === "livraison" ? possiblesLivraison(tous, d, lieu) : tous;
      date = d;
      if (possibles.length > 0) break;
    }
    setDateCommande(date);
    setCreneauHeure(possibles[0] ?? "");
    if (date !== aujourdHui) setModePaiement("stripe");
    setQuand("asap");
  }

  function aller(nouvelleVue: Vue) {
    suivreClic(`aller-${nouvelleVue}`);
    setErreur(null);
    setVue(nouvelleVue);
    window.scrollTo({ top: 0 });
  }

  async function commander() {
    setErreur(null);

    if (nbArticles === 0) {
      setErreur("Ton panier est vide.");
      return;
    }
    if (nbBoissonsOffertes > 0 && boissonOfferteSaveurs.slice(0, nbBoissonsOffertes).filter(Boolean).length < nbBoissonsOffertes) {
      setErreur("Choisis le parfum de ta boisson 2L offerte avant de valider.");
      return;
    }
    if (choixRecompenseRequis) {
      setErreur("Choisis d'abord si tu utilises ta récompense (oui ou non).");
      aller("panier");
      return;
    }
    if (!profilDejaConnu && !profil) {
      setErreur("Choisis ce qui te correspond le mieux (une seule fois) : ça nous permet de t'envoyer des offres adaptées.");
      return;
    }
    if (saucesCadeauAChoisir > 0) {
      setErreur(`Choisis les sauces de ${nbBox > 1 ? "tes box offertes" : "ta box offerte"} (3 ailes de poulet + frites + salade) avant de valider.`);
      return;
    }
    if (canettesOffertesAChoisir > 0) {
      setErreur(`Choisis le parfum de ta canette offerte${nbCanettesOffertes > 1 ? "s" : ""} avant de valider.`);
      return;
    }
    if (enGroupe) {
      const indexPlatsRemplis = nomsPlats.map((_, i) => i).filter((i) => panier.some((l) => l.plat === i));
      if (indexPlatsRemplis.length < 2) {
        setErreur("Une commande à plusieurs doit contenir au moins 2 plats. Ajoute un plat, ou repasse en « Juste moi ».");
        return;
      }
      const trop = indexPlatsRemplis.find((i) => totalDuPlat(i) < SEUIL_MINIMUM_PLAT);
      if (trop !== undefined) {
        setErreur(`Plat ${trop + 1} : il doit atteindre au moins ${SEUIL_MINIMUM_PLAT} € — ajoute un accompagnement ou une boisson.`);
        return;
      }
    }
    if (!canal) {
      setErreur("Choisis comment récupérer ta commande : sur place, à emporter ou en livraison.");
      return;
    }
    if (quand === null) {
      setErreur("Choisis « Dès que possible » ou une heure précise.");
      return;
    }
    if (!prenom.trim()) {
      setErreur("Indique ton prénom.");
      return;
    }
    if (!nom.trim()) {
      setErreur("Indique ton nom.");
      return;
    }
    const telephoneComplet = normaliserTelephone(telephone);
    if (!telephone.trim()) {
      setErreur("Indique ton numéro de téléphone.");
      return;
    }
    if (!telephoneComplet) {
      setErreur("Numéro de téléphone invalide — vérifie que tu l'as bien saisi (ex: 0639123456).");
      return;
    }
    let emailValide: string | null = null;
    if (email.trim()) {
      emailValide = normaliserEmail(email);
      if (!emailValide) {
        setErreur("Indique une adresse email valide.");
        return;
      }
    } else if (!emailDejaConnu) {
      setErreur("Indique ton adresse email.");
      return;
    }
    if (canal === "livraison") {
      if (!livraisonPossible) {
        setErreur("La livraison n'est pas disponible pour le moment — choisis sur place ou à emporter.");
        return;
      }
      if (!lieu) {
        setErreur("Choisis le lieu de livraison.");
        return;
      }
      if (lieu.village && !adresse.trim()) {
        setErreur("Précise l'endroit de livraison (mairie, CCAS, rue…).");
        return;
      }
      if (lieu.creneaux && !creneauxValides.includes(creneauHeure)) {
        setErreur("Choisis un des créneaux proposés pour ce lieu.");
        return;
      }
      if (!minimumAtteint) {
        setErreur(`Minimum ${euros(minimumLieu)} pour la livraison. Choisis le retrait sur place ou ajoute des articles.`);
        return;
      }
    }
    if (!accepteCgv) {
      setErreur("Tu dois accepter les CGV et la politique de confidentialité.");
      return;
    }

    setEnvoiEnCours(true);
    try {
      const lignes = panier.map((l) => ({
        produitId: l.produit.id,
        quantite: l.quantite,
        viandes: l.viandes,
        sauces: l.sauces,
        saveurs: l.saveurs,
        boissonIncluse: l.boissonIncluse,
        sansBoisson: l.sansBoisson,
        sansSauce: l.sansSauce,
        saladeOption: l.saladeOption,
        saladeIncluse: l.saladeIncluse,
        accompagnementsInclus: l.accompagnementsInclus,
        viandesSupplementaires: l.viandesSupp,
        saucesSupplementaires: l.saucesSupp,
        oignonsFrits: l.oignonsFrits || undefined,
        quantiteSuggeree: l.quantiteSuggeree || undefined,
        platIndex: enGroupe ? l.plat : null,
        pourQui: enGroupe ? nomsPlats[l.plat]?.trim() || null : null,
      }));

      const modePaiementEffectif: ModePaiement = commandeAvance ? "stripe" : modePaiement;

      const reponse = await fetch("/api/commande", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          canal,
          nom: nom.trim(),
          prenom: prenom.trim(),
          email: emailValide,
          telephone: telephoneComplet,
          modePaiement: modePaiementEffectif,
          creneauHeure,
          date: dateCommande,
          lieuId: canal === "livraison" ? lieuId : undefined,
          precision: canal === "livraison" ? adresse.trim() : undefined,
          zone: canal === "livraison" ? zone : undefined,
          consentementCgv: accepteCgv,
          lignes,
          fideliteTelephone: nbTamponsEffectif > 0 ? fideliteVerifiee?.telephone : undefined,
          fideliteEmail: nbTamponsEffectif > 0 ? fideliteVerifiee?.email : undefined,
          nbTampons: nbTamponsEffectif,
          boissonOfferteSaveurs: nbBoissonsOffertes > 0 ? boissonOfferteSaveurs.slice(0, nbBoissonsOffertes) : undefined,
          menuEtudiantOffert: nbMenusOfferts > 0 ? true : undefined,
          codeParrain: parrainActif?.code,
          canetteOfferteSaveurs: nbCanettesOffertes > 0 ? canetteOfferteSaveurs.slice(0, nbCanettesOffertes) : undefined,
          profil: !profilDejaConnu && profil ? profil : undefined,
          cadeauSauces: cadeauAcquis ? cadeauSauces.slice(0, nbSaucesCadeau) : undefined,
          sourceCampagne: lireSourceCampagne(),
        }),
      });
      const data = await reponse.json();
      if (!reponse.ok) {
        setErreur(data.error ?? "Échec de l'envoi de la commande.");
        return;
      }

      suivreEvenement("commande_validee");
      try {
        localStorage.setItem(CLE_IDENTITE, JSON.stringify({ telephone: telephone.trim(), prenom: prenom.trim(), nom: nom.trim() }));
      } catch {
        // Non bloquant : le client retapera son numéro la prochaine fois.
      }

      if (modePaiementEffectif === "stripe") {
        const reponsePaiement = await fetch("/api/commande/paiement", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ commandeId: data.commandeId }),
        });
        const dataPaiement = await reponsePaiement.json();
        if (!reponsePaiement.ok || !dataPaiement.url) {
          setErreur(dataPaiement.error ?? "Impossible de démarrer le paiement en ligne.");
          return;
        }
        try {
          localStorage.setItem(
            CLE_PANIER_PAIEMENT,
            JSON.stringify({
              quand: Date.now(),
              etat: { panier, boissonOfferteSaveurs, mode, platActif, nomsPlats },
              choix: { canal, lieuId, precision: adresse, email, canettesOffertes: canetteOfferteSaveurs },
            })
          );
        } catch {
          // Stockage indisponible : le panier de l'onglet reste la seule copie.
        }
        // Le panier n'est PAS vidé ici : si le client revient de la page de paiement sans payer, il le retrouve.
        // Il est vidé sur la page de confirmation (voir ViderPanier).
        window.location.assign(dataPaiement.url);
        return;
      }

      try {
        sessionStorage.removeItem(CLE_PANIER);
        localStorage.removeItem(CLE_PANIER_PAIEMENT);
      } catch {
        // Non bloquant.
      }
      router.push(`/commande-confirmee?canal=${canal}&commande=${data.commandeId}`);
    } catch {
      setErreur("Erreur réseau, réessaie.");
    } finally {
      setEnvoiEnCours(false);
    }
  }

  // ---- Briques d'affichage ----------------------------------------------------

  /** Ligne produit à configurer : toute la ligne s'ouvre, le « + » rond sert de repère. */
  function ligneProduit(produit: ProduitPublic, etiquette?: string) {
    const epuise = produit.stockJour === 0;
    const q = quantiteProduit(produit.id);
    return (
      <div key={produit.id} className="flex items-center gap-3 border-b border-gray-200 bg-white px-3 py-3 last:border-0">
        <button
          type="button"
          onClick={() => !epuise && surClicProduit(produit)}
          disabled={epuise}
          className="min-w-0 flex-1 text-left disabled:opacity-60"
        >
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-lg font-bold leading-tight text-gray-900">{produit.nom}</span>
            {etiquette && (
              <span className="rounded-full bg-[#2D5A27] px-2 py-0.5 text-xs font-bold text-white">{etiquette}</span>
            )}
            {q > 0 && <span className="rounded-full bg-[#8B2020] px-2 py-0.5 text-xs font-bold text-white">×{q}</span>}
          </span>
          {produit.description && <span className="mt-0.5 block text-sm leading-snug text-gray-800">{produit.description}</span>}
          {epuise ? (
            <span className="mt-0.5 block text-sm font-bold text-red-700">Épuisé aujourd&apos;hui</span>
          ) : (
            <span className="mt-0.5 block whitespace-nowrap text-xl font-extrabold" style={{ color: ROUGE }}>
              {euros(produit.prix)}
            </span>
          )}
          {produit.stockJour !== null && produit.stockJour > 0 && produit.stockJour <= 3 && (
            <span className="block text-sm font-bold text-orange-700">Plus que {produit.stockJour} !</span>
          )}
        </button>
        <BoutonPlus onClick={() => surClicProduit(produit)} label={`Choisir ${produit.nom}`} disabled={epuise} />
      </div>
    );
  }

  /** Ligne sans choix (grillade, accompagnement, boisson) : « + » ajoute tout de suite, compteur dès le premier ajout. */
  function ligneDirecte(produit: ProduitPublic, saveur: string | null) {
    const ligne = ligneAuPanierDirect(produit.id, saveur);
    const q = ligne?.quantite ?? 0;
    const pieces = piecesParPaquet(produit.nom);
    const epuise = produit.stockJour === 0;
    const nomAffiche = saveur ?? produit.nom;
    return (
      <div key={saveur ? `${produit.id}::${saveur}` : produit.id} className="flex items-center gap-2 border-b border-gray-200 bg-white px-3 py-2.5 last:border-0">
        <div className="min-w-0 flex-1">
          <p className="text-lg font-bold leading-tight text-gray-900">{nomAffiche}</p>
          {(q === 0 || epuise) && (
            <p className={`whitespace-nowrap text-xl font-extrabold ${epuise ? "text-red-700" : ""}`} style={epuise ? undefined : { color: ROUGE }}>
              {epuise ? "Épuisé aujourd'hui" : euros(produit.prix)}
            </p>
          )}
        </div>
        {q > 0 && ligne ? (
          <>
            <span className="whitespace-nowrap text-xl font-extrabold" style={{ color: ROUGE }}>
              {euros(produit.prix * q)}
            </span>
            <Stepper
              quantite={q * pieces}
              onMoins={() => modifierQuantite(ligne.id, -1)}
              onPlus={() => ajouterAuPanier(produit, [], [], saveur ? [saveur] : [])}
              label={nomAffiche}
            />
          </>
        ) : (
          <BoutonPlus
            onClick={() => ajouterAuPanier(produit, [], [], saveur ? [saveur] : [])}
            label={`Ajouter ${nomAffiche}`}
            disabled={epuise}
          />
        )}
      </div>
    );
  }

  function listeDirecte(liste: ProduitPublic[]) {
    return (
      <div className="overflow-hidden rounded-lg border border-gray-300">
        {liste.flatMap((produit) =>
          produit.nbSaveursMax > 0
            ? (produit.nom === NOM_PRODUIT_BOISSON_OFFERTE ? parfums2l : saveurs).map((s) => ligneDirecte(produit, s.nom))
            : [ligneDirecte(produit, null)]
        )}
      </div>
    );
  }

  /** « Avec ça ? » : canettes en un clic, le reste des boissons derrière « Autres ». */
  function blocBoissons() {
    if (groupes.boissons.length === 0) return null;
    const familles = [
      ...FAMILLES_BOISSON.map((f) => ({
        cle: f.valeur as string,
        titre: f.libelle,
        liste: groupes.boissons.filter((p) => p.familleBoisson === f.valeur && p.id !== produitCanetteRapide?.id),
      })),
      { cle: "autres", titre: "Autres boissons", liste: groupes.boissons.filter((p) => !p.familleBoisson && p.id !== produitCanetteRapide?.id) },
    ].filter((g) => g.liste.length > 0);
    return (
      <div className="rounded-lg border border-gray-300 bg-white p-3">
        {produitCanetteRapide && (
          <>
            <p className="text-base font-extrabold text-gray-900">
              Boissons · canette 33 cl <span style={{ color: ROUGE }}>{euros(produitCanetteRapide.prix)}</span>
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {saveurs.map((s) => {
                const q = ligneAuPanierDirect(produitCanetteRapide.id, s.nom)?.quantite ?? 0;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => ajouterAuPanier(produitCanetteRapide, [], [], [s.nom])}
                    className={`rounded-full border-2 px-4 py-2 text-sm font-bold active:scale-95 ${
                      q > 0 ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-400 bg-white text-gray-900"
                    }`}
                  >
                    {s.nom}
                    {q > 0 ? ` ×${q}` : ""}
                  </button>
                );
              })}
            </div>
          </>
        )}
        <button
          type="button"
          onClick={() => setAutresBoissonsOuvert((o) => !o)}
          className="mt-3 w-full rounded-lg border-2 border-dashed border-gray-500 py-2 text-sm font-bold text-gray-900"
        >
          {autresBoissonsOuvert ? "Masquer les autres boissons" : "Autres : 2 L, 50 cl, eau"}
        </button>
        {autresBoissonsOuvert && (
          <div className="mt-3 space-y-3">
            {familles.map((g) => (
              <div key={g.cle}>
                <p className="mb-1 text-sm font-extrabold uppercase tracking-wide text-gray-900">{g.titre}</p>
                {listeDirecte(g.liste)}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  /** Carte d'un produit (nom, prix, description, heure limite, bouton « Ajouter ») ; `nouveaute` ajoute le bandeau animé « NOUVEAUTÉ ». */
  function carteProduit(produit: ProduitPublic, nouveaute: boolean = false) {
    const ferme = produitFerme(produit);
    const epuise = produit.stockJour === 0 || ferme;
    const q = quantiteProduit(produit.id);
    return (
      <div
        key={produit.id}
        className={`overflow-hidden rounded-xl bg-white shadow-sm ${nouveaute ? "carte-nouveaute border-2 border-[#F2A53B]" : "border border-gray-300"}`}
      >
        {nouveaute && (
          <div className="bandeau-nouveaute px-3 py-1.5 text-center text-sm font-black tracking-widest text-gray-900">✨ NOUVEAUTÉ ✨</div>
        )}
        <div className="space-y-1 p-3">
          <div className="flex items-start justify-between gap-2">
            <p className="text-lg font-extrabold leading-tight text-gray-900">{produit.nom}</p>
            <p className="whitespace-nowrap text-lg font-extrabold" style={{ color: ROUGE }}>
              {euros(produit.prix)}
            </p>
          </div>
          {produit.description && <p className="text-sm text-gray-800">{produit.description}</p>}
          {estSnack2e(produit.nom) && offreSnack2eActive(aujourdHui) && (
            <p className="text-sm font-extrabold text-[#8B2020]">🌮 Aujourd&apos;hui : le 2ᵉ à -50 % !</p>
          )}
          {nouveaute && produit.nom === NOM_PRODUIT_FORMULE_POULET && offrePoulet2eActive(aujourdHui) && (
            <p className="text-sm font-extrabold text-[#8B2020]">🍗 Aujourd&apos;hui : le 2ᵉ demi-poulet à -50 % !</p>
          )}
          {produit.commandeAvantHeure && (
            <p className="text-sm font-bold" style={{ color: ferme ? "#B91C1C" : "#8B2020" }}>
              {ferme ? `Plus disponible aujourd'hui : commande avant ${produit.commandeAvantHeure} h` : `Commande avant ${produit.commandeAvantHeure} h`}
            </p>
          )}
          {produit.stockJour === 0 && !ferme && <p className="text-sm font-bold text-red-700">Épuisé aujourd&apos;hui</p>}
          {produit.stockJour !== null && produit.stockJour > 0 && produit.stockJour <= 3 && !ferme && (
            <p className="text-sm font-bold text-orange-700">Plus que {produit.stockJour} !</p>
          )}
          <button
            type="button"
            onClick={() => surClicProduit(produit)}
            disabled={epuise}
            className="mt-2 w-full rounded-lg py-3 text-base font-extrabold text-white active:scale-[0.99] disabled:opacity-40"
            style={{ backgroundColor: ROUGE }}
          >
            {q > 0 ? `Ajouter encore (déjà ×${q})` : "Ajouter"}
          </button>
        </div>
      </div>
    );
  }

  function contenuOnglet() {
    if (ongletActif === "plats") {
      return (
        <div className="space-y-4">
          {/* Une nouveauté est déjà montrée en haut du menu : jamais deux fois la même carte. */}
          {platsDuJour.filter((p) => !nouveautes.includes(p)).map((produit) => carteProduit(produit))}
          {blocBoissons()}
        </div>
      );
    }
    if (ongletActif === "tacos") {
      return (
        <div className="space-y-4">
          {menusSpeciaux.length > 0 && (
            <div>
              <Titre couleur={VERT}>Menus</Titre>
              <div className="mt-2 overflow-hidden rounded-lg border border-gray-300">
                {menusSpeciaux.map((p) => ligneProduit(p, "Menu"))}
              </div>
            </div>
          )}
          {groupes.tacos.length > 0 && (
            <div>
              <Titre>Tacos</Titre>
              <div className="mt-2 overflow-hidden rounded-lg border border-gray-300">
                {groupes.tacos.map((p) => ligneProduit(p))}
              </div>
            </div>
          )}
          {blocBoissons()}
        </div>
      );
    }
    if (ongletActif === "barquettes") {
      return (
        <div className="space-y-4">
          {groupes.barquettes.length > 0 && (
            <div>
              <Titre couleur={VERT} sousTitre="Frites, salade, sauces et viande">
                Barquettes
              </Titre>
              <div className="mt-2 overflow-hidden rounded-lg border border-gray-300">
                {groupes.barquettes.map((p) => ligneProduit(p))}
              </div>
            </div>
          )}
          {groupes.bowls.length > 0 && (
            <div>
              <Titre sousTitre="Frites, sauce fromagère, sauces et viande">Tacos Bowls</Titre>
              <div className="mt-2 overflow-hidden rounded-lg border border-gray-300">
                {groupes.bowls.map((p) => ligneProduit(p))}
              </div>
            </div>
          )}
          {blocBoissons()}
        </div>
      );
    }
    if (ongletActif === "grillades") {
      return (
        <div className="space-y-4">
          {groupes.grillades.length > 0 && (
            <div>
              <Titre>Grillades</Titre>
              <div className="mt-2">{listeDirecte(groupes.grillades)}</div>
            </div>
          )}
          {groupes.accompagnements.length > 0 && (
            <div>
              <Titre couleur={VERT}>Accompagnements</Titre>
              <div className="mt-2">{listeDirecte(groupes.accompagnements)}</div>
            </div>
          )}
          {blocBoissons()}
        </div>
      );
    }
    return null;
  }

  function lignePanier(l: LignePanierPublique) {
    return (
      <li key={l.id} className="rounded-lg border border-gray-300 bg-white p-3">
        <div className="flex items-start justify-between gap-2">
          <p className="text-lg font-bold leading-tight text-gray-900">{l.produit.nom}</p>
          <p className="whitespace-nowrap text-lg font-extrabold" style={{ color: ROUGE }}>
            {euros(prixLigne(l) * l.quantite)}
          </p>
        </div>
        <div className="mt-1 space-y-0.5 text-sm text-gray-800">
          {l.viandes.length > 0 && <p>{l.viandes.join(", ")}</p>}
          {l.saveurs.length > 0 && <p>{l.saveurs.join(", ")}</p>}
          {l.sauces.length > 0 && <p>Sauces : {l.sauces.join(", ")}</p>}
          {l.sansSauce && <p className="font-semibold">Sans sauce</p>}
          {l.saladeOption && <p>+ Salade (+{euros(l.produit.saladePrixOption ?? 0)})</p>}
          {l.viandesSupp.length > 0 && (
            <p className="font-semibold">
              + Viande en plus : {l.viandesSupp.join(", ")} (+{euros(l.viandesSupp.length * (produitViandeSupplementaire?.prix ?? 0))})
            </p>
          )}
          {l.saucesSupp.length > 0 && (
            <p className="font-semibold">
              + Sauce en plus : {l.saucesSupp.join(", ")} (+{euros(l.saucesSupp.length * (produitSauceSupplementaire?.prix ?? 0))})
            </p>
          )}
          {l.oignonsFrits && <p className="font-semibold">+ Oignons frits (+{euros(MONTANT_OIGNONS_FRITS)})</p>}
          {l.accompagnementsInclus.length > 0 && (
            <p>Accompagnement : {l.accompagnementsInclus.map(nomSansMultiplicateur).join(" + ")}</p>
          )}
          {l.saladeIncluse !== null && <p>{l.saladeIncluse ? "Avec salade" : "Sans salade"}</p>}
          {l.boissonIncluse && (
            <p>
              Boisson incluse : {l.boissonIncluse}
              {!boissonObligatoire(l.produit.nom) && l.produit.canetteIncluse && (
                <button type="button" onClick={() => retirerBoisson(l.id)} className="ml-2 font-semibold text-orange-700 underline">
                  Retirer (−{euros(supplementBoissonFormule(l.boissonIncluse, boissons50cl))})
                </button>
              )}
            </p>
          )}
          {l.sansBoisson && (
            <p className="font-semibold text-orange-700">
              Sans boisson (−{euros(MONTANT_REDUCTION_SANS_BOISSON)}){" "}
              <button type="button" onClick={() => completerBoisson(l)} className="underline">
                + Ajouter la boisson (+{euros(MONTANT_REDUCTION_SANS_BOISSON)})
              </button>
            </p>
          )}
        </div>
        <div className="mt-2 flex items-center justify-between">
          <Stepper
            quantite={l.quantite}
            onMoins={() => modifierQuantite(l.id, -1)}
            onPlus={() => modifierQuantite(l.id, 1)}
            label={l.produit.nom}
          />
          <div className="flex items-center gap-4">
            {["snacking", "menu_special", "plat_du_jour"].includes(l.produit.categorie) && (
              <button
                type="button"
                onClick={() => {
                  setLigneEnModification(l);
                  setProduitEnSelection(l.produit);
                }}
                className="text-sm font-extrabold underline"
                style={{ color: ROUGE }}
              >
                Modifier
              </button>
            )}
            <button type="button" onClick={() => setPanier((p) => p.filter((x) => x.id !== l.id))} className="text-sm font-semibold text-gray-800 underline">
              Supprimer
            </button>
          </div>
        </div>
      </li>
    );
  }

  // Choix des sauces de la box offerte : affiché dès le panier (juste sous le message « Bravo ») et rappelé à la validation.
  const blocChoixSauces = cadeauAcquis ? (
      <section
        id="cadeau-offert"
        className={`rounded-xl border-2 p-4 ${saucesCadeauAChoisir > 0 ? "border-red-700 bg-red-50" : "border-[#2D5A27] bg-green-50"}`}
      >
        <p className="text-base font-extrabold text-gray-900">
          🎁 {nbBox > 1 ? `Tes ${nbBox} box OFFERTES` : "Ta box OFFERTE"} : 3 ailes de poulet + frites + salade
        </p>
        <p className="mt-0.5 text-sm font-semibold text-gray-800">Choisis {NB_SAUCES_CADEAU} sauces pour {nbBox > 1 ? "chaque box" : "ta box"}</p>
        {Array.from({ length: nbSaucesCadeau }, (_, index) => (
          <div key={index} className="mt-2">
            <p className="text-sm font-semibold text-gray-900">
              {nbBox > 1 ? `Box n°${Math.floor(index / NB_SAUCES_CADEAU) + 1} · ` : ""}Sauce n°{(index % NB_SAUCES_CADEAU) + 1}
            </p>
            <div className="mt-1 flex flex-wrap gap-2">
              {sauces.map((sa) => (
                <button
                  key={sa.id}
                  type="button"
                  onClick={() =>
                    setCadeauSauces((prev) =>
                      Array.from({ length: Math.max(prev.length, index + 1) }, (_, i) => (i === index ? sa.nom : prev[i]))
                    )
                  }
                  className={`rounded-full border-2 px-4 py-2 text-sm font-bold ${
                    cadeauSauces[index] === sa.nom ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-400 bg-white text-gray-900"
                  }`}
                >
                  {sa.nom}
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>
  ) : null;

  // Choix du parfum de la canette offerte : affiché dès le panier et rappelé à la validation.
  const blocChoixCanette = nbCanettesOffertes > 0 ? (
      <section
        id="canette-offerte"
        className={`rounded-xl border-2 p-4 ${canettesOffertesAChoisir > 0 ? "border-red-700 bg-red-50" : "border-[#2D5A27] bg-green-50"}`}
      >
        <p className="text-base font-extrabold text-gray-900">
          🎁 Offre du jour : choisis {nbCanettesOffertes > 1 ? `tes ${nbCanettesOffertes} canettes OFFERTES` : "ta canette OFFERTE"}
        </p>
        {Array.from({ length: nbCanettesOffertes }, (_, index) => (
          <div key={index} className="mt-2">
            {nbCanettesOffertes > 1 && <p className="text-sm font-semibold text-gray-900">Canette offerte n°{index + 1}</p>}
            <div className="mt-1 flex flex-wrap gap-2">
              {saveurs.map((sv) => (
                <button
                  key={sv.id}
                  type="button"
                  onClick={() =>
                    setCanetteOfferteSaveurs((prev) =>
                      Array.from({ length: Math.max(prev.length, index + 1) }, (_, i) => (i === index ? sv.nom : prev[i]))
                    )
                  }
                  className={`rounded-full border-2 px-4 py-2 text-sm font-bold ${
                    canetteOfferteSaveurs[index] === sv.nom ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-400 bg-white text-gray-900"
                  }`}
                >
                  {sv.nom}
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>
  ) : null;

  // « Et avec ça ? » : frites, ailes de poulet, brochettes de bœuf, croupion et salade (la canette est dans le même bloc), ils restent affichés (avec la quantité) pour pouvoir en ajouter d'autres.
  const SUGGESTIONS_ET_AVEC_CA = ["Frites", "Ailes de poulet", "Brochettes bœuf", "Croupion", "Salade"];
  const accompagnementsSuggeres = SUGGESTIONS_ET_AVEC_CA.map((debut) =>
    produits.find((p) => p.nom.startsWith(debut) && p.nbSaveursMax === 0 && p.nbViandesMax === 0)
  ).filter((p): p is ProduitPublic => !!p);
  // Bandeau « plus que X € » (demande du patron, 2026-12-07) : à 2,50 € ou moins d'une canette offerte (puis d'un point de fidélité quand
  // l'offre canette est finie), avec des ajouts en un clic. Jamais avec des points utilisés ni une offre spéciale : elles ne se cumulent pas.
  const resteSeuil = offreCanetteJour ? montantParCanette(dateCommande) - (montantAPayer % montantParCanette(dateCommande)) : resteProchainPoint;
  const bandeauSeuilActif =
    montantAPayer > 0 && nbTamponsEffectif === 0 && !offreSpecialeActive && !offreCadeauJour && !(offreCanetteJour && boissonDejaIncluse) && resteSeuil > 0.001 && resteSeuil <= 2.5;
  const articlesSeuil = bandeauSeuilActif
    ? ["Patate douce", "Frites", "Jimbi", "Manioc", "Ailes de poulet", "Salade"]
        .map((debut) => produits.find((p) => p.nom.startsWith(debut) && p.nbSaveursMax === 0 && p.nbViandesMax === 0 && p.stockJour !== 0 && p.prix >= resteSeuil - 0.001))
        .filter((p): p is ProduitPublic => !!p)
        .slice(0, 3)
    : [];
  const bandeauSeuil = (ajoutDirect: boolean) =>
    bandeauSeuilActif ? (
      <div className="bandeau-seuil rounded-xl border-4 border-[#F2A53B] bg-white p-2 shadow-2xl" role="status">
        <p className="text-center text-sm font-extrabold" style={{ color: ROUGE }}>
          🎁 Plus que {euros(resteSeuil)} {offreCanetteJour ? "pour ta canette OFFERTE" : "pour 1 point de fidélité"}
        </p>
        {ajoutDirect ? (
          <div className="mt-1.5 flex justify-start gap-2 overflow-x-auto sm:justify-center">
            {articlesSeuil.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => ajouterAuPanier(p, [], [], [], null, 1, null, [], false, false, false, [], [], undefined, false, true)}
                className="shrink-0 whitespace-nowrap rounded-full border-2 border-[#8B2020] bg-[#FFF8F0] px-3 py-1.5 text-sm font-extrabold text-gray-900 active:scale-95"
              >
                + {nomSansMultiplicateur(p.nom)} {euros(p.prix)}
              </button>
            ))}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => document.getElementById("et-avec-ca")?.scrollIntoView({ behavior: "smooth", block: "start" })}
            className="mx-auto mt-2 block rounded-full border-2 border-[#8B2020] bg-[#FFF8F0] px-4 py-1.5 text-sm font-extrabold text-gray-900"
          >
            Choisir quoi ajouter ↑
          </button>
        )}
      </div>
    ) : null;

  // Plats du jour à la une : encore disponibles aujourd'hui, dans l'ordre voulu par le patron (poulet, poisson, … et le pilaou en dernier).
  const rangPlat = (nom: string) => (/pilaou/i.test(nom) ? 9 : /poulet/i.test(nom) ? 0 : /poisson grill/i.test(nom) ? 1 : 2);
  const platsALaUne = platsDuJour.filter((p) => p.stockJour !== 0 && !produitFerme(p)).sort((a, b) => rangPlat(a.nom) - rangPlat(b.nom));
  const libelleJourALaUne = new Intl.DateTimeFormat("fr-FR", { timeZone: "Indian/Mayotte", weekday: "long", day: "numeric", month: "long" }).format(
    new Date(`${aujourdHui}T12:00:00+03:00`)
  );

  const messageTotalApayer =
    nbTamponsEffectif > 0
      ? `${nbTamponsEffectif * NB_TAMPONS_RECOMPENSE} points de fidélité : −${euros(nbTamponsEffectif * MONTANT_RECOMPENSE)}`
      : nbMenusOfferts > 0
        ? `${nbMenusOfferts > 1 ? `${nbMenusOfferts} Menus Étudiants offerts` : "1 Menu Étudiant offert"} : −${euros(remiseMenusOfferts)}`
        : nbPairesPoulet > 0
          ? `${nbPairesPoulet > 1 ? `${nbPairesPoulet} demi-poulets à -50 %` : "2ᵉ demi-poulet à -50 %"} : −${euros(remisePoulet2e)}`
          : nbPairesSnack > 0
            ? `${nbPairesSnack > 1 ? `${nbPairesSnack} snacks à -50 %` : "2ᵉ snack à -50 %"} : −${euros(remiseSnack2e)}`
            : null;
  // Message de l'offre « 2ᵉ snack à -50 % » : explication, encouragement, ou refus si les points de fidélité sont utilisés.
  const messageOffreSnack2e = !offreSnackOuverte
    ? null
    : nbTamponsEffectif > 0 && nbSnacks2e >= 2
      ? "🌮 2ᵉ snack à -50 % : non cumulable avec tes points de fidélité. Décoche tes points de fidélité pour en profiter."
      : nbPairesSnack > 0
        ? "🌮 Ton 2ᵉ snack est à -50 % ! Offre non cumulable : pas de canette offerte ni de points de fidélité sur cette commande."
        : nbSnacks2e === 1
          ? `🌮 Offre du jour : ajoute un 2ᵉ snack (${LIBELLE_SNACKS_2E}), il est à -50 % !`
          : null;
  // Message de l'offre « 2ᵉ demi-poulet à -50 % » : explication, encouragement, ou refus si les points de fidélité sont utilisés.
  const messageOffrePoulet2e = !offrePouletOuverte
    ? null
    : nbTamponsEffectif > 0 && nbFormulesPoulet >= 2
      ? "🍗 2ᵉ demi-poulet à -50 % : non cumulable avec tes points de fidélité. Décoche tes points de fidélité pour en profiter."
      : nbPairesPoulet > 0
        ? "🍗 Ton 2ᵉ demi-poulet est à -50 % ! Offre non cumulable : pas de canette offerte ni de points de fidélité sur cette commande."
        : nbFormulesPoulet === 1
          ? `🍗 Offre du jour : ajoute un 2ᵉ demi-poulet, il est à -50 % (−${euros(remiseUnitairePoulet2e(prixFormulesPoulet[0]))}) !`
          : null;
  // Message d'encouragement / d'explication de l'offre du vendredi (avant 12 h, Menu Étudiant).
  const messageOffreMenuEtudiant = !offreMenuOuverte
    ? null
    : nbTamponsEffectif > 0 && nbMenusEtudiant >= MENUS_POUR_UN_OFFERT
      ? "🎁 Menu Étudiant offert : non cumulable avec tes points de fidélité. Décoche tes points de fidélité pour en profiter."
      : nbMenusOfferts > 0
        ? "🎁 Ton Menu Étudiant est offert ! Offre non cumulable : pas de canette offerte ni de points de fidélité sur cette commande."
        : nbMenusEtudiant > 0
          ? `🎁 Plus que ${MENUS_POUR_UN_OFFERT - (nbMenusEtudiant % MENUS_POUR_UN_OFFERT)} Menu${MENUS_POUR_UN_OFFERT - (nbMenusEtudiant % MENUS_POUR_UN_OFFERT) > 1 ? "s" : ""} Étudiant${MENUS_POUR_UN_OFFERT - (nbMenusEtudiant % MENUS_POUR_UN_OFFERT) > 1 ? "s" : ""} pour en avoir un OFFERT`
          : null;

  // Reconnaissance du client (points de fidélité) : mêmes propriétés pour la carte de l'accueil et celle du formulaire.
  const proprietesCarteFidelite: ComponentProps<typeof CarteFidelite> = {
    connecte: !!profilConnecte,
    telephoneExterne: telephone,
    emailExterne: email,
    montantPanier: total,
    nbTampons: nbTamponsEffectif,
    onChangeNbTampons: setNbTampons,
    onSoldeVerifie: (verifie, tel, mail, tamponsDisponibles, montantCumule) =>
      setFideliteVerifiee(
        verifie && tel && mail ? { telephone: tel, email: mail, tamponsDisponibles: tamponsDisponibles ?? 0, montantCumule: montantCumule ?? 0 } : null
      ),
    onOublierIdentite: () => {
      setTelephone("");
      setEmail("");
      try {
        localStorage.removeItem(CLE_IDENTITE);
      } catch {
        // rien à faire
      }
    },
    onPrefillIdentite: (infos) => {
      setTelephone((precedent) => precedent.trim() || infos.telephone);
      setEmail((precedent) => precedent.trim() || infos.email);
      if (infos.nom) setNom((precedent) => precedent.trim() || infos.nom!);
      if (infos.prenom) setPrenom((precedent) => precedent.trim() || infos.prenom!);
      if (canal === "livraison") {
        if (infos.zone) setZone((precedent) => precedent.trim() || infos.zone!);
      }
      const dernier = lieuPrincipalDeAdresse(infos.adresse);
      if (dernier) {
        const precision = dernier.village && infos.adresse?.includes(" — ") ? infos.adresse.split(" — ").slice(1).join(" — ").trim() : "";
        setDernierLieu({ lieuId: dernier.id, precision });
        if (canal === "livraison" && !lieuId) {
          changerLieu(dernier.id);
          if (precision) setAdresse(precision);
        }
      }
    },
  };

  const libelleQuand = commandeAvance
    ? `Le ${new Date(`${dateCommande}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}`
    : "Aujourd'hui";

  return (
    <div className={`min-h-screen ${enGroupe ? "pb-48" : "pb-28"}`} style={{ backgroundColor: FOND_PAGE }}>
      {paiementAnnule && (
        <div className="flex items-start justify-between gap-3 px-4 py-3 text-sm font-bold text-white" style={{ backgroundColor: "#8B2020" }} role="alert">
          <span>
            Paiement non terminé : ta commande n&apos;est PAS validée.
            {panier.length > 0 ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (vue !== "validation") aller("validation");
                    allerAuPaiement();
                  }}
                  className="mt-3 block w-full rounded-lg bg-white px-4 py-3.5 text-center text-lg font-extrabold text-[#8B2020]"
                >
                  {commandeAvance ? "💳 Réessayer le paiement" : "💳 Choisir un autre moyen de paiement"}
                </button>
                <a href="tel:0639638178" className="mt-2 block w-full rounded-lg border-2 border-white px-4 py-3 text-center text-base font-extrabold text-white">
                  📞 Appeler 3 Sauces
                </a>
              </>
            ) : (
              <>
                <span className="mt-2 block">Ton panier n&apos;a pas pu être retrouvé : ajoute à nouveau tes plats, ou appelle-nous.</span>
                <button
                  type="button"
                  onClick={() => {
                    setPaiementAnnule(false);
                    ouvrirPlatsDuJour();
                  }}
                  className="mt-3 block w-full rounded-lg bg-white px-4 py-3.5 text-center text-lg font-extrabold text-[#8B2020]"
                >
                  🍽️ Refaire ma commande
                </button>
                <a href="tel:0639638178" className="mt-2 block w-full rounded-lg border-2 border-white px-4 py-3 text-center text-base font-extrabold text-white">
                  📞 Appeler 3 Sauces
                </a>
              </>
            )}
          </span>
          <button type="button" onClick={() => setPaiementAnnule(false)} aria-label="Fermer ce message" className="shrink-0 text-lg leading-none">
            ✕
          </button>
        </div>
      )}
      {parrainActif && (vue === "menu" || vue === "panier") && (
        <div className="px-4 py-2.5 text-center text-sm font-extrabold text-white" style={{ backgroundColor: "#0F8B9B" }}>
          🤝 {parrainActif.prenom ? `${parrainActif.prenom} t'invite chez 3 Sauces !` : "Quelqu'un t'invite chez 3 Sauces !"} Passe ta 1ʳᵉ commande de 10 € ou plus : tes points de fidélité sont doublés.
        </div>
      )}
      {/* Un seul bandeau à la fois (moins de distraction) : l'offre du jour la plus forte, sinon la canette, sinon la fidélité. Toujours au-dessus du visuel. */}
      {offreMenuOuverte ? (
        <div className="px-4 py-2 text-center text-sm font-extrabold text-white" style={{ backgroundColor: "#0F8B9B" }}>
          🎁 AUJOURD&apos;HUI SEULEMENT : 3 Menus Étudiants achetés = le 4ᵉ OFFERT !
        </div>
      ) : offreSnack2eActive(aujourdHui) ? (
        <div className="px-4 py-2 text-center text-sm font-extrabold text-white" style={{ backgroundColor: "#0F8B9B" }}>
          🌮 AUJOURD&apos;HUI SEULEMENT sur 3sauces.fr : 1 snack acheté = le 2ᵉ à -50 % ! ({LIBELLE_SNACKS_2E})
        </div>
      ) : offrePoulet2eActive(aujourdHui) && !!formulePouletBandeau && formulePouletBandeau.stockJour !== 0 && !produitFerme(formulePouletBandeau) ? (
        <div className="px-4 py-2 text-center text-sm font-extrabold text-white" style={{ backgroundColor: "#0F8B9B" }}>
          🍗 AUJOURD&apos;HUI : le 2ᵉ demi-poulet grillé à -50 % ! Commande avant 12 h sur 3sauces.fr
        </div>
      ) : offreCadeauActive(aujourdHui) ? (
        <div className="px-4 py-2 text-center text-sm font-extrabold text-white" style={{ backgroundColor: "#0F8B9B" }}>
          🎁 Aujourd&apos;hui seulement, sur 3sauces.fr : dès {SEUIL_OFFRE_CADEAU} €, une BOX OFFERTE (3 ailes de poulet + frites + salade). Offre non cumulable.
        </div>
      ) : pointsDoublesPossibles(aujourdHui) ? (
        <div className="px-4 py-2 text-center text-sm font-extrabold text-white" style={{ backgroundColor: "#0F8B9B" }}>
          🎁 Aujourd&apos;hui seulement, sur 3sauces.fr : points de fidélité DOUBLÉS pour tous nos clients
        </div>
      ) : offreCanetteActive(aujourdHui) ? (
        <div className="px-4 py-2 text-center text-sm font-extrabold text-white" style={{ backgroundColor: "#0F8B9B" }}>
          🎁 Jusqu&apos;au {LIBELLE_FIN_OFFRE_CANETTE}, sur 3sauces.fr : 1 CANETTE OFFERTE par tranche de {montantParCanette(aujourdHui)} € payés{regleBoissonIncluseActive(aujourdHui) ? " (hors plats avec boisson incluse)" : ""}
        </div>
      ) : (
        <div className="px-4 py-2 text-center text-sm font-extrabold text-white" style={{ backgroundColor: VERT }}>
          🎁 10 € dépensés = 1 point de fidélité · 10 points de fidélité = 10 € offerts
        </div>
      )}

      {/* Les plats du jour à la une (demande du patron, 2026-12-08) : toujours la carte du jour, sauf si une offre d'un jour a son propre visuel. */}
      {!visuelDuJour && vue === "menu" && mode === null && platsALaUne.length > 0 && (
        <div className="mx-auto max-w-lg px-4 pt-3">
          <button
            type="button"
            onClick={() => {
              suivreClic("visuel-plats-du-jour");
              ouvrirPlatsDuJour();
            }}
            style={{ backgroundColor: fondPlatsDuJour(aujourdHui) }}
            className="block w-full overflow-hidden rounded-2xl text-left shadow-md active:scale-[0.99]"
          >
            <span className="block px-4 pt-4 text-center text-3xl font-extrabold italic text-[#E4392F]">Les plats du jour</span>
            <span className="block pb-2 text-center text-xs font-extrabold uppercase tracking-widest text-[#0B2A3A]">
              {libelleJourALaUne} · quantité limitée
            </span>
            <span className="block space-y-2 px-3 pb-3">
              {platsALaUne.map((p, i) => (
                <span
                  key={p.id}
                  className="flex items-center justify-between gap-3 rounded-xl border-l-8 bg-white px-3 py-2.5 shadow-sm"
                  style={{ borderLeftColor: ["#E4392F", "#0E8FAD", "#1E9E6A", "#F29F05"][i % 4] }}
                >
                  <span className="min-w-0">
                    <span className="block text-base font-extrabold leading-tight text-[#0B2A3A]">{p.nom.replace("1/2", "½").replace(/\s+/g, " ")}</span>
                    {p.description && <span className="block text-xs font-semibold text-gray-600">{p.description}</span>}
                    {p.commandeAvantHeure ? <span className="block text-xs font-extrabold text-[#E4392F]">Commande avant {p.commandeAvantHeure} h</span> : null}
                  </span>
                  <span className="shrink-0 rounded-full bg-[#FFD23F] px-3 py-1 text-base font-extrabold text-[#0B2A3A]">{euros(p.prix)}</span>
                </span>
              ))}
            </span>
            <span className="block py-3 text-center text-lg font-extrabold text-white" style={{ backgroundColor: ROUGE }}>
              👉 Clique ici pour commander !
            </span>
          </button>
        </div>
      )}

      {visuelDuJour && vue === "menu" && mode === null ? (
        <div className="mx-auto flex max-w-3xl justify-center px-4 pt-3">
          {/* Un clic sur le visuel ouvre directement la composition du Menu Étudiant. */}
          <button type="button" onClick={() => { suivreClic("visuel-offre"); ouvrirMenusDepuisVisuel(); }} aria-label="Commander la formule en vedette" className={`block w-full max-w-[360px] active:scale-[0.99] ${visuelDuJour.carreSeul ? "sm:max-w-[440px]" : "sm:max-w-[880px]"}`}>
            <picture>
              {!visuelDuJour.carreSeul && <source media="(min-width: 640px)" srcSet={visuelDuJour.paysage} />}
              { }
              <img src={visuelDuJour.carre} alt={visuelDuJour.alt} className="h-auto w-full rounded-xl shadow-md" />
            </picture>
          </button>
        </div>
      ) : null}
      {visuelDuJour && vue === "menu" && mode === null ? (
        <div className="mx-auto flex max-w-3xl justify-center px-4 pt-3">
          <button
            type="button"
            onClick={() => {
              suivreClic("bouton-clique-ici");
              ouvrirMenusDepuisVisuel();
            }}
            className="flex w-full max-w-[360px] items-center justify-center gap-3 rounded-xl px-4 py-3.5 text-lg font-extrabold text-white shadow-md active:scale-[0.99] sm:max-w-[880px]"
            style={{ backgroundColor: ROUGE }}
          >
            <span aria-hidden="true" className="animate-bounce text-2xl">👉</span>
            Clique ici pour commander !
          </button>
        </div>
      ) : null}

      {vue === "menu" && (
        <div className="mx-auto max-w-lg px-4 pt-3">
          <div className="rounded-lg border-2 border-[#2D5A27] bg-[#FFF8F0]">
            {/* Une seule ligne tant que le client ne l'ouvre pas : le menu reste visible sans défiler. */}
            <button
              type="button"
              onClick={() => setAccueilFideliteOuvert((v) => !v)}
              aria-expanded={accueilFideliteOuvert}
              className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
            >
              <span className="text-sm font-extrabold text-gray-900">
                {fideliteVerifiee
                  ? (() => {
                      const points = progressionTampons(fideliteVerifiee.montantCumule, fideliteVerifiee.tamponsDisponibles);
                      if (points === 0) return "🎁 Ton compte fidélité · voir mes points de fidélité";
                      return `🎁 Tu as ${points} point${points > 1 ? "s" : ""} de fidélité${
                        fideliteVerifiee.tamponsDisponibles > 0 ? ` · ${fideliteVerifiee.tamponsDisponibles * MONTANT_RECOMPENSE} € de récompense` : ""
                      }`;
                    })()
                  : profilConnecte
                    ? `🎁 Bonjour${profilConnecte.prenom ? ` ${profilConnecte.prenom}` : ""} · voir mes points de fidélité`
                    : "🎁 Mon espace 3 Sauces : mes points de fidélité"}
              </span>
              <span aria-hidden="true" className="text-gray-700">
                {accueilFideliteOuvert ? "▲" : "▼"}
              </span>
            </button>
            {/* Toujours monté (même replié) : la reconnaissance du client et ses points se calculent dès l'arrivée. */}
            <div className={accueilFideliteOuvert ? "space-y-2 px-3 pb-3" : "hidden"}>
              <CarteFidelite {...proprietesCarteFidelite} integre />
            </div>
          </div>
        </div>
      )}

      {vue === "menu" && mode === null && (
        <div className="mx-auto max-w-lg space-y-4 p-4">
          <h2 className="pt-2 text-2xl font-extrabold text-gray-900">Tu commandes pour combien de personnes ?</h2>
          <button
            type="button"
            onClick={() => choisirMode("simple")}
            className="w-full rounded-xl p-5 text-left text-white shadow-md active:scale-[0.99]"
            style={{ backgroundColor: VERT }}
          >
            <span className="block text-2xl font-extrabold">Juste moi</span>
          </button>
          <button
            type="button"
            onClick={() => choisirMode("groupee")}
            className="w-full rounded-xl p-5 text-left text-white shadow-md active:scale-[0.99]"
            style={{ backgroundColor: ROUGE }}
          >
            <span className="block text-2xl font-extrabold">Plusieurs personnes</span>
          </button>
          <PlanAcces />
          <FooterLegal />
        </div>
      )}

      {vue === "menu" && mode !== null && (
        <>
          <div className="sticky top-0 z-30">
          {enGroupe && (
            <div className="border-b-2 border-[#8B2020] bg-white shadow-sm">
              <div className="mx-auto max-w-lg space-y-2 px-4 py-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-lg font-extrabold" style={{ color: ROUGE }}>
                    Tu remplis le plat {platActif + 1}
                  </p>
                  <p className="whitespace-nowrap text-base font-extrabold text-gray-900">{euros(totalPlatActif)}</p>
                </div>
                <input
                  value={nomsPlats[platActif] ?? ""}
                  onChange={(e) => setNomsPlats((n) => n.map((v, i) => (i === platActif ? e.target.value : v)))}
                  placeholder="Pour qui ? (prénom, facultatif)"
                  className="w-full rounded-lg border border-gray-400 bg-white px-3 py-2 text-base text-gray-900"
                />
                <div className="flex gap-2 overflow-x-auto">
                  {nomsPlats.map((nomPlat, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setPlatActif(i)}
                      className={`shrink-0 whitespace-nowrap rounded-full border-2 px-3 py-1 text-sm font-bold ${
                        i === platActif ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-400 bg-white text-gray-900"
                      }`}
                    >
                      Plat {i + 1}
                      {nomPlat.trim() ? ` · ${nomPlat.trim()}` : ""} · {euros(totalDuPlat(i))}
                    </button>
                  ))}
                </div>
                {messagePlat && <p className="rounded-lg bg-[#2D5A27] px-3 py-2 text-sm font-extrabold text-white">{messagePlat}</p>}
              </div>
            </div>
          )}
          <div id="onglets-menu" className="border-b border-gray-300 bg-[#F5F0E8]/95 backdrop-blur">
            {/* Tous les onglets visibles d'un coup, à largeur égale (le titre passe sur 2 lignes si besoin) : plus de défilement caché sur téléphone. */}
            <div className="mx-auto grid max-w-lg gap-1.5 px-3 py-2" style={{ gridTemplateColumns: `repeat(${Math.max(onglets.length, 1)}, minmax(0, 1fr))` }}>
              {onglets.map((o) => (
                <button
                  key={o.cle}
                  type="button"
                  onClick={() => {
                    suivreClic(`onglet-${o.cle}`);
                    setOnglet(o.cle);
                    setAutresBoissonsOuvert(false);
                  }}
                  className={`flex min-h-[3rem] items-center justify-center rounded-xl border-2 px-1 py-1.5 text-center text-[13px] font-extrabold leading-tight sm:text-sm ${
                    ongletActif === o.cle ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-400 bg-white text-gray-900"
                  }`}
                >
                  {o.titre}
                </button>
              ))}
            </div>
          </div>
          </div>
          <div className="mx-auto max-w-lg space-y-4 p-4">
            <button type="button" onClick={changerMode} className="text-base font-bold text-gray-900 underline">
              ← Changer de mode ({enGroupe ? "plusieurs personnes" : "juste moi"})
            </button>
            {nouveautes.map((produit) => carteProduit(produit, true))}
            {contenuOnglet()}
            <PlanAcces />
            <FooterLegal />
          </div>
        </>
      )}

      {avisRecommande && (vue === "menu" || vue === "panier") && (
        <p className="mx-auto mt-3 max-w-2xl rounded-lg bg-[#2D5A27] px-3 py-2 text-sm font-bold text-white">🔁 {avisRecommande}</p>
      )}
      {vue === "panier" && (
        <div className="mx-auto max-w-lg space-y-4 p-4">
          <button type="button" onClick={() => aller("menu")} className="text-base font-bold text-gray-900 underline">
            ← Continuer mes achats
          </button>
          <h2 className="text-2xl font-extrabold text-gray-900">Ton panier</h2>
          {panier.length === 0 && <p className="text-base text-gray-800">Ton panier est vide.</p>}
          {enGroupe ? (
            <div className="space-y-4">
              {nomsPlats.map((nomPlat, i) => {
                const lignesPlat = panier.filter((l) => l.plat === i);
                if (lignesPlat.length === 0) return null;
                const sous = totalDuPlat(i);
                return (
                  <div key={i} className="space-y-2 rounded-xl border-2 border-[#8B2020] bg-white/60 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-base font-extrabold text-gray-900">
                        Plat {i + 1}
                        {nomPlat.trim() ? ` · ${nomPlat.trim()}` : ""}
                      </p>
                      <p className="whitespace-nowrap text-base font-extrabold" style={{ color: ROUGE }}>
                        {euros(sous)}
                      </p>
                    </div>
                    {sous < SEUIL_MINIMUM_PLAT && (
                      <p className="text-sm font-bold text-red-800">Encore {euros(SEUIL_MINIMUM_PLAT - sous)} pour valider ce plat.</p>
                    )}
                    <ul className="space-y-2">{lignesPlat.map(lignePanier)}</ul>
                    <div className="flex gap-4">
                      <button type="button" onClick={() => modifierPlat(i)} className="text-sm font-bold text-gray-900 underline">
                        Modifier ce plat
                      </button>
                      {nomsPlats.length > 1 && (
                        <button type="button" onClick={() => supprimerPlat(i)} className="text-sm font-bold text-red-800 underline">
                          Supprimer ce plat
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              <button
                type="button"
                onClick={ajouterUnPlat}
                className="w-full rounded-xl py-3 text-base font-extrabold text-white"
                style={{ backgroundColor: VERT }}
              >
                + Ajouter un plat (une autre personne)
              </button>
              {nbPlatsRemplis < 2 && nbArticles > 0 && (
                <p className="rounded-lg bg-amber-100 p-3 text-sm font-bold text-amber-950">
                  Une commande à plusieurs doit avoir au moins 2 plats : ajoute un plat, ou{" "}
                  <button type="button" onClick={changerMode} className="underline">
                    repasse en « Juste moi »
                  </button>
                  .
                </p>
              )}
            </div>
          ) : (
            <ul className="space-y-3">{panier.map(lignePanier)}</ul>
          )}

          {blocChoixSauces}
          {blocChoixCanette}

          {nbArticles > 0 && (accompagnementsSuggeres.length > 0 || (produitCanetteRapide && saveurs.length > 0)) && (
            <div className="rounded-xl border-4 border-[#8B2020] bg-[#FFF1E0] p-4" id="et-avec-ca">
              <p className="text-2xl font-extrabold leading-tight" style={{ color: ROUGE }}>
                Et avec ça ?
              </p>
              <p className="mt-0.5 text-sm font-semibold text-gray-800">
                Ajoute-le en un clic
                {!viseBoisson2L ? ` · il te manque ${euros(resteProchainPoint)} pour ton prochain point de fidélité` : ""}
              </p>
              {enGroupe && (
                <div className="mt-3 rounded-lg border-2 border-[#1E3A8A] bg-white p-3">
                  <p className="text-sm font-extrabold uppercase tracking-wide text-[#1E3A8A]">① Pour quel plat ?</p>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {nomsPlats.map((nom, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setPlatEtAvecCa(i)}
                        className={`rounded-lg border-2 px-3 py-3 text-base font-extrabold ${
                          platEtAvecCaValide === i
                            ? "border-[#1E3A8A] bg-[#1E3A8A] text-white"
                            : "border-dashed border-[#1E3A8A] bg-[#EEF2FF] text-[#1E3A8A]"
                        }`}
                      >
                        <span className="block">
                          {platEtAvecCaValide === i ? "✓ " : ""}
                          {nom.trim() ? nom : `Plat ${i + 1}`}
                        </span>
                        <span className="block text-lg">{euros(totalDuPlat(i))}</span>
                      </button>
                    ))}
                  </div>
                  {etAvecCaBloque && <p className="mt-2 text-sm font-bold text-amber-900">Choisis d&apos;abord le plat concerné.</p>}
                </div>
              )}
              {enGroupe && (
                <p className="mt-4 text-sm font-extrabold uppercase tracking-wide" style={{ color: ROUGE }}>
                  ② Que veux-tu ajouter{platEtAvecCaValide !== null ? ` à ${nomsPlats[platEtAvecCaValide]?.trim() || `Plat ${platEtAvecCaValide + 1}`}` : ""} ?
                </p>
              )}
              {enGroupe && platEtAvecCaValide !== null && (
                <p className="sticky top-2 z-30 mt-2 rounded-lg bg-[#1E3A8A] px-3 py-2 text-center text-base font-extrabold text-white shadow-lg">
                  {nomsPlats[platEtAvecCaValide]?.trim() || `Plat ${platEtAvecCaValide + 1}`} : {euros(totalDuPlat(platEtAvecCaValide))} en ce moment
                </p>
              )}
              {accompagnementsSuggeres.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {accompagnementsSuggeres.map((p) => {
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => ajouterAuPanier(p, [], [], [], null, 1, null, [], false, false, false, [], [], platEtAvecCaValide ?? undefined, false, true)}
                        disabled={etAvecCaBloque}
                        className="rounded-full disabled:opacity-40 border-2 border-[#8B2020] bg-white px-4 py-2 text-base font-extrabold text-gray-900 active:scale-95"
                      >
                        {p.nom} + {euros(p.prix)}
                        {!viseBoisson2L && p.prix >= resteProchainPoint ? " · +1 point de fidélité" : ""}
                      </button>
                    );
                  })}
                </div>
              )}
              {produitCanetteRapide && saveurs.length > 0 && (
                <>
                  <p className="mt-3 text-sm font-extrabold text-gray-900">
                    Une canette ? + {euros(produitCanetteRapide.prix)}
                    {!viseBoisson2L && produitCanetteRapide.prix >= resteProchainPoint ? " · +1 point de fidélité" : ""}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-2">
                    {saveurs.map((s) => {
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => ajouterAuPanier(produitCanetteRapide, [], [], [s.nom], null, 1, null, [], false, false, false, [], [], platEtAvecCaValide ?? undefined, false, true)}
                          disabled={etAvecCaBloque}
                          className="rounded-full disabled:opacity-40 border-2 border-[#8B2020] bg-white px-4 py-2 text-sm font-bold text-gray-900 active:scale-95"
                        >
                          {s.nom}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          <div className="rounded-lg bg-white p-4 text-gray-900">
            <div className="flex items-baseline justify-between">
              <span className="text-lg font-bold">Total</span>
              <span className="text-2xl font-extrabold">{euros(total + remiseMenusOfferts)}</span>
            </div>
            {messageOffreMenuEtudiant && <p className="mt-1 text-sm font-extrabold text-[#8B2020]">{messageOffreMenuEtudiant}</p>}
            {messageOffrePoulet2e && <p className="mt-1 text-sm font-extrabold text-[#8B2020]">{messageOffrePoulet2e}</p>}
            {messageOffreSnack2e && <p className="mt-1 text-sm font-extrabold text-[#8B2020]">{messageOffreSnack2e}</p>}
            {messageTotalApayer && (
              <p className="mt-1 text-sm font-bold text-[#2D5A27]">
                {messageTotalApayer} · Total à payer : {euros(montantAPayer)}
              </p>
            )}
          </div>

          {/* Récompense : juste sous le total. Réponse OBLIGATOIRE (oui ou non) avant de pouvoir commander. */}
          {nbArticles > 0 && fideliteVerifiee && fideliteVerifiee.tamponsDisponibles > 0 && (
            <div id="choix-recompense" className={`rounded-xl border-4 p-3 ${choixRecompenseRequis ? "border-[#8B2020] bg-[#FFF8F0]" : "border-[#2D5A27] bg-green-50"}`}>
              <p className="text-lg font-extrabold text-gray-900">
                🎁 Tu as {fideliteVerifiee.tamponsDisponibles * MONTANT_RECOMPENSE} € de récompense
              </p>
              {maxTamponsUtilisables === 0 ? (
                <p className="mt-1 text-sm font-bold text-gray-900">
                  Ajoute encore {euros(MONTANT_RECOMPENSE - total)} à ton panier pour pouvoir l&apos;utiliser.
                </p>
              ) : (
                <>
                  <p className="mt-1 text-base font-extrabold text-gray-900">Veux-tu l&apos;utiliser sur cette commande ?</p>
                  {offreCanetteJour && <p className="mt-1 text-sm font-bold text-[#8B2020]">Si tu l&apos;utilises, tu n&apos;as pas la canette offerte (offres non cumulables).</p>}
                  <div className="mt-2 space-y-2">
                    {Array.from({ length: maxTamponsUtilisables }, (_, i) => maxTamponsUtilisables - i).map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => {
                          setNbTampons(k);
                          setChoixRecompenseFait(true);
                        }}
                        className={`w-full rounded-xl border-2 px-4 py-3 text-left text-base font-extrabold ${
                          choixRecompenseFait && nbTamponsEffectif === k ? "border-[#2D5A27] bg-[#2D5A27] text-white" : "border-[#2D5A27] bg-white text-gray-900"
                        }`}
                      >
                        {choixRecompenseFait && nbTamponsEffectif === k ? "✓ " : ""}Oui, utiliser {euros(k * MONTANT_RECOMPENSE)} · −{euros(k * MONTANT_RECOMPENSE)} sur ma commande
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setNbTampons(0);
                        setChoixRecompenseFait(true);
                      }}
                      className={`w-full rounded-xl border-2 px-4 py-3 text-left text-base font-extrabold ${
                        choixRecompenseFait && nbTamponsEffectif === 0 ? "border-gray-700 bg-gray-700 text-white" : "border-gray-500 bg-white text-gray-900"
                      }`}
                    >
                      {choixRecompenseFait && nbTamponsEffectif === 0 ? "✓ " : ""}Non, je la garde pour une prochaine commande
                    </button>
                  </div>
                  {choixRecompenseRequis && <p className="mt-2 text-sm font-bold text-[#8B2020]">Choisis oui ou non pour pouvoir commander.</p>}
                </>
              )}
            </div>
          )}

          {nbArticles > 0 && !offreSpecialeActive && (
            <div className="rounded-lg border-2 border-[#2D5A27] bg-white p-3">
              {nbBoissonsOffertes > 0 && (
                <p className="mb-1 text-sm font-extrabold" style={{ color: VERT }}>
                  Bravo : {nbBoissonsOffertes} boisson{nbBoissonsOffertes > 1 ? "s" : ""} 2 L offerte{nbBoissonsOffertes > 1 ? "s" : ""} !
                </p>
              )}
              {offreCanetteJour && nbTamponsEffectif > 0 && (
                <p className="mb-1 text-sm font-extrabold" style={{ color: "#8B2020" }}>
                  Tu utilises tes points de fidélité : pas de canette offerte sur cette commande (offres non cumulables).
                </p>
              )}
              {offreCanetteJour && nbTamponsEffectif === 0 && boissonDejaIncluse && (
                <p className="mb-1 text-sm font-extrabold" style={{ color: "#1F3A5F" }}>
                  Ton panier comprend déjà une boisson : pas de canette offerte en plus (offres non cumulables).
                </p>
              )}
              {offreCanetteJour && nbTamponsEffectif === 0 && !boissonDejaIncluse && !cadeauAcquis && (
                <p className="mb-1 text-sm font-extrabold" style={{ color: nbCanettesOffertes > 0 ? VERT : "#1F3A5F" }}>
                  {nbCanettesOffertes > 0
                    ? `🎁 Bravo : ${nbCanettesOffertes > 1 ? `${nbCanettesOffertes} canettes OFFERTES` : "1 canette OFFERTE"} avec cette commande ! Plus que ${euros(montantParCanette(dateCommande) - (montantAPayer % montantParCanette(dateCommande)))} pour la suivante.`
                    : `Plus que ${euros(montantParCanette(dateCommande) - (montantAPayer % montantParCanette(dateCommande)))} : 1 canette OFFERTE`}
                </p>
              )}
              {offreCadeauJour && (
                <p className="mb-1 text-sm font-extrabold" style={{ color: cadeauAcquis ? VERT : "#1F3A5F" }}>
                  {cadeauAcquis
                    ? "🎁 Bravo : une box OFFERTE (3 ailes de poulet + frites + salade) avec cette commande ! Elle remplace la canette offerte et les points de fidélité."
                    : nbTamponsEffectif > 0
                      ? "Tu utilises tes points de fidélité : pas de box offerte sur cette commande (offres non cumulables)."
                      : `Plus que ${euros(resteAvantCadeau)} : une box OFFERTE (3 ailes de poulet + frites + salade)`}
                </p>
              )}
              <p className={`text-sm font-extrabold text-gray-900 ${cadeauAcquis ? "hidden" : ""}`}>
                {viseBoisson2L
                  ? `Plus que ${euros(resteAvantProchaineBoisson)} : ${nbBoissonsOffertes > 0 ? "une autre" : "une"} boisson 2 L offerte et ${pointsAuProchainPalier} point${pointsAuProchainPalier > 1 ? "s" : ""} de fidélité avec cette commande`
                  : `Ajoute encore ${euros(resteProchainPoint)} : tu gagnes ${pointsProchainPoint} point${pointsProchainPoint > 1 ? "s" : ""} de fidélité avec cette commande${tauxPoints < 1 ? " (avec la canette offerte : 1 point tous les 20 €)" : ""}`}
              </p>
              <div className={`mt-2 h-3 overflow-hidden rounded-full bg-gray-200 ${cadeauAcquis ? "hidden" : ""}`}>
                <div className="h-full rounded-full" style={{ width: `${pourcentageProchaineBoisson}%`, backgroundColor: VERT }} />
              </div>
              {fideliteVerifiee ? (
                <>
                  {progressionTampons(fideliteVerifiee.montantCumule, fideliteVerifiee.tamponsDisponibles) > 0 && (
                    <p className="mt-2 text-sm font-extrabold text-gray-900">
                      🎁 Tu as {progressionTampons(fideliteVerifiee.montantCumule, fideliteVerifiee.tamponsDisponibles)} point
                      {progressionTampons(fideliteVerifiee.montantCumule, fideliteVerifiee.tamponsDisponibles) > 1 ? "s" : ""} de fidélité.
                    </p>
                  )}
                </>
              ) : null}
              {(() => {
                const progression = calculerProgressionCommande(total * tauxPoints, fideliteVerifiee?.montantCumule ?? 0, fideliteVerifiee?.tamponsDisponibles ?? 0, nbTamponsEffectif);
                // « Plus que X € » est déjà dit juste au-dessus (en euros réellement à ajouter) : le répéter ici donnait un autre montant avec la canette offerte.
                if (cadeauAcquis || (progression.tamponsGagnes === 0 && !progression.recompenseDisponibleApres)) return null;
                return <p className="mt-1 text-sm font-semibold text-gray-800">{texteProgressionCommande(progression)}</p>;
              })()}
            </div>
          )}

          {paiementAnnule && nbArticles > 0 && (
            <p className="rounded-xl bg-[#FFD23F] px-4 py-3 text-center text-base font-extrabold text-[#0B2A3A]">
              👇 Appuie sur « Commander », puis choisis ton mode de paiement
            </p>
          )}
          <div id="bouton-commander" className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => aller("menu")}
              className="rounded-xl border-2 border-[#8B2020] bg-white py-4 text-base font-extrabold"
              style={{ color: ROUGE }}
            >
              Continuer mes achats
            </button>
            <button
              type="button"
              onClick={() => {
                if (choixRecompenseRequis) {
                  setErreur("Choisis d'abord si tu utilises ta récompense (oui ou non).");
                  document.getElementById("choix-recompense")?.scrollIntoView({ behavior: "smooth", block: "center" });
                  return;
                }
                aller("validation");
              }}
              disabled={nbArticles === 0}
              className="rounded-xl py-4 text-base font-extrabold text-white disabled:opacity-40"
              style={{ backgroundColor: VERT }}
            >
              Commander
            </button>
          </div>
        </div>
      )}

      {vue === "validation" && (
        <div className="mx-auto max-w-lg space-y-5 p-4">
          <button type="button" onClick={() => aller("panier")} className="text-base font-bold text-gray-900 underline">
            ← Retour au panier
          </button>
          <h2 className="text-2xl font-extrabold text-gray-900">Valider ma commande</h2>

          {/* 1. Comment récupérer */}
          <section className="space-y-2 rounded-xl border border-gray-300 bg-white p-4">
            <h3 className="text-base font-extrabold text-gray-900">1. Comment récupérer ?</h3>
            <div className={`grid grid-cols-3 gap-2 rounded-lg ${canal ? "" : "ring-2 ring-[#8B2020]/50"}`}>
              {(
                [
                  ["sur_place", "Sur place"],
                  ["emporter", "À emporter"],
                  ["livraison", "Livraison"],
                ] as const
              ).map(([valeur, libelle]) => (
                <button
                  key={valeur}
                  type="button"
                  onClick={() => {
                    setCanal(valeur);
                    if (valeur === "livraison" && !lieuId && dernierLieu) {
                      changerLieu(dernierLieu.lieuId);
                      if (dernierLieu.precision) setAdresse(dernierLieu.precision);
                    }
                    if (valeur === "livraison") {
                      const possibles = possiblesLivraison(
                        creneauxPourDate(dateCommande, parametres.heureDebut, parametres.heureFin),
                        dateCommande,
                        lieu
                      );
                      if (!possibles.includes(creneauHeure)) {
                        setCreneauHeure(possibles[0] ?? "");
                        if (quand === "heure") setQuand(null);
                      }
                    }
                  }}
                  disabled={valeur === "livraison" && !livraisonPossible}
                  className={`rounded-lg border-2 py-3 text-sm font-extrabold disabled:opacity-30 ${
                    canal === valeur ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-400 bg-white text-gray-900"
                  }`}
                >
                  {libelle}
                </button>
              ))}
            </div>
            {!canal && <p className="text-sm font-semibold" style={{ color: ROUGE }}>Choisis une option pour continuer.</p>}
            {canal === "livraison" && (
              <div className="space-y-2 pt-1">
                <div>
                  <label className="text-sm font-semibold text-gray-900">Lieu de livraison</label>
                  <select
                    value={lieuId}
                    onChange={(e) => changerLieu(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-gray-400 bg-white p-3 text-base text-gray-900"
                  >
                    <option value="">Choisis le lieu…</option>
                    <optgroup label="Lieux principaux">
                      {LIEUX_PRINCIPAUX.map((l) => (
                        <option key={l.id} value={l.id} disabled={parametres.lieuxDesactives.includes(l.id)}>
                          {parametres.lieuxDesactives.includes(l.id) ? `${l.nom} — indisponible pour le moment` : l.nom}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Villages">
                      {VILLAGES.map((l) => (
                        <option key={l.id} value={l.id} disabled={parametres.lieuxDesactives.includes(l.id)}>
                          {parametres.lieuxDesactives.includes(l.id) ? `${l.nom} — indisponible pour le moment` : l.nom}
                        </option>
                      ))}
                    </optgroup>
                    {PLAGES.some((l) => lieuOuvert(l, aujourdHui)) && (
                    <optgroup label="Plage">
                      {PLAGES.filter((l) => lieuOuvert(l, aujourdHui)).map((l) => (
                        <option key={l.id} value={l.id} disabled={parametres.lieuxDesactives.includes(l.id)}>
                          {parametres.lieuxDesactives.includes(l.id) ? `${l.nom} — indisponible pour le moment` : `${l.nom} (dès ${l.minimum} €)`}
                        </option>
                      ))}
                    </optgroup>
                    )}
                  </select>
                  {parametres.lieuxDesactives.length > 0 && (
                    <p className="mt-1 text-sm font-semibold text-orange-800">
                      Livraison indisponible pour le moment : {nomsLieux(parametres.lieuxDesactives)}. Choisis un autre lieu ou le retrait.
                    </p>
                  )}
                </div>
                {lieu && !lieu.sansPrecision && (
                  <div>
                    <label className="text-sm font-semibold text-gray-900">
                      {lieu.village ? "Précise l'endroit (mairie, CCAS, rue…)" : "Précision (bâtiment, salle…) — facultatif"}
                    </label>
                    <input
                      value={adresse}
                      onChange={(e) => setAdresse(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-gray-400 bg-white p-3 text-base text-gray-900"
                    />
                  </div>
                )}
                {!minimumAtteint && (
                  <div className="space-y-2 rounded-lg border-2 border-orange-500 bg-orange-50 p-3">
                    <p className="text-sm font-bold text-orange-900">
                      Livraison{lieu?.minimum ? ` à la ${lieu.nom.replace("Plage", "plage")}` : ""} à partir de {euros(minimumLieu)} : il manque{" "}
                      {euros(minimumLieu - totalApresTampons)}.
                    </p>
                    <button
                      type="button"
                      onClick={() => aller("menu")}
                      className="w-full rounded-lg bg-[#8B2020] py-3 text-base font-extrabold text-white"
                    >
                      ➕ Ajouter des plats
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 2. Quand */}
          <section className="space-y-2 rounded-xl border border-gray-300 bg-white p-4">
            <h3 className="text-base font-extrabold text-gray-900">2. Quand ?</h3>
            <label
              className={`flex cursor-pointer items-center gap-3 rounded-lg border-2 px-3 py-3 ${
                quand === "asap" ? "border-[#8B2020] bg-[#8B2020]/10" : "border-gray-400 bg-white"
              }`}
            >
              <input
                type="checkbox"
                checked={quand === "asap"}
                onChange={(e) => (e.target.checked ? choisirAuPlusTot() : setQuand(null))}
                className="h-7 w-7 shrink-0 accent-[#8B2020]"
              />
              <span className="text-base font-extrabold text-gray-900">
                Dès que possible
                <span className="block text-sm font-semibold text-gray-800">
                  {libelleQuand}
                  {creneauHeure
                    ? canal === "livraison"
                      ? ` ${phraseTranche(debutTranche(creneauHeure, parametres.heureFin))}`
                      : ` à partir de ${creneauHeure}`
                    : ""}
                </span>
              </span>
            </label>
            <p className="pt-1 text-sm font-extrabold text-gray-900">Ou choisis une heure :</p>
            <div className={`space-y-2 rounded-lg p-2 ${quand === "heure" ? "border-2 border-[#8B2020]" : "border border-gray-300"}`}>
              <DatePicker
                dates={datesOuvertes}
                aujourdHui={aujourdHui}
                valeur={dateCommande}
                onChange={(d) => {
                  setQuand("heure");
                  changerDate(d);
                }}
                label={canal === "livraison" ? "Date de livraison souhaitée" : "Date de retrait souhaitée"}
              />
              {canal === "livraison" ? (
                <div>
                  <p className="text-xs text-gray-700">Créneau de livraison{lieu ? ` — ${lieu.nom}` : ""}</p>
                  <div className="mt-1 grid grid-cols-3 gap-2">
                    {tranchesDeLaJournee(parametres.heureDebut, parametres.heureFin).map((t) => {
                      const premiere = creneauxValides.find((c) => debutTranche(c, parametres.heureFin) === t);
                      const ferme = trancheFermee(parametres.creneauxFermes, lieu?.id ?? null, t);
                      const choisi = quand === "heure" && !!creneauHeure && debutTranche(creneauHeure, parametres.heureFin) === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          disabled={!premiere}
                          onClick={() => {
                            setQuand("heure");
                            setCreneauHeure(premiere!);
                          }}
                          className={`rounded-lg border-2 px-1 py-3 text-sm font-extrabold disabled:opacity-30 ${ferme ? "line-through" : ""} ${
                            choisi && premiere ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-400 bg-white text-gray-900"
                          }`}
                        >
                          {libelleTranche(t)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <CreneauPicker
                  creneauxValides={creneauxValides}
                  valeur={creneauHeure}
                  onChange={(c) => {
                    setQuand("heure");
                    setCreneauHeure(c);
                  }}
                  label="Heure de passage souhaitée"
                />
              )}
            </div>
            {quand === null && <p className="text-sm font-bold" style={{ color: ROUGE }}>Choisis « Dès que possible » ou une heure.</p>}
            {canal === "livraison" && creneauxValides.length === 0 && (
              <p className="text-sm font-bold" style={{ color: ROUGE }}>
                Plus de créneau de livraison disponible à cette date : choisis un autre jour, ou le retrait.
              </p>
            )}
          </section>

          {/* 3. Coordonnées */}
          <section className="space-y-3 rounded-xl border border-gray-300 bg-white p-4">
            <h3 className="text-base font-extrabold text-gray-900">3. Ton téléphone</h3>
            <input
              value={telephone}
              onChange={(e) => setTelephone(e.target.value)}
              inputMode="tel"
              placeholder="0639123456"
              className="w-full rounded-lg border border-gray-400 bg-white p-3 text-base text-gray-900"
            />
            <p className="text-sm font-medium text-gray-800">Tes points de fidélité sont comptés avec ce numéro.</p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-sm font-semibold text-gray-900">Prénom</label>
                <input
                  value={prenom}
                  onChange={(e) => setPrenom(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-gray-400 bg-white p-3 text-base text-gray-900"
                />
              </div>
              <div>
                <label className="text-sm font-semibold text-gray-900">Nom</label>
                <input
                  value={nom}
                  onChange={(e) => setNom(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-gray-400 bg-white p-3 text-base text-gray-900"
                />
              </div>
            </div>
            <div>
              <label className="text-sm font-semibold text-gray-900">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={emailDejaConnu ? "Laisse vide pour garder ton email déjà enregistré" : "toi@exemple.com"}
                className="mt-1 w-full rounded-lg border border-gray-400 bg-white p-3 text-base text-gray-900"
              />

            </div>
            {!profilDejaConnu && <ProfilClientChoix
                valeur={profil}
                onChange={setProfil}
                explication="Une seule question, une seule fois : elle nous permet de te proposer des offres qui te correspondent. Ta réponse reste confidentielle."
              />}
            {/* Le client s'est identifié au début : plus de question ici. Reste montée, invisible, pour garder reconnaissance et préremplissage. */}
            <div className="hidden">
              <CarteFidelite {...proprietesCarteFidelite} />
            </div>
          </section>

          {/* Boisson offerte */}
          {nbBoissonsOffertes > 0 && (
            <section
              id="boisson-offerte"
              className={`rounded-xl border-2 p-4 ${boissonsOffertesAChoisir > 0 ? "border-red-700 bg-red-50" : "border-[#2D5A27] bg-green-50"}`}
            >
              <p className="text-base font-extrabold text-gray-900">
                Choisis le parfum de ta boisson 2 L offerte{nbBoissonsOffertes > 1 ? ` (${nbBoissonsOffertes} offertes)` : ""}
              </p>
              {Array.from({ length: nbBoissonsOffertes }, (_, index) => (
                <div key={index} className="mt-2">
                  {nbBoissonsOffertes > 1 && <p className="text-sm font-semibold text-gray-900">Boisson offerte n°{index + 1}</p>}
                  <div className="mt-1 flex flex-wrap gap-2">
                    {parfums2l.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() =>
                          setBoissonOfferteSaveurs((prev) =>
                            Array.from({ length: Math.max(prev.length, index + 1) }, (_, i) => (i === index ? s.nom : prev[i]))
                          )
                        }
                        className={`rounded-full border-2 px-4 py-2 text-sm font-bold ${
                          boissonOfferteSaveurs[index] === s.nom ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-400 bg-white text-gray-900"
                        }`}
                      >
                        {s.nom}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          )}

          {blocChoixSauces}

          {blocChoixCanette}

          {/* 4. Paiement */}
          <section id="paiement" className="space-y-2 rounded-xl border border-gray-300 bg-white p-4">
            {paiementARefaire && (
              <p className="rounded-xl bg-[#FFD23F] px-4 py-3 text-base font-extrabold text-[#0B2A3A]">
                {commandeAvance
                  ? "Ton paiement par carte n'est pas passé. Réessaie, ou appelle-nous au 06 39 63 81 78."
                  : "Ton paiement par carte n'est pas passé. Choisis un autre moyen de paiement, puis valide."}
                {articlesRetires && <span className="mt-1 block text-sm">Plus disponible aujourd&apos;hui : {articlesRetires}.</span>}
              </p>
            )}
            <h3 className="text-base font-extrabold text-gray-900">4. Comment veux-tu payer ?</h3>
            {commandeAvance ? (
              <p className="rounded-lg bg-amber-100 p-3 text-sm font-semibold text-amber-950">
                Commande à l&apos;avance : le paiement en ligne est requis pour confirmer ta réservation.
              </p>
            ) : (
              // Choix présentés selon le MOMENT où l'on paie (demande du patron, 2026-12-08 : « compréhensible de suite »).
              <div className="space-y-3">
                <p className="text-sm font-extrabold text-gray-900">
                  {canal === "livraison" ? "🛵 Je paie au livreur" : canal === "sur_place" ? "🍽️ Je paie au restaurant" : "🛍️ Je paie quand je viens chercher"}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ["especes", "💵", "Espèces"],
                      ["cb", "💳", "Carte"],
                    ] as const
                  ).map(([valeur, icone, libelle]) => (
                    <button
                      key={valeur}
                      type="button"
                      onClick={() => setModePaiement(valeur)}
                      aria-pressed={modePaiement === valeur}
                      className={`rounded-xl border-2 px-2 py-4 text-center ${
                        modePaiement === valeur ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-400 bg-white text-gray-900"
                      }`}
                    >
                      <span className="block text-3xl leading-none" aria-hidden="true">{icone}</span>
                      <span className="mt-1.5 block text-lg font-extrabold">
                        {modePaiement === valeur ? "✓ " : ""}
                        {libelle}
                      </span>
                    </button>
                  ))}
                </div>
                <p className="border-t border-gray-300 pt-3 text-sm font-extrabold text-gray-900">📱 Ou je paie tout de suite</p>
                <button
                  type="button"
                  onClick={() => setModePaiement("stripe")}
                  aria-pressed={modePaiement === "stripe"}
                  className={`w-full rounded-xl border-2 px-3 py-3.5 text-center text-lg font-extrabold ${
                    modePaiement === "stripe" ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-400 bg-white text-gray-900"
                  }`}
                >
                  {modePaiement === "stripe" ? "✓ " : "🔒 "}Par carte, ici sur le site
                </button>
              </div>
            )}
            {!commandeAvance && !paiementARefaire && (
              <p className="rounded-lg bg-sky-50 p-3 text-sm font-semibold text-sky-950">
                ℹ️ Ta carte est refusée ou bloquée ? Certaines banques ont des difficultés en ce moment. Dans ce cas, choisis de <b>payer en espèces</b> à la livraison (ou au comptoir) : ta commande reste la même.
              </p>
            )}
          </section>

          <label className="flex items-start gap-3 text-sm text-gray-900">
            <input type="checkbox" checked={accepteCgv} onChange={(e) => setAccepteCgv(e.target.checked)} className="mt-0.5 h-6 w-6 shrink-0" />
            <span>
              J&apos;accepte les{" "}
              <a href="/cgv" target="_blank" rel="noopener noreferrer" className="font-semibold underline">
                CGV
              </a>{" "}
              et la{" "}
              <a href="/confidentialite" target="_blank" rel="noopener noreferrer" className="font-semibold underline">
                politique de confidentialité
              </a>
              .
            </span>
          </label>

          <MessageErreur message={erreur} />

          <button
            type="button"
            onClick={commander}
            disabled={envoiEnCours || nbArticles === 0}
            className="w-full rounded-xl py-4 text-lg font-extrabold text-white disabled:opacity-40"
            style={{ backgroundColor: VERT }}
          >
            {envoiEnCours ? "Envoi…" : `Commander · ${euros(montantAPayer)}`}
          </button>
          <PlanAcces />
            <FooterLegal />
        </div>
      )}

      {vue === "panier" && bandeauSeuilActif && (
        <>
          <div className="h-28" aria-hidden="true" />
          <div className="fixed inset-x-0 bottom-0 z-40 px-4 pb-4 pt-2">
            <div className="mx-auto max-w-lg">{bandeauSeuil(!enGroupe)}</div>
          </div>
        </>
      )}

      {/* Barre du bas : « Plat suivant » en mode plusieurs, puis panier */}
      {vue === "menu" && mode !== null && (enGroupe || nbArticles > 0) && bandeauSeuilActif && <div className="h-28" aria-hidden="true" />}
      {vue === "menu" && mode !== null && (enGroupe || nbArticles > 0) && (
        <div className="fixed inset-x-0 bottom-0 z-40 px-4 pb-4 pt-2">
          <div className="mx-auto max-w-lg space-y-2">
            {bandeauSeuil(true)}
            {enGroupe &&
              (resteAuPlatActif > 0 ? (
                <div className="rounded-xl border-2 border-gray-500 bg-white px-4 py-3 text-center shadow-lg">
                  <p className="text-sm font-extrabold text-gray-900">
                    {totalPlatActif === 0
                      ? `Choisis les produits du plat ${platActif + 1}`
                      : `Ajoute encore ${euros(resteAuPlatActif)} pour passer au plat suivant`}
                  </p>
                </div>
              ) : (
                // Plus de clignotement (il rendait le bouton flou) : un bloc net, très contrasté, avec une bordure et un halo fixes.
                <button
                  type="button"
                  onClick={platSuivant}
                  className="flex w-full items-center justify-between rounded-xl border-4 border-white px-5 py-3 text-left text-white shadow-2xl ring-4 ring-[#1E3A8A]/40 active:scale-[0.99]"
                  style={{ backgroundColor: "#1E3A8A" }}
                >
                  <span>
                    <span className="block text-xs font-bold uppercase tracking-wide">Plat {platActif + 1} complet ✓</span>
                    <span className="block text-xl font-extrabold">Passer au plat {platActif + 2}</span>
                  </span>
                  <span className="text-4xl font-extrabold leading-none" aria-hidden="true">
                    →
                  </span>
                </button>
              ))}
            {nbArticles > 0 && (
              <button
                type="button"
                onClick={() => aller("panier")}
                className={`flex w-full items-center justify-between rounded-xl px-5 py-3 text-white shadow-lg transition-transform duration-200 ${
                  pulse ? "scale-105" : "scale-100"
                }`}
                style={{ backgroundColor: enGroupe ? ROUGE : VERT }}
              >
                <span className="text-base font-extrabold">
                  {enGroupe ? `Plat ${platActif + 1}` : `${nbArticles} article${nbArticles > 1 ? "s" : ""}`}
                </span>
                <span className="text-base font-extrabold">{enGroupe && nbPlatsRemplis >= 2 ? "C'est tout → voir le panier" : "Voir le panier"}</span>
                <span className="whitespace-nowrap text-base font-extrabold">{euros(enGroupe ? totalPlatActif : total)}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Écrans de choix (réutilisés tels quels pour l'instant) */}
      {produitEnSelection && produitEnSelection.nbSaveursMax > 0 && (
        <SaveurModalPublique
          produit={produitEnSelection}
          saveurs={produitEnSelection.nom === NOM_PRODUIT_BOISSON_OFFERTE ? parfums2l : saveurs}
          onAnnuler={() => setProduitEnSelection(null)}
          onValider={(saveursChoisies) => {
            for (const nomSaveur of saveursChoisies) {
              ajouterAuPanier(produitEnSelection, [], [], [nomSaveur]);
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
              ? plafonnerQuantite(produitEnSelection, ligneEnModification?.id ?? null, produitEnSelection.stockJour)
              : undefined
          }
          initial={
            ligneEnModification
              ? {
                  quantite: ligneEnModification.quantite,
                  viandes: [...ligneEnModification.viandes, ...ligneEnModification.viandesSupp],
                  sauces: [...ligneEnModification.sauces, ...ligneEnModification.saucesSupp],
                  sansSauce: ligneEnModification.sansSauce,
                  oignonsFrits: ligneEnModification.oignonsFrits,
                  boisson: ligneEnModification.boissonIncluse,
                  saladeGardee: ligneEnModification.saladeIncluse,
                  saladeOption: ligneEnModification.saladeOption,
                  accompagnements: ligneEnModification.accompagnementsInclus,
                }
              : undefined
          }
          onAnnuler={() => {
            setProduitEnSelection(null);
            setLigneEnModification(null);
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
            // Les suppléments (viande / sauce en plus) font partie du tacos lui-même. Avec plusieurs
            // exemplaires, ils vont sur UN seul : jamais répétés sur chaque exemplaire par erreur.
            const aDesSupplements =
              extras.viandesSupplementaires.length > 0 || extras.saucesSupplementaires.length > 0 || extras.oignonsFrits === true;
            if (ligneEnModification) {
              // Modification : la ligne est remplacée à sa place (même plat), jamais supprimée puis recréée.
              const ancienne = ligneEnModification;
              const quantitePrincipale = aDesSupplements ? 1 : quantite;
              setPanier((precedent) =>
                precedent.map((x) =>
                  x.id === ancienne.id
                    ? {
                        ...x,
                        viandes: viandesChoisies,
                        sauces: saucesChoisies,
                        boissonIncluse,
                        sansBoisson,
                        sansSauce,
                        saladeOption,
                        saladeIncluse,
                        accompagnementsInclus,
                        viandesSupp: extras.viandesSupplementaires,
                        saucesSupp: extras.saucesSupplementaires,
                        oignonsFrits: extras.oignonsFrits === true,
                        quantite: Math.max(1, plafonnerQuantite(x.produit, x.id, quantitePrincipale)),
                      }
                    : x
                )
              );
              if (aDesSupplements && quantite > 1) {
                ajouterAuPanier(
                  produitEnSelection,
                  viandesChoisies,
                  saucesChoisies,
                  [],
                  boissonIncluse,
                  quantite - 1,
                  saladeIncluse,
                  accompagnementsInclus,
                  sansBoisson,
                  sansSauce,
                  saladeOption,
                  [],
                  [],
                  ancienne.plat
                );
              }
              if (produitCanetteRapide) {
                for (const saveur of canettesRapidesChoisies) {
                  ajouterAuPanier(produitCanetteRapide, [], [], [saveur], null, 1, null, [], false, false, false, [], [], ancienne.plat);
                }
              }
              setLigneEnModification(null);
              setProduitEnSelection(null);
              return;
            }
            if (aDesSupplements && quantite > 1) {
              ajouterAuPanier(
                produitEnSelection,
                viandesChoisies,
                saucesChoisies,
                [],
                boissonIncluse,
                quantite - 1,
                saladeIncluse,
                accompagnementsInclus,
                sansBoisson,
                sansSauce,
                saladeOption
              );
            }
            ajouterAuPanier(
              produitEnSelection,
              viandesChoisies,
              saucesChoisies,
              [],
              boissonIncluse,
              aDesSupplements ? 1 : quantite,
              saladeIncluse,
              accompagnementsInclus,
              sansBoisson,
              sansSauce,
              saladeOption,
              extras.viandesSupplementaires,
              extras.saucesSupplementaires,
              undefined,
              extras.oignonsFrits === true
            );
            if (produitCanetteRapide) {
              for (const saveur of canettesRapidesChoisies) {
                ajouterAuPanier(produitCanetteRapide, [], [], [saveur], null, 1);
              }
            }
            setProduitEnSelection(null);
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
                  className="rounded-full border-2 border-gray-400 px-4 py-2 text-sm font-bold text-gray-900"
                >
                  {s.nom}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setLigneCorrectionBoisson(null)} className="mt-4 text-sm font-semibold text-gray-900 underline">
              Annuler
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
