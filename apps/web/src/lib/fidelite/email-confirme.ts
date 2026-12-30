import "server-only";
import { createHash, randomBytes } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import { envoyerEmail } from "@/lib/notifications/email";
import { construireEmailClientHtml } from "@/lib/notifications/template";

/**
 * Confirmation de l'email d'un client (demande du patron, 2026-11-25) : le compte fidélité n'est « activé » — donc les
 * récompenses utilisables, sur le site comme en caisse — qu'une fois que le client a cliqué sur le lien reçu par
 * email. Les points de fidélité, eux, s'accumulent toujours. Le client le fait lui-même, à son rythme (jamais au comptoir).
 */

const URL_SITE = "https://3sauces.fr";
const VALIDITE_MS = 30 * 24 * 60 * 60 * 1000;
const TEXTE_CONSENTEMENT = "Je souhaite recevoir les offres et actualités de 3 Sauces par email. (confirmation de mon compte fidélité)";

function empreinte(jeton: string): string {
  return createHash("sha256").update(jeton).digest("hex");
}

export type EtatActivation = "active" | "email_en_attente" | "sans_email";

/**
 * État du compte fidélité d'un client : activé (email confirmé), email enregistré mais pas encore confirmé (un lien lui a été
 * envoyé), ou sans email. Tout client non activé — dont celui à sa toute première commande — voit le message d'activation sur
 * son ticket, avec ou sans points de fidélité (demande du patron, 27/11/2026).
 */
export async function etatActivation(supabase: SupabaseClient, telephone: string): Promise<EtatActivation> {
  const { data } = await supabase.from("clients").select("email, email_confirme_le").eq("telephone", telephone).maybeSingle();
  if (data?.email && data.email_confirme_le) return "active";
  return data?.email ? "email_en_attente" : "sans_email";
}

/** Vrai si le client a un email confirmé — condition pour utiliser une récompense. */
export async function emailEstConfirme(supabase: SupabaseClient, telephone: string): Promise<boolean> {
  const { data } = await supabase.from("clients").select("email, email_confirme_le").eq("telephone", telephone).maybeSingle();
  return !!data?.email && !!data.email_confirme_le;
}

/** Corps de l'email de confirmation (même texte pour l'envoi initial et le renvoi automatique). */
async function envoyerLienConfirmation(email: string, jeton: string): Promise<{ ok: boolean; erreur?: string }> {
  const lien = `${URL_SITE}/fidelite/confirmer?jeton=${jeton}`;
  return envoyerEmail(
    email,
    "Confirme ton email pour activer ton compte 3 Sauces",
    construireEmailClientHtml(
      `<p>Bonjour,</p>
<p>Clique sur le bouton ci-dessous pour <strong>confirmer ton email</strong> et activer ton compte fidélité 3 Sauces. Tu pourras alors utiliser tes récompenses, au restaurant comme sur 3sauces.fr.</p>
<p style="font-size:12px;color:#777777;">Ce lien est valable 30 jours. Si tu n'es pas à l'origine de cette demande, ignore simplement cet email : rien ne sera activé.</p>`,
      "Confirmer mon email",
      lien
    )
  );
}

/**
 * Envoie (ou renvoie) le lien de confirmation. Refuse si le client a déjà un email CONFIRMÉ : un compte activé ne change
 * jamais d'email par ce chemin. Un lien précédent encore valable pour ce numéro est simplement remplacé.
 * Le résultat de l'envoi est conservé (`envoye_le` / `derniere_erreur`) : un envoi raté (quota, panne) est renvoyé
 * automatiquement par `renvoyerConfirmationsEnAttente`.
 */
export async function demanderConfirmationEmail(telephone: string, email: string, accepteOffres = false): Promise<{ ok: boolean; erreur?: string }> {
  const supabase = createServiceSupabaseClient();
  const { data: client } = await supabase.from("clients").select("email, email_confirme_le").eq("telephone", telephone).maybeSingle();
  if (!client) return { ok: false, erreur: "Numéro introuvable." };
  if (client.email && client.email_confirme_le) return { ok: false, erreur: "Ce compte est déjà activé." };

  const jeton = randomBytes(32).toString("base64url");
  // Un seul lien valable à la fois par numéro.
  await supabase.from("confirmations_email").update({ utilise_le: new Date().toISOString() }).eq("telephone", telephone).is("utilise_le", null);
  const { data: demande, error } = await supabase
    .from("confirmations_email")
    .insert({
      telephone,
      email,
      jeton_hash: empreinte(jeton),
      accepte_offres: accepteOffres,
      expire_le: new Date(Date.now() + VALIDITE_MS).toISOString(),
    })
    .select("id")
    .single();
  if (error || !demande) return { ok: false, erreur: "Impossible de préparer l'email, réessaie." };

  const envoi = await envoyerLienConfirmation(email, jeton);
  await supabase
    .from("confirmations_email")
    .update(envoi.ok ? { envoye_le: new Date().toISOString(), derniere_erreur: null } : { derniere_erreur: envoi.erreur ?? "erreur inconnue" })
    .eq("id", demande.id);
  if (!envoi.ok) return { ok: false, erreur: "L'email n'a pas pu être envoyé, réessaie dans quelques minutes." };
  return { ok: true };
}

