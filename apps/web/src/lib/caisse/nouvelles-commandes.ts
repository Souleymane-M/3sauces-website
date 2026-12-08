import { etatActivation, type EtatActivation } from "@/lib/fidelite/email-confirme";
import { messageVacancesActif, VACANCES_TICKET } from "@/lib/commande-publique/vacances";
import "server-only";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import type { LigneCommande } from "@/lib/caisse/types";
import type { CommandePourImpression } from "@/lib/impression/types";
import { dateMayotteIso, plageJourMayotteUtc } from "@/lib/commande-publique/creneau";
import { messageTempsFort } from "@/lib/commande-publique/temps-forts";
import { calculerTamponsPourTicket } from "@/lib/fidelite/tampons";
import { chargerMessageDuMoment } from "@/lib/patron/parametres";

const SELECT_POUR_IMPRESSION =
  "id, numero, canal, contenu, montant, mode_paiement, paiement_statut, nom_livraison, prenom, adresse_livraison, client_telephone, heure_souhaitee, created_at, nb_plats, commande_par, tampons_utilises, imprimer_ticket_client, ticket_client_seul, facture_a_imprimer";

type LigneBrutePourImpression = {
  id: string;
  numero: number;
  canal: CommandePourImpression["canal"];
  contenu: unknown;
  montant: number;
  mode_paiement: CommandePourImpression["modePaiement"] | null;
  paiement_statut: string | null;
  nom_livraison: string | null;
  prenom: string | null;
  adresse_livraison: string | null;
  client_telephone: string | null;
  heure_souhaitee: string | null;
  created_at: string;
  nb_plats: number;
  commande_par: string | null;
  tampons_utilises: number | null;
  imprimer_ticket_client: boolean;
  ticket_client_seul: boolean;
  facture_a_imprimer?: string | null;
};

/**
 * Résout les données dynamiques (QR livraison, tampons fidélité, message du
 * moment) une seule fois pour un lot de commandes, puis construit les
 * `CommandePourImpression` — partagé entre les deux fonctions ci-dessous et
 * la route Server Direct Print (`app/api/print/epson/[token]`).
 */
/** Délai maximum d'attente de la ligne de livraison (QR du livreur) avant d'imprimer sans elle. */
const DELAI_ATTENTE_QR_MS = 2 * 60 * 1000;

