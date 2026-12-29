import "server-only";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import { TOUS_LES_LIEUX } from "@/lib/commande-publique/lieux-livraison";
import { envoyerEmail } from "@/lib/notifications/email";
import { construireEmailClientHtml } from "@/lib/notifications/template";
import { normaliserEmail } from "@/lib/email";
import { normaliserTelephone } from "@/lib/telephone";
import { arrondi, euros, jourLisible, type Devis, type LieuFrais, type LigneDevis, type ModeDevis, type MoyenDevis, type Rib } from "./types";

/* Les tables devis ne sont pas encore décrites dans les types générés. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const base = () => createServiceSupabaseClient() as any;

export const URL_SITE_DEVIS = "https://3sauces.fr";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function lire(l: any): Devis {
  return {
    id: l.id,
    numero: l.numero,
    creeLe: l.cree_le,
    telephone: l.client_telephone,
    nom: l.client_nom,
    email: l.client_email,
    mode: l.mode,
    jour: l.jour,
    heure: l.heure,
    lieu: l.lieu,
    repere: l.repere,
    lignes: l.lignes as LigneDevis[],
    precisions: l.precisions,
    totalArticles: Number(l.total_articles),
    frais: Number(l.frais_livraison),
    total: Number(l.total),
    commandeLe: l.commande_le,
    moyenPrevu: l.moyen_prevu,
    paye: Number(l.paye),
    factureNumero: l.facture_numero,
    factureLe: l.facture_le,
  };
}

/** La carte proposée au devis : les articles actifs, aux prix du jour. */
export async function carteDevis(): Promise<{ id: string; nom: string; prix: number; categorie: string }[]> {
  const { data, error } = await base().from("produits").select("id, nom, prix, categorie").eq("actif", true).order("categorie").order("ordre");
  if (error) throw new Error(error.message);
  return (data ?? []).map((p: { id: string; nom: string; prix: number; categorie: string }) => ({ ...p, prix: Number(p.prix) }));
}

export async function lieuxAvecFrais(): Promise<LieuFrais[]> {
  const { data } = await base().from("devis_lieux").select("nom, frais").order("nom");
  return (data ?? []).map((l: LieuFrais) => ({ nom: l.nom, frais: Number(l.frais) }));
}

/** Lieux de la commune (livraison gratuite), puis les lieux hors commune saisis par le patron. */
export async function lieuxDevis(): Promise<LieuFrais[]> {
  // Seules les plages du site sont hors commune (leur minimum de commande les distingue).
  const commune = TOUS_LES_LIEUX.filter((l) => !l.minimum).map((l) => ({ nom: l.nom, frais: 0 }));
  return [...commune, ...(await lieuxAvecFrais())];
}

export async function chargerRib(): Promise<Rib | null> {
  const { data } = await base().from("devis_reglages").select("rib_titulaire, rib_iban, rib_bic").eq("id", true).maybeSingle();
  if (!data?.rib_iban) return null;
  return { titulaire: data.rib_titulaire ?? "", iban: data.rib_iban, bic: data.rib_bic ?? "" };
}

export async function chargerDevis(id: string): Promise<Devis | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await base().from("devis").select("*").eq("id", id).maybeSingle();
  return data ? lire(data) : null;
}

export async function devisDuClient(telephone: string): Promise<Devis[]> {
  const { data } = await base().from("devis").select("*").eq("client_telephone", telephone).order("cree_le", { ascending: false }).limit(20);
  return (data ?? []).map(lire);
}

/** Devis commandés (ou déjà payés en partie), pour la caisse et le patron : les prochains d'abord. */
export async function devisCommandes(): Promise<Devis[]> {
  const depuis = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const { data, error } = await base()
    .from("devis")
    .select("*")
    .not("commande_le", "is", null)
    // Tout ce qui n'est pas soldé reste visible, quelle que soit la date.
    .or(`jour.gte.${depuis},facture_numero.is.null`)
    .order("jour")
    .limit(100);
  if (error) throw new Error(error.message);
  return (data ?? []).map(lire);
}

export async function nombreDevisNonSoldes(): Promise<number> {
  const { count } = await base().from("devis").select("id", { count: "exact", head: true }).not("commande_le", "is", null).is("facture_numero", null);
  return count ?? 0;
}

export interface SaisieDevis {
  nom: string;
  telephone: string;
  email: string;
  mode: ModeDevis;
  jour: string;
  heure: string;
  lieu: string | null;
  repere: string | null;
  precisions: string | null;
  articles: { produitId: string; quantite: number }[];
}

