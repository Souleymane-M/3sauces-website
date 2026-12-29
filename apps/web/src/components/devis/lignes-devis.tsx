import { euros, type Devis } from "@/lib/devis/types";

/** Tableau des articles, commun au devis et à la facture. */
export function LignesDevis({ devis }: { devis: Devis }) {
  return (
    <div className="text-base text-black">
      {devis.lignes.map((l) => (
        <p key={l.produitId} className="flex justify-between gap-3 border-b border-gray-200 py-2">
          <span>{l.quantite} × {l.nom} <span className="text-sm text-gray-600">({euros(l.prix)})</span></span>
          <span className="whitespace-nowrap">{euros(l.prix * l.quantite)}</span>
        </p>
      ))}
      {devis.frais > 0 && (
        <p className="flex justify-between border-b border-gray-200 py-2"><span>Frais de livraison</span><span>{euros(devis.frais)}</span></p>
      )}
      <p className="flex justify-between py-2 text-xl font-extrabold"><span>Total</span><span>{euros(devis.total)}</span></p>
    </div>
  );
}
