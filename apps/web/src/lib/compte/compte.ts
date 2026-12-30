import "server-only";
import { createHash, randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import { envoyerEmail } from "@/lib/notifications/email";
import { construireEmailClientHtml } from "@/lib/notifications/template";
import { normaliserTelephone } from "@/lib/telephone";
import { normaliserEmail } from "@/lib/email";
import { compterTamponsDisponibles } from "@/lib/fidelite/tampons";
import { progressionTampons } from "@/lib/fidelite/regles";
import { estBloqueDb, enregistrerEchecDb } from "@/lib/auth/rate-limit-db";
import type { LigneCommande } from "@/lib/caisse/types";

const URL_SITE = "https://3sauces.fr";
const VALIDITE_LIEN_MS = 30 * 24 * 60 * 60 * 1000;
/** Mot de passe oublié (le compte a déjà un mot de passe) : lien court (patron, 2026-12-30). */
const VALIDITE_OUBLI_MS = 30 * 60 * 1000;
export const LONGUEUR_MIN_MOT_DE_PASSE = 6;

function empreinte(jeton: string): string {
  return createHash("sha256").update(jeton).digest("hex");
}

interface FicheClient {
  telephone: string;
  email: string | null;
  email_confirme_le: string | null;
  mot_de_passe_hash: string | null;
  prenom: string | null;
}

/** Retrouve la fiche par téléphone OU par e-mail (celui saisi dans le champ « identifiant »). */
async function trouverClient(identifiant: string): Promise<FicheClient | null> {
  const supabase = createServiceSupabaseClient();
  const champs = "telephone, email, email_confirme_le, mot_de_passe_hash, prenom";
  const email = identifiant.includes("@") ? normaliserEmail(identifiant) : null;
  if (email) {
    const { data } = await supabase.from("clients").select(champs).eq("email", email).not("email_confirme_le", "is", null).maybeSingle();
    return data ?? null;
  }
  const tel = normaliserTelephone(identifiant);
  if (!tel) return null;
  const { data } = await supabase.from("clients").select(champs).eq("telephone", tel).maybeSingle();
  return data ?? null;
}

async function aDejaCommande(telephone: string): Promise<boolean> {
  const supabase = createServiceSupabaseClient();
  const { count } = await supabase
    .from("commandes")
    .select("id", { count: "exact", head: true })
    .eq("client_telephone", telephone)
    .neq("statut", "annulee")
    .or("mode_paiement.neq.stripe,paiement_statut.eq.paye");
  return (count ?? 0) > 0;
}

export type ResultatDemandeLien =
  | { ok: true; besoinEmail?: boolean; emailMasque?: string }
  | { ok: false; erreur: string; limite?: boolean };

/** « m***@gmail.com » : montre à quelle adresse le lien est parti, sans la révéler en entier. */
function masquerEmail(email: string): string {
  return email.replace(/^(.).*(@.*)$/, "$1***$2");
}

/**
 * « Créer mon compte » et « Mot de passe oublié » : même chemin. Le lien part TOUJOURS vers l'e-mail du compte s'il est déjà confirmé ;
 * sinon vers l'e-mail saisi, mais seulement pour un numéro qui a déjà commandé. La réponse ne dit jamais si un compte existe
 * (sauf « il faut un e-mail » quand aucun n'est connu pour ce numéro).
 */
export async function demanderLienCompte(identifiant: string, emailSaisi: string | undefined, ip: string): Promise<ResultatDemandeLien> {
  const cleLimite = `compte-lien:${identifiant.trim().toLowerCase()}`;
  const cleIp = `compte-lien-ip:${ip}`;
  if ((await estBloqueDb(cleLimite, 4)) || (await estBloqueDb(cleIp, 20))) {
    return { ok: false, erreur: "Trop de demandes, réessaie dans une heure.", limite: true };
  }
  await Promise.all([enregistrerEchecDb(cleLimite, 60 * 60 * 1000), enregistrerEchecDb(cleIp, 60 * 60 * 1000)]);

  const identifiantEstEmail = identifiant.includes("@");
  if (!identifiantEstEmail && !normaliserTelephone(identifiant)) return { ok: false, erreur: "Numéro de téléphone invalide." };
  const client = await trouverClient(identifiant);
  // Un e-mail n'identifie un compte que s'il est déjà confirmé ; pour créer son compte, on part du numéro de téléphone des commandes.
  if (identifiantEstEmail && !client) {
    return { ok: false, erreur: "Aucun compte avec cet e-mail. Entre le numéro de téléphone de tes commandes pour créer ton compte." };
  }
  const emailConfirme = client?.email && client.email_confirme_le ? client.email : null;
  let destinataire = emailConfirme;
  if (!destinataire) {
    const saisi = emailSaisi ? normaliserEmail(emailSaisi) : null;
    if (!client || !(await aDejaCommande(client.telephone))) {
      return { ok: false, erreur: "Ce numéro n'a pas encore commandé chez 3 Sauces. Utilise le numéro de ta commande, ou passe ta première commande sur 3sauces.fr." };
    }
    if (!saisi) return { ok: true, besoinEmail: true };
    // Un e-mail déjà confirmé sur un autre compte ne peut pas être repris.
    const { data: pris } = await createServiceSupabaseClient().from("clients").select("telephone").eq("email", saisi).not("email_confirme_le", "is", null).maybeSingle();
    if (pris && pris.telephone !== client.telephone) return { ok: false, erreur: "Cet e-mail est déjà utilisé par un autre compte." };
    destinataire = saisi;
  }

  if (!client) return { ok: false, erreur: "Compte introuvable." };
  const supabase = createServiceSupabaseClient();
  const oubli = !!client.mot_de_passe_hash;
  const jeton = randomBytes(32).toString("base64url");
  await supabase.from("liens_compte_client").update({ utilise_le: new Date().toISOString() }).eq("telephone", client.telephone).is("utilise_le", null);
  const { error } = await supabase.from("liens_compte_client").insert({
    telephone: client.telephone,
    email: destinataire,
    jeton_hash: empreinte(jeton),
    expire_le: new Date(Date.now() + (oubli ? VALIDITE_OUBLI_MS : VALIDITE_LIEN_MS)).toISOString(),
  });
  if (error) return { ok: false, erreur: "Impossible de préparer l'e-mail, réessaie." };

  const envoi = await envoyerEmail(
    destinataire,
    "Ton espace client 3 Sauces : choisis ton mot de passe",
    construireEmailClientHtml(
      `<p>Bonjour${client.prenom ? ` ${client.prenom}` : ""},</p>
<p>Clique sur le bouton ci-dessous pour <strong>choisir ton mot de passe</strong>. Tu retrouveras ensuite tes points de fidélité, tes commandes et ton lien de parrainage dans ton espace client.</p>
<p style="font-size:12px;color:#777777;">Ce lien est valable ${oubli ? "30 minutes" : "30 jours"}. Si tu n'as rien demandé, ignore simplement cet e-mail : rien ne changera.</p>`,
      "Choisir mon mot de passe",
      `${URL_SITE}/compte/mot-de-passe?jeton=${jeton}`
    )
  );
  if (!envoi.ok) return { ok: false, erreur: "L'e-mail n'a pas pu être envoyé, réessaie dans quelques minutes." };
  return { ok: true, emailMasque: masquerEmail(destinataire) };
}

/** Vérifie un lien sans le consommer (pour afficher la page). */
export async function lienMotDePasseValide(jeton: string): Promise<boolean> {
  if (!jeton || jeton.length < 20) return false;
  const { data } = await createServiceSupabaseClient().from("liens_compte_client").select("expire_le, utilise_le").eq("jeton_hash", empreinte(jeton)).maybeSingle();
  return !!data && !data.utilise_le && new Date(data.expire_le).getTime() > Date.now();
}

export type ResultatMotDePasse = { ok: true; telephone: string } | { ok: false; erreur: string };

/** Définit le mot de passe depuis le lien reçu ; confirme au passage l'e-mail du lien si le compte n'en avait pas de confirmé. */
export async function definirMotDePasse(jeton: string, motDePasse: string): Promise<ResultatMotDePasse> {
  if (motDePasse.length < LONGUEUR_MIN_MOT_DE_PASSE) return { ok: false, erreur: `Ton mot de passe doit faire au moins ${LONGUEUR_MIN_MOT_DE_PASSE} caractères.` };
  if (motDePasse.length > 100) return { ok: false, erreur: "Mot de passe trop long." };
  const supabase = createServiceSupabaseClient();
  const { data: lien } = await supabase.from("liens_compte_client").select("*").eq("jeton_hash", empreinte(jeton)).maybeSingle();
  if (!lien || lien.utilise_le) return { ok: false, erreur: "Ce lien n'est plus valable. Demande-en un nouveau." };
  if (new Date(lien.expire_le).getTime() < Date.now()) return { ok: false, erreur: "Ce lien a expiré. Demande-en un nouveau." };

  const { data: client } = await supabase.from("clients").select("email, email_confirme_le").eq("telephone", lien.telephone).maybeSingle();
  if (!client) return { ok: false, erreur: "Compte introuvable." };

  const maintenant = new Date().toISOString();
  const mise: { mot_de_passe_hash: string; email?: string; email_confirme_le?: string } = { mot_de_passe_hash: await bcrypt.hash(motDePasse, 10) };
  if (!(client.email && client.email_confirme_le)) {
    mise.email = lien.email;
    mise.email_confirme_le = maintenant;
  }
  const { error } = await supabase.from("clients").update(mise).eq("telephone", lien.telephone);
  if (error) return { ok: false, erreur: "Impossible d'enregistrer, réessaie." };
  await supabase.from("liens_compte_client").update({ utilise_le: maintenant }).eq("id", lien.id);
  return { ok: true, telephone: lien.telephone };
}

export type ResultatConnexion = { ok: true; telephone: string } | { ok: false; erreur: string };

export async function verifierConnexion(identifiant: string, motDePasse: string, ip: string): Promise<ResultatConnexion> {
  const cleId = `compte-connexion:${identifiant.trim().toLowerCase()}`;
  const cleIp = `compte-connexion-ip:${ip}`;
  if ((await estBloqueDb(cleId, 8)) || (await estBloqueDb(cleIp, 40))) {
    return { ok: false, erreur: "Trop d'essais, réessaie dans un quart d'heure." };
  }
  const client = await trouverClient(identifiant);
  const bon = !!client?.mot_de_passe_hash && !!client.email_confirme_le && (await bcrypt.compare(motDePasse, client.mot_de_passe_hash));
  if (!bon || !client) {
    await Promise.all([enregistrerEchecDb(cleId, 15 * 60 * 1000), enregistrerEchecDb(cleIp, 15 * 60 * 1000)]);
    return { ok: false, erreur: "Identifiant ou mot de passe incorrect." };
  }
  return { ok: true, telephone: client.telephone };
}

export interface CommandeHistoriqueClient {
  id: string;
  numero: number;
  creeLe: string;
  montant: number;
  statut: string;
  canal: string;
  articles: string[];
}

export interface AccueilClient {
  prenom: string | null;
  nom: string | null;
  email: string | null;
  points: number;
  recompenseDisponible: boolean;
  commandes: CommandeHistoriqueClient[];
}

export async function chargerAccueilClient(telephone: string): Promise<AccueilClient | null> {
  const supabase = createServiceSupabaseClient();
  const { data: client } = await supabase.from("clients").select("prenom, nom, email, montant_cumule, email_confirme_le").eq("telephone", telephone).maybeSingle();
  if (!client || !client.email_confirme_le) return null;
  const solde = await compterTamponsDisponibles(supabase, telephone);
  const { data: commandes } = await supabase
    .from("commandes")
    .select("id, numero, created_at, montant, statut, canal, contenu")
    .eq("client_telephone", telephone)
    .neq("statut", "annulee")
    .or("mode_paiement.neq.stripe,paiement_statut.eq.paye")
    .order("created_at", { ascending: false })
    .limit(15);
  return {
    prenom: client.prenom,
    nom: client.nom,
    email: client.email,
    points: progressionTampons(client.montant_cumule ?? 0, solde.nombre),
    recompenseDisponible: solde.nombre > 0,
    commandes: (commandes ?? []).map((c) => ({
      id: c.id,
      numero: c.numero,
      creeLe: c.created_at,
      montant: c.montant,
      statut: c.statut,
      canal: c.canal,
      articles: (Array.isArray(c.contenu) ? (c.contenu as LigneCommande[]) : [])
        .filter((l) => !/offert/i.test(l.nom))
        .map((l) => `${l.quantite}× ${l.nom}`),
    })),
  };
}

/**
 * Lien « Valider mon espace 3 Sauces » glissé dans l'e-mail de confirmation de commande (pas d'e-mail en plus). Seulement pour un
 * client sans mot de passe et dont l'e-mail est enregistré : le lien part vers CET e-mail, jamais vers une autre adresse. Un lien
 * précédent encore valable est remplacé. Renvoie l'adresse du lien, ou null s'il n'y a rien à proposer.
 */
export async function creerLienValidationEspace(telephone: string): Promise<string | null> {
  const supabase = createServiceSupabaseClient();
  const { data: client } = await supabase.from("clients").select("email, mot_de_passe_hash").eq("telephone", telephone).maybeSingle();
  if (!client?.email || client.mot_de_passe_hash) return null;
  const jeton = randomBytes(32).toString("base64url");
  await supabase.from("liens_compte_client").update({ utilise_le: new Date().toISOString() }).eq("telephone", telephone).is("utilise_le", null);
  const { error } = await supabase.from("liens_compte_client").insert({
    telephone,
    email: client.email,
    jeton_hash: empreinte(jeton),
    expire_le: new Date(Date.now() + VALIDITE_LIEN_MS).toISOString(),
  });
  if (error) return null;
  return `${URL_SITE}/compte/mot-de-passe?jeton=${jeton}`;
}

const NETTOIE = (t: string) => t.trim().replace(/\s+/g, " ");

/** Prénom et nom du client (jamais le téléphone : il identifie le compte). */
export async function modifierIdentite(telephone: string, prenom: string, nom: string): Promise<{ ok: true } | { ok: false; erreur: string }> {
  const p = NETTOIE(prenom);
  const n = NETTOIE(nom);
  if (p.length < 1 || p.length > 60 || n.length > 60) return { ok: false, erreur: "Prénom ou nom invalide." };
  const { error } = await createServiceSupabaseClient().from("clients").update({ prenom: p, nom: n || null }).eq("telephone", telephone);
  return error ? { ok: false, erreur: "Impossible d'enregistrer, réessaie." } : { ok: true };
}

async function motDePasseActuelCorrect(telephone: string, motDePasse: string, ip: string): Promise<boolean> {
  const cle = `compte-modif:${telephone}`;
  if (await estBloqueDb(cle, 8)) return false;
  const { data } = await createServiceSupabaseClient().from("clients").select("mot_de_passe_hash").eq("telephone", telephone).maybeSingle();
  const bon = !!data?.mot_de_passe_hash && (await bcrypt.compare(motDePasse, data.mot_de_passe_hash));
  if (!bon) await enregistrerEchecDb(cle, 15 * 60 * 1000);
  void ip;
  return bon;
}

export async function changerMotDePasse(telephone: string, actuel: string, nouveau: string, ip: string): Promise<{ ok: true } | { ok: false; erreur: string }> {
  if (nouveau.length < LONGUEUR_MIN_MOT_DE_PASSE) return { ok: false, erreur: `Ton nouveau mot de passe doit faire au moins ${LONGUEUR_MIN_MOT_DE_PASSE} caractères.` };
  if (nouveau.length > 100) return { ok: false, erreur: "Mot de passe trop long." };
  if (!(await motDePasseActuelCorrect(telephone, actuel, ip))) return { ok: false, erreur: "Mot de passe actuel incorrect." };
  const { error } = await createServiceSupabaseClient().from("clients").update({ mot_de_passe_hash: await bcrypt.hash(nouveau, 10) }).eq("telephone", telephone);
  return error ? { ok: false, erreur: "Impossible d'enregistrer, réessaie." } : { ok: true };
}

/**
 * Changer d'e-mail : mot de passe exigé (un compte volé ne peut pas rediriger les liens), puis un lien est envoyé au NOUVEL e-mail ;
 * l'ancien reste valable tant que ce lien n'est pas cliqué.
 */
export async function demanderChangementEmail(telephone: string, motDePasse: string, nouvelEmail: string, ip: string): Promise<{ ok: true } | { ok: false; erreur: string }> {
  const email = normaliserEmail(nouvelEmail);
  if (!email) return { ok: false, erreur: "E-mail invalide." };
  if (!(await motDePasseActuelCorrect(telephone, motDePasse, ip))) return { ok: false, erreur: "Mot de passe incorrect." };
  const supabase = createServiceSupabaseClient();
  const { data: pris } = await supabase.from("clients").select("telephone").eq("email", email).not("email_confirme_le", "is", null).maybeSingle();
  if (pris && pris.telephone !== telephone) return { ok: false, erreur: "Cet e-mail est déjà utilisé par un autre compte." };

  const jeton = randomBytes(32).toString("base64url");
  await supabase.from("confirmations_email").update({ utilise_le: new Date().toISOString() }).eq("telephone", telephone).is("utilise_le", null);
  const { error } = await supabase.from("confirmations_email").insert({
    telephone,
    email,
    jeton_hash: empreinte(jeton),
    accepte_offres: false,
    expire_le: new Date(Date.now() + VALIDITE_LIEN_MS).toISOString(),
  });
  if (error) return { ok: false, erreur: "Impossible de préparer l'e-mail, réessaie." };
  const envoi = await envoyerEmail(
    email,
    "Confirme ton nouvel e-mail 3 Sauces",
    construireEmailClientHtml(
      `<p>Bonjour,</p>
<p>Clique sur le bouton ci-dessous pour <strong>confirmer ce nouvel e-mail</strong> sur ton espace 3 Sauces. Tes e-mails (confirmation de commande, mot de passe oublié) arriveront désormais ici.</p>
<p style="font-size:12px;color:#777777;">Ce lien est valable 30 jours. Si tu n'as rien demandé, ignore simplement cet e-mail : rien ne changera.</p>`,
      "Confirmer mon nouvel e-mail",
      `${URL_SITE}/compte/email?jeton=${jeton}`
    )
  );
  return envoi.ok ? { ok: true } : { ok: false, erreur: "L'e-mail n'a pas pu être envoyé, réessaie dans quelques minutes." };
}

/** Lien reçu au nouvel e-mail : enregistre l'adresse et la confirme. Renvoie le téléphone du compte, ou null si le lien est invalide. */
export async function confirmerChangementEmail(jeton: string): Promise<string | null> {
  if (!jeton || jeton.length < 20) return null;
  const supabase = createServiceSupabaseClient();
  const { data: demande } = await supabase.from("confirmations_email").select("*").eq("jeton_hash", empreinte(jeton)).maybeSingle();
  if (!demande || demande.utilise_le || new Date(demande.expire_le).getTime() < Date.now()) return null;
  const maintenant = new Date().toISOString();
  const { error } = await supabase.from("clients").update({ email: demande.email, email_confirme_le: maintenant }).eq("telephone", demande.telephone);
  if (error) return null;
  await supabase.from("confirmations_email").update({ utilise_le: maintenant }).eq("id", demande.id);
  return demande.telephone;
}