export async function construireCommandesPourImpression(
  supabase: ReturnType<typeof createServiceSupabaseClient>,
  commandesBrutes: LigneBrutePourImpression[]
): Promise<CommandePourImpression[]> {
  let commandes = commandesBrutes;
  if (commandes.length === 0) return [];

  const [qrCodeParCommandeId, messageMoment] = await Promise.all([
    ajouterQrCodesLivraison(supabase, commandes),
    chargerMessageDuMoment(),
  ]);
  // Priorité au message saisi par le patron, sinon l'annonce « ouverts pendant les vacances », sinon le temps fort du jour.
  const messageDuMoment =
    messageMoment.actif && messageMoment.texte
      ? messageMoment.texte
      : messageVacancesActif(dateMayotteIso())
        ? VACANCES_TICKET
        : messageTempsFort(dateMayotteIso());

  // Une livraison dont la ligne `livraisons` (donc le QR du livreur) n'existe pas encore est gardée pour le prochain
  // passage de l'imprimante : la commande est enregistrée quelques centièmes de seconde avant sa ligne de livraison,
  // et un ticket imprimé entre les deux sortait sans QR (commande #1181, 2026-11-13). Au-delà de 2 minutes on imprime
  // quand même, pour qu'une erreur de création de la livraison ne bloque jamais le ticket.
  const maintenant = Date.now();
  commandes = commandes.filter(
    (c) => c.canal !== "livraison" || qrCodeParCommandeId.has(c.id) || maintenant - new Date(c.created_at).getTime() > DELAI_ATTENTE_QR_MS
  );
  if (commandes.length === 0) return [];

  const telephones = [...new Set(commandes.map((c) => c.client_telephone).filter((t): t is string => !!t))];
  const soldeParTelephone = new Map<string, { tampons: number; recompenseDisponible: boolean; resteAvantProchainPoint: number }>();
  // Date de la toute première commande jamais passée par ce numéro —
  // sert à distinguer "nouveau client" de "client déjà connu" pour le
  // message imprimé sur le ticket (cf. `determinerMessageFidelite` dans
  // epos-print.ts). Comparée telle quelle à `created_at` de chaque
  // commande du lot : si elles coïncident, c'est la toute première.
  const premiereCommandeParTelephone = new Map<string, string>();
  const etatActivationParTelephone = new Map<string, EtatActivation>();
  await Promise.all(
    telephones.map(async (tel) => {
      const [solde, aActiver, { data: premiere }] = await Promise.all([
        calculerTamponsPourTicket(supabase, tel),
        etatActivation(supabase, tel).catch((): EtatActivation => "active"),
        supabase
          .from("commandes")
          .select("created_at")
          .eq("client_telephone", tel)
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle(),
      ]);
      soldeParTelephone.set(tel, solde);
      etatActivationParTelephone.set(tel, aActiver);
      if (premiere) premiereCommandeParTelephone.set(tel, premiere.created_at);
    })
  );

  return commandes.map((c) => {
    const solde = c.client_telephone ? soldeParTelephone.get(c.client_telephone) : undefined;
    const ticketClientObligatoire = c.canal !== "livraison" && contientPlusieursPlats((c.contenu as LigneCommande[]) ?? []);
    return {
      id: c.id,
      numero: c.numero,
      canal: c.canal,
      lignes: (c.contenu as LigneCommande[]) ?? [],
      montant: c.montant,
      modePaiement: c.mode_paiement ?? "especes",
      // Jamais `mode_paiement === "stripe"` seul : ne reflète que le choix
      // du client, pas si Stripe a confirmé l'encaissement (paiement
      // abandonné en cours de route réellement constaté, commande #455,
      // 2026-10-21). `paiement_statut === "paye"` couvre déjà tous les cas
      // légitimes (sur place/à emporter payés à la création, Stripe
      // confirmé par webhook).
      dejaPayee: c.paiement_statut === "paye",
      nom: c.nom_livraison ?? "",
      prenom: c.prenom,
      adresse: c.adresse_livraison,
      heureSouhaitee: c.heure_souhaitee,
      creeLe: c.created_at,
      qrCode: qrCodeParCommandeId.get(c.id) ?? null,
      nbPlats: c.nb_plats,
      clientTelephone: c.client_telephone,
      clientNouveau: c.client_telephone ? premiereCommandeParTelephone.get(c.client_telephone) === c.created_at : null,
      tamponsAffiches: solde ? solde.tampons : null,
      resteAvantProchainPoint: solde ? solde.resteAvantProchainPoint : null,
      recompenseDisponible: solde ? solde.recompenseDisponible : false,
      messageDuMoment,
      origineCaisse: c.commande_par !== null,
      tamponsUtilises: c.tampons_utilises ?? 0,
      imprimerTicketClient: c.imprimer_ticket_client || ticketClientObligatoire,
      ticketClientSeul: c.ticket_client_seul,
      factureA: c.facture_a_imprimer ?? null,
      compteNonActive: !!c.client_telephone && (etatActivationParTelephone.get(c.client_telephone) ?? "active") !== "active",
      emailEnAttente: !!c.client_telephone && etatActivationParTelephone.get(c.client_telephone) === "email_en_attente",
      // Petit ticket d'activation : seulement si aucun ticket client complet ne sort (il porte déjà le message et le QR).
      activationAImprimer:
        c.canal !== "livraison" &&
        c.paiement_statut === "paye" &&
        !c.imprimer_ticket_client &&
        !ticketClientObligatoire &&
        !c.ticket_client_seul &&
        !!c.client_telephone &&
        (etatActivationParTelephone.get(c.client_telephone) ?? "active") !== "active",
    };
  });
}

/**
 * Commande « groupée » : au moins 2 plats (hors boissons et accompagnements). Son ticket client sort toujours (demande du patron,
 * 2026-12-05) : la caissière y voit le détail de ce qu'il faut remettre.
 */
export function contientPlusieursPlats(lignes: LigneCommande[]): boolean {
  const plats = lignes
    .filter((l) => l.categorie !== "boisson" && l.categorie !== "accompagnement")
    .reduce((t, l) => t + (Number(l.quantite) || 0), 0);
  return plats >= 2;
}

function versMinutesDepuisMinuit(hhmmss: string): number {
  const [h, m] = hhmmss.split(":").map(Number);
  return h * 60 + m;
}

function heureMayotteEnMinutes(): number {
  const maintenantMayotte = new Date(Date.now() + 3 * 60 * 60 * 1000);
  return maintenantMayotte.getUTCHours() * 60 + maintenantMayotte.getUTCMinutes();
}

