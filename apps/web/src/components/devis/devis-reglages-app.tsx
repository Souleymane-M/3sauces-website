"use client";

import { useState } from "react";
import type { LieuFrais, Rib } from "@/lib/devis/types";

const champ = "rounded border border-gray-300 bg-white px-3 py-2 text-black";

/** RIB (pour les virements) et frais de livraison hors commune des devis. */
export function DevisReglagesApp({ rib, lieux }: { rib: Rib | null; lieux: LieuFrais[] }) {
  const [r, setR] = useState<Rib>(rib ?? { titulaire: "", iban: "", bic: "" });
  const [liste, setListe] = useState(lieux.map((l) => ({ nom: l.nom, frais: String(l.frais) })));
  const [message, setMessage] = useState<string | null>(null);

  const changer = (i: number, c: "nom" | "frais", v: string) => setListe((l) => l.map((x, j) => (j === i ? { ...x, [c]: v } : x)));

  async function enregistrer() {
    setMessage("…");
    const envoi = liste.filter((l) => l.nom.trim()).map((l) => ({ nom: l.nom, frais: Number(l.frais.replace(",", ".")) }));
    if (envoi.some((l) => !Number.isFinite(l.frais) || l.frais < 0)) return setMessage("⚠️ Un prix n'est pas un nombre.");
    const rep = await fetch("/api/devis/reglages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rib: r, lieux: envoi }) }).catch(() => null);
    setMessage(rep?.ok ? "✓ Enregistré" : "⚠️ Enregistrement impossible.");
  }

  return (
    <div className="space-y-3 rounded-lg bg-white p-4 text-black shadow">
      <h2 className="text-lg font-extrabold">Mon RIB (pour les virements)</h2>
      <p className="text-sm text-gray-600">Sans IBAN, le client ne voit pas le choix « Par virement ».</p>
      <input className={`${champ} w-full`} placeholder="Titulaire du compte" value={r.titulaire} onChange={(e) => setR({ ...r, titulaire: e.target.value })} />
      <input className={`${champ} w-full`} placeholder="IBAN" value={r.iban} onChange={(e) => setR({ ...r, iban: e.target.value })} />
      <input className={`${champ} w-full`} placeholder="BIC" value={r.bic} onChange={(e) => setR({ ...r, bic: e.target.value })} />
      <h2 className="pt-2 text-lg font-extrabold">Frais de livraison hors commune</h2>
      <p className="text-sm text-gray-600">Dans la commune de Dembéni : gratuit. Un lieu absent de cette liste n'est pas proposé à la livraison.</p>
      {liste.map((l, i) => (
        <div key={i} className="flex items-center gap-2">
          <input className={`${champ} min-w-0 flex-1`} placeholder="Lieu" value={l.nom} onChange={(e) => changer(i, "nom", e.target.value)} />
          <input className={`${champ} w-24`} placeholder="Prix €" inputMode="decimal" value={l.frais} onChange={(e) => changer(i, "frais", e.target.value)} />
          <button type="button" aria-label="Retirer ce lieu" onClick={() => setListe((x) => x.filter((_, j) => j !== i))} className="px-2 text-xl text-red-700">✕</button>
        </div>
      ))}
      <button type="button" onClick={() => setListe((l) => [...l, { nom: "", frais: "" }])} className="font-bold text-[#8B2020]">+ Ajouter un lieu</button>
      <button type="button" onClick={enregistrer} className="block w-full rounded bg-[#8B2020] py-3 font-bold text-white">Enregistrer</button>
      {message && <p className="font-semibold">{message}</p>}
    </div>
  );
}
