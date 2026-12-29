import type { Metadata } from "next";
import Link from "next/link";
import { nombreDevisNonSoldes } from "@/lib/devis/devis";
import { requireRole } from "@/lib/auth/get-session";
import { PinPad } from "@/components/auth/pin-pad";
import { LogoutButton } from "@/components/auth/logout-button";
import { ActiviteAppareil } from "@/components/auth/activite-appareil";
import { CaisseApp } from "@/components/caisse/caisse-app";
import { RappelFondsCaisse } from "@/components/caisse/rappel-fonds-caisse";
import {
  produitsCaisse,
  viandesCaisse,
  saucesCaisse,
  saveursCaisse,
  parfums2lCaisse,
  parametresCaisse,
} from "@/lib/caisse/catalogue-cache";
import { compterLivraisonsAEncaisser } from "@/lib/encaissements-livraison";
import { compterCommandesActives } from "@/lib/cuisine/commandes";
import { chargerCommandePourModification } from "@/lib/caisse/modification";
import { chargerCaisseOuverte, chargerEtatSite, chargerLivraisonActive } from "@/lib/patron/parametres";
import { chargerLieuxDesactives } from "@/lib/commande-publique/lieux-desactives";
import { EtatSiteApp } from "@/components/patron/etat-site-app";
import { EtatCaisseApp } from "@/components/patron/etat-caisse-app";
import { LivraisonActiveApp } from "@/components/patron/livraison-active-app";
import { listerProduitsAdmin } from "@/lib/patron/produits";
import { listerOptionsAdmin } from "@/lib/patron/options";
import { CarteCaisse } from "@/components/caisse/carte-caisse";

export const metadata: Metadata = {
  title: "Caisse — 3 Sauces",
};

interface CaissePageProps {
  searchParams: Promise<{ modifier?: string }>;
}

export default async function CaissePage({ searchParams }: CaissePageProps) {
  const session = await requireRole(["employe"]);

  if (!session) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F5F0E8] p-8">
        <PinPad role="employe" titre="Caisse — Code employé" />
      </main>
    );
  }

  const { modifier } = await searchParams;
  const nbDevis = await nombreDevisNonSoldes().catch(() => 0);

  const [produits, viandes, sauces, saveurs, parfums2l, parametres, nbLivraisonsAEncaisser, nbCommandesActives, modification, caisseOuverte, siteOuvert, livraisonActive, lieuxDesactives] =
    await Promise.all([
      produitsCaisse(),
      viandesCaisse(),
      saucesCaisse(),
      saveursCaisse(),
      parfums2lCaisse(),
      parametresCaisse(),
      compterLivraisonsAEncaisser(),
      compterCommandesActives(),
      modifier ? chargerCommandePourModification(modifier) : Promise.resolve(null),
      chargerCaisseOuverte(),
      chargerEtatSite().catch(() => true),
      chargerLivraisonActive().catch(() => true),
      chargerLieuxDesactives().catch(() => [] as string[]),
    ]);

  // Carte complète (comme /patron) pour toute personne connectée à la caisse (demande du patron, 2026-12-24).
  const carte =
    !modification?.commande
      ? await Promise.all([
          listerProduitsAdmin(),
          listerOptionsAdmin("viandes"),
          listerOptionsAdmin("sauces"),
          listerOptionsAdmin("saveurs"),
          listerOptionsAdmin("parfums2l"),
        ]).catch(() => null)
      : null;

  if (modifier && modification?.erreur) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F5F0E8] p-8">
        <div className="max-w-md rounded-lg border border-red-200 bg-white p-6 text-center shadow-sm">
          <p className="font-semibold text-red-700">{modification.erreur}</p>
          <Link
            href="/commandes"
            className="mt-4 inline-block rounded bg-[#8B2020] px-4 py-2 text-sm font-semibold text-white"
          >
            Retour aux commandes
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#F5F0E8] p-8">
      <ActiviteAppareil />
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-900">Caisse — 3 Sauces</h1>
        <div className="flex items-center gap-3">
          <Link
            href="/commandes"
            className="flex items-center gap-2 rounded bg-[#2D5A27] px-4 py-2 text-sm font-semibold text-white shadow-sm"
          >
            Commandes en cuisine
            {nbCommandesActives > 0 && (
              <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-[#2D5A27]">
                {nbCommandesActives}
              </span>
            )}
          </Link>
          <Link href="/caisse/devis" className="flex items-center gap-2 rounded bg-[#8B2020] px-4 py-2 text-sm font-semibold text-white shadow-sm">
            Devis
            {nbDevis > 0 && <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-[#8B2020]">{nbDevis}</span>}
          </Link>
          <Link
            href="/caisse/tiroir"
            className="rounded bg-gray-700 px-4 py-2 text-sm font-semibold text-white shadow-sm"
          >
            Tiroir-caisse
          </Link>
          <Link
            href="/caisse/encaissements"
            className="flex items-center gap-2 rounded bg-[#8B2020] px-4 py-2 text-sm font-semibold text-white shadow-sm"
          >
            Encaissements
            {nbLivraisonsAEncaisser > 0 && (
              <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-[#8B2020]">
                {nbLivraisonsAEncaisser}
              </span>
            )}
          </Link>
          <LogoutButton />
        </div>
      </div>
      <p className="mt-1 mb-6 text-sm text-gray-600">
        Prise de commande. Le stock/approvisionnement arrive avec le Module 3.
      </p>
      <RappelFondsCaisse />
      {!modification?.commande && (
        <>
          <div className="mb-4 flex flex-col gap-3 sm:flex-row">
            <div className="flex-1">
              <EtatSiteApp ouvertInitial={siteOuvert} />
            </div>
            <div className="flex-1">
              <LivraisonActiveApp actifInitial={livraisonActive} lieuxDesactivesInitiaux={lieuxDesactives} />
            </div>
            <div className="flex-1">
              <EtatCaisseApp ouverteInitiale={caisseOuverte} />
            </div>
          </div>
          <CarteCaisse
            produits={carte?.[0]}
            options={carte ? { viandes: carte[1], sauces: carte[2], saveurs: carte[3], parfums2l: carte[4] } : undefined}
          />
        </>
      )}
      {!caisseOuverte && !modification?.commande ? (
        <div className="rounded-lg border-2 border-[#8B2020] bg-white p-6 text-center">
          <p className="text-lg font-bold text-[#8B2020]">Caisse fermée</p>
          <p className="mt-2 text-sm text-gray-700">
            Aucune nouvelle vente. Les commandes en cuisine et les encaissements restent accessibles ci-dessus. La caisse
            se rouvre depuis l’espace Patron ou Équipe.
          </p>
        </div>
      ) : (
        <CaisseApp
          produits={produits}
          viandes={viandes}
          sauces={sauces}
          saveurs={saveurs}
          parfums2l={parfums2l}
          parametres={parametres}
          nomEmploye={session.nom}
          commandeExistante={modification?.commande ?? null}
        />
      )}
    </main>
  );
}