async function ajouterQrCodesLivraison(
  supabase: ReturnType<typeof createServiceSupabaseClient>,
  commandes: { id: string; canal: string }[]
): Promise<Map<string, string>> {
  const idsLivraison = commandes.filter((c) => c.canal === "livraison").map((c) => c.id);
  const qrCodeParCommandeId = new Map<string, string>();
  if (idsLivraison.length === 0) return qrCodeParCommandeId;

  const { data: livraisons, error } = await supabase
    .from("livraisons")
    .select("commande_id, qr_code")
    .in("commande_id", idsLivraison);
  if (error) {
    throw new Error(`Impossible de charger les QR de livraison : ${error.message}`);
  }
  for (const l of livraisons ?? []) {
    qrCodeParCommandeId.set(l.commande_id, l.qr_code);
  }
  return qrCodeParCommandeId;
}

/**
 * Détecte les commandes reçues depuis le site public (jamais celles prises
 * au comptoir) pour que /caisse les imprime + joue une alerte sonore — cf.
 * caisse-app.tsx. Signal exact : `commande_par` vaut l'id de l'employé pour
 * une commande caisse, `null` pour une commande publique (jamais l'inverse).
 *
 * `curseurSuivant` est l'heure du SERVEUR au moment de la requête, pas
 * `Date.now()` côté iPad : évite tout risque de rater des commandes si
 * l'horloge de l'iPad dérive par rapport à celle de Supabase.
 */
export async function listerNouvellesCommandesPubliques(
  depuis: string | null
): Promise<{ commandes: CommandePourImpression[]; curseurSuivant: string }> {
  const supabase = createServiceSupabaseClient();
  const curseurSuivant = new Date().toISOString();

  if (!depuis) {
    // Premier appel après ouverture de /caisse (aucun curseur persisté) :
    // ne remonte rien pour ne jamais imprimer en rafale l'historique.
    return { commandes: [], curseurSuivant };
  }

  const { fin } = plageJourMayotteUtc(dateMayotteIso());

  const { data: commandes, error } = await supabase
    .from("commandes")
    .select(SELECT_POUR_IMPRESSION)
    .is("commande_par", null)
    .gt("created_at", depuis)
    // Même filtre que l'écran cuisine (lib/cuisine/commandes.ts) : un
    // paiement en ligne non confirmé ne s'imprime jamais avant d'être
    // réellement payé.
    .or("mode_paiement.neq.stripe,paiement_statut.eq.paye")
    // Une commande à l'avance ne s'imprime pas maintenant : elle est prise
    // en charge par listerCommandesAImprimerDifferees, le jour venu.
    .lt("heure_souhaitee", fin.toISOString())
    // Filet de sécurité contre le double-tirage : si /caisse redémarre avec
    // un curseur ancien (iPad resté fermé), une commande à l'avance déjà
    // imprimée entre-temps via le circuit différé ne doit jamais repasser
    // par ici.
    .is("ticket_imprime_le", null)
    // Un ticket client seul (remise de la commande) ne passe que par l'imprimante réseau, jamais par ces circuits.
    .eq("ticket_client_seul", false)
    .order("created_at", { ascending: true })
    .limit(20);

  if (error) {
    throw new Error(`Impossible de charger les nouvelles commandes : ${error.message}`);
  }
  if (!commandes || commandes.length === 0) {
    return { commandes: [], curseurSuivant };
  }

  const commandesPourImpression = await construireCommandesPourImpression(supabase, commandes);
  return { commandes: commandesPourImpression, curseurSuivant };
}

/**
 * Commandes à l'avance dont le jour de retrait est arrivé, pas encore
 * imprimées, une fois l'heure d'ouverture atteinte (heure Mayotte).
 * `created_at` antérieur à aujourd'hui est ce qui distingue une vraie
 * commande à l'avance d'une commande du jour même — cette dernière est
 * déjà gérée par `listerNouvellesCommandesPubliques` et ne doit jamais
 * être re-détectée ici.
 */
export async function listerCommandesAImprimerDifferees(heureDebut: string): Promise<CommandePourImpression[]> {
  if (heureMayotteEnMinutes() < versMinutesDepuisMinuit(heureDebut)) {
    return [];
  }

  const supabase = createServiceSupabaseClient();
  const { debut, fin } = plageJourMayotteUtc(dateMayotteIso());

  const { data: commandes, error } = await supabase
    .from("commandes")
    .select(SELECT_POUR_IMPRESSION)
    .is("commande_par", null)
    .gte("heure_souhaitee", debut.toISOString())
    .lt("heure_souhaitee", fin.toISOString())
    .lt("created_at", debut.toISOString())
    .is("ticket_imprime_le", null)
    .eq("ticket_client_seul", false)
    .or("mode_paiement.neq.stripe,paiement_statut.eq.paye")
    .order("heure_souhaitee", { ascending: true });

  if (error) {
    throw new Error(`Impossible de charger les commandes à imprimer : ${error.message}`);
  }
  if (!commandes || commandes.length === 0) {
    return [];
  }

  return construireCommandesPourImpression(supabase, commandes);
}

