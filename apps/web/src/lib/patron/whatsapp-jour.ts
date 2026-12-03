import "server-only";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import { formaterTelephonePourWhatsapp } from "@/lib/telephone";

/** Commandes de test du 2026-11 (jamais comptées dans les statistiques ni dans les listes de clients). */
const COMMANDES_TEST = [1597, 1598, 1599, 1600];
/**
 * Groupes selon la dernière commande du client : « actifs » (moins de 30 jours), « refroidis » (31 à 60 jours),
 * « partis » (61 à 120 jours). Plus loin que 120 jours, on ne relance pas par WhatsApp.
 */
export type GroupeWhatsapp = "actifs" | "refroidis" | "partis";
export type CibleWhatsapp = "sans_email" | "tous";
const BORNES_JOURS: Record<GroupeWhatsapp, [number, number]> = { actifs: [0, 30], refroidis: [30, 60], partis: [60, 120] };

export interface ClientWhatsapp {
  /** Numéro au format du lien WhatsApp (sans le +), prêt pour `https://wa.me/<numero>`. */
  numeroWhatsapp: string;
  /** Pour reconnaître la personne sans afficher tout son numéro. */
  fin: string;
  prenom: string;
  nbCommandes: number;
  derniereCommande: string;
  avecEmail: boolean;
}

/**
 * Clients à relancer par WhatsApp (envoi à la main, un clic par client, depuis /patron), selon leur dernière commande (cf. `GroupeWhatsapp`),
 * les plus fidèles d'abord. `sans_email` : seulement ceux qu'on ne peut pas joindre par email ; `tous` : tout le monde.
 */
export async function listerClientsWhatsapp(groupe: GroupeWhatsapp, cible: CibleWhatsapp, limite: number): Promise<ClientWhatsapp[]> {
  const supabase = createServiceSupabaseClient();
  const [joursMin, joursMax] = BORNES_JOURS[groupe];
  const depuis = new Date(Date.now() - joursMax * 86_400_000).toISOString();

  const commandes: { client_telephone: string | null; created_at: string; prenom: string | null; numero: number }[] = [];
  for (let debut = 0; ; debut += 1000) {
    const { data, error } = await supabase
      .from("commandes")
      .select("client_telephone, created_at, prenom, numero")
      .gte("created_at", depuis)
      .neq("statut", "annulee")
      .not("client_telephone", "is", null)
      .order("created_at", { ascending: false })
      .range(debut, debut + 999);
    if (error) throw new Error(`Impossible de charger les commandes : ${error.message}`);
    if (!data || data.length === 0) break;
    commandes.push(...data);
    if (data.length < 1000) break;
  }

  const parTelephone = new Map<string, { n: number; derniere: string; prenom: string }>();
  // Commandes lues de la plus récente à la plus ancienne : la première rencontrée est la dernière commande du client.
  for (const c of commandes) {
    if (!c.client_telephone || COMMANDES_TEST.includes(c.numero)) continue;
    const actuel = parTelephone.get(c.client_telephone);
    if (!actuel) {
      parTelephone.set(c.client_telephone, { n: 1, derniere: c.created_at, prenom: (c.prenom ?? "").trim() });
    } else {
      actuel.n++;
      if (!actuel.prenom && c.prenom) actuel.prenom = c.prenom.trim();
    }
  }

  // Seuls les clients dont la DERNIÈRE commande tombe dans la tranche du groupe (un client revenu depuis n'est plus « parti »).
  for (const [tel, c] of [...parTelephone]) {
    const age = (Date.now() - new Date(c.derniere).getTime()) / 86_400_000;
    if (age <= joursMin && joursMin > 0) parTelephone.delete(tel);
  }

  const telephones = [...parTelephone.keys()];
  const fiches = new Map<string, { prenom: string | null; email: string | null }>();
  for (let i = 0; i < telephones.length; i += 150) {
    const { data, error } = await supabase.from("clients").select("telephone, prenom, email").in("telephone", telephones.slice(i, i + 150));
    if (error) throw new Error(`Impossible de charger les clients : ${error.message}`);
    for (const f of data ?? []) fiches.set(f.telephone, { prenom: f.prenom, email: f.email });
  }

  const liste: ClientWhatsapp[] = telephones.map((t) => {
    const c = parTelephone.get(t)!;
    const fiche = fiches.get(t);
    const prenomBrut = (fiche?.prenom ?? c.prenom ?? "").trim();
    return {
      numeroWhatsapp: formaterTelephonePourWhatsapp(t),
      fin: t.replace(/\D/g, "").slice(-4),
      // Prénom seul (jamais le nom de famille), première lettre en majuscule.
      prenom: prenomBrut.split(/\s+/)[0]?.replace(/^./, (l) => l.toUpperCase()) ?? "",
      nbCommandes: c.n,
      derniereCommande: c.derniere,
      avecEmail: !!fiche?.email,
    };
  });

  return liste
    .filter((c) => cible === "tous" || !c.avecEmail)
    .sort((a, b) => b.nbCommandes - a.nbCommandes || (a.derniereCommande < b.derniereCommande ? 1 : -1))
    .slice(0, Math.max(1, Math.min(limite, 400)));
}
