import "server-only";
import { construireEmailClientHtml } from "./template";

/**
 * E-mail envoyé quand un paiement par carte sur le site n'a pas abouti : la commande n'est pas partie en cuisine. Mots simples (le client
 * doit comprendre d'un coup d'œil qu'il n'aura rien) et un bouton qui le ramène directement au choix du paiement, commande déjà remplie.
 */
export function construireEmailPaiementNonPasse(commande: {
  id: string;
  numero: number;
  prenom: string | null;
  resume: string;
  montant: string;
}): { sujet: string; html: string } {
  const bonjour = commande.prenom?.trim() ? `Bonjour ${commande.prenom.trim()},` : "Bonjour,";
  return {
    sujet: "⚠️ Ta commande n'est PAS validée",
    html: construireEmailClientHtml(
      `<p>${bonjour}</p>` +
        `<p style="font-size: 20px; font-weight: bold; color: #8B2020;">Ta commande n'est PAS validée.</p>` +
        `<p>Le paiement par carte n'est pas passé : ta commande n'est <strong>pas</strong> partie en cuisine et <strong>aucun argent n'a été prélevé</strong>.</p>` +
        `<p style="background: #ffffff; border-radius: 6px; padding: 12px;">${commande.resume}<br><strong>${commande.montant} €</strong></p>` +
        `<p><strong>Choisis un autre moyen de paiement</strong> : ta commande est déjà prête à valider.</p>` +
        `<p style="text-align: center; margin-top: 20px;"><a href="tel:+262639638178" style="color: #8B2020; font-weight: bold;">📞 Nous appeler : 06 39 63 81 78</a></p>`,
      "💳 Choisir un autre moyen de paiement",
      `https://3sauces.fr/commander?reprendre=${commande.id}&src=email-paiement`
    ),
  };
}
