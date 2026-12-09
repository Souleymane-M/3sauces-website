import type { Metadata } from "next";
import Image from "next/image";
import { CommandeNouvelleApp } from "@/components/commande-publique/commande-nouvelle-app";
import {
  listerProduitsPublics,
  listerViandesPubliques,
  listerSaucesPubliques,
  listerSaveursPubliques,
  listerParfums2lPublics,
} from "@/lib/commande-publique/produits";
import { chargerParametresLivraisonPublics } from "@/lib/commande-publique/parametres";
import { dateMayotteIso } from "@/lib/commande-publique/creneau";
import { messageFermeture } from "@/lib/commande-publique/fermeture";
import { messageVacancesActif, VACANCES_PLAGE, VACANCES_SAKOULI, VACANCES_SAKOULI_DEPUIS, VACANCES_TITRE } from "@/lib/commande-publique/vacances";
import { InscriptionInformation } from "@/components/commande-publique/inscription-information";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import { normaliserCodeParrainage, trouverParrain } from "@/lib/parrainage";
import { getClientConnecte } from "@/lib/compte/get-client";
import { chargerCommandeARecommander, chargerCommandeNonPayee } from "@/lib/compte/recommander";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Commander — 3 Sauces",
  description:
    "Grillades au charbon, tacos généreux, cuisine locale à Iloni/Dembéni. Commandez en ligne, sur place ou livré. Menus dès 5€. 3sauces.fr",
};

export default async function CommanderPage({ searchParams }: PageProps<"/commander">) {
  const { parrain: parrainBrut, recommander: recommanderBrut, reprendre: reprendreBrut } = await searchParams;
  // « Recommander la même chose » depuis l'espace client : seulement une commande du client connecté.
  const idRecommande = Array.isArray(recommanderBrut) ? recommanderBrut[0] : recommanderBrut;
  const clientConnecte = await getClientConnecte();
  // « Refaire ma commande » depuis l'e-mail d'un paiement non passé : sans connexion.
  const idReprise = Array.isArray(reprendreBrut) ? reprendreBrut[0] : reprendreBrut;
  const recommande = idReprise
    ? await chargerCommandeNonPayee(idReprise).catch(() => null)
    : idRecommande && clientConnecte
      ? await chargerCommandeARecommander(idRecommande, clientConnecte.telephone).catch(() => null)
      : null;
  // Lien d'un ami : on retrouve son prénom (jamais le nom ni le numéro) pour le bandeau d'accueil. Code inconnu : on l'ignore.
  const codeParrain = normaliserCodeParrainage(Array.isArray(parrainBrut) ? parrainBrut[0] : parrainBrut);
  const parrainInfo = codeParrain
    ? await trouverParrain(createServiceSupabaseClient(), codeParrain).then((p) => (p ? { code: codeParrain, prenom: p.prenom } : null)).catch(() => null)
    : null;

  // Client connecté à « Mon espace 3 Sauces » : ses coordonnées préremplissent la commande, sur n'importe quel appareil.
  const profilConnecte = clientConnecte
    ? await createServiceSupabaseClient()
        .from("clients")
        .select("telephone, prenom, nom, email, email_confirme_le")
        .eq("telephone", clientConnecte.telephone)
        .maybeSingle()
        .then(
          (r) =>
            r.data
              ? { telephone: r.data.telephone, prenom: r.data.prenom ?? "", nom: r.data.nom ?? "", email: r.data.email_confirme_le ? (r.data.email ?? "") : "" }
              : null,
          () => null
        )
    : null;

  const [produitsCatalogue, viandes, sauces, saveurs, parfums2l, parametres] = await Promise.all([
    listerProduitsPublics(),
    listerViandesPubliques(),
    listerSaucesPubliques(),
    listerSaveursPubliques(),
    listerParfums2lPublics(),
    chargerParametresLivraisonPublics(),
  ]);

  // Sauces à 0,50 € et viande à 3 € proposées sur tous les snacks de cette version (les produits « supplément » existent déjà).
  const produits = produitsCatalogue.map((p) => (p.categorie === "snacking" ? { ...p, autoriseExtras: true } : p));

  const enTete = (
    <div className="relative flex flex-col items-center gap-2 bg-[#8B2020] py-4">
      <a href="/compte" className="absolute right-3 top-3 rounded-lg border border-white/60 px-3 py-1.5 text-xs font-bold text-white">
        👤 Mon espace 3 Sauces
      </a>
      <h1>
        <Image
          src="/logo-3sauces.png"
          alt="3 Sauces"
          width={1600}
          height={800}
          priority
          className="h-auto w-44"
        />
      </h1>
      <p className="text-center text-sm font-bold tracking-wide text-white">
        GRILLADES · TACOS · CUISINE LOCALE
      </p>
      <a href="tel:0639638178" className="flex items-center gap-1.5 text-sm font-semibold text-white">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
          <path d="M6.6 10.8c1.4 2.8 3.8 5.2 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1C10.5 21 3 13.5 3 4c0-.6.4-1 1-1h3.4c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.4 0 .8-.2 1z" />
        </svg>
        06 39 63 81 78
      </a>
    </div>
  );

  if (!parametres.siteOuvert) {
    const fermeture = messageFermeture(dateMayotteIso());
    return (
      <main className="min-h-screen bg-[#F5F0E8]">
        {enTete}
        <div className="mx-auto max-w-lg space-y-2 p-8 text-center">
          <h2 className="text-2xl font-extrabold text-gray-900">{fermeture.titre}</h2>
          <p className="text-base leading-relaxed text-gray-800">{fermeture.texte}</p>
        </div>
        <div className="mx-auto max-w-lg px-4 pb-10">
          <InscriptionInformation />
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#F5F0E8]">
      {enTete}
      {messageVacancesActif(dateMayotteIso()) && (
        <div className="bg-[#FFD23F] px-4 py-2.5 text-center text-[#0B2A3A]">
          <p className="text-base font-extrabold">🏖️ {VACANCES_TITRE}</p>
          <p className="text-sm font-semibold">{VACANCES_PLAGE}</p>
          {dateMayotteIso() >= VACANCES_SAKOULI_DEPUIS && <p className="mt-1 text-sm font-extrabold">{VACANCES_SAKOULI}</p>}
        </div>
      )}
      <CommandeNouvelleApp
        produits={produits}
        viandes={viandes}
        sauces={sauces}
        saveurs={saveurs}
        parfums2l={parfums2l}
        parametres={parametres}
        parrain={parrainInfo}
        recommande={recommande}
        profilConnecte={profilConnecte}
      />
    </main>
  );
}
