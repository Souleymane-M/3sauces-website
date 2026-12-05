import type { CommandePourImpression } from "./types";
import { fourchetteLivraison } from "@/lib/commande-publique/lieux-livraison";
import { libelleBoissonLigne, libelleSupplementsLigne } from "@/lib/libelle-ligne";
import { piecesParPaquet, nomSansMultiplicateur } from "@/lib/pieces-produit";
import { regrouperLignesParCategorie } from "@/lib/caisse/regroupement-lignes";
import { libellePayeeTicket } from "@/lib/libelle-paiement";
import type { LigneCommande } from "@/lib/caisse/types";
import { formaterTelephoneAffichage } from "@/lib/telephone";
import { MONTANT_RECOMPENSE, NB_TAMPONS_RECOMPENSE } from "@/lib/fidelite/regles";
import { LIBELLE_FIN_OFFRE_CANETTE, offreCanetteActive } from "@/lib/commande-publique/offre-canette";
/**
 * Construction du XML ePOS-Print d'Epson pour les deux tickets (reçu
 * client + bon de cuisine). Depuis 2026-10-13, l'impression ne dépend plus
 * d'aucun appareil local (ni navigateur, ni relais, ni Mac/iPad allumé) :
 * l'imprimante va elle-même chercher son travail via Server Direct Print
 * (`app/api/print/epson/[token]`), qui utilise les variantes `*Brut`
 * ci-dessous (sans enveloppe SOAP, cf. `eposPrintSeul` — Server Direct
 * Print n'accepte jamais l'enveloppe SOAP classique). Les variantes avec
 * enveloppe (`construireTicketClientXml`/`construireBonCuisineXml`) ne
 * sont plus utilisées, conservées uniquement si un envoi direct
 * navigateur→imprimante redevenait nécessaire un jour.
 *
 * Aucune librairie tierce : le protocole est un simple XML documenté par
 * Epson, et le QR code est généré par l'imprimante elle-même via
 * `<symbol type="qrcode_model_2">` — pas besoin de le rasteriser côté code.
 */


function echapperXml(texte: string): string {
  return texte
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

type StyleLigne = { align?: "left" | "center" | "right"; gras?: boolean; taille?: 1 | 2 | 3; surligne?: boolean };

function styleTexte(opts: StyleLigne = {}): string {
  const attrs: string[] = [];
  if (opts.align) attrs.push(`align="${opts.align}"`);
  if (opts.gras !== undefined) attrs.push(`em="${opts.gras}"`);
  if (opts.taille !== undefined) attrs.push(`width="${opts.taille}" height="${opts.taille}"`);
  // Texte blanc sur fond noir (surligné) : toujours renvoyé explicitement, sinon l'inversion resterait active sur les lignes suivantes.
  if (opts.gras !== undefined || opts.taille !== undefined) attrs.push(`reverse="${opts.surligne === true}"`);
  return attrs.length > 0 ? `<text ${attrs.join(" ")}/>` : "";
}

/**
 * Colonnes disponibles par taille de police (Epson TM-m30III, Font A,
 * papier 80mm) — la largeur double/triple divise le nombre de caractères
 * par ligne d'autant, c'est ce décalage non pris en compte qui coupait des
 * mots en plein milieu ("S / ur place") avant ce correctif.
 */
const COLONNES: Record<1 | 2 | 3, number> = { 1: 42, 2: 21, 3: 14 };

/** Découpe un texte en sous-lignes sans jamais couper un mot — repli caractère par caractère uniquement si un seul mot dépasse la largeur. */
function decouperEnLignes(texte: string, colonnes: number): string[] {
  const mots = texte.split(" ");
  const lignes: string[] = [];
  let courante = "";

  for (const mot of mots) {
    if (mot.length > colonnes) {
      if (courante) {
        lignes.push(courante);
        courante = "";
      }
      let reste = mot;
      while (reste.length > colonnes) {
        lignes.push(reste.slice(0, colonnes));
        reste = reste.slice(colonnes);
      }
      courante = reste;
      continue;
    }
    const essai = courante ? `${courante} ${mot}` : mot;
    if (essai.length > colonnes) {
      lignes.push(courante);
      courante = mot;
    } else {
      courante = essai;
    }
  }
  if (courante) lignes.push(courante);
  return lignes.length > 0 ? lignes : [""];
}

/**
 * Accumulateur de XML qui garde la trace de la taille de police en cours
 * (le protocole ePOS-Print est stateful : un `<text .../>` de style reste
 * actif tant qu'il n'est pas remplacé) pour savoir sur combien de colonnes
 * découper chaque ligne, même quand un appel ne repasse pas de style.
 */
function creerConstructeurTicket() {
  let xml = "";
  let tailleCourante: 1 | 2 | 3 = 1;

  function brut(fragment: string) {
    xml += fragment;
  }

  function ligne(texte: string, style?: StyleLigne, indent = "") {
    if (style) {
      xml += styleTexte(style);
      if (style.taille !== undefined) tailleCourante = style.taille;
    }
    const colonnes = Math.max(1, COLONNES[tailleCourante] - indent.length);
    for (const sousLigne of decouperEnLignes(texte, colonnes)) {
      xml += `<text>${echapperXml(indent + sousLigne)}\n</text>`;
    }
  }

  return { ligne, brut, xml: () => xml };
}

type ConstructeurTicket = ReturnType<typeof creerConstructeurTicket>;

const SEPARATEUR = "-".repeat(32);

/** Remet systématiquement le style à gauche/normal avant un séparateur, pour ne jamais hériter d'un gros titre précédent. */
function separateur(b: ConstructeurTicket): void {
  b.ligne(SEPARATEUR, { align: "left", gras: false, taille: 1 });
}

function libelleCanal(canal: CommandePourImpression["canal"]): string {
  if (canal === "livraison") return "Livraison";
  if (canal === "emporter") return "À emporter";
  return "Sur place";
}

function libelleModePaiement(mode: CommandePourImpression["modePaiement"]): string {
  if (mode === "cb") return "Carte";
  if (mode === "stripe") return "En ligne";
  if (mode === "mixte") return "Mixte (espèces + carte)";
  return "Espèces";
}

/** "#0001", "#0042", "#12345" (jamais tronqué au-delà de 4 chiffres). */
function formaterNumeroTicket(numero: number): string {
  return `#${String(numero).padStart(4, "0")}`;
}

/**
 * Nom et prénom peuvent être tous les deux absents sur une commande sur
 * place/à emporter prise en caisse (seul le téléphone reste obligatoire,
 * demande explicite du patron, 2026-10-22) — dans ce cas, le numéro de
 * commande sert à appeler le client, comme dans la plupart des
 * fast-foods.
 */
function nomOuNumeroAffiche(commande: CommandePourImpression): string {
  return commande.nom.trim() || `Commande ${formaterNumeroTicket(commande.numero)}`;
}

const MENTION_LEGALE = "SIRET 532 276 581 00040 - TVA non applicable, art. 293 B du CGI";
const CONTACT_RESTAURANT = "3sauces.fr — 06 39 63 81 78";

function formaterDateHeure(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Indian/Mayotte",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function formaterHeure(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Indian/Mayotte",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function jourMayotte(iso: string): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "Indian/Mayotte" }).format(new Date(iso));
}

