import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { chargerDevis, chargerRib } from "@/lib/devis/devis";
import { DevisApp } from "@/components/devis/devis-app";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Mon devis — 3 Sauces", robots: { index: false } };

export default async function MonDevisPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ paiement?: string }> }) {
  const devis = await chargerDevis((await params).id);
  if (!devis) notFound();
  const rib = await chargerRib();
  return (
    <main className="min-h-screen bg-[#F5F0E8] px-4 py-8 print:bg-white">
      <div className="mx-auto max-w-lg">
        <DevisApp devis={devis} rib={rib} retourPaiement={(await searchParams).paiement === "ok"} />
      </div>
    </main>
  );
}
