import "server-only";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import type { ProduitPublic, ViandePublique, SaucePublique, SaveurPublique } from "./types";

/**
 * Carte publique (site de commande en ligne, client anonyme).
 *
 * Contrairement à `caisse/produits.ts` :
 *  - jamais de `cout_matiere` / `est_desactivable` (données internes) ;
 *  - les produits à prix libre (`prix IS NULL`, plat du jour) sont exclus —
 *    voir la justification dans `./types.ts`.
 */
export async function listerProduitsPublics(): Promise<ProduitPublic[]> {
  const supabase = createServiceSupabaseClient();
  const { data, error } = await supabase
    .from("produits")
    .select(
      "id, nom, categorie, prix, description, nb_viandes_max, viande_imposee, nb_sauces_incluses, autorise_extras, nb_saveurs_max, canette_incluse, salade_incluse, salade_prix_option, accompagnement_inclus, salade_ou_boisson, famille_boisson, stock_jour, commande_avant_heure"
    )
    .eq("actif", true)
    .not("prix", "is", null)
    .order("categorie", { ascending: true })
    .order("ordre", { ascending: true });

  if (error) {
    throw new Error(`Impossible de charger la carte : ${error.message}`);
  }

  return (data ?? [])
    .filter((p): p is typeof p & { prix: number } => p.prix !== null)
    .map((p) => ({
      id: p.id,
      nom: p.nom,
      categorie: p.categorie,
      prix: p.prix,
      description: p.description,
      nbViandesMax: p.nb_viandes_max,
      viandeImposee: p.viande_imposee,
      nbSaucesIncluses: p.nb_sauces_incluses,
      autoriseExtras: p.autorise_extras,
      nbSaveursMax: p.nb_saveurs_max,
      canetteIncluse: p.canette_incluse,
      saladeIncluse: p.salade_incluse,
      saladePrixOption: p.salade_prix_option,
      accompagnementInclus: p.accompagnement_inclus,
      saladeOuBoisson: p.salade_ou_boisson,
      familleBoisson: p.famille_boisson,
      stockJour: p.stock_jour,
      commandeAvantHeure: p.commande_avant_heure,
    }));
}

export async function listerViandesPubliques(): Promise<ViandePublique[]> {
  const supabase = createServiceSupabaseClient();
  const { data, error } = await supabase
    .from("viandes")
    .select("id, nom")
    .eq("actif", true)
    .order("nom", { ascending: true });

  if (error) {
    throw new Error(`Impossible de charger les viandes : ${error.message}`);
  }

  return data ?? [];
}

export async function listerSaucesPubliques(): Promise<SaucePublique[]> {
  const supabase = createServiceSupabaseClient();
  const { data, error } = await supabase
    .from("sauces")
    .select("id, nom")
    .eq("actif", true)
    .order("nom", { ascending: true });

  if (error) {
    throw new Error(`Impossible de charger les sauces : ${error.message}`);
  }

  return data ?? [];
}

export async function listerSaveursPubliques(): Promise<SaveurPublique[]> {
  const supabase = createServiceSupabaseClient();
  const { data, error } = await supabase
    .from("saveurs")
    .select("id, nom")
    .eq("actif", true)
    .order("nom", { ascending: true });

  if (error) {
    throw new Error(`Impossible de charger les saveurs : ${error.message}`);
  }

  return data ?? [];
}

/** Parfums de la Boisson 2L — référentiel indépendant de `saveurs` (canettes), cf. lib/patron/options.ts. */
export async function listerParfums2lPublics(): Promise<SaveurPublique[]> {
  const supabase = createServiceSupabaseClient();
  const { data, error } = await supabase
    .from("parfums_2l")
    .select("id, nom")
    .eq("actif", true)
    .order("nom", { ascending: true });

  if (error) {
    throw new Error(`Impossible de charger les parfums Boisson 2L : ${error.message}`);
  }

  return data ?? [];
}
