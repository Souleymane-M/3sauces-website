import type { Metadata } from "next";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import { getClientConnecte } from "@/lib/compte/get-client";
import { carteDevis, lieuxDevis } from "@/lib/devis/devis";
import { DevisNouveauApp } from "@/components/devis/devis-nouveau-app";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Faire un devis — 3 Sauces" };

export default async function DevisPage() {
  const connecte = await getClientConnecte();
  const fiche = connecte
    ? (await createServiceSupabaseClient().from("clients").select("prenom, nom, email").eq("telephone", connecte.telephone).maybeSingle()).data
    : null;
  const [carte, lieux] = await Promise.all([carteDevis(), lieuxDevis()]);
  return (
    <main className="min-h-screen bg-[#F5F0E8] px-4 py-8">
      <div className="mx-auto max-w-lg">
        <DevisNouveauApp
          carte={carte}
          lieux={lieux}
          client={{ nom: [fiche?.prenom, fiche?.nom].filter(Boolean).join(" "), telephone: connecte?.telephone ?? "", email: fiche?.email ?? "" }}
          aujourdhui={new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10)}
        />
      </div>
    </main>
  );
}
