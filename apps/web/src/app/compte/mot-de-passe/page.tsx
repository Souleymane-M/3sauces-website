import type { Metadata } from "next";
import { lienMotDePasseValide } from "@/lib/compte/compte";
import { MotDePasseCompteApp } from "@/components/compte/mot-de-passe-app";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Choisir mon mot de passe — 3 Sauces",
  robots: { index: false },
};

export default async function MotDePassePage({ searchParams }: { searchParams: Promise<{ jeton?: string }> }) {
  const { jeton } = await searchParams;
  const valide = typeof jeton === "string" && (await lienMotDePasseValide(jeton));
  return (
    <main className="min-h-screen bg-[#F5F0E8] px-4 py-8">
      <div className="mx-auto max-w-lg">
        {valide && jeton ? (
          <MotDePasseCompteApp jeton={jeton} />
        ) : (
          <div className="rounded-xl bg-white p-6 text-center shadow">
            <p className="text-lg font-bold text-black">Ce lien n&apos;est plus valable</p>
            <p className="mt-2 text-sm text-gray-700">Il a peut-être déjà servi ou expiré. Tu peux en demander un nouveau.</p>
            <a href="/compte" className="mt-4 inline-block rounded-lg bg-[#8B2020] px-5 py-3 font-bold text-white">
              Retour à mon espace
            </a>
          </div>
        )}
      </div>
    </main>
  );
}