/** Au-delà de ce délai sans confirmation de l'imprimante, un ticket "remis" est reproposé — une imprimante qui ne répond jamais ne doit pas faire perdre une commande pour de bon. */
const DELAI_RECONFIRMATION_MS = 2 * 60 * 1000;

/**
 * Jusqu'à quand retenter l'impression d'une commande jamais confirmée
 * imprimée — assez large pour couvrir une vraie panne (imprimante
 * débranchée une soirée, panne réseau...) sans pour autant rattraper des
 * commandes vieilles de plusieurs semaines. Volontairement basé sur
 * `created_at`, jamais sur `heure_souhaitee` : avant le 2026-10-16, la
 * borne basse utilisait `heure_souhaitee` (pour écarter les commandes à
 * l'avance pas encore arrivées à échéance), ce qui avait un effet de bord
 * grave — une commande dont l'impression avait raté la veille devenait
 * invisible pour toujours dès minuit passé, sans aucune alerte, et la
 * seule façon de la récupérer était de modifier `heure_souhaitee`
 * elle-même (ce qui a fait perdre l'heure réelle demandée par le client
 * pour #357/#358, incident du jour même).
 */
const DELAI_RATTRAPAGE_IMPRESSION_MS = 48 * 60 * 60 * 1000;

/**
 * Marqueur d'une réimpression DEMANDÉE par l'équipe (`ticket_remis_le` à cette date de 1970 au lieu de null). Le rattrapage de 48 h
 * existe pour ne jamais ressortir d'un coup les vieilles commandes jamais imprimées (120 au 05/12/2026) ; une demande explicite,
 * elle, sort quel que soit l'âge de la commande (demande du patron, 2026-12-05). Une fois remise à l'imprimante, la date redevient normale.
 */
const MARQUE_REIMPRESSION_DEMANDEE = "1970-01-01T00:00:00.000Z";

/**
 * Toutes les commandes publiques payées, pas encore imprimées, dont
 * l'heure souhaitée est déjà arrivée (jamais une commande à l'avance avant
 * son jour), **y compris les ventes prises directement au comptoir**
 * depuis 2026-10-13 — l'impression ne dépend plus d'aucun appareil local
 * (relais/iPad/Mac), uniquement de cette requête, sondée par l'imprimante
 * elle-même via Server Direct Print (`app/api/print/epson/[token]`).
 *
 * `ticket_remis_le` filtre les tickets déjà envoyés à l'imprimante il y a
 * moins de `DELAI_RECONFIRMATION_MS` : sans ça, un échec silencieux de
 * l'imprimante (bourrage, imprimante occupée — vécu le 2026-10-12,
 * commande #303) ne serait jamais réessayé.
 */
export async function listerCommandesDuJourAImprimer(): Promise<CommandePourImpression[]> {
  const supabase = createServiceSupabaseClient();
  const maintenant = new Date();
  const limiteReconfirmation = new Date(maintenant.getTime() - DELAI_RECONFIRMATION_MS).toISOString();
  const limiteRattrapage = new Date(maintenant.getTime() - DELAI_RATTRAPAGE_IMPRESSION_MS).toISOString();
  // Borne haute = fin de la journée Mayotte, jamais "maintenant" : une
  // commande du jour doit s'imprimer tout de suite pour que la cuisine
  // commence à préparer, pas seulement une fois l'heure de retrait/livraison
  // demandée arrivée (régression du 2026-10-16, repérée sur la commande
  // #376 — passée à 8h25 pour un retrait à 9h, jamais imprimée avant 9h).
  // Seule une vraie commande à l'avance (jour différent) doit attendre.
  const { fin } = plageJourMayotteUtc(dateMayotteIso());

  const { data: commandes, error } = await supabase
    .from("commandes")
    .select(SELECT_POUR_IMPRESSION)
    .is("ticket_imprime_le", null)
    .or(`ticket_remis_le.is.null,ticket_remis_le.lt.${limiteReconfirmation}`)
    .or("mode_paiement.neq.stripe,paiement_statut.eq.paye")
    .lt("heure_souhaitee", fin.toISOString())
    .or(`created_at.gte.${limiteRattrapage},ticket_remis_le.eq.${MARQUE_REIMPRESSION_DEMANDEE}`)
    .order("created_at", { ascending: true })
    .limit(20);

  if (error) {
    throw new Error(`Impossible de charger les commandes à imprimer : ${error.message}`);
  }
  if (!commandes || commandes.length === 0) {
    return [];
  }

  return construireCommandesPourImpression(supabase, commandes);
}

