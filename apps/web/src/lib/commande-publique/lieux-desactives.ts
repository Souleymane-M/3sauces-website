import "server-only";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import { TOUS_LES_LIEUX } from "./lieux-livraison";

type ClientSupabase = ReturnType<typeof createServiceSupabaseClient>;

/**
 * Ids des lieux de livraison désactivés par le patron (voir migration 20261203120000). Tolérant : si la colonne n'existe pas encore
 * (migration pas appliquée) ou en cas d'erreur, aucun lieu n'est considéré comme désactivé — jamais de blocage du site pour ça.
 */
export async function chargerLieuxDesactives(supabase: ClientSupabase = createServiceSupabaseClient()): Promise<string[]> {
  const { data, error } = await supabase.from("parametres_livraison").select("lieux_livraison_desactives").eq("id", true).maybeSingle();
  if (error || !data) return [];
  return (data.lieux_livraison_desactives ?? []).filter((id) => TOUS_LES_LIEUX.some((l) => l.id === id));
}

/** Active ou désactive la livraison vers un lieu précis. */
export async function basculerLieuLivraison(lieuId: string, actif: boolean): Promise<void> {
  if (!TOUS_LES_LIEUX.some((l) => l.id === lieuId)) throw new Error("Lieu inconnu.");
  const supabase = createServiceSupabaseClient();
  const { data, error: erreurLecture } = await supabase.from("parametres_livraison").select("lieux_livraison_desactives").eq("id", true).single();
  if (erreurLecture || !data) throw new Error(`Impossible de charger les lieux désactivés : ${erreurLecture?.message ?? "introuvable"}`);
  const courant = new Set(data.lieux_livraison_desactives ?? []);
  if (actif) courant.delete(lieuId);
  else courant.add(lieuId);
  const { error } = await supabase.from("parametres_livraison").update({ lieux_livraison_desactives: [...courant] }).eq("id", true);
  if (error) throw new Error(`Impossible de mettre à jour le lieu : ${error.message}`);
}
