import { debutTranche, phraseTranche } from "@/lib/commande-publique/creneaux-fermes";
import { ViderPanier } from "@/components/commande-publique/vider-panier";
import Link from "next/link";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import { FooterLegal } from "@/components/legal/footer-legal";
import { dateMayotteIso } from "@/lib/commande-publique/creneau";
import { LIBELLE_FIN_OFFRE_CANETTE, montantParCanette, offreCanetteActive, offreCanetteComptoirActive } from "@/lib/commande-publique/offre-canette";
import { estPremiereCommande, obtenirCodesParrainageClientsConnus } from "@/lib/parrainage";
import { planAccesPourNouveauxActif } from "@/lib/commande-publique/plan-acces-nouveaux";
import { PlanAcces } from "@/components/commande-publique/plan-acces";
import { messageInvitationAmi } from "@/lib/parrainage-textes";
import { compterTamponsDisponibles } from "@/lib/fidelite/tampons";
import { MONTANT_RECOMPENSE, NB_TAMPONS_RECOMPENSE, calculerProgressionCommande, formaterEuros, progressionTampons } from "@/lib/fidelite/regles";

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/** Heure seule si le retrait est aujourd'hui, "le lundi 22 septembre à 12h30" sinon (commande à l'avance). */
function formaterHeureSouhaitee(iso: string): string {
  const jourMayotte = new Intl.DateTimeFormat("fr-CA", { timeZone: "Indian/Mayotte" }).format(new Date(iso));
  const heure = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Indian/Mayotte",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));

  if (jourMayotte === dateMayotteIso()) return `à ${heure}`;

  const jour = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Indian/Mayotte",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(iso));
  return `le ${jour} à ${heure}`;
}

interface CommandeConfirmeePageProps {
  searchParams: Promise<{ canal?: string; heure?: string; commande?: string; paiement?: string }>;
}