function estAujourdhuiMayotte(iso: string): boolean {
  return jourMayotte(iso) === jourMayotte(new Date().toISOString());
}

/**
 * Heure seule pour une commande à récupérer aujourd'hui, jour + heure pour
 * une commande à l'avance — sans ça, un ticket imprimé plusieurs jours avant
 * la date de retrait ne montrerait qu'une heure, sans dire de quel jour.
 */
/** Version courte pour le ticket client : « 24/11 - 13:30 » (jamais « POUR LE MARDI… »). */
function libelleDateHeureCourte(iso: string, adresse?: string | null): string {
  const date = new Intl.DateTimeFormat("fr-FR", { timeZone: "Indian/Mayotte", day: "2-digit", month: "2-digit" }).format(new Date(iso));
  return `${date} - ${fourchetteLivraison(adresse, iso) ?? formaterHeure(iso)}`;
}

function libelleHeureSouhaitee(iso: string, adresse?: string | null): string {
  const fourchette = fourchetteLivraison(adresse, iso);
  if (estAujourdhuiMayotte(iso)) return fourchette ?? formaterHeure(iso);
  const jour = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Indian/Mayotte",
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
  }).format(new Date(iso));
  return `POUR LE ${jour.toUpperCase()} ${fourchette ? fourchette : `A ${formaterHeure(iso)}`}`;
}

/** Description d'une ligne de panier : "2x Tacos 2 viandes" puis le détail en dessous. */
function detailLigne(l: CommandePourImpression["lignes"][number]): { texte: string; surligne?: boolean }[] {
  const details: { texte: string; surligne?: boolean }[] = [];
  if (l.viandes.length > 0) details.push({ texte: l.viandes.join(", ") });
  if (l.sauces && l.sauces.length > 0) details.push({ texte: `Sauces : ${l.sauces.join(", ")}` });
  if (l.sansSauce) details.push({ texte: "SANS SAUCE" });
  if (l.saladeOption) details.push({ texte: "+ Salade" });
  const supp = libelleSupplementsLigne(l);
  if (supp.viandes) details.push({ texte: `+ Viande en plus : ${supp.viandes}`, surligne: true });
  if (supp.sauces) details.push({ texte: `+ Sauce en plus : ${supp.sauces}`, surligne: true });
  if (supp.oignons) details.push({ texte: "+ Oignons frits", surligne: true });
  if (l.saveurs && l.saveurs.length > 0) details.push({ texte: l.saveurs.join(", ") });
  const boisson = libelleBoissonLigne(l);
  // Plusieurs exemplaires du même produit (ex : 2x Menu Étudiant) : une boisson par exemplaire, écrite avec son nombre
  // pour que la préparation les mette toutes dans le sac.
  if (boisson) details.push({ texte: l.quantite > 1 ? `${l.quantite}x ${boisson}` : boisson, surligne: true });
  if (l.sansBoisson) details.push({ texte: "SANS BOISSON — ne pas donner de canette", surligne: true });
  if (l.saladeIncluse === true) details.push({ texte: "Avec salade" });
  if (l.saladeIncluse === false) details.push({ texte: "SANS SALADE" });
  if (l.accompagnementsInclus?.length)
    details.push({ texte: `Accompagnement : ${l.accompagnementsInclus.map(nomSansMultiplicateur).join(" + ")}` });
  if (l.pourQui) details.push({ texte: `Pour ${l.pourQui}` });
  return details;
}

interface AttributCuisine {
  label: string;
  valeur: string;
  surligne?: boolean;
  /** Supplément payant (viande / sauce en plus, oignons frits) : imprimé en gros, blanc sur noir, pour ne jamais être oublié en cuisine. */
  supplement?: boolean;
}

/**
 * Même détail que `detailLigne`, mais label et valeur séparés — le bon de
 * cuisine imprime le label en petit/normal et la valeur en gras juste en
 * dessous, pour que viande/sauces/boisson se distinguent d'un coup d'œil du
 * reste (retour du patron après les premiers tickets imprimés en réel,
 * 2026-10-12 : tout avait la même graisse, impossible à scanner vite).
 */
function attributsCuisine(l: LigneCommande): AttributCuisine[] {
  const attributs: AttributCuisine[] = [];
  if (l.viandes.length > 0) attributs.push({ label: "Viande", valeur: l.viandes.join(", ") });
  if (l.sauces && l.sauces.length > 0) attributs.push({ label: "Sauces", valeur: l.sauces.join(", ") });
  if (l.sansSauce) attributs.push({ label: "Sauces", valeur: "SANS SAUCE" });
  if (l.saladeOption) attributs.push({ label: "Salade", valeur: "EN PLUS" });
  const supp = libelleSupplementsLigne(l);
  if (supp.viandes) attributs.push({ label: "Viande en plus", valeur: supp.viandes, supplement: true });
  if (supp.sauces) attributs.push({ label: "Sauce en plus", valeur: supp.sauces, supplement: true });
  if (supp.oignons) attributs.push({ label: "Supplément", valeur: "Oignons frits", supplement: true });
  if (l.saveurs && l.saveurs.length > 0) attributs.push({ label: "Saveur", valeur: l.saveurs.join(", ") });
  if (l.boissonIncluse)
    attributs.push({ label: "Boisson", valeur: `${l.quantite > 1 ? `${l.quantite}x ` : ""}${l.boissonIncluse}`, surligne: true });
  if (l.saladeIncluse === true) attributs.push({ label: "Salade", valeur: "Oui" });
  if (l.saladeIncluse === false) attributs.push({ label: "Salade", valeur: "SANS SALADE" });
  if (l.accompagnementsInclus?.length)
    attributs.push({
      label: "Accompagnement",
      valeur: `${l.quantite > 1 ? `${l.quantite}x ` : ""}${l.accompagnementsInclus.map(nomSansMultiplicateur).join(" + ")}`,
    });
  return attributs;
}

/** Clé d'égalité pour fusionner deux lignes identiques sur le bon de cuisine — jamais à travers deux plats/convives différents d'une commande groupée. */
function cleLigne(l: LigneCommande): string {
  return JSON.stringify([
    l.nom,
    [...l.viandes].sort(),
    [...(l.sauces ?? [])].sort(),
    l.sansSauce ?? false,
    l.saladeOption ?? false,
    [...(l.viandesSupplementaires ?? [])].sort(),
    [...(l.saucesSupplementaires ?? [])].sort(),
    l.oignonsFrits ?? false,
    [...(l.saveurs ?? [])].sort(),
    l.boissonIncluse ?? null,
    l.sansBoisson ?? false,
    l.saladeIncluse ?? null,
    [...(l.accompagnementsInclus ?? [])].sort(),
    l.pourQui ?? null,
    l.platIndex,
  ]);
}

