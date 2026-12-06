import "server-only";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import type { LigneCommande } from "@/lib/caisse/types";

/** Une ligne d'une ancienne commande, réduite à ce qu'il faut pour remplir le panier (les prix sont toujours recalculés avec la carte d'aujourd'hui). */
export interface LigneRecommandee {
  produitId: string;
  nom: string;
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
  viandesSupp: string[];
  saucesSupp: string[];
  oignonsFrits: boolean;
  plat: number;
}

export interface CommandeARecommander {
  numero: number;
  lignes: LigneRecommandee[];
}

/** Commande du client connecté (jamais celle d'un autre) à remettre dans le panier ; les articles offerts ne sont pas repris, l'offre du jour les recalcule. */
export async function chargerCommandeARecommander(commandeId: string, telephone: string): Promise<CommandeARecommander | null> {
  if (!/^[0-9a-f-]{36}$/i.test(commandeId)) return null;
  const { data } = await createServiceSupabaseClient()
    .from("commandes")
    .select("numero, contenu, client_telephone")
    .eq("id", commandeId)
    .eq("client_telephone", telephone)
    .maybeSingle();
  if (!data || !Array.isArray(data.contenu)) return null;
  const lignes = (data.contenu as LigneCommande[])
    .filter((l) => !l.offert && !/offert/i.test(l.nom) && l.produitId)
    .map((l) => ({
      produitId: l.produitId,
      nom: l.nom,
      quantite: Math.max(1, Number(l.quantite) || 1),
      viandes: l.viandes ?? [],
      sauces: l.sauces ?? [],
      saveurs: l.saveurs ?? [],
      boissonIncluse: l.boissonIncluse ?? null,
      sansBoisson: l.sansBoisson === true,
      sansSauce: l.sansSauce === true,
      saladeOption: l.saladeOption === true,
      saladeIncluse: l.saladeIncluse ?? null,
      accompagnementsInclus: l.accompagnementsInclus ?? [],
      viandesSupp: l.viandesSupplementaires ?? [],
      saucesSupp: l.saucesSupplementaires ?? [],
      oignonsFrits: l.oignonsFrits === true,
      plat: typeof l.platIndex === "number" ? l.platIndex : 0,
    }));
  return lignes.length > 0 ? { numero: data.numero, lignes } : null;
}
