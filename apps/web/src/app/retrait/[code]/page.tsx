import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/get-session";
import { PinPad } from "@/components/auth/pin-pad";
import { lireCommandePourRetrait, retraitEstFinalise } from "@/lib/retrait/commande-retrait";
import { ScanRetraitApp } from "@/components/equipe/scan-retrait-app";

export const metadata: Metadata = {
  title: "Remise de commande — 3 Sauces",
};

/** QR du bon de cuisine (sur place / à emporter) : la caissière scanne, voit la commande et ce qu'il faut encaisser, puis la remet d'un geste. */
export default async function RetraitPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;

  // Un client qui scanne le QR après la remise (ou si la commande est annulée) est envoyé sur la page de ses points de fidélité,
  // sans aucune information de commande ni champ de code.
  if (await retraitEstFinalise(code)) {
    redirect(`https://3sauces.fr/fidelite/voir?code=${code}`);
  }

  const session = await getSession();
  if (!session) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-white p-8">
        <PinPad titre="Remise — Code personnel" />
      </main>
    );
  }
  const autorise = session.role === "patron" || session.rolesMetier.some((r) => r === "cuisine" || r === "comptoir");
  if (!autorise) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-white p-8 text-center">
        <p className="text-xl font-bold text-gray-800">Ce compte ne peut pas remettre une commande.</p>
      </main>
    );
  }

  const commande = await lireCommandePourRetrait(code);
  if (!commande) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-white p-8 text-center">
        <p className="text-2xl font-extrabold text-red-700">Ticket introuvable</p>
      </main>
    );
  }
  return (
    <main className="min-h-screen bg-white p-4">
      <ScanRetraitApp code={code} commande={commande} />
    </main>
  );
}
