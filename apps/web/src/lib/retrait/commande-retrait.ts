import "server-only";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import type { LigneCommande } from "@/lib/caisse/types";
import { contientPlusieursPlats } from "@/lib/caisse/nouvelles-commandes";
import { changerStatutCommande } from "@/lib/cuisine/commandes";
import type { RoleMetier } from "@3sauces/supabase";

const FORMAT_CODE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ce que la caissière voit en scannant le QR du bon de cuisine (sur place / à emporter) : le code du QR est l'identifiant de la commande. */
export interface CommandeRetrait {
  id: string;
  numero: number;
  canal: "sur_place" | "emporter";
  statut: string;
  nom: string;
  telephone: string | null;
  lignes: LigneCommande[];
  montant: number;
  modePaiement: string | null;
  dejaPayee: boolean;
  /** Paiement en ligne choisi mais jamais confirmé : à ne pas remettre. */
  paiementEnLigneNonAbouti: boolean;
  ticketClientImprime: boolean;
}

export async function lireCommandePourRetrait(code: string): Promise<CommandeRetrait | null> {
  if (!FORMAT_CODE.test(code)) return null;
  const supabase = createServiceSupabaseClient();
  const { data: c } = await supabase
    .from("commandes")
    .select("id, numero, canal, statut, nom_livraison, prenom, client_telephone, contenu, montant, mode_paiement, paiement_statut, imprimer_ticket_client")
    .eq("id", code)
    .maybeSingle();
  if (!c || (c.canal !== "emporter" && c.canal !== "sur_place")) return null;
  const lignes = Array.isArray(c.contenu) ? (c.contenu as LigneCommande[]) : [];
  const dejaPayee = c.paiement_statut === "paye";
  return {
    id: c.id,
    numero: c.numero,
    canal: c.canal,
    statut: c.statut,
    nom: (c.prenom ?? c.nom_livraison ?? "").trim(),
    telephone: c.client_telephone,
    lignes,
    montant: c.montant,
    modePaiement: c.mode_paiement,
    dejaPayee,
    paiementEnLigneNonAbouti: c.mode_paiement === "stripe" && !dejaPayee,
    ticketClientImprime: c.imprimer_ticket_client || contientPlusieursPlats(lignes),
  };
}

/** Commande terminée (remise, livrée ou annulée) : un client qui scanne alors le QR est envoyé sur la page de ses points de fidélité. */
export async function retraitEstFinalise(code: string): Promise<boolean> {
  const commande = await lireCommandePourRetrait(code);
  return !!commande && ["remis_au_client", "livre", "annulee"].includes(commande.statut);
}

export interface ChoixRemiseScan {
  modePaiementReel?: "especes" | "cb" | "mixte";
  paiements?: { mode: "especes" | "cb"; montant: number }[];
  imprimerTicketClient?: boolean;
}

/**
 * Fait avancer la commande du QR jusqu'à `prete` ou `remis_au_client`, en enchaînant les étapes manquantes (un scan = un geste, même si la
 * cuisine a oublié de la marquer prête). Réutilise `changerStatutCommande` : mêmes règles et même journal que les boutons de l'écran cuisine.
 */
export async function avancerCommandeRetrait(
  code: string,
  cible: "pret" | "remis_au_client",
  profilId: string,
  roleMetier: RoleMetier,
  choix?: ChoixRemiseScan
): Promise<void> {
  const commande = await lireCommandePourRetrait(code);
  if (!commande) throw new Error("Ticket introuvable.");
  if (commande.statut === "annulee") throw new Error("Cette commande est annulée.");
  if (commande.statut === "remis_au_client" || commande.statut === "livre") throw new Error("Cette commande a déjà été remise.");
  if (commande.paiementEnLigneNonAbouti) throw new Error("Paiement en ligne non confirmé : ne remets pas cette commande.");

  const ordre = ["en_attente", "en_preparation", "pret", "remis_au_client"] as const;
  type EtapeRetrait = Exclude<(typeof ordre)[number], "en_attente">;
  let position = ordre.indexOf(commande.statut as (typeof ordre)[number]);
  if (position < 0) throw new Error("Statut inattendu.");
  const arrivee = ordre.indexOf(cible);
  if (position >= arrivee) return; // déjà prête : rien à faire

  while (position < arrivee) {
    const suivant = ordre[position + 1] as EtapeRetrait;
    await changerStatutCommande({
      commandeId: commande.id,
      statut: suivant,
      profilId,
      roleMetier,
      ...(suivant === "remis_au_client"
        ? {
            paiementsMixte: choix?.paiements,
            modePaiementReel: choix?.modePaiementReel,
            imprimerTicketClient: choix?.imprimerTicketClient === true,
          }
        : {}),
    });
    position++;
  }
}
