"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { acompte, euros, jourLisible, reste, type Devis } from "@/lib/devis/types";

const MOYENS = { carte: "en ligne", comptoir: "au comptoir", virement: "par virement" };

/** Devis commandés, avec « Acompte reçu » et « Payée » (caisse et patron). */
export function DevisEquipeApp({ devis }: { devis: Devis[] }) {
  const router = useRouter();
  const [occupe, setOccupe] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  /** Le devis dont on est en train de noter un paiement : il reste à dire comment il a été payé. */
  const [choix, setChoix] = useState<{ id: string; quoi: "acompte" | "solde" } | null>(null);

  async function noter(d: Devis, quoi: "acompte" | "solde", moyen: "especes" | "cb" | "virement") {
    setOccupe(d.id);
    setErreur(null);
    const r = await fetch("/api/devis/equipe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: d.id, quoi, moyen }) }).catch(() => null);
    if (!r?.ok) setErreur((await r?.json().catch(() => ({})))?.error ?? "Connexion impossible, réessayez.");
    else router.refresh();
    setChoix(null);
    setOccupe(null);
  }

  if (!devis.length) return <p className="rounded-lg bg-white p-4 text-gray-700">Aucun devis commandé.</p>;
  return (
    <div className="space-y-3">
      {erreur && <p className="rounded-lg border-2 border-red-600 bg-red-50 p-2 font-semibold text-red-800">⚠️ {erreur}</p>}
      {devis.map((d) => (
        <div key={d.id} className="rounded-lg bg-white p-4 text-black shadow">
          <p className="text-lg font-extrabold">{jourLisible(d.jour)} à {d.heure} · {d.nom}</p>
          <p className="text-sm text-gray-700">
            Devis n° {d.numero} · {d.telephone} · {d.mode === "livraison" ? `À livrer : ${d.lieu}${d.repere ? `, ${d.repere}` : ""}` : "À récupérer"}
          </p>
          <p className="mt-1 text-sm">{d.lignes.map((l) => `${l.quantite} × ${l.nom}`).join(", ")}</p>
          {d.precisions && <p className="text-sm">Précisions : {d.precisions}</p>}
          <p className="mt-1 font-bold">
            Total {euros(d.total)} · {reste(d) <= 0 ? "Payé" : d.paye > 0 ? `Reste ${euros(reste(d))}` : "En attente du paiement"}
            {d.moyenPrevu && reste(d) > 0 ? ` (${MOYENS[d.moyenPrevu]})` : ""}
          </p>
          {reste(d) > 0 && choix?.id !== d.id && (
            <div className="mt-2 flex flex-wrap gap-2">
              {d.paye === 0 && (
                <button type="button" onClick={() => setChoix({ id: d.id, quoi: "acompte" })} className="rounded bg-[#8B2020] px-4 py-3 font-bold text-white">
                  Acompte reçu ({euros(acompte(d.total))})
                </button>
              )}
              <button type="button" onClick={() => setChoix({ id: d.id, quoi: "solde" })} className="rounded border-2 border-[#8B2020] px-4 py-3 font-bold text-[#8B2020]">
                Payée ({euros(reste(d))})
              </button>
            </div>
          )}
          {reste(d) > 0 && choix?.id === d.id && (
            <div className="mt-2 rounded border-2 border-[#8B2020] p-3">
              <p className="font-bold">{euros(choix.quoi === "acompte" ? acompte(d.total) : reste(d))} reçus comment ?</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {(["especes", "cb", "virement"] as const).map((m) => (
                  <button key={m} type="button" disabled={occupe === d.id} onClick={() => noter(d, choix.quoi, m)} className="rounded bg-[#2D5A27] px-4 py-3 font-bold text-white disabled:opacity-40">
                    {m === "especes" ? "Espèces" : m === "cb" ? "CB" : "Virement"}
                  </button>
                ))}
                <button type="button" onClick={() => setChoix(null)} className="px-4 py-3 font-semibold text-gray-700 underline">Annuler</button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
