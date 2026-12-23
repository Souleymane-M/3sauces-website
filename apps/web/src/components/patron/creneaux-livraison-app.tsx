"use client";

import { useCallback, useEffect, useState } from "react";

import { TOUS_LIEUX, cleFermeture, libelleTranche, tranchesDeLaJournee } from "@/lib/commande-publique/creneaux-fermes";
import { TOUS_LES_LIEUX } from "@/lib/commande-publique/lieux-livraison";

interface Etat {
  fermes: string[];
  heureDebut: string;
  heureFin: string;
}

const nomLieu = (id: string) => (id === TOUS_LIEUX ? "tous les lieux" : (TOUS_LES_LIEUX.find((l) => l.id === id)?.nom ?? id));

/** Ouvrir ou fermer des créneaux de livraison, pour tous les lieux ou un seul (replié par défaut). */
export function CreneauxLivraisonApp() {
  const [ouvert, setOuvert] = useState(false);
  const [etat, setEtat] = useState<Etat | null>(null);
  const [lieuId, setLieuId] = useState<string>(TOUS_LIEUX);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  // Relu à chaque ouverture : un collègue a pu fermer un créneau depuis un autre appareil.
  const charger = useCallback(async () => {
    const reponse = await fetch("/api/patron/livraison", { cache: "no-store" }).catch(() => null);
    if (reponse?.ok) setEtat(await reponse.json());
    else setErreur("Impossible de charger les créneaux. Recharge la page.");
  }, []);

  useEffect(() => {
    // En microtâche : le nombre de créneaux fermés doit se voir même liste repliée.
    void Promise.resolve().then(charger);
  }, [charger]);

  async function basculer(debut: string) {
    if (!etat || enCours) return;
    setErreur(null);
    setEnCours(true);
    const rouvrir = etat.fermes.includes(cleFermeture(lieuId, debut));
    const reponse = await fetch("/api/patron/livraison", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lieuId, creneau: debut, actif: rouvrir }),
    }).catch(() => null);
    if (!reponse?.ok) {
      const data = reponse ? await reponse.json().catch(() => ({})) : {};
      setErreur(data.error ?? "Échec de la mise à jour du créneau.");
    }
    await charger();
    setEnCours(false);
  }

  const tranches = etat ? tranchesDeLaJournee(etat.heureDebut, etat.heureFin) : [];
  const resume = (etat?.fermes ?? [])
    .map((cle) => cle.split("|"))
    .filter(([, debut]) => tranches.includes(debut))
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([id, debut]) => `${libelleTranche(debut)} : ${nomLieu(id)}`);

  return (
    <div className="mt-2 border-t border-gray-700 pt-2">
      <button
        type="button"
        onClick={() => {
          if (!ouvert) void charger();
          setOuvert(!ouvert);
        }}
        aria-expanded={ouvert}
        className="flex w-full items-center justify-between py-1 text-sm font-semibold text-white"
      >
        <span>Créneaux de livraison</span>
        <span aria-hidden="true">{ouvert ? "▲" : "▼"}</span>
      </button>
      {resume.length > 0 && !ouvert && (
        <p className="mt-1 rounded bg-red-900/50 px-2 py-1 text-xs font-bold text-red-200">Créneaux fermés : {resume.join(" · ")}</p>
      )}
      {ouvert && etat && (
        <div className="mt-2 space-y-2">
          <select
            value={lieuId}
            onChange={(e) => setLieuId(e.target.value)}
            className="w-full rounded-lg border-2 border-gray-900 bg-white p-3 text-base font-bold text-gray-900"
          >
            <option value={TOUS_LIEUX}>Tous les lieux</option>
            {TOUS_LES_LIEUX.map((l) => (
              <option key={l.id} value={l.id}>
                {l.nom}
              </option>
            ))}
          </select>
          <p className="text-xs text-gray-400">Touche un créneau pour l&apos;ouvrir ou le fermer.</p>
          <div className="grid grid-cols-3 gap-2">
            {tranches.map((t) => {
              const fermePartout = lieuId !== TOUS_LIEUX && etat.fermes.includes(cleFermeture(TOUS_LIEUX, t));
              const fermeIci = etat.fermes.includes(cleFermeture(lieuId, t));
              return (
                <button
                  key={t}
                  type="button"
                  disabled={fermePartout || enCours}
                  onClick={() => basculer(t)}
                  className={`rounded-lg border-2 px-1 py-2 text-sm font-bold ${
                    fermePartout
                      ? "border-gray-400 bg-gray-100 text-gray-500"
                      : fermeIci
                        ? "border-red-700 bg-red-50 text-red-700"
                        : "border-[#2D5A27] bg-green-50 text-[#2D5A27]"
                  }`}
                >
                  {libelleTranche(t)}
                  <span className="block text-xs">
                    {fermePartout ? "Fermé partout" : fermeIci ? (lieuId === TOUS_LIEUX ? "Fermé" : "Fermé ici") : "Ouvert"}
                  </span>
                </button>
              );
            })}
          </div>
          {resume.length > 0 && (
            <div className="rounded-lg bg-amber-100 p-3 text-xs text-gray-900">
              <p className="font-bold">Fermés en ce moment</p>
              {resume.map((ligne) => (
                <p key={ligne}>{ligne}</p>
              ))}
            </div>
          )}
        </div>
      )}
      {erreur && <p className="mt-2 text-sm font-semibold text-red-300">{erreur}</p>}
    </div>
  );
}
