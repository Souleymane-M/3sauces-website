import "server-only";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import { normaliserEmail } from "@/lib/email";
import { LONGUEUR_MIN_MOT_DE_PASSE } from "./compte";
import { enregistrerProfilClient, lireProfilEnregistre } from "@/lib/profil-client-serveur";
import { lireProfilClient, type ProfilClient } from "@/lib/profil-client";

/**
 * Lien personnel « Termine ta fiche » glissé dans le WhatsApp envoyé à un client sans compte (demande du patron, 2026-12-30).
 * Le lien est signé (rien à enregistrer en base), valable 30 jours comme les autres liens de compte, et ne sert plus dès que
 * le client a un mot de passe. Il part uniquement vers le numéro de la commande.
 */
const URL_SITE = "https://3sauces.fr";

function cle(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET doit être défini pour signer les liens.");
  return new TextEncoder().encode(secret);
}

/** Lien de chaque numéro qui n'a pas encore de compte. En cas d'erreur : aucun lien, le message habituel part. */
export async function liensFichePourClientsSansCompte(telephones: (string | null)[]): Promise<Map<string, string>> {
  const liens = new Map<string, string>();
  const uniques = [...new Set(telephones.filter((t): t is string => !!t))];
  if (uniques.length === 0) return liens;
  const { data, error } = await createServiceSupabaseClient()
    .from("clients")
    .select("telephone")
    .in("telephone", uniques)
    .is("mot_de_passe_hash", null);
  if (error) {
    console.error("Liens fiche impossibles :", error.message);
    return liens;
  }
  for (const { telephone } of data ?? []) {
    const jeton = await new SignJWT({ typ: "fiche", telephone })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("30d")
      .sign(cle());
    liens.set(telephone, `${URL_SITE}/compte/fiche?j=${jeton}`);
  }
  return liens;
}

async function telephoneDuJeton(jeton: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(jeton, cle(), { algorithms: ["HS256"] });
    return payload.typ === "fiche" && typeof payload.telephone === "string" ? payload.telephone : null;
  } catch {
    return null;
  }
}

export interface Fiche {
  telephone: string;
  prenom: string;
  nom: string;
  profil: ProfilClient | null;
  /** Vrai si un e-mail est déjà confirmé pour ce numéro : on ne le redemande pas. */
  emailDejaConfirme: boolean;
}

/** null : lien invalide ou expiré. "compte" : le compte existe déjà. */
export async function chargerFiche(jeton: string): Promise<Fiche | "compte" | null> {
  const telephone = await telephoneDuJeton(jeton);
  if (!telephone) return null;
  const { data } = await createServiceSupabaseClient()
    .from("clients")
    .select("prenom, nom, email, email_confirme_le, mot_de_passe_hash")
    .eq("telephone", telephone)
    .maybeSingle();
  if (!data) return null;
  if (data.mot_de_passe_hash) return "compte";
  const profil = await lireProfilEnregistre(createServiceSupabaseClient(), telephone);
  return { telephone, prenom: data.prenom ?? "", nom: data.nom ?? "", profil, emailDejaConfirme: !!(data.email && data.email_confirme_le) };
}

export async function activerCompte(
  jeton: string,
  saisie: { prenom: string; nom: string; profil?: unknown; email: string; motDePasse: string }
): Promise<{ ok: true; telephone: string } | { ok: false; erreur: string }> {
  const fiche = await chargerFiche(jeton);
  if (fiche === "compte") return { ok: false, erreur: "Ton compte existe déjà : connecte-toi sur 3sauces.fr/compte." };
  if (!fiche) return { ok: false, erreur: "Ce lien n'est plus valable." };
  const prenom = saisie.prenom.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!prenom) return { ok: false, erreur: "Écris ton prénom." };
  const nom = saisie.nom.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!nom) return { ok: false, erreur: "Écris ton nom." };
  if (saisie.motDePasse.length < LONGUEUR_MIN_MOT_DE_PASSE) return { ok: false, erreur: `Ton mot de passe doit faire au moins ${LONGUEUR_MIN_MOT_DE_PASSE} caractères.` };
  if (saisie.motDePasse.length > 100) return { ok: false, erreur: "Mot de passe trop long." };

  const supabase = createServiceSupabaseClient();
  const mise: { prenom: string; nom: string; mot_de_passe_hash: string; email?: string; email_confirme_le?: string } = {
    prenom,
    nom,
    mot_de_passe_hash: await bcrypt.hash(saisie.motDePasse, 10),
  };
  if (!fiche.emailDejaConfirme) {
    const email = normaliserEmail(saisie.email);
    if (!email) return { ok: false, erreur: "Vérifie ton e-mail." };
    const { data: pris } = await supabase.from("clients").select("telephone").eq("email", email).not("email_confirme_le", "is", null).maybeSingle();
    if (pris && pris.telephone !== fiche.telephone) return { ok: false, erreur: "Cet e-mail est déjà utilisé par un autre compte." };
    mise.email = email;
    mise.email_confirme_le = new Date().toISOString();
  }
  const { data, error } = await supabase.from("clients").update(mise).eq("telephone", fiche.telephone).is("mot_de_passe_hash", null).select("telephone");
  if (error || !data || data.length === 0) return { ok: false, erreur: "Impossible d'enregistrer, réessaie." };
  // Facultatif : mêmes choix qu'à la commande et à la caisse.
  await enregistrerProfilClient(supabase, fiche.telephone, lireProfilClient(saisie.profil));
  return { ok: true, telephone: fiche.telephone };
}
