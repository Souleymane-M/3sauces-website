import "server-only";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import { dateMayotteIso, plageJourMayotteUtc } from "@/lib/commande-publique/creneau";

/** Argent reçu au comptoir pour des devis un jour Mayotte (espèces ou CB). Zéro tant que les tables n'existent pas. */
export async function encaisseDevis(moyen: "especes" | "cb", date: string = dateMayotteIso()): Promise<number> {
  const { debut, fin } = plageJourMayotteUtc(date);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (createServiceSupabaseClient() as any)
    .from("devis_paiements")
    .select("montant")
    .eq("moyen", moyen)
    .gte("cree_le", debut.toISOString())
    .lt("cree_le", fin.toISOString());
  if (error) {
    console.error("[devis] encaissements illisibles :", error.message);
    return 0;
  }
  return (data ?? []).reduce((somme: number, p: { montant: number }) => somme + Number(p.montant), 0);
}
