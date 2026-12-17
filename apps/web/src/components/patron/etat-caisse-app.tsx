"use client";

import { useState } from "react";

interface EtatCaisseAppProps {
  ouverteInitiale: boolean;
  onChange?: (ouverte: boolean) => void;
}

/** Interrupteur "caisse ouverte/fermée" — même bascule optimiste qu'EtatSiteApp. */
export function EtatCaisseApp({ ouverteInitiale, onChange }: EtatCaisseAppProps) {
  const [ouverte, setOuverte] = useState(ouverteInitiale);
  const [erreur, setErreur] = useState<string | null>(null);

  async function basculer() {
    setErreur(null);
    const nouvelEtat = !ouverte;
    setOuverte(nouvelEtat);

    const reponse = await fetch("/api/patron/caisse", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ouverte: nouvelEtat }),
    }).catch(() => null);
    if (!reponse || !reponse.ok) {
      setOuverte(!nouvelEtat);
      const data = reponse ? await reponse.json().catch(() => ({})) : {};
      setErreur(data.error ?? "Échec de la mise à jour.");
      return;
    }
    onChange?.(nouvelEtat);
  }

  return (
    <div
      className={`flex items-center justify-between gap-3 rounded-lg border p-4 ${
        ouverte ? "border-green-700 bg-green-950/30" : "border-red-700 bg-red-950/30"
      }`}
    >
      <div>
        <div className="font-semibold text-white">{ouverte ? "Caisse ouverte" : "Caisse fermée"}</div>
        <p className="text-xs text-gray-400">
          {ouverte
            ? "Les ventes au comptoir sont possibles."
            : "Aucune nouvelle vente. Les commandes en cours restent encaissables."}
        </p>
        {erreur && <p className="mt-1 text-xs text-orange-400">{erreur}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={ouverte}
        aria-label="Caisse"
        onClick={basculer}
        className={`relative h-7 w-14 shrink-0 rounded-full transition-colors ${ouverte ? "bg-green-600" : "bg-gray-600"}`}
      >
        <span
          className={`absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white transition-transform ${
            ouverte ? "translate-x-7" : "translate-x-0"
          }`}
        />
      </button>
    </div>
  );
}