/**
 * Imprime UNIQUEMENT le ticket client (reçu) d'une commande déjà traitée, depuis /patron (demande du patron, 2026-12-02) : même mécanisme
 * que la remise d'une commande sur place / à emporter (`ticket_client_seul`). Plus de limite d'âge : la demande porte `MARQUE_REIMPRESSION_DEMANDEE`.
 */
async function verifierCommandeReimprimable(commandeId: string): Promise<void> {
  const supabase = createServiceSupabaseClient();
  const { data: commande, error: erreurLecture } = await supabase
    .from("commandes")
    .select("id, statut, mode_paiement, paiement_statut")
    .eq("id", commandeId)
    .maybeSingle();
  if (erreurLecture || !commande) {
    throw new Error("Commande introuvable.");
  }
  if (commande.statut === "annulee") {
    throw new Error("Cette commande est annulée.");
  }
  if (commande.mode_paiement === "stripe" && commande.paiement_statut !== "paye") {
    throw new Error("Le paiement en ligne n'est pas confirmé : le ticket ne peut pas être imprimé.");
  }
}

export async function demanderTicketClientSeul(commandeId: string): Promise<void> {
  await verifierCommandeReimprimable(commandeId);
  const supabase = createServiceSupabaseClient();
  const { error } = await supabase
    .from("commandes")
    .update({ imprimer_ticket_client: true, ticket_client_seul: true, ticket_imprime_le: null, ticket_remis_le: MARQUE_REIMPRESSION_DEMANDEE })
    .eq("id", commandeId);
  if (error) {
    throw new Error(`Impossible de demander l'impression : ${error.message}`);
  }
}

/**
 * Imprime une FACTURE (ticket 80 mm) au nom d'un client, depuis /patron (demande du patron, 2026-12-03) : même file que le ticket client
 * seul, mais le nom à facturer est mémorisé dans `facture_a_imprimer` ; il est effacé quand l'imprimante confirme l'impression.
 */
export async function demanderFacture(commandeId: string, nomClient: string): Promise<void> {
  const nom = nomClient.trim().replace(/\s+/g, " ");
  if (nom.length < 2 || nom.length > 80) throw new Error("Écris le nom à facturer (2 à 80 caractères).");
  await verifierCommandeReimprimable(commandeId);
  const supabase = createServiceSupabaseClient();
  const { error } = await supabase
    .from("commandes")
    .update({ facture_a_imprimer: nom, imprimer_ticket_client: true, ticket_client_seul: true, ticket_imprime_le: null, ticket_remis_le: MARQUE_REIMPRESSION_DEMANDEE })
    .eq("id", commandeId);
  if (error) {
    throw new Error(`Impossible de demander la facture : ${error.message}`);
  }
}

/** Ticket envoyé à l'imprimante, en attente de confirmation (cf. `listerCommandesDuJourAImprimer`). */
export async function marquerTicketRemis(commandeId: string): Promise<void> {
  const supabase = createServiceSupabaseClient();
  const { error } = await supabase
    .from("commandes")
    .update({ ticket_remis_le: new Date().toISOString() })
    .eq("id", commandeId);

  if (error) {
    throw new Error(`Impossible de marquer le ticket comme remis : ${error.message}`);
  }
}

export async function marquerTicketImprime(commandeId: string): Promise<void> {
  const supabase = createServiceSupabaseClient();
  const { error } = await supabase
    .from("commandes")
    .update({ ticket_imprime_le: new Date().toISOString() })
    .eq("id", commandeId);

  if (error) {
    throw new Error(`Impossible de marquer le ticket comme imprimé : ${error.message}`);
  }
}

/**
 * Marque la commande remise à l'imprimante le plus récemment (pas encore
 * confirmée) comme imprimée — utilisé par la route Server Direct Print
 * quand le micrologiciel de l'imprimante est trop ancien pour renvoyer le
 * `printjobid` dans sa confirmation (cf. `app/api/print/epson/[token]`,
 * qui ne remet qu'une seule commande à la fois, rendant cette
 * correspondance fiable).
 */