export async function creerDevis(s: SaisieDevis): Promise<{ ok: true; id: string } | { ok: false; erreur: string }> {
  const nom = s.nom.trim().slice(0, 120);
  const telephone = normaliserTelephone(s.telephone);
  const email = normaliserEmail(s.email);
  if (!nom) return { ok: false, erreur: "Indiquez un nom." };
  if (!telephone) return { ok: false, erreur: "Numéro de téléphone invalide." };
  if (!email) return { ok: false, erreur: "E-mail invalide." };
  const aujourdhui = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.jour) || s.jour < aujourdhui) return { ok: false, erreur: "Choisissez un jour à partir d'aujourd'hui." };
  if (!/^\d{2}:\d{2}$/.test(s.heure)) return { ok: false, erreur: "Indiquez l'heure." };

  let frais = 0;
  if (s.mode === "livraison") {
    const lieu = (await lieuxDevis()).find((l) => l.nom === s.lieu);
    if (!lieu) return { ok: false, erreur: "Choisissez le lieu de livraison." };
    frais = lieu.frais;
  }

  const carte = new Map((await carteDevis()).map((p) => [p.id, p]));
  const lignes: LigneDevis[] = [];
  for (const a of s.articles) {
    const p = carte.get(a.produitId);
    if (!p || !Number.isInteger(a.quantite) || a.quantite < 1 || a.quantite > 10000) return { ok: false, erreur: "Un article n'est plus à la carte, rechargez la page." };
    lignes.push({ produitId: p.id, nom: p.nom, prix: p.prix, quantite: a.quantite });
  }
  if (!lignes.length) return { ok: false, erreur: "Ajoutez au moins un article." };
  const totalArticles = arrondi(lignes.reduce((t, l) => t + l.prix * l.quantite, 0));

  const { data, error } = await base()
    .from("devis")
    .insert({
      client_telephone: telephone,
      client_nom: nom,
      client_email: email,
      mode: s.mode,
      jour: s.jour,
      heure: s.heure,
      lieu: s.mode === "livraison" ? s.lieu : null,
      repere: s.mode === "livraison" ? s.repere?.trim().slice(0, 200) || null : null,
      lignes,
      precisions: s.precisions?.trim().slice(0, 1000) || null,
      total_articles: totalArticles,
      frais_livraison: frais,
      total: arrondi(totalArticles + frais),
    })
    .select("id, numero")
    .single();
  if (error) {
    console.error("[devis] création :", error.message);
    return { ok: false, erreur: "Impossible d'enregistrer, réessayez." };
  }
  await envoyerEmail(
    email,
    `Votre devis 3 Sauces n° ${data.numero}`,
    construireEmailClientHtml(
      `<p>Bonjour,</p><p>Voici votre devis de <strong>${euros(arrondi(totalArticles + frais))}</strong> pour le ${jourLisible(s.jour)} à ${s.heure}.</p><p>Gardez cet e-mail : le bouton vous ramène à votre devis, pour commander, payer et obtenir votre facture.</p>`,
      "Voir mon devis",
      `${URL_SITE_DEVIS}/devis/${data.id}`
    )
  );
  return { ok: true, id: data.id };
}

/** Le client commande son devis et annonce comment il va payer. La commande compte dès qu'un paiement est reçu. */
export async function commanderDevis(id: string, moyen: MoyenDevis): Promise<void> {
  const b = base();
  const { error } = await b.from("devis").update({ moyen_prevu: moyen }).eq("id", id);
  if (error) throw new Error(error.message);
  const { error: e } = await b.from("devis").update({ commande_le: new Date().toISOString() }).eq("id", id).is("commande_le", null);
  if (e) throw new Error(e.message);
}

export async function enregistrerPaiementDevis(id: string, montant: number, moyen: "carte" | "especes" | "cb" | "virement", session: string | null, profilId: string | null): Promise<void> {
  const { error } = await base().rpc("devis_enregistrer_paiement", { p_devis: id, p_montant: montant, p_moyen: moyen, p_session: session, p_par: profilId });
  if (error) throw new Error(error.message);
}

export async function enregistrerReglages(rib: Rib, lieux: LieuFrais[]): Promise<void> {
  const b = base();
  const { error } = await b
    .from("devis_reglages")
    .update({ rib_titulaire: rib.titulaire.trim() || null, rib_iban: rib.iban.trim() || null, rib_bic: rib.bic.trim() || null })
    .eq("id", true);
  if (error) throw new Error(error.message);
  const propres = lieux.map((l) => ({ nom: l.nom.trim().slice(0, 80), frais: arrondi(l.frais) })).filter((l) => l.nom && l.frais >= 0);
  const { data: avant } = await b.from("devis_lieux").select("nom");
  if (propres.length) {
    const { error: e } = await b.from("devis_lieux").upsert(propres, { onConflict: "nom" });
    if (e) throw new Error(e.message);
  }
  const retires = (avant ?? []).map((l: { nom: string }) => l.nom).filter((n: string) => !propres.some((p) => p.nom === n));
  if (retires.length) await b.from("devis_lieux").delete().in("nom", retires);
}
