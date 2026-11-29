import type { Metadata } from "next";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import { InviterApp } from "@/components/parrainage/inviter-app";
import { normaliserCodeParrainage, trouverParrain } from "@/lib/parrainage";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Invite un(e) ami(e) — 3 Sauces",
  robots: { index: false },
};

export default async function InviterPage({ params }: { params: Promise<{ code: string }> }) {
  const { code: brut } = await params;
  const code = normaliserCodeParrainage(brut);
  const parrain = code ? await trouverParrain(createServiceSupabaseClient(), code).catch(() => null) : null;

  if (!code || !parrain) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#F5F0E8] p-8 text-center">
        <h1 className="text-xl font-bold text-black">Ce lien n&apos;est plus valable</h1>
        <p className="text-sm text-gray-700">Retrouve ton lien d&apos;invitation dans le dernier message de 3 Sauces.</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#F5F0E8] p-4">
      <InviterApp code={code} prenom={parrain.prenom} />
    </main>
  );
}
