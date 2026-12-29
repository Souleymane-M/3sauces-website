import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { chargerDevis } from "@/lib/devis/devis";
import { euros, jourLisible } from "@/lib/devis/types";
import { LignesDevis } from "@/components/devis/lignes-devis";
import { BoutonImprimer } from "@/components/devis/bouton-imprimer";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Facture — 3 Sauces", robots: { index: false } };

/** N'existe qu'une fois le devis entièrement payé. */
export default async function FacturePage({ params }: { params: Promise<{ id: string }> }) {
  const devis = await chargerDevis((await params).id);
  if (!devis?.factureNumero || !devis.factureLe) notFound();
  const date = new Intl.DateTimeFormat("fr-FR", { timeZone: "Indian/Mayotte", dateStyle: "long" }).format(new Date(devis.factureLe));
  return (
    <main className="min-h-screen bg-[#F5F0E8] px-4 py-8 print:bg-white print:p-0">
      <div className="mx-auto max-w-lg space-y-4 rounded-xl bg-white p-6 text-black shadow print:shadow-none">
        <div className="text-sm">
          <p className="text-lg font-extrabold">3 Sauces</p>
          <p>Moussa Soulaimana, entrepreneur individuel (EI)</p>
          <p>841 Boulevard du Soleil Levant, Iloni, Dembéni, 97660, Mayotte</p>
          <p>SIRET : 532 276 581 00040 · 06 39 63 81 78</p>
        </div>
        <div>
          <h1 className="text-2xl font-extrabold">Facture n° {String(devis.factureNumero).padStart(5, "0")}</h1>
          <p className="text-sm">Le {date} · devis n° {devis.numero}</p>
          <p className="text-sm">{devis.mode === "livraison" ? "Livraison" : "Retrait"} prévu le {jourLisible(devis.jour)} à {devis.heure}</p>
        </div>
        <p className="text-sm">Client : <strong>{devis.nom}</strong><br />{devis.email} · {devis.telephone}</p>
        <LignesDevis devis={devis} />
        <p className="font-bold">Facture acquittée : {euros(devis.paye)} payés.</p>
        <p className="text-sm">TVA non applicable, article 293 B du CGI</p>
        <BoutonImprimer />
      </div>
    </main>
  );
}
