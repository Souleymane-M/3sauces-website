"use client";

import { useEffect, useState } from "react";
import type { OptionAdmin, TypeOption } from "@/lib/patron/options-types";

/**
 * Une liste de choix proposée au client (viandes, sauces, parfums), affichée dans l'onglet « Carte » (cf. carte-app.tsx et lib/patron/options.ts).
 */
export interface CompteOptions {
  actifs: number;
  total: number;
}

export function ListeOptions({
  type,
  titre,
  optionsInitiales,
  onCompte,
}: {
  type: TypeOption;
  titre: string;
  optionsInitiales: OptionAdmin[];
  onCompte?: (compte: CompteOptions) => void;
}) {
  const [options, setOptions] = useState<OptionAdmin[]>(optionsInitiales);
  const [erreur, setErreur] = useState<string | null>(null);
  const [nouveauNom, setNouveauNom] = useState("");
  const [nouvelleUnite, setNouvelleUnite] = useState<"grammes" | "pieces">("pieces");
  const [ajoutEnCours, setAjoutEnCours] = useState(false);
  const actifs = options.filter((o) => o.actif).length;
  const total = options.length;
  useEffect(() => {
    onCompte?.({ actifs, total });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seuls les nombres comptent, pas l'identité de la fonction
  }, [actifs, total]);

  async function basculerActif(option: OptionAdmin) {
    setErreur(null);
    const nouvelActif = !option.actif;
    setOptions((precedent) => precedent.map((o) => (o.id === option.id ? { ...o, actif: nouvelActif } : o)));

    const reponse = await fetch("/api/patron/options", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, id: option.id, actif: nouvelActif }),
    });
    if (!reponse.ok) {
      setOptions((precedent) => precedent.map((o) => (o.id === option.id ? { ...o, actif: option.actif } : o)));
      const data = await reponse.json().catch(() => ({}));
      setErreur(data.error ?? "Échec de la mise à jour.");
    }
  }

  async function renommer(option: OptionAdmin, nouveauNomOption: string) {
    const nom = nouveauNomOption.trim();
    if (!nom || nom === option.nom) return;

    setErreur(null);
    const reponse = await fetch("/api/patron/options", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, id: option.id, nom }),
    });
    if (!reponse.ok) {
      const data = await reponse.json().catch(() => ({}));
      setErreur(data.error ?? "Échec du renommage.");
      return;
    }
    setOptions((precedent) => precedent.map((o) => (o.id === option.id ? { ...o, nom } : o)));
  }

  async function supprimer(option: OptionAdmin) {
    if (!confirm(`Supprimer définitivement « ${option.nom} » ?`)) return;
    setErreur(null);
    const precedents = options;
    setOptions((precedent) => precedent.filter((o) => o.id !== option.id));

    const reponse = await fetch("/api/patron/options", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, id: option.id }),
    });
    if (!reponse.ok) {
      setOptions(precedents);
      const data = await reponse.json().catch(() => ({}));
      setErreur(data.error ?? "Échec de la suppression.");
    }
  }

  async function ajouter() {
    const nom = nouveauNom.trim();
    if (!nom) {
      setErreur("Indique un nom.");
      return;
    }
    setErreur(null);
    setAjoutEnCours(true);
    try {
      const reponse = await fetch("/api/patron/options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, nom, uniteDeduction: type === "viandes" ? nouvelleUnite : undefined }),
      });
      const data = await reponse.json().catch(() => ({}));
      if (!reponse.ok) {
        setErreur(data.error ?? "Échec de la création.");
        return;
      }
      const relecture = await fetch(`/api/patron/options?type=${type}`, { cache: "no-store" });
      const relectureData = await relecture.json().catch(() => ({ options: [] }));
      setOptions(relectureData.options ?? []);
      setNouveauNom("");
    } finally {
      setAjoutEnCours(false);
    }
  }

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-bold text-gray-900">{titre}</h3>
      {erreur && <p className="text-xs text-orange-700">{erreur}</p>}
      <ul className="space-y-2">
        {options.map((option) => (
          <li key={option.id} className="flex items-center gap-2 rounded border border-gray-200 bg-white p-2">
            <input type="checkbox" className="h-5 w-5 shrink-0 accent-green-600" checked={option.actif} onChange={() => basculerActif(option)} />
            <input
              defaultValue={option.nom}
              onBlur={(e) => renommer(option, e.target.value)}
              className="min-w-0 flex-1 rounded border border-gray-300 bg-white p-1.5 text-base text-gray-900"
            />
            {option.uniteDeduction && (
              <span className="text-xs text-gray-600">
                {option.uniteDeduction === "grammes" ? "Grammes" : "Pièces"}
              </span>
            )}
            <button onClick={() => supprimer(option)} className="text-xs text-red-700 underline">
              Supprimer
            </button>
          </li>
        ))}
      </ul>

      <div className="flex items-center gap-2 rounded border border-dashed border-gray-200 bg-white p-2">
        <input
          value={nouveauNom}
          onChange={(e) => setNouveauNom(e.target.value)}
          placeholder={type === "viandes" ? "Nouvelle viande" : type === "sauces" ? "Nouvelle sauce" : "Nouveau parfum"}
          className="min-w-0 flex-1 rounded border border-gray-300 bg-white p-1.5 text-base text-gray-900"
        />
        {type === "viandes" && (
          <select
            value={nouvelleUnite}
            onChange={(e) => setNouvelleUnite(e.target.value as "grammes" | "pieces")}
            className="rounded border border-gray-300 bg-white p-1.5 text-base text-gray-900"
          >
            <option value="pieces">Pièces</option>
            <option value="grammes">Grammes</option>
          </select>
        )}
        <button
          onClick={ajouter}
          disabled={ajoutEnCours}
          className="rounded bg-[#8B2020] px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
        >
          Ajouter
        </button>
      </div>
    </div>
  );
}