/** "3x Kebab" au lieu de 3 lignes identiques — bon de cuisine uniquement (le reçu client garde une ligne par article, avec son prix). */
function fusionnerLignesIdentiques(lignes: LigneCommande[]): LigneCommande[] {
  const parCle = new Map<string, LigneCommande>();
  for (const l of lignes) {
    const cle = cleLigne(l);
    const existante = parCle.get(cle);
    if (existante) {
      existante.quantite += l.quantite;
    } else {
      parCle.set(cle, { ...l });
    }
  }
  return [...parCle.values()];
}

/** Lignes de la « BOX OFFERTE » du jour (3 ailes grillées + frites + 2 sauces) : imprimées dans un bloc à part, bien visible. */
const PREFIXE_BOX = "BOX OFFERTE";
function estLigneBox(l: LigneCommande): boolean {
  return l.nom.startsWith(PREFIXE_BOX);
}

function imprimerBoxOfferte(b: ConstructeurTicket, lignes: LigneCommande[]): void {
  const box = lignes.filter(estLigneBox);
  if (box.length === 0) return;
  b.ligne("=".repeat(32), { align: "left", gras: false, taille: 1 });
  b.ligne(" *** BOX OFFERTE *** ", { align: "center", gras: true, taille: 2, surligne: true });
  for (const l of box) {
    const nom = l.nom.replace(/^BOX OFFERTE\s*—\s*/, "");
    b.ligne(` ${l.quantite * piecesParPaquet(nom)}x ${nomSansMultiplicateur(nom).toUpperCase()} `, { align: "left", gras: true, taille: 2, surligne: true });
    if (l.sauces && l.sauces.length > 0) {
      b.ligne(` SAUCES : ${l.sauces.join(", ").toUpperCase()} `, { align: "left", gras: true, taille: 2, surligne: true }, "  ");
    }
  }
  b.ligne("=".repeat(32), { align: "left", gras: false, taille: 1 });
}

/** Boissons offertes (canette du jour, 2 L) : lignes créées par la commande avec « (offerte — … ) » dans leur nom. */
function estBoissonOfferte(l: LigneCommande): boolean {
  return l.categorie === "boisson" && /\(offerte\b/i.test(l.nom);
}

/** Menu offert par une offre spéciale (ex : Menu Étudiant offert) : ligne marquée `offert`. */
function estMenuOffert(l: LigneCommande): boolean {
  return l.offert === true && l.categorie !== "boisson" && l.prixUnitaire === 0;
}

/** Bloc bien visible « OFFERT » sur le ticket client (sur place / à emporter) : le client voit ce qui lui est offert. */
function imprimerOffertsClient(b: ConstructeurTicket, lignes: LigneCommande[]): void {
  const menus = lignes.filter(estMenuOffert);
  if (menus.length > 0) {
    const total = menus.reduce((t, l) => t + l.quantite, 0);
    b.ligne("=".repeat(32), { align: "left", gras: false, taille: 1 });
    b.ligne(` *** ${nomSansMultiplicateur(menus[0].nom).toUpperCase()}${total > 1 ? "S" : ""} OFFERT${total > 1 ? "S" : ""} *** `, { align: "center", gras: true, taille: 2, surligne: true });
    for (const l of menus) {
      b.ligne(` ${l.quantite}x ${nomSansMultiplicateur(l.nom).toUpperCase()} `, { align: "left", gras: true, taille: 2, surligne: true });
      for (const detail of detailLigne(l)) b.ligne(` ${detail.texte.toUpperCase()} `, { align: "left", gras: true, taille: 1, surligne: true }, "  ");
    }
    b.ligne("=".repeat(32), { align: "left", gras: false, taille: 1 });
  }
  const offertes = lignes.filter(estBoissonOfferte);
  if (offertes.length === 0) return;
  const total = offertes.reduce((t, l) => t + l.quantite, 0);
  b.ligne("=".repeat(32), { align: "left", gras: false, taille: 1 });
  b.ligne(` *** BOISSON${total > 1 ? "S" : ""} OFFERTE${total > 1 ? "S" : ""} *** `, { align: "center", gras: true, taille: 2, surligne: true });
  for (const l of offertes) {
    const nom = l.nom.replace(/\s*\(offerte[^)]*\)\s*/i, "").trim();
    const saveur = l.saveurs && l.saveurs.length > 0 ? ` - ${l.saveurs.join(", ")}` : "";
    b.ligne(` ${l.quantite}x ${nom.toUpperCase()}${saveur.toUpperCase()} `, { align: "left", gras: true, taille: 2, surligne: true });
  }
  b.ligne("=".repeat(32), { align: "left", gras: false, taille: 1 });
}

function imprimerGroupeCategorieCuisine(b: ConstructeurTicket, lignes: LigneCommande[]): void {
  const groupes = regrouperLignesParCategorie(fusionnerLignesIdentiques(lignes));
  groupes.forEach((groupe, index) => {
    // Espace entre chaque catégorie (jamais avant la première) — pour
    // s'y retrouver d'un coup d'œil dès qu'une commande mélange plusieurs
    // catégories (ex: un plat du jour + des grillades), pas seulement en
    // mode "Commande groupée" (demande explicite du patron, 2026-10-15).
    if (index > 0) b.brut(`<feed line="1"/>`);
    b.ligne(groupe.titre, { gras: true, taille: 1 });
    for (const l of groupe.lignes) {
      // Toute boisson (canette, eau, 2L, 50 cl…) est surlignée, qu'elle soit vendue seule ou incluse dans une formule.
      const estBoisson = l.categorie === "boisson";
      b.ligne(
        estBoisson
          ? ` ${l.quantite * piecesParPaquet(l.nom)}x ${nomSansMultiplicateur(l.nom).toUpperCase()} `
          : `${l.quantite * piecesParPaquet(l.nom)}x ${nomSansMultiplicateur(l.nom).toUpperCase()}`,
        { gras: true, taille: 2, surligne: estBoisson }
      );
      for (const { label, valeur, surligne, supplement } of attributsCuisine(l)) {
        if (supplement && !estBoisson) {
          // Retour du patron, 2026-11-16 (commande #1227) : des viandes en plus n'ont pas été préparées, écrites trop petit.
          b.ligne(` + ${label.toUpperCase()} `, { gras: true, taille: 2, surligne: true }, "  ");
          b.ligne(` ${valeur.toUpperCase()} `, { gras: true, taille: 2, surligne: true }, "  ");
          continue;
        }
        if (estBoisson) {
          b.ligne(` ${valeur.toUpperCase()} `, { gras: true, taille: 1, surligne: true }, "  ");
          continue;
        }
        if (surligne) {
          b.ligne(` ${label.toUpperCase()} : ${valeur.toUpperCase()} `, { gras: true, taille: 1, surligne: true }, "  ");
          continue;
        }
        b.ligne(label, { gras: false, taille: 1 }, "  ");
        b.ligne(valeur.toUpperCase(), { gras: true, taille: 1 }, "  ");
      }
      if (l.sansBoisson) b.ligne(" SANS BOISSON — ne pas donner de canette ", { gras: true, taille: 1, surligne: true }, "  ");
      if (l.pourQui) b.ligne(`Pour ${l.pourQui}`, { gras: true, taille: 1 }, "  ");
    }
  });
}

