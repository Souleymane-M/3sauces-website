"use client";

import { useState } from "react";

import { CreneauxLivraisonApp } from "./creneaux-livraison-app";
import { LIEUX_PRINCIPAUX, PLAGES, VILLAGES } from "@/lib/commande-publique/lieux-livraison";

interface LivraisonActiveAppProps {
  actifInitial: boolean;
  /** Ids des lieux de livraison coupés un par un. */
  lieuxDesactivesInitiaux?: string[];
}

/**
 * Interrupteur "livraison activée/désactivée" — distinct de EtatSiteApp
 * (qui coupe tout le site) : permet de couper uniquement le canal
 * livraison, par ex. si aucun livreur n'est disponible, sans toucher au
 * retrait sur place/à emporter. Bascule optimiste, même pattern que
 * EtatSiteApp.
 */
export function LivraisonActiveApp({ actifInitial, lieuxDesactivesInitiaux = [] }: LivraisonActiveAppProps) {
  const [actif, setActif] = useState(actifInitial);
  const [desactives, setDesactives] = useState<string[]>(lieuxDesactivesInitiaux);

  async function basculerLieu(lieuId: string) {
    setErreur(null);
    const etaitDesactive = desactives.includes(lieuId);
    // Bascule optimiste : on remet l'ancien état si le serveur refuse.
    setDesactives((prec) => (etaitDesactive ? prec.filter((id) => id !== lieuId) : [...prec, lieuId]));
    const reponse = await fetch("/api/patron/livraison", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lieuId, actif: etaitDesactive }),
    }).catch(() => null);
    if (!reponse || !reponse.ok) {
      setDesactives((prec) => (etaitDesactive ? [...prec, lieuId] : prec.filter((id) => id !== lieuId)));
      const data = reponse ? await reponse.json().catch(() => ({})) : {};
      setErreur(data.error ?? "Échec de la mise à jour du lieu.");
    }
  }
  const [erreur, setErreur] = useState<string | null>(null);
  // Liste repliée par défaut : ouverte, elle remplissait tout l'écran du téléphone (demande du patron, 2026-12-15).
  const [lieuxOuverts, setLieuxOuverts] = useState(false);

  async function basculer() {
    setErreur(null);
    const nouvelEtat = !actif;
    setActif(nouvelEtat);

    const reponse = await fetch("/api/patron/livraison", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actif: nouvelEtat }),
    });
    if (!reponse.ok) {
      setActif(!nouvelEtat);
      const data = await reponse.json().catch(() => ({}));
      setErreur(data.error ?? "Échec de la mise à jour.");
    }
  }

  const interrupteurLieu = (id: string, nom: string) => {
    const livre = !desactives.includes(id);
    return (
      <li key={id} className="flex items-center justify-between gap-3 py-1.5">
        <span className={`text-sm ${livre ? "text-white" : "text-gray-400 line-through"}`}>{nom}</span>
        <button
          type="button"
          role="switch"
          aria-checked={livre}
          aria-label={`Livraison ${nom}`}
          onClick={() => void basculerLieu(id)}
          className={`relative h-6 w-12 shrink-0 rounded-full transition-colors ${livre ? "bg-green-600" : "bg-gray-600"}`}
        >
          <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform ${livre ? "translate-x-6" : "translate-x-0"}`} />
        </button>
      </li>
    );
  };

  return (
    <div
      className={`rounded-lg border p-4 ${actif ? "border-green-700 bg-green-950/30" : "border-red-700 bg-red-950/30"}`}
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="font-semibold text-white">{actif ? "Livraison activée" : "Livraison désactivée"}</div>
          <p className="text-xs text-gray-400">
            {actif
              ? "Les clients peuvent choisir la livraison, sur le site comme en caisse."
              : "La livraison est masquée partout — seuls sur place et à emporter restent proposés."}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={actif}
          aria-label="Livraison (interrupteur général)"
          onClick={basculer}
          className={`relative h-7 w-14 shrink-0 rounded-full transition-colors ${actif ? "bg-green-600" : "bg-gray-600"}`}
        >
          <span className={`absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white transition-transform ${actif ? "translate-x-7" : "translate-x-0"}`} />
        </button>
      </div>
      {erreur && <p className="mt-1 text-xs text-orange-400">{erreur}</p>}

      <div className={`mt-3 border-t border-gray-700 pt-2 ${actif ? "" : "opacity-50"}`}>
        <button
          type="button"
          aria-expanded={lieuxOuverts}
          onClick={() => setLieuxOuverts((o) => !o)}
          className="flex w-full items-center justify-between py-1 text-sm font-semibold text-white"
        >
          <span>Livraison par lieu</span>
          <span aria-hidden="true">{lieuxOuverts ? "▲" : "▼"}</span>
        </button>
        {desactives.length > 0 && (
          <p className="mt-1 rounded bg-red-900/50 px-2 py-1 text-xs font-bold text-red-200">
            {desactives.length} lieu{desactives.length > 1 ? "x" : ""} désactivé{desactives.length > 1 ? "s" : ""} :{" "}
            {[...LIEUX_PRINCIPAUX, ...VILLAGES, ...PLAGES].filter((l) => desactives.includes(l.id)).map((l) => l.nom).join(", ")}
          </p>
        )}
        <div className={lieuxOuverts ? "" : "hidden"}>
          <p className="mt-2 text-xs text-gray-400">Lieux principaux</p>
          <ul className="divide-y divide-gray-800">{LIEUX_PRINCIPAUX.map((l) => interrupteurLieu(l.id, l.nom))}</ul>
          <p className="mt-2 text-xs text-gray-400">Villages</p>
          <ul className="divide-y divide-gray-800">{VILLAGES.map((l) => interrupteurLieu(l.id, l.nom))}</ul>
          <p className="mt-2 text-xs text-gray-400">Plage</p>
          <ul className="divide-y divide-gray-800">{PLAGES.map((l) => interrupteurLieu(l.id, l.nom))}</ul>
          <p className="mt-2 text-xs text-gray-500">Un lieu coupé reste coupé tant que tu ne le rallumes pas. Les commandes déjà prises ne bougent pas.</p>
        </div>
      </div>
      <CreneauxLivraisonApp />
    </div>
  );
}
