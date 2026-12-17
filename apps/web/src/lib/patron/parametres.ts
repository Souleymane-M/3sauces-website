import "server-only";
import { createServiceSupabaseClient } from "@3sauces/supabase";

/**
 * État "site ouvert/fermé" — table singleton `parametres_livraison`
 * (mêmes conventions que `lib/patron/produits.ts`).
 */
export async function chargerEtatSite(): Promise<boolean> {
  const supabase = createServiceSupabaseClient();
  const { data, error } = await supabase
    .from("parametres_livraison")
    .select("site_ouvert")
    .eq("id", true)
    .single();

  if (error || !data) {
    throw new Error(`Impossible de charger l'état du site : ${error?.message ?? "introuvable"}`);
  }
  return data.site_ouvert;
}

export async function basculerSiteOuvert(ouvert: boolean): Promise<void> {
  const supabase = createServiceSupabaseClient();
  const { error } = await supabase.from("parametres_livraison").update({ site_ouvert: ouvert }).eq("id", true);

  if (error) {
    throw new Error(`Impossible de mettre à jour l'état du site : ${error.message}`);
  }
}

/**
 * Interrupteur "livraison activée/désactivée" — distinct de `site_ouvert`
 * (coupe tout le site) et des zones (quelles communes sont livrées) : permet
 * de couper uniquement le canal livraison, par ex. si aucun livreur n'est
 * disponible. Revérifié côté serveur à la création de toute commande.
 */
export async function chargerLivraisonActive(): Promise<boolean> {
  const supabase = createServiceSupabaseClient();
  const { data, error } = await supabase
    .from("parametres_livraison")
    .select("livraison_active")
    .eq("id", true)
    .single();

  if (error || !data) {
    throw new Error(`Impossible de charger l'état de la livraison : ${error?.message ?? "introuvable"}`);
  }
  return data.livraison_active;
}

export async function basculerLivraisonActive(actif: boolean): Promise<void> {
  const supabase = createServiceSupabaseClient();
  const { error } = await supabase.from("parametres_livraison").update({ livraison_active: actif }).eq("id", true);

  if (error) {
    throw new Error(`Impossible de mettre à jour l'état de la livraison : ${error.message}`);
  }
}

/**
 * Interrupteur "caisse ouverte/fermée" : fermée, aucune nouvelle vente ne
 * peut être créée à la caisse (les commandes en cours restent modifiables,
 * encaissables et à remettre). En cas d'erreur de lecture (colonne pas encore
 * créée, base momentanément injoignable), la caisse reste ouverte : mieux
 * vaut vendre que bloquer le comptoir.
 */
export async function chargerCaisseOuverte(): Promise<boolean> {
  const supabase = createServiceSupabaseClient();
  const { data, error } = await supabase
    .from("parametres_livraison")
    .select("caisse_ouverte")
    .eq("id", true)
    .single();

  if (error || !data) return true;
  return data.caisse_ouverte !== false;
}

export async function basculerCaisseOuverte(ouverte: boolean): Promise<void> {
  const supabase = createServiceSupabaseClient();
  const { error } = await supabase.from("parametres_livraison").update({ caisse_ouverte: ouverte }).eq("id", true);

  if (error) {
    throw new Error(`Impossible de mettre à jour l'état de la caisse : ${error.message}`);
  }
}

/**
 * Jours de fermeture hebdomadaire (0 = dimanche ... 6 = samedi) — distincts
 * de `site_ouvert`, qui coupe tout le site ponctuellement. Ceux-ci ne
 * bloquent jamais l'accès au site : ils ne font que restreindre les dates
 * de retrait proposées sur /commander.
 */
export async function chargerJoursFermeture(): Promise<number[]> {
  const supabase = createServiceSupabaseClient();
  const { data, error } = await supabase
    .from("parametres_livraison")
    .select("jours_fermeture")
    .eq("id", true)
    .single();

  if (error || !data) {
    throw new Error(`Impossible de charger les jours de fermeture : ${error?.message ?? "introuvable"}`);
  }
  return data.jours_fermeture;
}

export async function definirJoursFermeture(jours: number[]): Promise<void> {
  const supabase = createServiceSupabaseClient();
  const { error } = await supabase.from("parametres_livraison").update({ jours_fermeture: jours }).eq("id", true);

  if (error) {
    throw new Error(`Impossible de mettre à jour les jours de fermeture : ${error.message}`);
  }
}

/**
 * Dates de l'opération de lancement (-2€ dès 10€, site public uniquement) —
 * nullables : si l'une des deux est absente, la remise est simplement
 * inactive, jamais bloquant.
 */
export async function chargerRemiseLancement(): Promise<{ debut: string | null; fin: string | null }> {
  const supabase = createServiceSupabaseClient();
  const { data, error } = await supabase
    .from("parametres_livraison")
    .select("remise_lancement_debut, remise_lancement_fin")
    .eq("id", true)
    .single();

  if (error || !data) {
    throw new Error(`Impossible de charger la remise de lancement : ${error?.message ?? "introuvable"}`);
  }
  return { debut: data.remise_lancement_debut, fin: data.remise_lancement_fin };
}

export async function definirRemiseLancement(debut: string | null, fin: string | null): Promise<void> {
  const supabase = createServiceSupabaseClient();
  const { error } = await supabase
    .from("parametres_livraison")
    .update({ remise_lancement_debut: debut, remise_lancement_fin: fin })
    .eq("id", true);

  if (error) {
    throw new Error(`Impossible de mettre à jour la remise de lancement : ${error.message}`);
  }
}

/**
 * Message du moment imprimé sur les reçus clients (pas le bon de cuisine) —
 * un seul message actif à la fois, inactif ou vide = aucune ligne imprimée.
 */
export async function chargerMessageDuMoment(): Promise<{ texte: string | null; actif: boolean }> {
  const supabase = createServiceSupabaseClient();
  const { data, error } = await supabase
    .from("parametres_livraison")
    .select("message_moment, message_moment_actif")
    .eq("id", true)
    .single();

  if (error || !data) {
    throw new Error(`Impossible de charger le message du moment : ${error?.message ?? "introuvable"}`);
  }
  return { texte: data.message_moment, actif: data.message_moment_actif };
}

export async function definirMessageDuMoment(texte: string | null, actif: boolean): Promise<void> {
  const supabase = createServiceSupabaseClient();
  const { error } = await supabase
    .from("parametres_livraison")
    .update({ message_moment: texte, message_moment_actif: actif })
    .eq("id", true);

  if (error) {
    throw new Error(`Impossible de mettre à jour le message du moment : ${error.message}`);
  }
}
