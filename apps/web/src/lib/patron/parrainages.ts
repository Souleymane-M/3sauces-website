import "server-only";
import { createServiceSupabaseClient } from "@3sauces/supabase";

export interface LigneParrain {
  prenom: string;
  invites: number;
  ontCommande: number;
  pointsDonnes: number;
}

export interface EtatParrainages {
  /** Faux tant que la migration SQL du parrainage n'est pas passée. */
  disponible: boolean;
  parrainsActifs: number;
  invites: number;
  ontCommande: number;
  pointsDonnes: number;
  /** Filleuls (ayant commandé) qui ont déjà passé au moins 2 commandes, et leur nombre total. */
  filleulsFideles: number;
  /** Autres nouveaux clients depuis le 1er parrainage : combien ont passé au moins 2 commandes, et leur nombre total. */
  autresNouveaux: { total: number; fideles: number };
  parrains: LigneParrain[];
}

const cle9 = (t: string) => t.replace(/\D/g, "").slice(-9);

export async function chargerParrainages(): Promise<EtatParrainages> {
  const vide: EtatParrainages = { disponible: false, parrainsActifs: 0, invites: 0, ontCommande: 0, pointsDonnes: 0, filleulsFideles: 0, autresNouveaux: { total: 0, fideles: 0 }, parrains: [] };
  const supabase = createServiceSupabaseClient();
  const { data: lignes, error } = await supabase.from("parrainages").select("parrain_telephone, filleul_telephone, cree_le, statut, bonus_filleul, points_parrain");
  if (error) return vide;
  if (!lignes || lignes.length === 0) return { ...vide, disponible: true };

  const { data: clients } = await supabase.from("clients").select("telephone, prenom").in("telephone", [...new Set(lignes.map((l) => l.parrain_telephone))]);
  const prenoms = new Map((clients ?? []).map((c) => [c.telephone, c.prenom?.trim().split(/\s+/)[0] || "Client"]));

  const parParrain = new Map<string, LigneParrain>();
  for (const l of lignes) {
    const p = parParrain.get(l.parrain_telephone) ?? { prenom: prenoms.get(l.parrain_telephone) ?? "Client", invites: 0, ontCommande: 0, pointsDonnes: 0 };
    p.invites++;
    if (l.statut === "recompense") {
      p.ontCommande++;
      p.pointsDonnes += l.bonus_filleul + l.points_parrain;
    }
    parParrain.set(l.parrain_telephone, p);
  }
  const recompenses = lignes.filter((l) => l.statut === "recompense");

  // Fidélité : filleuls comparés aux autres nouveaux clients arrivés depuis le premier parrainage.
  const premier = lignes.map((l) => l.cree_le).sort()[0];
  const commandes: { client_telephone: string | null; created_at: string }[] = [];
  for (let o = 0; o < 20_000; o += 1000) {
    const { data } = await supabase.from("commandes").select("client_telephone, created_at").neq("statut", "annulee").not("client_telephone", "is", null).range(o, o + 999);
    if (!data?.length) break;
    commandes.push(...data);
    if (data.length < 1000) break;
  }
  const parClient = new Map<string, string[]>();
  for (const c of commandes) {
    const k = cle9(c.client_telephone as string);
    (parClient.get(k) ?? parClient.set(k, []).get(k)!).push(c.created_at);
  }
  const filleuls = new Set(lignes.map((l) => cle9(l.filleul_telephone)));
  const nouveaux = [...parClient.entries()].filter(([k, dates]) => !filleuls.has(k) && [...dates].sort()[0] >= premier);
  return {
    disponible: true,
    parrainsActifs: parParrain.size,
    invites: lignes.length,
    ontCommande: recompenses.length,
    pointsDonnes: recompenses.reduce((s, l) => s + l.bonus_filleul + l.points_parrain, 0),
    filleulsFideles: recompenses.filter((l) => (parClient.get(cle9(l.filleul_telephone))?.length ?? 0) >= 2).length,
    autresNouveaux: { total: nouveaux.length, fideles: nouveaux.filter(([, d]) => d.length >= 2).length },
    parrains: [...parParrain.values()].sort((a, b) => b.ontCommande - a.ontCommande || b.invites - a.invites).slice(0, 30),
  };
}
