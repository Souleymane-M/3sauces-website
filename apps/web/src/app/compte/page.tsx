import type { Metadata } from "next";
import { getClientConnecte } from "@/lib/compte/get-client";
import { chargerAccueilClient } from "@/lib/compte/compte";
import { devisDuClient } from "@/lib/devis/devis";
import { ConnexionCompteApp } from "@/components/compte/connexion-app";
import { AccueilCompteApp } from "@/components/compte/accueil-app";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Mon espace — 3 Sauces",
  robots: { index: false },
};

/** Espace client : connexion si besoin, sinon accueil (points de fidélité, commandes, re-commande). */
export default async function ComptePage() {
  const client = await getClientConnecte();
  const accueil = client ? await chargerAccueilClient(client.telephone) : null;
  // La page reste utilisable même si les devis ne sont pas encore prêts.
  const devis = client && accueil ? await devisDuClient(client.telephone).catch(() => []) : [];
  return (
    <main className="min-h-screen bg-[#F5F0E8] px-4 py-8">
      <div className="mx-auto max-w-lg">{accueil ? <AccueilCompteApp accueil={accueil} devis={devis} /> : <ConnexionCompteApp />}</div>
    </main>
  );
}
