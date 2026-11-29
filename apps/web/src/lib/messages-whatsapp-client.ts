import { dateMayotteIso } from "@/lib/commande-publique/creneau";
import { offreCanetteActive } from "@/lib/commande-publique/offre-canette";
import { formaterTelephonePourWhatsapp } from "@/lib/telephone";
import { blocParrainageWhatsapp } from "@/lib/parrainage-textes";

/**
 * Messages WhatsApp envoyés (à la main, un clic) par l'équipe au moment de remettre une commande.
 * Règles (patron, 2026-11-29) :
 *  - Livraison : le LIVREUR l'envoie à son départ, jamais à l'étape « prête ».
 *  - Sur place / à emporter : la CAISSIÈRE l'envoie à l'étape « prête », seulement si la commande a été passée HORS site.
 *  - Commande passée HORS site : on invite à commander sur le site la prochaine fois (promo du moment + points de fidélité).
 *  - Commande passée SUR le site (livraison) : astuce « commande vers 9 h » si moins de 1 h 30 séparent la commande de la livraison.
 *  - Commande du site sur place / à emporter : aucun message.
 */

/** Écart (en minutes) en dessous duquel on suggère de commander plus tôt (commande du site, livraison). */
export const ECART_ASTUCE_COMMANDER_TOT_MIN = 90;
/** Heure conseillée dans l'astuce « commande plus tôt ». */
export const HEURE_CONSEILLEE_COMMANDE = "9 h";

/** La promo principale du moment (une seule), ou null s'il n'y en a pas : à changer ICI quand l'offre change. */
export function promoPrincipaleDuMoment(jour: string = dateMayotteIso()): string | null {
  if (offreCanetteActive(jour)) return "1 canette OFFERTE dès 10 € payés";
  return null;
}

/** « 🎁 1 canette OFFERTE dès 10 € payés, et des points de fidélité à chaque commande. » (sans promo : seulement les points de fidélité). */
function avantagesSite(jour?: string): string {
  const promo = promoPrincipaleDuMoment(jour);
  return promo
    ? `🎁 ${promo}, et des points de fidélité à chaque commande.`
    : "🎁 Des points de fidélité à chaque commande.";
}

/** Prénom seul (jamais le nom de famille). */
export function prenomDe(nomComplet: string): string {
  return nomComplet.trim().split(/\s+/)[0] ?? "";
}

function salutation(nomComplet: string): string {
  const prenom = prenomDe(nomComplet);
  return prenom ? `Bonjour ${prenom}` : "Bonjour";
}

/** Invitation faite à la livraison hors site (le livreur est déjà en route). */
export function invitationLivraisonHorsSite(jour?: string): string {
  return `La prochaine fois, commande directement sur 3sauces.fr ${avantagesSite(jour)}\n👉 https://3sauces.fr/?src=whatsapp-livraison`;
}

/** Astuce faite à la livraison d'une commande du site passée tard. */
export function astuceCommanderTot(): string {
  return `Astuce : commande vers ${HEURE_CONSEILLEE_COMMANDE} pour être livré plus vite 🚀 Merci pour ta confiance !`;
}

/** Vrai si moins de 1 h 30 séparent la commande de l'heure de livraison (heure souhaitée, sinon maintenant). */
export function commandePasseeTard(creeLeIso: string, heureSouhaiteeIso: string | null, maintenant: Date = new Date()): boolean {
  const cree = Date.parse(creeLeIso);
  if (Number.isNaN(cree)) return false;
  const livraison = heureSouhaiteeIso ? Date.parse(heureSouhaiteeIso) : maintenant.getTime();
  if (Number.isNaN(livraison)) return false;
  return (livraison - cree) / 60_000 < ECART_ASTUCE_COMMANDER_TOT_MIN;
}

function formaterNumero(numero: number): string {
  return `#${String(numero).padStart(4, "0")}`;
}

/** Message « commande prête » (sur place / à emporter, commande hors site) envoyé par la caissière. */
export function construireMessagePrete(nomComplet: string, numero: number, codeParrainage?: string | null, jour?: string): string {
  const base = `${salutation(nomComplet)}, c'est 3 Sauces : ta commande ${formaterNumero(numero)} est prête ✅\n🚀 La prochaine fois, évite la queue : commande sur 3sauces.fr, ton plat est prêt à ton arrivée. ${avantagesSite(jour)}\n👉 https://3sauces.fr/?src=whatsapp-prete`;
  return avecParrainage(base, codeParrainage);
}

/** Ajoute le bloc de parrainage (tout client qui a déjà commandé peut parrainer) ; sans code connu, le message reste inchangé. */
export function avecParrainage(message: string, codeParrainage?: string | null): string {
  return codeParrainage ? `${message}\n\n${blocParrainageWhatsapp(codeParrainage)}` : message;
}

/** Lien « cliquer pour discuter » wa.me avec le message déjà écrit (marche même si le client n'a pas enregistré le numéro du restaurant). */
export function lienWhatsappPrerempli(telephone: string, texte: string): string {
  return `https://wa.me/${formaterTelephonePourWhatsapp(telephone)}?text=${encodeURIComponent(texte)}`;
}