/**
 * Bloc bien visible « BOISSON(S) OFFERTE(S) » sur le bon de cuisine (demande du patron, 2026-12-01) : la cuisine voit d'un coup d'œil
 * quelle canette ou boisson offerte donner, avec sa saveur, au lieu de la chercher parmi les boissons payées.
 */
function imprimerBoissonsOffertesCuisine(b: ConstructeurTicket, lignes: LigneCommande[]): void {
  const offertes = lignes.filter(estBoissonOfferte);
  if (offertes.length === 0) return;
  const total = offertes.reduce((t, l) => t + l.quantite, 0);
  b.ligne("=".repeat(32), { align: "left", gras: false, taille: 1 });
  b.ligne(` *** BOISSON${total > 1 ? "S" : ""} OFFERTE${total > 1 ? "S" : ""} *** `, { align: "center", gras: true, taille: 2, surligne: true });
  for (const l of offertes) {
    const nom = nomSansMultiplicateur(l.nom.replace(/\s*\(offerte[^)]*\)\s*/i, "").trim());
    b.ligne(` ${l.quantite}x ${nom.toUpperCase()} `, { align: "left", gras: true, taille: 2, surligne: true });
    if (l.saveurs && l.saveurs.length > 0) b.ligne(` ${l.saveurs.join(", ").toUpperCase()} `, { align: "left", gras: true, taille: 2, surligne: true }, "  ");
  }
  b.ligne("=".repeat(32), { align: "left", gras: false, taille: 1 });
}

/** Commande groupée (au moins une ligne avec `platIndex`) : un bloc "PLAT N" par convive plutôt qu'un classement par catégorie. */
function imprimerArticlesCuisine(b: ConstructeurTicket, commandeComplete: CommandePourImpression): void {
  imprimerBoxOfferte(b, commandeComplete.lignes);
  imprimerBoissonsOffertesCuisine(b, commandeComplete.lignes);
  const commande = { ...commandeComplete, lignes: commandeComplete.lignes.filter((l) => !estLigneBox(l) && !estBoissonOfferte(l)) };
  const estGroupee = commande.lignes.some((l) => l.platIndex !== null);
  if (!estGroupee) {
    imprimerGroupeCategorieCuisine(b, commande.lignes);
    return;
  }

  const indices = [...new Set(commande.lignes.map((l) => l.platIndex).filter((i): i is number => i !== null))].sort((a, bb) => a - bb);
  indices.forEach((indexPlat, position) => {
    // Un vrai séparateur (pas juste un espace) entre deux plats/convives —
    // une rupture plus marquée qu'entre deux catégories d'un même plat.
    if (position > 0) separateur(b);
    const lignesPlat = commande.lignes.filter((l) => l.platIndex === indexPlat);
    const pourQui = lignesPlat.find((l) => l.pourQui)?.pourQui;
    b.ligne(`PLAT ${indexPlat + 1}${pourQui ? ` — ${pourQui}` : ""}`, { align: "left", gras: true, taille: 2 });
    imprimerGroupeCategorieCuisine(b, lignesPlat);
  });
  separateur(b);
  b.ligne(`${commande.nbPlats} plat${commande.nbPlats > 1 ? "s" : ""}`, { align: "center", gras: true, taille: 1 });
}

/** Une ligne du reçu client : « 2x Tacos - 16.00 € » puis son détail. */
function imprimerLigneClient(b: ConstructeurTicket, l: LigneCommande): void {
  const prixLigne = l.quantite * l.prixUnitaire;
  const estBoisson = l.categorie === "boisson";
  const texteLigne = `${l.quantite * piecesParPaquet(l.nom)}x ${nomSansMultiplicateur(l.nom)} - ${prixLigne.toFixed(2)} €`;
  b.ligne(estBoisson ? ` ${texteLigne.toUpperCase()} ` : texteLigne, { gras: true, taille: 1, surligne: estBoisson });
  for (const detail of detailLigne(l)) {
    const surligne = detail.surligne === true || estBoisson;
    b.ligne(surligne ? ` ${detail.texte.toUpperCase()} ` : detail.texte, { gras: surligne, taille: 1, surligne }, "  ");
  }
  // Offre « 2ᵉ demi-poulet à -50 % » : le client voit pourquoi cette formule est à moitié prix.
  if (l.remise2e) b.ligne(l.nom === "1/2 poulet grillé" ? " 2E DEMI-POULET A -50 % " : " 2E SNACK A -50 % ", { gras: true, taille: 1, surligne: true }, "  ");
}

/**
 * Articles du reçu client. Commande simple : classés par catégorie (grillades, snacks…). Commande GROUPÉE : un bloc par plat
 * (« PLAT 1 — Rachid » + ses produits + son total), jamais regroupés par catégorie : chaque convive retrouve ses produits.
 */
function imprimerArticlesClient(b: ConstructeurTicket, lignes: LigneCommande[]): void {
  const estGroupee = lignes.some((l) => l.platIndex !== null);
  if (!estGroupee) {
    regrouperLignesParCategorie(lignes).forEach((groupe, index) => {
      if (index > 0) b.brut(`<feed line="1"/>`);
      b.ligne(groupe.titre, { gras: true, taille: 1 });
      for (const l of groupe.lignes) imprimerLigneClient(b, l);
    });
    return;
  }
  const indices = [...new Set(lignes.map((l) => l.platIndex).filter((i): i is number => i !== null))].sort((a, c) => a - c);
  indices.forEach((indexPlat, position) => {
    if (position > 0) separateur(b);
    const lignesPlat = lignes.filter((l) => l.platIndex === indexPlat);
    const pourQui = lignesPlat.find((l) => l.pourQui)?.pourQui;
    b.ligne(`PLAT ${indexPlat + 1}${pourQui ? ` — ${pourQui}` : ""}`, { align: "left", gras: true, taille: 2 });
    for (const l of lignesPlat) imprimerLigneClient(b, l);
    const totalPlat = lignesPlat.reduce((t, l) => t + l.quantite * l.prixUnitaire, 0);
    b.ligne(`Total plat : ${totalPlat.toFixed(2)} €`, { align: "right", gras: true, taille: 1 });
  });
  // Lignes offertes ou communes (boisson 2 L offerte, canette offerte…), rattachées à aucun plat.
  const communes = lignes.filter((l) => l.platIndex === null);
  if (communes.length > 0) {
    separateur(b);
    b.ligne("OFFERT / EN PLUS", { gras: true, taille: 1 });
    for (const l of communes) imprimerLigneClient(b, l);
  }
}

const URL_SITE = "https://3sauces.fr";
const BORDURE_BLOC_CLIENT = "=".repeat(32);

/**
 * Bloc encadré bien visible pour les infos client (nom, adresse si
 * livraison, téléphone en gros, statut du paiement) — demande explicite du
 * patron : sur le reçu classique ces infos se perdaient, trop petites et
 * serrées au milieu du reste. D'abord réservé à la livraison (2026-10-13),
 * puis étendu à tous les canaux (2026-10-14) : le même besoin de visibilité
 * immédiate existe pour le sur place/à emporter.
 */
