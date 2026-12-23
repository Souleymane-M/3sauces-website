import "server-only";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import { TOUS_LIEUX, cleFermeture, tranchesDeLaJournee } from "./creneaux-fermes";
import { TOUS_LES_LIEUX } from "./lieux-livraison";

type ClientSupabase = ReturnType<typeof createServiceSupabaseClient>;

/** Tolérant : colonne absente (SQL pas encore passé) ou erreur = aucun créneau fermé, jamais de blocage des commandes. */
export async function chargerCreneauxFermes(supabase: ClientSupabase = createServiceSupabaseClient()): Promise<string[]> {
  const { data, error } = await supabase.from("parametres_livraison").select("creneaux_livraison_fermes").eq("id", true).maybeSingle();
  if (error || !data) return [];
  return data.creneaux_livraison_fermes ?? [];
}

/** Ouvre ou ferme un créneau, pour tous les lieux (`tous`) ou un seul. */
export async function basculerCreneau(lieuId: string, debut: string, actif: boolean): Promise<void> {
  if (lieuId !== TOUS_LIEUX && !TOUS_LES_LIEUX.some((l) => l.id === lieuId)) throw new Error("Lieu inconnu.");
  const supabase = createServiceSupabaseClient();
  const { data, error: erreurLecture } = await supabase
    .from("parametres_livraison")
    .select("heure_debut, heure_fin, creneaux_livraison_fermes")
    .eq("id", true)
    .single();
  if (erreurLecture || !data) {
    throw new Error("Créneaux indisponibles : le texte SQL « créneaux de livraison » n'est pas encore passé dans Supabase.");
  }
  if (!tranchesDeLaJournee(data.heure_debut, data.heure_fin).includes(debut)) throw new Error("Créneau inconnu.");
  const courant = new Set<string>(data.creneaux_livraison_fermes ?? []);
  if (actif) courant.delete(cleFermeture(lieuId, debut));
  else courant.add(cleFermeture(lieuId, debut));
  const { error } = await supabase.from("parametres_livraison").update({ creneaux_livraison_fermes: [...courant] }).eq("id", true);
  if (error) throw new Error(`Impossible de mettre à jour le créneau : ${error.message}`);
}
