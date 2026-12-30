import { dateMayotteIso } from "@/lib/commande-publique/creneau";
import { montantParCanette, offreCanetteActive } from "@/lib/commande-publique/offre-canette";
import { formaterTelephonePourWhatsapp } from "@/lib/telephone";
import { blocParrainageWhatsapp } from "@/lib/parrainage-textes";

/**
 * Messages WhatsApp envoyés (à la main, un clic) par l'équipe au moment de remettre une commande.
 * Règles (patron, 2026-11-29, révisées le 2026-12-05) :
 *  - Livraison : le LIVREUR l'envoie à son départ, jamais à l'étape « prête ».
 *  - Sur place / à emporter : la CAISSIÈRE l'envoie à l'étape « prête », pour TOUTES les commandes (avant : hors site seulement).
 *  - Commande passée HORS site (caisse, téléphone) : UNE SEULE invitation à commander sur le site, JAMAIS de parrainage.
 *  - Commande passée SUR le site : le parrainage seulement (ni invitation ni astuce), et seulement pour un client déjà venu.
 *  - Messages les plus courts possible, un seul lien : le client veut manger, pas lire.
 */

/** Écart (en minutes) en dessous duquel on suggère de commander plus tôt (commande du site, livraison). */
export const ECART_ASTUCE_COMMANDER_TOT_MIN = 90;
/** Heure conseillée dans l'astuce « commande plus tôt ». */
export const HEURE_CONSEILLEE_COMMANDE = "9 h";

/** La promo principale du moment (une seule), ou null s'il n'y en a pas : à changer ICI quand l'offre change. */
export function promoPrincipaleDuMoment(jour: string = dateMayotteIso()): string | null {
  if (offreCanetteActive(jour)) return `1 canette OFFERTE dès ${montantParCanette(jour)} € payés`;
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
  return `La prochaine fois, commande sur 3sauces.fr ${avantagesSite(jour)}\n👉 https://3sauces.fr/?src=whatsapp-livraison`;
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

/**
 * Message « commande prête » (sur place / à emporter) envoyé par la caissière.
 * Commande du site : remerciement + parrainage (si le client est déjà venu). Commande hors site : une seule invitation, sans parrainage.
 */
export function construireMessagePrete(nomComplet: string, numero: number, codeParrainage?: string | null, jour?: string, depuisSite = false, lienFiche?: string | null): string {
  const debut = `${salutation(nomComplet)}, c'est 3 Sauces : ta commande ${formaterNumero(numero)} est prête ✅`;
  // Client sans compte : un seul lien, celui de sa fiche (patron, 2026-12-30).
  if (lienFiche) return `${debut}\n${blocFiche(lienFiche)}`;
  if (depuisSite) return avecParrainage(`${debut} Merci d'avoir commandé sur 3sauces.fr 🙏 À très vite !`, codeParrainage);
  return `${debut} On t'attend !\nPetit conseil d'ami : sur 3sauces.fr, tu peux commander à l'avance, et ton plat est prêt à ton arrivée, sans attendre 😉\n${avantagesSite(jour)}\n👉 https://3sauces.fr/?src=whatsapp-prete`;
}

/** Invitation à finir sa fiche, pour un client qui n'a pas encore de compte. */
export function blocFiche(lien: string): string {
  return `Termine ta fiche pour activer ton compte et profiter de tes points de fidélité 👉 ${lien}`;
}

/** Ajoute le bloc de parrainage (tout client qui a déjà commandé peut parrainer) ; sans code connu, le message reste inchangé. */
export function avecParrainage(message: string, codeParrainage?: string | null): string {
  return codeParrainage ? `${message}\n\n${blocParrainageWhatsapp(codeParrainage)}` : message;
}

/** Lien « cliquer pour discuter » wa.me avec le message déjà écrit (marche même si le client n'a pas enregistré le numéro du restaurant). */
export function lienWhatsappPrerempli(telephone: string, texte: string): string {
  return `https://wa.me/${formaterTelephonePourWhatsapp(telephone)}?text=${encodeURIComponent(texte)}`;
}