/**
 * Renvoie les liens de confirmation qui ne sont jamais partis (quota d'envoi atteint, panne du service d'email) : demandes non
 * utilisées, non expirées, dont le client n'a toujours pas confirmé. Un nouveau lien remplace l'ancien (seul son empreinte est
 * conservée, il ne peut pas être renvoyé tel quel). S'arrête au premier refus pour quota. Appelé chaque matin par le cron.
 */
export async function renvoyerConfirmationsEnAttente(max = 50): Promise<{ renvoyes: number; echecs: number; restants: number }> {
  const supabase = createServiceSupabaseClient();
  const { data: enAttente } = await supabase
    .from("confirmations_email")
    .select("id, telephone, email")
    .is("envoye_le", null)
    .is("utilise_le", null)
    .gt("expire_le", new Date().toISOString())
    .order("created_at", { ascending: true })
    .limit(max);
  let renvoyes = 0;
  let echecs = 0;
  const liste = enAttente ?? [];
  for (let i = 0; i < liste.length; i++) {
    const d = liste[i];
    const { data: client } = await supabase.from("clients").select("email_confirme_le").eq("telephone", d.telephone).maybeSingle();
    if (!client || client.email_confirme_le) {
      await supabase.from("confirmations_email").update({ utilise_le: new Date().toISOString() }).eq("id", d.id);
      continue;
    }
    const jeton = randomBytes(32).toString("base64url");
    await supabase
      .from("confirmations_email")
      .update({ jeton_hash: empreinte(jeton), expire_le: new Date(Date.now() + VALIDITE_MS).toISOString() })
      .eq("id", d.id);
    const envoi = await envoyerLienConfirmation(d.email, jeton);
    if (envoi.ok) {
      renvoyes++;
      await supabase.from("confirmations_email").update({ envoye_le: new Date().toISOString(), derniere_erreur: null }).eq("id", d.id);
    } else {
      echecs++;
      await supabase.from("confirmations_email").update({ derniere_erreur: envoi.erreur ?? "erreur inconnue" }).eq("id", d.id);
      if ((envoi.erreur ?? "").includes("429")) return { renvoyes, echecs, restants: liste.length - i - 1 };
    }
  }
  return { renvoyes, echecs, restants: 0 };
}

export type ResultatConfirmation = "ok" | "invalide" | "expire" | "deja_active";

/** Valide le lien : enregistre l'email sur la fiche du client et l'active. */
export async function confirmerEmailParJeton(jeton: string): Promise<ResultatConfirmation> {
  if (!jeton || jeton.length < 20) return "invalide";
  const supabase = createServiceSupabaseClient();
  const { data: demande } = await supabase.from("confirmations_email").select("*").eq("jeton_hash", empreinte(jeton)).maybeSingle();
  if (!demande || demande.utilise_le) return "invalide";
  if (new Date(demande.expire_le).getTime() < Date.now()) return "expire";

  const { data: client } = await supabase.from("clients").select("email, email_confirme_le").eq("telephone", demande.telephone).maybeSingle();
  if (!client) return "invalide";
  if (client.email && client.email_confirme_le) return "deja_active";

  const maintenant = new Date().toISOString();
  const { error } = await supabase.from("clients").update({ email: demande.email, email_confirme_le: maintenant }).eq("telephone", demande.telephone);
  if (error) return "invalide";
  await supabase.from("confirmations_email").update({ utilise_le: maintenant }).eq("id", demande.id);

  // Case « offres et actualités » cochée librement par le client : consentement daté et conservé.
  if (demande.accepte_offres) {
    const { data: existant } = await supabase.from("inscriptions_information").select("id").eq("email", demande.email).maybeSingle();
    if (existant) {
      await supabase
        .from("inscriptions_information")
        .update({ accepte_offres: true, consentement_le: maintenant, texte_consentement: TEXTE_CONSENTEMENT, desinscrit_le: null })
        .eq("id", existant.id);
    } else {
      await supabase.from("inscriptions_information").insert({
        email: demande.email,
        accepte_offres: true,
        consentement_le: maintenant,
        texte_consentement: TEXTE_CONSENTEMENT,
        source: "fidelite_confirmation",
      });
    }
  }
  return "ok";
}

/**
 * Commande passée par le client lui-même sur le site, avec un numéro encore inconnu : l'email qu'il a saisi pour valider SA
 * commande est enregistré ET considéré comme confirmé (règle du patron, 27/11/2026) — aucun lien de confirmation à envoyer.
 * Jamais d'écrasement d'un email existant. Renvoie vrai si l'email vient d'être posé.
 */
export async function poserEmailConfirmeParCommandeSite(supabase: SupabaseClient, telephone: string, email: string): Promise<boolean> {
  const { data } = await supabase
    .from("clients")
    .update({ email, email_confirme_le: new Date().toISOString() })
    .eq("telephone", telephone)
    .is("email", null)
    .select("telephone");
  return (data?.length ?? 0) > 0;
}

/**
 * Pour les commandes saisies en caisse : enregistre un email NON confirmé seulement si la fiche n'en a aucun — jamais
 * d'écrasement. Renvoie vrai si l'email vient d'être posé (le lien de confirmation peut alors lui être envoyé).
 */
export async function poserEmailNonConfirme(supabase: SupabaseClient, telephone: string, email: string): Promise<boolean> {
  const { data } = await supabase.from("clients").update({ email }).eq("telephone", telephone).is("email", null).select("telephone");
  return (data?.length ?? 0) > 0;
}