function imprimerBlocClient(b: ConstructeurTicket, commande: CommandePourImpression): void {
  b.ligne(BORDURE_BLOC_CLIENT, { align: "center", gras: true, taille: 1 });
  b.ligne(libelleCanal(commande.canal).toUpperCase(), { align: "center", gras: true, taille: 2 });
  b.ligne(BORDURE_BLOC_CLIENT, { align: "center", gras: true, taille: 1 });
  b.ligne(nomOuNumeroAffiche(commande), { align: "left", gras: true, taille: 2 });
  if (commande.heureSouhaitee) {
    b.brut(`<feed line="1"/>`);
    b.ligne(libelleDateHeureCourte(commande.heureSouhaitee, commande.adresse), { align: "left", gras: true, taille: 2 });
  }
  if (commande.adresse) {
    b.brut(`<feed line="1"/>`);
    b.ligne(commande.adresse, { align: "left", gras: true, taille: 2 });
  }
  if (commande.clientTelephone) {
    b.brut(`<feed line="1"/>`);
    b.ligne(formaterTelephoneAffichage(commande.clientTelephone), { align: "left", gras: true, taille: 2 });
  }
  b.brut(`<feed line="1"/>`);
  const libelleMontant = commande.dejaPayee ? "DÉJÀ PAYÉ" : "À PAYER";
  b.ligne(`${libelleMontant} : ${commande.montant.toFixed(2)} €`, { align: "left", gras: true, taille: 2 });
  b.ligne(BORDURE_BLOC_CLIENT, { align: "center", gras: true, taille: 1 });
}

function imprimerBlocFidelite(b: ConstructeurTicket, commande: CommandePourImpression): void {
  if (!commande.clientTelephone || commande.tamponsAffiches === null) return;
  if (commande.tamponsUtilises > 0) {
    const remise = commande.tamponsUtilises * MONTANT_RECOMPENSE;
    b.ligne(`${remise.toFixed(2)} € de points de fidélité utilisés`, { align: "center", gras: true, taille: 1 });
  }
  // `tamponsAffiches` exclut déjà tout tampon réservé par cette commande (cf. `compterTamponsDisponibles`,
  // `reserver_tampons_fidelite`) — ne jamais soustraire une seconde fois ici, ce serait compter la remise deux fois.
  const tampon = commande.tamponsAffiches > 1 ? "points" : "point";
  b.ligne(`${commande.tamponsAffiches} ${tampon} de fidélité`, { align: "center", gras: true, taille: 1 });
  if (commande.recompenseDisponible && commande.tamponsUtilises === 0) {
    b.ligne("RÉCOMPENSE DISPONIBLE — 10 € offerts", { align: "center", gras: true, taille: 1 });
  }
}

/**
 * Message d'activation du compte fidélité, encadré et en texte inversé pour qu'il soit impossible de le rater : imprimé sur tout
 * ticket client dont le compte n'est pas activé, livraison comprise (le QR du ticket de livraison mène, une fois la commande
 * livrée, à la page d'activation — demande du patron, 27/11/2026).
 */
function imprimerBlocActivation(b: ConstructeurTicket, livraison: boolean, emailEnAttente: boolean): void {
  b.brut(`<feed line="1"/>`);
  b.ligne("=".repeat(32), { align: "center", gras: true, taille: 1 });
  if (emailEnAttente) {
    // Email déjà saisi (commande sur le site) mais pas encore confirmé : le lien est déjà dans sa boîte mail.
    b.ligne(" CONFIRME TON EMAIL ", { align: "center", gras: true, taille: 2, surligne: true });
    b.ligne("Clique sur le lien reçu par email pour activer ton compte fidélité et profiter de tes points de fidélité", { align: "center", gras: true, taille: 1 });
    b.ligne("(regarde aussi dans tes spams)", { align: "center", gras: false, taille: 1 });
    b.ligne(livraison ? "Pas reçu ? Après ta livraison, scanne le QR code ci-dessous" : "Pas reçu ? Scanne le QR code ci-dessous", { align: "center", gras: true, taille: 1 });
  } else {
    b.ligne(" ACTIVE TON COMPTE ", { align: "center", gras: true, taille: 2, surligne: true });
    b.ligne(" FIDÉLITÉ ", { align: "center", gras: true, taille: 2, surligne: true });
    b.ligne("Valide ton email pour profiter de tes points de fidélité", { align: "center", gras: true, taille: 1 });
    b.ligne(livraison ? "Après ta livraison, scanne le QR code ci-dessous" : "Scanne le QR code ci-dessous", { align: "center", gras: true, taille: 1 });
  }
  b.ligne("=".repeat(32), { align: "center", gras: true, taille: 1 });
}

/**
 * Message de fidélité personnalisé, trois variantes selon canal/origine/
 * historique du client (demande explicite du patron, 2026-10-22) :
 * - Livraison (caisse ou site, nouveau ou déjà connu) : progression vers
 *   la prochaine récompense (ou annonce qu'elle est déjà débloquée) —
 *   jamais d'incitation à visiter le site, déjà fait pour cette commande.
 * - Sur place/à emporter, saisie en caisse, client jamais vu avant :
 *   invite à activer sa fidélité en commandant en ligne la prochaine fois.
 * - Sur place/à emporter, saisie en caisse, client déjà connu : remercie
 *   pour sa fidélité, invite à commander en ligne pour éviter la queue.
 * Jamais affiché sur une commande déjà passée depuis le site (sur
 * place/emporter) : elle connaît déjà le site, rien à lui repromouvoir.
 */