export default async function CommandeConfirmeePage({ searchParams }: CommandeConfirmeePageProps) {
  const { canal, heure, commande, paiement } = await searchParams;
  const estLivraison = canal === "livraison";

  // Lecture systématique en base (paiement_statut ET heure_souhaitee) dès
  // qu'on a l'id de la commande — jamais confiance dans les seuls paramètres
  // d'URL, qui ne transportaient d'ailleurs jamais l'heure pour le retour
  // Stripe. Pour le paiement, la mise à jour autoritaire de paiement_statut
  // vient du webhook, jamais de ce simple retour de redirection — l'ordre
  // d'arrivée entre les deux n'est jamais garanti.
  let paiementConfirme: boolean | null = null;
  let libelleHeure: string | null = heure ?? null;
  let messagesPoints: string[] = [];
  let messageParrainage: string | null = null;
  let rappelCanette: string | null = null;
  let messageInvitation: string | null = null;
  let afficherPlan = false;
  let validerEspace = false;
  if (commande) {
    const supabase = createServiceSupabaseClient();
    const { data } = await supabase
      .from("commandes")
      .select("paiement_statut, heure_souhaitee, montant, client_telephone, points_credites_le, created_at")
      .eq("id", commande)
      .maybeSingle();
    if (paiement === "stripe") {
      paiementConfirme = data?.paiement_statut === "paye";
    }
    if (data?.heure_souhaitee) {
      libelleHeure = formaterHeureSouhaitee(data.heure_souhaitee);
      if (estLivraison) {
        const heureMayotte = new Intl.DateTimeFormat("fr-FR", { timeZone: "Indian/Mayotte", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
          new Date(data.heure_souhaitee)
        );
        // « à 11h30 » / « le lundi … à 11:30 » devient « … entre 11h30 et 12h ». La fin de service (15h) appartient au dernier créneau.
        libelleHeure = libelleHeure.replace(/à \d{2}[:h]\d{2}$/, phraseTranche(debutTranche(heureMayotte, "15:00")));
      }
    }

    // Points de fidélité : gagnés (si le paiement est déjà passé) ou à venir (dès qu'il est payé), et solde actuel.
    if (data?.client_telephone) {
      const [{ data: client }, solde] = await Promise.all([
        supabase.from("clients").select("montant_cumule").eq("telephone", data.client_telephone).maybeSingle(),
        compterTamponsDisponibles(supabase, data.client_telephone),
      ]);
      if (client) {
        const net = Number(data.montant);
        const cumul = client.montant_cumule ?? 0;
        // Les points sont crédités le lendemain, une fois la commande livrée ou remise et payée : tant que ce n'est pas fait, le compteur ne les contient pas.
        const payee = data.points_credites_le !== null;
        const avant = payee ? (((cumul - net) % 100) + 100) % 100 : cumul;
        const gagnes = calculerProgressionCommande(net, avant, solde.nombre, 0).tamponsGagnes;
        const totalPoints = progressionTampons(cumul, solde.nombre);
        const manque = NB_TAMPONS_RECOMPENSE - (Math.floor(cumul / MONTANT_RECOMPENSE) % NB_TAMPONS_RECOMPENSE);
        const lignes: string[] = [];
        if (payee) {
          lignes.push(
            gagnes > 0
              ? `🎁 Tu viens de gagner ${pluriel(gagnes, "point")} de fidélité. Tu en as maintenant ${totalPoints}.`
              : totalPoints > 0
                ? `🎁 Tu as ${pluriel(totalPoints, "point")} de fidélité. Plus que ${formaterEuros(MONTANT_RECOMPENSE - (cumul % MONTANT_RECOMPENSE))} pour le prochain.`
                : `🎁 Plus que ${formaterEuros(MONTANT_RECOMPENSE - (cumul % MONTANT_RECOMPENSE))} pour gagner ton premier point de fidélité.`
          );
        } else {
          lignes.push(
            gagnes > 0
              ? `🎁 Cette commande te rapportera ${pluriel(gagnes, "point")} de fidélité, ajouté${gagnes > 1 ? "s" : ""} demain, une fois ta commande confirmée. Tu en as ${totalPoints} aujourd'hui.`
              : totalPoints > 0
                ? `🎁 Tu as ${pluriel(totalPoints, "point")} de fidélité. Plus que ${formaterEuros(MONTANT_RECOMPENSE - (cumul % MONTANT_RECOMPENSE))} pour le prochain.`
                : `🎁 Plus que ${formaterEuros(MONTANT_RECOMPENSE - (cumul % MONTANT_RECOMPENSE))} pour gagner ton premier point de fidélité.`
          );
        }
        lignes.push(
          solde.nombre > 0
            ? `🎉 Tu as ${solde.nombre * MONTANT_RECOMPENSE} € de récompense disponible : utilise-la sur ta prochaine commande.`
            : `Encore ${pluriel(manque, "point")} de fidélité pour avoir ${MONTANT_RECOMPENSE} € de récompense.`
        );
        messagesPoints = lignes;
      }
    }

    // Espace client : le lien de validation est dans l'e-mail de confirmation, tant que le client n'a pas de mot de passe.
    if (data?.client_telephone) {
      const { data: fiche } = await supabase.from("clients").select("email, mot_de_passe_hash").eq("telephone", data.client_telephone).maybeSingle();
      validerEspace = !!fiche?.email && !fiche.mot_de_passe_hash;
    }

    // Rappel de la canette offerte : seulement si cette commande n'en a pas donné (sous le seuil de l'offre) et que l'offre est en cours.
    if (data && Number(data.montant) < montantParCanette(dateMayotteIso()) && offreCanetteActive(dateMayotteIso())) {
      rappelCanette = offreCanetteComptoirActive(dateMayotteIso())
        ? `🎁 Pour ta prochaine commande : dès ${montantParCanette(dateMayotteIso())} € d'achat, 1 canette offerte, au restaurant ou sur 3sauces.fr, jusqu'au ${LIBELLE_FIN_OFFRE_CANETTE}.`
        : `🎁 Pour ta prochaine commande : dès ${montantParCanette(dateMayotteIso())} € d'achat sur 3sauces.fr, 1 canette offerte, jusqu'au ${LIBELLE_FIN_OFFRE_CANETTE}.`;
    }

    // Plan d'accès : montré automatiquement à tout nouveau client (1re commande, tout canal) pendant la période prévue.
    if (data?.client_telephone && planAccesPourNouveauxActif(dateMayotteIso())) {
      try {
        afficherPlan = await estPremiereCommande(data.client_telephone, data.created_at);
      } catch {
        afficherPlan = false;
      }
    }

    // Invitation à parrainer : seulement pour un client déjà venu avant cette commande (jamais le jour de sa 1re commande).
    if (data?.client_telephone) {
      try {
        const codes = await obtenirCodesParrainageClientsConnus([{ telephone: data.client_telephone, creeLe: data.created_at }]);
        const code = [...codes.values()][0];
        if (code) messageInvitation = messageInvitationAmi(code);
      } catch {
        messageInvitation = null;
      }
    }

    // Parrainage : cette commande est celle d'un ami invité (points de fidélité doublés sur sa 1re commande payée de 10 € ou plus).
    try {
      const { data: parrainage } = await supabase.from("parrainages").select("statut, parrain_telephone").eq("commande_id", commande).maybeSingle();
      if (parrainage) {
        const { data: parrain } = await supabase.from("clients").select("prenom").eq("telephone", parrainage.parrain_telephone).maybeSingle();
        const prenomParrain = parrain?.prenom?.trim().split(/\s+/)[0];
        const merci = prenomParrain ? ` Bienvenue chez 3 Sauces, grâce à ${prenomParrain} !` : " Bienvenue chez 3 Sauces, grâce à ton parrain !";
        messageParrainage =
          parrainage.statut === "recompense"
            ? `🤝 Tes points de fidélité sont doublés sur cette 1ʳᵉ commande : ils sont ajoutés à ton compte.${merci}`
            : `🤝 Tes points de fidélité sont doublés sur cette 1ʳᵉ commande : ils seront ajoutés demain, une fois ta commande confirmée.${merci}`;
      }
    } catch {
      messageParrainage = null;
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-8 text-center">
      {commande && <ViderPanier />}
      <p className="text-4xl">{paiementConfirme === false ? "⏳" : "✅"}</p>
      <h1 className="text-2xl font-bold">Votre commande est bien reçue</h1>
      {libelleHeure && (
        <p className="text-lg text-gray-300">
          {estLivraison ? `Vous serez livré ${libelleHeure}.` : `Vous pourrez récupérer votre commande ${libelleHeure}.`}
        </p>
      )}
      {paiementConfirme === true && <p className="text-sm text-gray-700">Paiement en ligne reçu, commande confirmée.</p>}
      {paiementConfirme === false && (
        <p className="text-sm text-gray-700">
          Paiement en cours de confirmation — cela prend en général quelques secondes. Recharge cette page pour voir
          la confirmation.
        </p>
      )}
      {paiementConfirme === null && (
        <p className="text-sm text-gray-700">
          Paiement en espèces ou par carte, à la {estLivraison ? "livraison" : "prise en main"}.
        </p>
      )}
      {messagesPoints.length > 0 && (
        <div className="max-w-sm space-y-1 rounded-lg border border-green-700 bg-green-50 p-3 text-sm text-gray-900">
          {messagesPoints.map((m) => (
            <p key={m} className="font-semibold">
              {m}
            </p>
          ))}
        </div>
      )}
      {validerEspace && (
        <div className="max-w-sm rounded-lg border border-[#8B2020] bg-red-50 p-3 text-sm text-gray-900">
          <p className="font-extrabold">🔒 Valide ton espace 3 Sauces</p>
          <p className="mt-1 font-semibold">Pour ta sécurité, clique sur le bouton « Valider mon espace » dans l&apos;e-mail de confirmation que tu viens de recevoir. Ça protège tes points de fidélité.</p>
        </div>
      )}
      {messageParrainage && (
        <div className="max-w-sm rounded-lg border border-[#0F8B9B] bg-teal-50 p-3 text-sm font-semibold text-gray-900">{messageParrainage}</div>
      )}
      {rappelCanette && (
        <div className="max-w-sm rounded-lg border border-[#F2A53B] bg-amber-50 p-3 text-sm font-semibold text-gray-900">{rappelCanette}</div>
      )}
      {messageInvitation && (
        <div className="max-w-sm space-y-2 rounded-lg border border-[#0F8B9B] bg-teal-50 p-3 text-sm text-gray-900">
          <p className="font-semibold">🤝 Parraine un(e) ami(e) : il a ses points de fidélité doublés sur sa 1ʳᵉ commande, et toi tu gagnes 1 point de fidélité.</p>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(messageInvitation)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="block rounded-lg bg-[#2D5A27] px-3 py-2.5 text-center text-sm font-extrabold text-white"
          >
            Inviter un(e) ami(e) sur WhatsApp
          </a>
        </div>
      )}
      {afficherPlan && <PlanAcces />}
      <Link href="/commander" className="mt-4 rounded bg-white px-4 py-2 text-sm font-semibold text-black">
        Nouvelle commande
      </Link>
      <FooterLegal />
    </main>
  );
}
