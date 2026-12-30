import type { Metadata } from "next";
import { chargerFiche } from "@/lib/compte/fiche";
import { FicheApp } from "@/components/compte/fiche-app";
import { formaterTelephoneAffichage } from "@/lib/telephone";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Termine ta fiche — 3 Sauces",
  robots: { index: false },
};

export default async function FichePage({ searchParams }: { searchParams: Promise<{ j?: string }> }) {
  const { j } = await searchParams;
  const fiche = typeof j === "string" ? await chargerFiche(j) : null;
  return (
    <main className="min-h-screen bg-[#F5F0E8] px-4 py-8">
      <div className="mx-auto max-w-lg">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-3sauces-fond-clair.png" alt="3 Sauces" className="mx-auto mb-4 h-14 w-auto" />
        {fiche && fiche !== "compte" && j ? (
          <FicheApp jeton={j} telephone={formaterTelephoneAffichage(fiche.telephone)} prenomInitial={fiche.prenom} nomInitial={fiche.nom} profilInitial={fiche.profil} demanderEmail={!fiche.emailDejaConfirme} />
        ) : (
          <div className="rounded-xl bg-white p-6 text-center shadow">
            <p className="text-lg font-bold text-black">{fiche === "compte" ? "Ton compte est déjà activé ✅" : "Ce lien n'est plus valable"}</p>
            <a href="/compte" className="mt-4 inline-block rounded-lg bg-[#8B2020] px-5 py-3 font-bold text-white">
              Aller à mon espace
            </a>
          </div>
        )}
      </div>
    </main>
  );
}
