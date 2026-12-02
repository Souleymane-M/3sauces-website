import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/get-session";
import { PinPad } from "@/components/auth/pin-pad";
import { lireEtatScan, commandeDuQrCodeEstFinalisee, lireStatutParQr } from "@/lib/livreur/commandes";
import { ScanPreteApp } from "@/components/livreur/scan-prete-app";
import { ScanLivraisonApp } from "@/components/livreur/scan-livraison-app";

export const metadata: Metadata = {
  title: "Scan livraison — 3 Sauces",
};

export default async function ScanLivraisonPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;

  // Avant même de proposer le PIN livreur : le client scanne son reçu une
  // fois la commande déjà livrée/remise/annulée bien plus souvent qu'un
  // livreur ne scanne un ticket légitime. Redirection sans aucun rendu
  // interne, aucune information de commande, aucun champ PIN — vers la
  // page "voir mes tampons" plutôt que l'accueil générique (demande
  // explicite du patron, 2026-10-21) : elle reconnaît le client par cette
  // livraison précise et, si son email n'est pas encore connu, le lui
  // demande pour débloquer l'accès — objectif : récupérer le maximum
  // d'emails au moment le plus naturel, juste après la livraison.
  if (await commandeDuQrCodeEstFinalisee(code)) {
    redirect(`https://3sauces.fr/fidelite/voir?code=${code}`);
  }

  const session = await getSession();

  // Connexion unifiée (sans choix de rôle) : le livreur ET la cuisine / le comptoir flashent le même QR, chacun avec son code personnel.
  if (!session) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-white p-8">
        <PinPad titre="Scan ticket — Code personnel" />
      </main>
    );
  }

  // Quel geste proposer ? Le livreur prend / livre ; la cuisine et le comptoir marquent « prête » (un seul geste, automatique) ;
  // le patron (qui peut tout faire) voit « prête » tant que la commande n'est pas prête, puis l'écran du livreur.
  let flux: "livreur" | "prete" | "refus" = "refus";
  if (session.role === "livreur") {
    flux = "livreur";
  } else if (session.role === "patron") {
    const statut = await lireStatutParQr(code);
    flux = statut && (statut.statut === "en_attente" || statut.statut === "en_preparation") ? "prete" : "livreur";
  } else if (session.rolesMetier.some((r) => r === "cuisine" || r === "comptoir")) {
    flux = "prete";
  }

  if (flux === "refus") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-white p-8 text-center">
        <p className="text-xl font-bold text-gray-800">Ce compte ne peut pas utiliser le scan de ticket.</p>
      </main>
    );
  }

  if (flux === "prete") {
    return (
      <main className="min-h-screen bg-white p-4">
        <ScanPreteApp qrCode={code} />
      </main>
    );
  }

  const etat = await lireEtatScan(code, session.profilId);

  return (
    <main className="min-h-screen bg-white p-4">
      <ScanLivraisonApp qrCode={code} etatInitial={etat} />
    </main>
  );
}
