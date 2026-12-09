import "server-only";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import type { LigneCommande } from "@/lib/caisse/types";
import { lieuDeLAdresse } from "@/lib/commande-publique/lieux-livraison";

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
  /** Paiement non passé : de quoi remplir toute la commande, pour qu'il ne reste qu'à choisir le paiement. */
  reprise?: {
    canal: "sur_place" | "emporter" | "livraison";
    lieuId: string;
    precision: string;
    telephone: string;
    prenom: string;
    nom: string;
    email: string;
    canettesOffertes: string[];
  };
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
  return data ? versCommandeARecommander(data.numero, data.contenu) : null;
}

/**
 * Bouton « Choisir un autre moyen de paiement » de l'e-mail « paiement non passé » : sans connexion, pour que le client n'ait rien à
 * ressaisir. Le lien n'est envoyé qu'à son adresse, son identifiant est impossible à deviner, et il ne marche que pour une commande par
 * carte jamais payée des 7 derniers jours.
 */
export async function chargerCommandeNonPayee(commandeId: string): Promise<CommandeARecommander | null> {
  if (!/^[0-9a-f-]{36}$/i.test(commandeId)) return null;
  const supabase = createServiceSupabaseClient();
  const { data } = await supabase
    .from("commandes")
    .select("numero, contenu, canal, adresse_livraison, client_telephone, prenom, nom_livraison")
    .eq("id", commandeId)
    .eq("mode_paiement", "stripe")
    .neq("paiement_statut", "paye")
    .gte("created_at", new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())
    .maybeSingle();
  if (!data) return null;
  const base = versCommandeARecommander(data.numero, data.contenu);
  if (!base) return null;
  const canal = data.canal;
  if (canal !== "sur_place" && canal !== "emporter" && canal !== "livraison") return base;
  const { data: client } = data.client_telephone
    ? await supabase.from("clients").select("email").eq("telephone", data.client_telephone).maybeSingle()
    : { data: null };
  const lieu = canal === "livraison" ? lieuDeLAdresse(data.adresse_livraison) : null;
  const prenom = data.prenom ?? "";
  return {
    ...base,
    reprise: {
      canal,
      lieuId: lieu?.id ?? "",
      precision: data.adresse_livraison?.split(" — ").slice(1).join(" — ") ?? "",
      telephone: (data.client_telephone ?? "").replace(/^\+262/, "0"),
      prenom,
      nom: (data.nom_livraison ?? "").slice(prenom.length).trim(),
      email: client?.email ?? "",
      canettesOffertes: (data.contenu as unknown as LigneCommande[])
        .filter((l) => /canette.*offert/i.test(l.nom))
        .flatMap((l) => l.saveurs ?? []),
    },
  };
}

function versCommandeARecommander(numero: number, contenu: unknown): CommandeARecommander | null {
  if (!Array.isArray(contenu)) return null;
  const lignes = (contenu as LigneCommande[])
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
  return lignes.length > 0 ? { numero, lignes } : null;
}
