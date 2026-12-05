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

/**
 * Clients déjà venus : ceux qui ont au moins une commande RÉELLE (payée, livrée ou remise ; ni annulée, ni paiement en ligne jamais abouti)
 * plus ancienne que la commande en cours — une commande abandonnée ne fait pas d'un nouveau client un « ancien ». Règle du patron
 * (2026-11-30) : le message de parrainage n'est donné qu'à ces clients, jamais à un nouveau client le jour de sa première commande.
 * Renvoie les numéros (9 derniers chiffres) concernés.
 */
export async function clientsDejaVenus(items: { telephone: string | null; creeLe: string }[]): Promise<Set<string>> {
  const resultat = new Set<string>();
  const valides = items.filter((i): i is { telephone: string; creeLe: string } => !!i.telephone);
  if (valides.length === 0) return resultat;
  const supabase = createServiceSupabaseClient();
  const variantes = [...new Set(valides.flatMap((i) => variantesTelephone(i.telephone)))];
  const { data, error } = await supabase.from("commandes").select("client_telephone, created_at").in("client_telephone", variantes).neq("statut", "annulee").or("paiement_statut.eq.paye,statut.in.(livre,remis_au_client)");
  if (error) return resultat;
  const premiere = new Map<string, string>();
  for (const c of data ?? []) {
    if (!c.client_telephone) continue;
    const k = cle9(c.client_telephone);
    const actuelle = premiere.get(k);
    if (!actuelle || c.created_at < actuelle) premiere.set(k, c.created_at);
  }
  for (const i of valides) {
    const k = cle9(i.telephone);
    const d = premiere.get(k);
    if (d && d < i.creeLe) resultat.add(k);
  }
  return resultat;
}

/** Vrai si cette commande est la toute première du client (aucune commande non annulée plus ancienne) : un nouveau client. */
export async function estPremiereCommande(telephone: string, creeLe: string): Promise<boolean> {
  const connus = await clientsDejaVenus([{ telephone, creeLe }]);
  return !connus.has(cle9(telephone));
}

/** Codes de parrainage des seuls clients déjà venus (voir `clientsDejaVenus`) : un nouveau client n'en reçoit pas à sa première commande. */
export async function obtenirCodesParrainageClientsConnus(items: { telephone: string | null; creeLe: string }[]): Promise<Map<string, string>> {
  const connus = await clientsDejaVenus(items);
  const telephones = items.filter((i) => i.telephone && connus.has(cle9(i.telephone))).map((i) => i.telephone);
  return obtenirCodesParrainage(telephones);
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
