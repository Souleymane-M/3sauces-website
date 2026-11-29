/** Textes du parrainage (sans code serveur : lus par le site, la page d'invitation et les messages WhatsApp). */

export const URL_SITE_PARRAINAGE = "https://3sauces.fr";

/** Lien que le parrain partage : il ouvre le site avec le bandeau « {prénom} t'invite ». */
export function lienFilleul(code: string): string {
  return `${URL_SITE_PARRAINAGE}/?parrain=${code}`;
}

/** Page « Invite un(e) ami(e) » du parrain, envoyée dans les messages WhatsApp de l'équipe. */
export function lienPageInvitation(code: string): string {
  return `${URL_SITE_PARRAINAGE}/inviter/${code}`;
}

/** Message prêt à envoyer par le parrain à son ami, dans ses propres mots. */
export function messageInvitationAmi(code: string): string {
  return `Salut ! Je commande chez 3 Sauces à Iloni : tacos, barquettes, grillades, en livraison ou à emporter 🌮\nPasse ta 1ʳᵉ commande sur 3sauces.fr avec mon lien : tes points de fidélité sont DOUBLÉS sur ta 1ʳᵉ commande, et j'en gagne aussi 🎁\n👉 ${lienFilleul(code)}`;
}

/** Bloc de parrainage ajouté aux messages WhatsApp de l'équipe (livreur au départ, caissière à l'étape « prête »). */
export function blocParrainageWhatsapp(code: string): string {
  return `🤝 PARRAINE UN(E) AMI(E) : VOUS GAGNEZ TOUS LES DEUX !\n🎁 Ton ami(e) : points de fidélité DOUBLÉS sur sa 1ʳᵉ commande\n🎁 Toi : 1 point de fidélité pour chaque ami(e) qui commande\n(10 points de fidélité = 10 € offerts)\n👉 Invite quelqu'un en 1 clic : ${lienPageInvitation(code)}`;
}
