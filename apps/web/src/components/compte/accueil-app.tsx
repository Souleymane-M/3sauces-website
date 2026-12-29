"use client";

import { useState } from "react";
import type { AccueilClient } from "@/lib/compte/compte";
import { InfosCompteApp } from "./infos-compte";
import { euros, reste as resteDevis, type Devis } from "@/lib/devis/types";

const LIBELLE_STATUT: Record<string, string> = {
  en_attente: "Reçue",
  en_preparation: "En préparation",
  pret: "Prête",
  pris_par_livreur: "En livraison",
  livre: "Livrée",
  remis_au_client: "Remise",
};
const LIBELLE_CANAL: Record<string, string> = { livraison: "Livraison", emporter: "À emporter", sur_place: "Sur place" };

function dateCourte(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: "Indian/Mayotte", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

/** Accueil de l'espace client : points de fidélité, récompense, commandes et re-commande en un clic. */
export function AccueilCompteApp({ accueil, devis }: { accueil: AccueilClient; devis: Devis[] }) {
  const [sortie, setSortie] = useState(false);
  const reste = Math.max(0, 10 - accueil.points);
  const rempli = Math.min(accueil.points, 10);

  async function seDeconnecter() {
    setSortie(true);
    await fetch("/api/compte/deconnexion", { method: "POST" }).catch(() => null);
    window.location.reload();
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-white p-6 shadow">
        <p className="text-sm text-gray-600">Bonjour{accueil.prenom ? ` ${accueil.prenom}` : ""} 👋</p>
        <h1 className="mt-1 text-3xl font-extrabold text-[#8B2020]">
          {accueil.points} point{accueil.points > 1 ? "s" : ""} de fidélité
        </h1>
        <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-gray-200" role="progressbar" aria-valuenow={rempli} aria-valuemin={0} aria-valuemax={10}>
          <div className="h-full rounded-full bg-[#2D5A27]" style={{ width: `${rempli * 10}%` }} />
        </div>
        <p className="mt-2 text-sm font-semibold text-gray-800">
          {accueil.recompenseDisponible ? "🎁 Tu as 10 € offerts à utiliser sur 3sauces.fr" : `Plus que ${reste} point${reste > 1 ? "s" : ""} de fidélité pour 10 € offerts`}
        </p>
        <a href="/commander" className="mt-4 block rounded-lg bg-[#8B2020] py-3 text-center text-base font-bold text-white">
          Commander
        </a>
        <a href="/devis" className="mt-2 block rounded-lg border-2 border-[#8B2020] py-3 text-center text-base font-bold text-[#8B2020]">
          Faire un devis
        </a>
      </div>

      {devis.length > 0 && (
        <div className="rounded-xl bg-white p-6 shadow">
          <h2 className="text-lg font-extrabold text-black">Mes devis</h2>
          <ul className="mt-3 divide-y divide-gray-200">
            {devis.map((d) => (
              <li key={d.id}>
                <a href={`/devis/${d.id}`} className="flex justify-between gap-2 py-3 text-black">
                  <span className="font-bold">Devis n° {d.numero}</span>
                  <span className="text-sm">
                    {euros(d.total)} · {d.factureNumero ? "Facture disponible" : d.paye > 0 ? `Reste ${euros(resteDevis(d))}` : d.commandeLe ? "À payer" : "Voir"}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-xl bg-white p-6 shadow">
        <h2 className="text-lg font-extrabold text-black">Mes dernières commandes</h2>
        {accueil.commandes.length === 0 ? (
          <p className="mt-2 text-sm text-gray-700">Tu n&apos;as pas encore de commande.</p>
        ) : (
          <ul className="mt-3 divide-y divide-gray-200">
            {accueil.commandes.map((c) => (
              <li key={c.id} className="py-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-bold text-black">#{String(c.numero).padStart(4, "0")}</span>
                  <span className="text-sm text-gray-600">{dateCourte(c.creeLe)}</span>
                </div>
                <p className="text-sm text-gray-700">
                  {LIBELLE_CANAL[c.canal] ?? c.canal} · {LIBELLE_STATUT[c.statut] ?? c.statut} · {c.montant.toFixed(2)} €
                </p>
                <p className="mt-1 text-sm text-gray-800">{c.articles.join(", ")}</p>
                <a href={`/commander?recommander=${c.id}`} className="mt-2 inline-block rounded-lg border-2 border-[#2D5A27] px-4 py-2 text-sm font-bold text-[#2D5A27]">
                  🔁 Recommander la même chose
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>

      <InfosCompteApp accueil={accueil} />

      <button type="button" onClick={seDeconnecter} disabled={sortie} className="w-full text-center text-sm font-semibold text-gray-600 underline">
        Me déconnecter
      </button>
    </div>
  );
}