function determinerMessageFidelite(commande: CommandePourImpression): string | null {
  if (!commande.clientTelephone) return null;
  const prenom = commande.prenom?.trim();
  const salutation = prenom ? `Merci ${prenom}` : "Merci";

  if (commande.canal === "livraison") {
    if (commande.tamponsAffiches === null) return null;
    if (commande.recompenseDisponible) {
      return `${salutation} pour ta confiance et ta fidélité. Tu as ${MONTANT_RECOMPENSE} € offerts à utiliser`;
    }
    const reste = NB_TAMPONS_RECOMPENSE - commande.tamponsAffiches;
    return `${salutation} pour ta confiance et ta fidélité. Plus que ${reste} point${reste > 1 ? "s" : ""} de fidélité pour bénéficier de ${MONTANT_RECOMPENSE} € offerts`;
  }

  // Commande passée sur le site (sur place / à emporter) : un simple remerciement.
  if (!commande.origineCaisse) {
    if (commande.tamponsAffiches === null) return `${salutation} d'avoir commandé sur 3sauces.fr ! À bientôt !`;
    const n = commande.tamponsAffiches;
    return `${salutation} d'avoir commandé sur 3sauces.fr ! Tu as ${n} point${n > 1 ? "s" : ""} de fidélité. À bientôt !`;
  }

  // Commande saisie en caisse : on explique, concrètement, ce que le client gagne à commander sur le site.
  const euros = (m: number) => `${m.toFixed(2).replace(".", ",")} €`;
  if (commande.recompenseDisponible) {
    return `${prenom ? `${prenom}, tu` : "Tu"} as ${MONTANT_RECOMPENSE} € de récompense ! Scanne le QR : sur 3sauces.fr, un seul clic pour l'utiliser.`;
  }
  const reste = commande.resteAvantProchainPoint;
  if (!commande.clientNouveau && typeof reste === "number" && reste > 0 && reste <= 3) {
    return `Plus que ${euros(reste)} pour ton prochain point de fidélité${prenom ? `, ${prenom}` : ""}. Commande sur 3sauces.fr : chaque commande est comptée.`;
  }
  // Opération « affiche au restaurant » : tant que l'offre canette est active, c'est le message principal.
  const aujourdhui = new Intl.DateTimeFormat("fr-CA", { timeZone: "Indian/Mayotte" }).format(new Date());
  if (offreCanetteActive(aujourdhui)) {
    return `${salutation} ! Prochaine fois : 1 canette offerte par tranche de 10 € sur 3sauces.fr (jusqu'au ${LIBELLE_FIN_OFFRE_CANETTE}). Scanne le QR !`;
  }
  if (commande.clientNouveau) {
    return `${salutation} ! Commande sur 3sauces.fr : tu gagnes 1 point de fidélité par 10 € dépensés et ton plat est prêt à ton arrivée.`;
  }
  return `${salutation} ! Commande sur 3sauces.fr avant de venir : ton plat est prêt à ton arrivée, sans attente.`;
}

function imprimerBlocCommunication(b: ConstructeurTicket, commande: CommandePourImpression): void {
  const messageFidelite = determinerMessageFidelite(commande);
  if (!commande.messageDuMoment && !messageFidelite) return;

  separateur(b);
  if (commande.messageDuMoment) {
    b.ligne(commande.messageDuMoment, { align: "center", gras: false, taille: 1 });
  }
  if (messageFidelite) {
    if (commande.messageDuMoment) b.brut(`<feed line="1"/>`);
    b.ligne(messageFidelite, { align: "center", gras: true, taille: 1 });
  }
}

const NAMESPACE_EPOS_PRINT = "http://www.epson-pos.com/schemas/2011/03/epos-print";

/** `<epos-print>...</epos-print>` seul, sans enveloppe — c'est ce que Server Direct Print attend dans `<PrintData>` (un `<epos-print>` niché dans une autre enveloppe XML, celle de `enveloppeEposPrint`, ne parse jamais côté imprimante). */
function eposPrintSeul(contenu: string): string {
  return `<epos-print xmlns="${NAMESPACE_EPOS_PRINT}">${contenu}</epos-print>`;
}

/** Enveloppe SOAP complète — uniquement pour l'envoi direct/relais (POST classique vers l'IP de l'imprimante), jamais pour Server Direct Print. */
function enveloppeEposPrint(contenu: string): string {
  return `<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>${eposPrintSeul(contenu)}</s:Body></s:Envelope>`;
}

/**
 * Bandeau « déjà payé » en blanc sur noir et en gros, impossible à rater (demande du patron, 2026-12-04 : une cliente avait déjà payé en
 * ligne et on lui a fait payer une seconde fois). Un paiement en ligne jamais confirmé a son propre bandeau d'alerte.
 */
function imprimerBandeauPaiement(b: ConstructeurTicket, commande: CommandePourImpression): void {
  if (commande.dejaPayee) {
    b.ligne(` ${libellePayeeTicket(commande.modePaiement)} `, { align: "center", gras: true, taille: 2, surligne: true });
    b.ligne(" NE RIEN ENCAISSER ", { align: "center", gras: true, taille: 2, surligne: true });
  } else if (commande.modePaiement === "stripe") {
    b.ligne(" PAIEMENT EN LIGNE NON CONFIRME ", { align: "center", gras: true, taille: 2, surligne: true });
    b.ligne(" VERIFIER AVANT DE REMETTRE ", { align: "center", gras: true, taille: 1, surligne: true });
  }
}

