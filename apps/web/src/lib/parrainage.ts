import "server-only";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import { variantesTelephone } from "@/lib/telephone";

/**
 * Parrainage (patron, 2026-11-29) : lien personnel `3sauces.fr/inviter/CODE`. Le filleul (numéro jamais vu) a ses points de fidélité
 * DOUBLÉS sur sa 1re commande payée de 10 € minimum, le parrain gagne 1 point de fidélité (crédités le lendemain, avec les autres points).
 */
export const POINTS_PARRAIN = 1;
export const COMMANDE_MINIMUM_PARRAINAGE = 10;

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sans I, L, O, 0, 1 : jamais confondus à la lecture
const FORMAT_CODE = /^[A-Z0-9]{4,8}$/;

type Supabase = ReturnType<typeof createServiceSupabaseClient>;

export function normaliserCodeParrainage(valeur: unknown): string | null {
  if (typeof valeur !== "string") return null;
  const v = valeur.trim().toUpperCase();
  return FORMAT_CODE.test(v) ? v : null;
}

function genererCode(): string {
  let code = "";
  for (let i = 0; i < 5; i++) code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return code;
}

const cle9 = (telephone: string) => telephone.replace(/\D/g, "").slice(-9);

/**
 * Code de parrainage des clients de ces numéros (créé à la première utilisation). Clé du résultat : les 9 derniers chiffres du numéro,
 * quelle que soit l'écriture (+262…, +33…). Un numéro sans fiche client n'a pas de code (jamais de fiche créée ici).
 */
export async function obtenirCodesParrainage(telephones: (string | null)[]): Promise<Map<string, string>> {
  const resultat = new Map<string, string>();
  const uniques = [...new Set(telephones.filter((t): t is string => !!t))];
  if (uniques.length === 0) return resultat;
  const supabase = createServiceSupabaseClient();
  const variantes = [...new Set(uniques.flatMap(variantesTelephone))];
  const { data, error } = await supabase.from("clients").select("telephone, code_parrainage").in("telephone", variantes);
  if (error) return resultat;
  for (const c of data ?? []) {
    if (c.code_parrainage) {
      resultat.set(cle9(c.telephone), c.code_parrainage);
      continue;
    }
    for (let essai = 0; essai < 6; essai++) {
      const code = genererCode();
      const { error: erreurMaj } = await supabase.from("clients").update({ code_parrainage: code }).eq("telephone", c.telephone).is("code_parrainage", null);
      if (!erreurMaj) {
        const { data: relu } = await supabase.from("clients").select("code_parrainage").eq("telephone", c.telephone).maybeSingle();
        if (relu?.code_parrainage) resultat.set(cle9(c.telephone), relu.code_parrainage);
        break;
      }
    }
  }
  return resultat;
}

/** Parrain d'un code : numéro enregistré et prénom (jamais le nom de famille). null si le code n'existe pas. */
export async function trouverParrain(supabase: Supabase, code: string): Promise<{ telephone: string; prenom: string | null } | null> {
  const { data } = await supabase.from("clients").select("telephone, prenom").eq("code_parrainage", code).maybeSingle();
  if (!data) return null;
  const prenom = data.prenom?.trim().split(/\s+/)[0] ?? null;
  return { telephone: data.telephone, prenom: prenom || null };
}

/**
 * Enregistre le parrainage d'une commande du site : seulement si le numéro du filleul n'a jamais commandé avant (hors cette commande),
 * s'il est différent de celui du parrain, et si le filleul n'a pas déjà été parrainé. Jamais bloquant : la commande passe toujours.
 * La récompense est donnée plus tard, au paiement (trigger `commandes_parrainage`).
 */
export async function enregistrerParrainage(supabase: Supabase, params: { code: string; filleulTelephone: string; commandeId: string }): Promise<boolean> {
  const parrain = await trouverParrain(supabase, params.code);
  if (!parrain) return false;
  const variantesFilleul = variantesTelephone(params.filleulTelephone);
  if (variantesFilleul.includes(parrain.telephone) || variantesTelephone(parrain.telephone).includes(params.filleulTelephone)) return false;

  const { count } = await supabase
    .from("commandes")
    .select("id", { count: "exact", head: true })
    .in("client_telephone", variantesFilleul)
    .neq("statut", "annulee")
    .neq("id", params.commandeId);
  if ((count ?? 0) > 0) return false;

  const { error } = await supabase.from("parrainages").insert({
    parrain_telephone: parrain.telephone,
    filleul_telephone: params.filleulTelephone,
    commande_id: params.commandeId,
  });
  return !error;
}
