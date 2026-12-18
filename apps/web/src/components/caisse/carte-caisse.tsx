"use client";

import { useState } from "react";
import { CarteApp } from "@/components/patron/carte-app";
import { ProduitsView } from "@/components/equipe/produits-view";
import type { ProduitAdmin } from "@/lib/patron/produits-types";
import type { OptionAdmin } from "@/lib/patron/options-types";

interface CarteCaisseProps {
  /** Fournis pour le patron : même carte complète que /patron (parfums, viandes, sauces compris). */
  produits?: ProduitAdmin[];
  options?: { viandes: OptionAdmin[]; sauces: OptionAdmin[]; saveurs: OptionAdmin[]; parfums2l: OptionAdmin[] };
}

/**
 * « Carte » de la caisse : la même carte que /patron, repliée par défaut pour laisser la place à la prise de
 * commande. Sans données serveur (droit « produits » seul), les produits sont chargés à l'ouverture et les
 * listes de choix restent réservées au patron.
 */
export function CarteCaisse({ produits, options }: CarteCaisseProps) {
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
      {ouverte && (produits ? <CarteApp produitsInitiaux={produits} options={options} /> : <ProduitsView />)}
    </div>
  );
}