export async function marquerDernierTicketRemisImprime(): Promise<void> {
  const supabase = createServiceSupabaseClient();
  const { data, error: erreurLecture } = await supabase
    .from("commandes")
    .select("id")
    .is("ticket_imprime_le", null)
    .not("ticket_remis_le", "is", null)
    .order("ticket_remis_le", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (erreurLecture) {
    throw new Error(`Impossible de retrouver le dernier ticket remis : ${erreurLecture.message}`);
  }
  if (!data) return;

  // `ticket_client_seul` redevient faux : une réimpression ultérieure sortira de nouveau les deux tickets.
  const { error } = await supabase
    .from("commandes")
    .update({ ticket_imprime_le: new Date().toISOString(), ticket_client_seul: false })
    .eq("id", data.id);
  if (error) {
    throw new Error(`Impossible de marquer le ticket comme imprimé : ${error.message}`);
  }
  // Facture imprimée : on efface le nom à facturer (sans effet, et sans erreur bloquante, s'il n'y en avait pas).
  await supabase.from("commandes").update({ facture_a_imprimer: null }).eq("id", data.id).not("facture_a_imprimer", "is", null);
}

/**
 * Demande de réimpression (ticket perdu/abîmé) — ne réimprime jamais ici
 * directement : remet simplement `ticket_imprime_le`/`ticket_remis_le` à
 * null, exactement comme le fait déjà une modification de commande
 * (`/api/caisse/commandes` PATCH). La commande rentre alors naturellement
 * dans la file de `listerCommandesDuJourAImprimer`, et l'imprimante
 * (Server Direct Print, sondage ~5s) l'imprime au cycle suivant — les 2
 * tickets (client + cuisine) ensemble, comme à la création.
 *
 * Force aussi `imprimer_ticket_client` à vrai : ce bouton existe
 * précisément pour redonner un reçu au client, donc même si la case avait
 * été décochée à la création, une demande explicite de réimpression doit
 * toujours inclure le ticket client — sinon rien ne ressort pour lui, et
 * seul le bon de cuisine repart (bug réel constaté le 2026-10-22, commande
 * #559 : la case avait été décochée en caisse, et la réimpression côté
 * cuisine la respectait encore silencieusement).
 */
export async function demanderReimpressionTicket(commandeId: string): Promise<void> {
  const supabase = createServiceSupabaseClient();
  const { data: commande, error: erreurLecture } = await supabase
    .from("commandes")
    .select("id, statut")
    .eq("id", commandeId)
    .maybeSingle();
  if (erreurLecture || !commande) {
    throw new Error("Commande introuvable.");
  }
  if (commande.statut === "annulee") {
    throw new Error("Cette commande est annulée.");
  }

  const { error } = await supabase
    .from("commandes")
    .update({ ticket_imprime_le: null, ticket_remis_le: MARQUE_REIMPRESSION_DEMANDEE, imprimer_ticket_client: true, ticket_client_seul: false })
    .eq("id", commandeId);
  if (error) {
    throw new Error(`Impossible de redemander l'impression : ${error.message}`);
  }
}

/**
 * Réimpression au choix depuis la cuisine (demande du patron, 2026-12-05) : « les deux » (comme avant), le ticket client seul
 * (il porte le QR code du livreur), ou le bon de cuisine seul. Même mécanisme que les autres demandes : la commande rentre dans la
 * file de l'imprimante réseau. Sans limite d'âge (cf. `MARQUE_REIMPRESSION_DEMANDEE`).
 */
export type ChoixReimpression = "les_deux" | "client" | "cuisine";

export async function demanderReimpressionChoisie(commandeId: string, choix: ChoixReimpression): Promise<void> {
  await verifierCommandeReimprimable(commandeId);
  const supabase = createServiceSupabaseClient();
  const mise =
    choix === "client"
      ? { imprimer_ticket_client: true, ticket_client_seul: true }
      : choix === "cuisine"
        ? { imprimer_ticket_client: false, ticket_client_seul: false }
        : { imprimer_ticket_client: true, ticket_client_seul: false };
  const { error } = await supabase
    .from("commandes")
    .update({ ...mise, ticket_imprime_le: null, ticket_remis_le: MARQUE_REIMPRESSION_DEMANDEE })
    .eq("id", commandeId);
  if (error) {
    throw new Error(`Impossible de redemander l'impression : ${error.message}`);
  }
}
