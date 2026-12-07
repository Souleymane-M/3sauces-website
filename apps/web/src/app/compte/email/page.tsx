import type { Metadata } from "next";
import { confirmerChangementEmail } from "@/lib/compte/compte";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Nouvel e-mail — 3 Sauces",
  robots: { index: false },
};

/** Lien reçu au nouvel e-mail : confirme le changement. */
export default async function ConfirmerEmailPage({ searchParams }: { searchParams: Promise<{ jeton?: string }> }) {
  const { jeton } = await searchParams;
  const telephone = typeof jeton === "string" ? await confirmerChangementEmail(jeton) : null;
  return (
    <main className="min-h-screen bg-[#F5F0E8] px-4 py-8">
      <div className="mx-auto max-w-lg rounded-xl bg-white p-6 text-center shadow">
        {telephone ? (
          <>
            <p className="text-4xl">✅</p>
            <p className="mt-2 text-xl font-extrabold text-black">Ton nouvel e-mail est confirmé</p>
            <p className="mt-2 text-sm text-gray-700">Tes prochains e-mails arriveront à cette adresse.</p>
          </>
        ) : (
          <>
            <p className="text-lg font-bold text-black">Ce lien n&apos;est plus valable</p>
            <p className="mt-2 text-sm text-gray-700">Il a peut-être déjà servi ou expiré. Refais la demande depuis ton espace.</p>
          </>
        )}
        <a href="/compte" className="mt-4 inline-block rounded-lg bg-[#8B2020] px-5 py-3 font-bold text-white">
          Mon espace 3 Sauces
        </a>
      </div>
    </main>
  );
}
