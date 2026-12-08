"use client";

import { useEffect } from "react";

/** Vide le panier mémorisé dans le navigateur : à afficher sur la page de confirmation d'une commande payée en ligne. */
export function ViderPanier() {
  useEffect(() => {
    try {
      sessionStorage.removeItem("3sauces_nouvelle_commande_panier");
      sessionStorage.removeItem("3sauces_commande_panier");
      localStorage.removeItem("3sauces_panier_avant_paiement");
    } catch {
      /* stockage indisponible : rien à vider */
    }
  }, []);
  return null;
}