function construireContenuTicketClient(
  commande: CommandePourImpression,
  logo: { base64: string; largeur: number; hauteur: number } | null
): string {
  const b = creerConstructeurTicket();

  if (logo) {
    b.brut(styleTexte({ align: "center" }));
    b.brut(`<image width="${logo.largeur}" height="${logo.hauteur}" color="color_1" mode="mono">${logo.base64}</image>`);
  }

  // Ticket compact (demande du patron, 25/11/2026) : chaque information n'est imprimée qu'une fois.
  b.ligne(formaterNumeroTicket(commande.numero), { align: "center", gras: true, taille: 2 });
  // Distingue une commande saisie en caisse d'une commande passée par le client sur le site (demande du patron, 2026-10-20).
  b.ligne(`${commande.origineCaisse ? "CAISSE" : "SITE INTERNET"} - ${formaterDateHeure(commande.creeLe)}`, { align: "center", gras: false, taille: 1 });

  // Mode de retrait toujours visible en haut (livraison : déjà dans le bloc encadré plus bas).
  if (commande.canal !== "livraison") {
    b.ligne(libelleCanal(commande.canal).toUpperCase(), { align: "center", gras: true, taille: 2 });
  }

  // Paiement en ligne choisi mais jamais confirmé (abandon de checkout) : ne jamais annoncer « déjà payé » sur la seule
  // foi du mode choisi (bug réel constaté le 2026-10-21, commande #455).
  imprimerBandeauPaiement(b, commande);

  // Livraison : le nom figure dans le bloc encadré plus bas. Sinon, le numéro est déjà en en-tête : nom seulement s'il existe.
  if (commande.canal !== "livraison" && commande.nom.trim()) {
    b.ligne(commande.nom.trim(), { align: "left", gras: true, taille: 2 });
  }
  separateur(b);

  imprimerBoxOfferte(b, commande.lignes);
  const afficherBoissonsOffertes = commande.canal !== "livraison";
  if (afficherBoissonsOffertes) imprimerOffertsClient(b, commande.lignes);
  imprimerArticlesClient(
    b,
    commande.lignes.filter((l) => !estLigneBox(l) && !(afficherBoissonsOffertes && (estBoissonOfferte(l) || estMenuOffert(l))))
  );

  separateur(b);
  // Détail explicite dès qu'une récompense est utilisée — sinon le TOTAL
  // affiché ne correspond jamais à la somme des articles listés plus haut,
  // confusion réelle constatée le 2026-10-21 (commande #509 : articles à
  // 14,50 €, "TOTAL : 4,50 €" sans aucune explication).
  if (commande.tamponsUtilises > 0) {
    const montantBrut = commande.lignes.reduce((s, l) => s + l.prixUnitaire * l.quantite, 0);
    const remise = commande.tamponsUtilises * MONTANT_RECOMPENSE;
    b.ligne(`SOUS-TOTAL : ${montantBrut.toFixed(2)} €`, { gras: false, taille: 1 });
    b.ligne(`Points de fidélité utilisés : -${remise.toFixed(2)} €`, { gras: true, taille: 1 });
  }
  b.ligne(`TOTAL : ${commande.montant.toFixed(2)} €`, { gras: true, taille: 2 });
  if (commande.dejaPayee) b.ligne("(déjà payé : rien à encaisser)", { gras: true, taille: 1 });
  if (!commande.dejaPayee) {
    b.ligne(`Paiement : ${libelleModePaiement(commande.modePaiement)}`, { gras: false, taille: 1 });
  }

  if (commande.canal === "livraison") {
    imprimerBlocClient(b, commande);
  } else if (commande.heureSouhaitee) {
    b.ligne(libelleDateHeureCourte(commande.heureSouhaitee, commande.adresse), { align: "left", gras: true, taille: 1 });
  }
  imprimerBlocFidelite(b, commande);
  // Compte pas encore activé : message d'activation bien visible (encadré, texte inversé) sur TOUS les tickets clients.
  if (commande.compteNonActive && (commande.canal !== "livraison" || commande.qrCode)) {
    imprimerBlocActivation(b, commande.canal === "livraison", commande.emailEnAttente);
  }
  if (commande.canal !== "livraison") {
    // Sur place / à emporter : un QR vers la page « Mes points de fidélité » (le client y confirme son numéro puis
    // donne son e-mail s'il n'est pas encore enregistré). `commande.id` sert de code : jamais devinable, et la page
    // exige le numéro de téléphone de la commande avant d'afficher quoi que ce soit.
    if (!commande.compteNonActive) b.ligne("Scanne pour voir tes points de fidélité", { align: "center", gras: true, taille: 1 });
    b.brut(styleTexte({ align: "center" }));
    b.brut(
      `<symbol type="qrcode_model_2" level="level_m" width="4">${echapperXml(`${URL_SITE}/fidelite/voir?code=${commande.id}&src=${commande.origineCaisse ? "ticket-caisse" : "ticket-site"}`)}</symbol>`
    );
  }
  if (commande.canal === "livraison" && commande.qrCode) {
    b.brut(`<feed line="1"/>`);
    b.brut(styleTexte({ align: "center" }));
    // Un lien, pas juste un code brut : le livreur scanne avec l'appareil
    // photo natif de son téléphone (pas d'app dédiée) et atterrit
    // directement sur /livreur/scan/[code] — demande explicite du patron,
    // 2026-10-15 (plus de choix du livreur en cuisine, remplacé par ce scan).
    b.brut(
      `<symbol type="qrcode_model_2" level="level_m" width="4">${echapperXml(`${URL_SITE}/livreur/scan/${commande.qrCode}`)}</symbol>`
    );
  }

  imprimerBlocCommunication(b, commande);

  separateur(b);
  b.ligne(CONTACT_RESTAURANT, { align: "center", gras: true, taille: 1 });
  b.ligne(MENTION_LEGALE, { align: "center", gras: false, taille: 1 });

  b.brut(`<feed line="2"/><cut type="feed"/>`);
  return b.xml();
}

function formaterDateSeule(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: "Indian/Mayotte", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));
}

/**
 * FACTURE au nom d'un client (demande du patron, 2026-12-03) : émetteur, client, détail des articles (quantité, prix unitaire, total),
 * total, règlement et mention de TVA. Le numéro reprend celui de la commande (« F » + numéro).
 */
function construireContenuFacture(
  commande: CommandePourImpression,
  logo: { base64: string; largeur: number; hauteur: number } | null
): string {
  const b = creerConstructeurTicket();
  const eur = (n: number) => `${n.toFixed(2).replace(".", ",")} €`;
  if (logo) {
    b.brut(styleTexte({ align: "center" }));
    b.brut(`<image width="${logo.largeur}" height="${logo.hauteur}" color="color_1" mode="mono">${logo.base64}</image>`);
  }
  b.ligne("FACTURE", { align: "center", gras: true, taille: 2 });
  b.ligne(`N° F${commande.numero}`, { align: "center", gras: true, taille: 1 });
  b.ligne(`Date de la facture : ${formaterDateSeule(new Date().toISOString())}`, { align: "left", gras: false, taille: 1 });
  b.ligne(`Date de la vente : ${formaterDateSeule(commande.creeLe)}`, { align: "left", gras: false, taille: 1 });
  b.ligne(`Commande ${formaterNumeroTicket(commande.numero)}`, { align: "left", gras: false, taille: 1 });
  separateur(b);
  b.ligne("ÉMETTEUR", { align: "left", gras: true, taille: 1 });
  b.ligne("3 Sauces - Entreprise individuelle", { gras: false, taille: 1 });
  b.ligne("841 Boulevard du Soleil Levant", { gras: false, taille: 1 });
  b.ligne("Iloni, 97660 Dembéni, Mayotte", { gras: false, taille: 1 });
  b.ligne("SIRET 532 276 581 00040", { gras: false, taille: 1 });
  b.ligne("Tél : 06 39 63 81 78", { gras: false, taille: 1 });
  separateur(b);
  b.ligne("FACTURÉ À", { align: "left", gras: true, taille: 1 });
  b.ligne((commande.factureA ?? "").trim().toUpperCase(), { align: "left", gras: true, taille: 2 });
  if (commande.canal === "livraison" && commande.adresse) b.ligne(`Livraison : ${commande.adresse}`, { gras: false, taille: 1 });
  separateur(b);
  for (const l of commande.lignes) {
    b.ligne(l.nom, { align: "left", gras: true, taille: 1 });
    b.ligne(`${l.quantite} x ${l.prixUnitaire.toFixed(2).replace(".", ",")} € = ${eur(l.quantite * l.prixUnitaire)}`, { gras: false, taille: 1 }, "  ");
  }
  separateur(b);
  const brut = commande.lignes.reduce((s, l) => s + l.prixUnitaire * l.quantite, 0);
  if (Math.abs(brut - commande.montant) > 0.005) b.ligne(`Sous-total : ${eur(brut)}`, { gras: false, taille: 1 });
  b.ligne(`TOTAL : ${eur(commande.montant)}`, { gras: true, taille: 2 });
  b.ligne(
    commande.dejaPayee ? `Facture acquittée - payée (${libelleModePaiement(commande.modePaiement).toLowerCase()}), sans escompte.` : "À régler à réception.",
    { gras: false, taille: 1 }
  );
  separateur(b);
  b.ligne("TVA non applicable, art. 293 B du CGI", { align: "center", gras: false, taille: 1 });
  b.ligne(CONTACT_RESTAURANT, { align: "center", gras: true, taille: 1 });
  b.brut(`<feed line="2"/><cut type="feed"/>`);
  return b.xml();
}

export function construireFactureXmlBrut(
  commande: CommandePourImpression,
  logo: { base64: string; largeur: number; hauteur: number } | null
): string {
  return eposPrintSeul(construireContenuFacture(commande, logo));
}

export function construireTicketClientXml(
  commande: CommandePourImpression,
  logo: { base64: string; largeur: number; hauteur: number } | null
): string {
  return enveloppeEposPrint(construireContenuTicketClient(commande, logo));
}

