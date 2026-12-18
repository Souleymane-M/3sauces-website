"use client";

import { useState } from "react";
import { ProduitsView } from "@/components/equipe/produits-view";

/**
 * « Carte » de la caisse : la même carte que /patron (plats épuisés, prix, ordre), repliée par défaut pour
 * laisser la place à la prise de commande. Chargée seulement à l'ouverture.
 */
export function CarteCaisse() {
  const [ouverte, setOuverte] = useState(false);
  return (
    <div className="mb-4">
      <button
        type="button"
        aria-expanded={ouverte}
        onClick={() => setOuverte((o) => !o)}
        className="rounded border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-800 shadow-sm"
      >
        Carte (plats épuisés, prix) {ouverte ? "▲" : "▼"}
      </button>
      {ouverte && <ProduitsView />}
    </div>
  );
}