/**
 * Petit ticket d'activation du compte fidélité : un QR et trois consignes, imprimé automatiquement pour un client qui a des
 * points de fidélité mais dont le compte n'est pas activé (demande du patron, 26/11/2026). Même lien que le QR du ticket client.
 */
function construireContenuTicketActivation(
  commande: CommandePourImpression,
  logo: { base64: string; largeur: number; hauteur: number } | null
): string {
  const b = creerConstructeurTicket();
  if (logo) {
    b.brut(styleTexte({ align: "center" }));
    b.brut(`<image width="${logo.largeur}" height="${logo.hauteur}" color="color_1" mode="mono">${logo.base64}</image>`);
  }
  if (commande.emailEnAttente) {
    b.ligne("CONFIRME TON EMAIL", { align: "center", gras: true, taille: 2 });
    b.brut(`<feed line="1"/>`);
    b.ligne("Clique sur le lien reçu par email", { align: "center", gras: true, taille: 1 });
    b.ligne("(regarde aussi dans tes spams)", { align: "center", gras: false, taille: 1 });
    b.ligne("Pas reçu ? Scanne le QR code :", { align: "center", gras: false, taille: 1 });
    b.brut(styleTexte({ align: "center" }));
    b.brut(
      `<symbol type="qrcode_model_2" level="level_m" width="6">${echapperXml(`${URL_SITE}/fidelite/voir?code=${commande.id}&src=${commande.origineCaisse ? "ticket-caisse" : "ticket-site"}`)}</symbol>`
    );
    b.brut(`<feed line="1"/>`);
    b.ligne(CONTACT_RESTAURANT, { align: "center", gras: true, taille: 1 });
    b.brut(`<feed line="2"/><cut type="feed"/>`);
    return b.xml();
  }
  b.ligne("ACTIVE TON COMPTE", { align: "center", gras: true, taille: 2 });
  b.ligne("FIDÉLITÉ", { align: "center", gras: true, taille: 2 });
  b.brut(`<feed line="1"/>`);
  const points = commande.tamponsAffiches ?? 0;
  if (points > 0) {
    b.ligne(`Tu as ${points} point${points > 1 ? "s" : ""} de fidélité.`, { align: "center", gras: true, taille: 1 });
    b.ligne("Valide ton email pour les utiliser :", { align: "center", gras: false, taille: 1 });
  } else {
    b.ligne("Chaque commande te rapporte des points de fidélité.", { align: "center", gras: true, taille: 1 });
    b.ligne("Valide ton email pour en profiter :", { align: "center", gras: false, taille: 1 });
  }
  b.brut(`<feed line="1"/>`);
  b.ligne("1. Scanne le QR code", { align: "left", gras: true, taille: 1 });
  b.ligne("2. Confirme ton numéro", { align: "left", gras: true, taille: 1 });
  b.ligne("3. Clique sur le lien reçu par email", { align: "left", gras: true, taille: 1 });
  b.brut(`<feed line="1"/>`);
  b.brut(styleTexte({ align: "center" }));
  b.brut(
    `<symbol type="qrcode_model_2" level="level_m" width="6">${echapperXml(`${URL_SITE}/fidelite/voir?code=${commande.id}&src=${commande.origineCaisse ? "ticket-caisse" : "ticket-site"}`)}</symbol>`
  );
  b.brut(`<feed line="1"/>`);
  b.ligne(CONTACT_RESTAURANT, { align: "center", gras: true, taille: 1 });
  b.brut(`<feed line="2"/><cut type="feed"/>`);
  return b.xml();
}

export function construireTicketActivationXmlBrut(
  commande: CommandePourImpression,
  logo: { base64: string; largeur: number; hauteur: number } | null
): string {
  return eposPrintSeul(construireContenuTicketActivation(commande, logo));
}

/** Pour Server Direct Print (`<PrintData>`) — jamais d'enveloppe SOAP, cf. `eposPrintSeul`. */
export function construireTicketClientXmlBrut(
  commande: CommandePourImpression,
  logo: { base64: string; largeur: number; hauteur: number } | null
): string {
  return eposPrintSeul(construireContenuTicketClient(commande, logo));
}

function construireContenuBonCuisine(commande: CommandePourImpression): string {
  const b = creerConstructeurTicket();

  // Heure (et lieu pour une livraison) tout en haut et en gros, pour tous les canaux : la cuisine range les tickets
  // papier par heure, puis par lieu (demande du patron, 2026-11-11).
  if (commande.heureSouhaitee) {
    b.ligne(libelleHeureSouhaitee(commande.heureSouhaitee), {
      align: "center",
      gras: true,
      taille: estAujourdhuiMayotte(commande.heureSouhaitee) ? 3 : 2,
    });
  }
  if (commande.canal === "livraison" && commande.adresse) {
    b.ligne(commande.adresse, { align: "center", gras: true, taille: 2 });
  }
  b.ligne(`${formaterNumeroTicket(commande.numero)} - ${libelleCanal(commande.canal).toUpperCase()}`, {
    align: "center",
    gras: true,
    taille: 2,
  });
  b.ligne(commande.origineCaisse ? "CAISSE" : "SITE INTERNET", { align: "center", gras: true, taille: 1 });
  // Date et heure de prise de la commande, comme sur le ticket client — demande du patron, 2026-11-02.
  b.ligne(`Commandé le ${formaterDateHeure(commande.creeLe)}`, { align: "center", gras: true, taille: 1 });

  imprimerBandeauPaiement(b, commande);
  b.ligne(nomOuNumeroAffiche(commande), { align: "center", gras: true, taille: 2 });
  if (commande.clientTelephone) {
    b.ligne(`Tél : ${formaterTelephoneAffichage(commande.clientTelephone)}`, { align: "center", gras: true, taille: 1 });
  }
  separateur(b);

  imprimerArticlesCuisine(b, commande);

  // Sur place / à emporter : QR de remise (demande du patron, 2026-12-05). La caissière le scanne : la commande s'affiche avec ce que
  // le client doit payer, et un geste suffit pour la remettre. Le code est l'identifiant de la commande (jamais devinable).
  if (commande.canal !== "livraison") {
    separateur(b);
    b.ligne("REMISE : scanner ce QR", { align: "center", gras: true, taille: 1 });
    b.brut(styleTexte({ align: "center" }));
    b.brut(`<symbol type="qrcode_model_2" level="level_m" width="4">${echapperXml(`${URL_SITE}/retrait/${commande.id}`)}</symbol>`);
  }

  b.brut(`<feed line="2"/><cut type="feed"/>`);
  return b.xml();
}

export function construireBonCuisineXml(commande: CommandePourImpression): string {
  return enveloppeEposPrint(construireContenuBonCuisine(commande));
}

/** Pour Server Direct Print (`<PrintData>`) — jamais d'enveloppe SOAP, cf. `eposPrintSeul`. */
export function construireBonCuisineXmlBrut(commande: CommandePourImpression): string {
  return eposPrintSeul(construireContenuBonCuisine(commande));
}

