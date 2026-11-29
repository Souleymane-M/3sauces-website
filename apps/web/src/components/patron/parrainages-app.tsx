"use client";

import { useEffect, useState } from "react";
import type { EtatParrainages } from "@/lib/patron/parrainages";

const pct = (n: number, total: number) => (total > 0 ? `${Math.round((n / total) * 100)} %` : "—");

export function ParrainagesApp() {
  const [etat, setEtat] = useState<EtatParrainages | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let annule = false;
    fetch("/api/patron/parrainages", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (annule) return;
        if (d.etat) setEtat(d.etat);
        else setErreur(d.error ?? "Chargement impossible.");
      })
      .catch(() => {
        if (!annule) setErreur("Chargement impossible.");
      });
    return () => {
      annule = true;
    };
  }, []);

  if (!etat) return <p className="text-gray-500">{erreur ?? "Chargement…"}</p>;
  if (!etat.disponible) return <p className="text-sm text-gray-600">Le parrainage n&apos;est pas encore activé (la migration SQL n&apos;a pas été passée).</p>;

  const cartes = [
    { libelle: "Parrains actifs", valeur: etat.parrainsActifs },
    { libelle: "Personnes invitées", valeur: etat.invites },
    { libelle: "Ont commandé (récompensés)", valeur: etat.ontCommande },
    { libelle: "Points de fidélité donnés", valeur: etat.pointsDonnes },
  ];

  return (
    <div className="space-y-4">
      <p className="text-xs text-gray-500">
        Chaque personne invitée a ses points de fidélité doublés sur sa 1ʳᵉ commande payée de 10 € ou plus, et son parrain gagne 1 point de fidélité. Aucun plafond.
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {cartes.map((c) => (
          <div key={c.libelle} className="rounded-lg bg-gray-50 p-3">
            <div className="text-xs text-gray-500">{c.libelle}</div>
            <div className="text-2xl font-bold text-black">{c.valeur}</div>
          </div>
        ))}
      </div>

      <section className="rounded-lg border border-gray-200 bg-white p-4">
        <h2 className="text-lg font-bold text-black">Fidélité des personnes invitées</h2>
        <p className="text-xs text-gray-500">Part de clients qui ont passé au moins 2 commandes.</p>
        <ul className="mt-2 divide-y divide-gray-100 text-sm text-black">
          <li className="flex justify-between py-1">
            <span>Invités qui ont commandé</span>
            <b>
              {etat.filleulsFideles} sur {etat.ontCommande} ({pct(etat.filleulsFideles, etat.ontCommande)})
            </b>
          </li>
          <li className="flex justify-between py-1">
            <span>Autres nouveaux clients depuis le 1ᵉʳ parrainage</span>
            <b>
              {etat.autresNouveaux.fideles} sur {etat.autresNouveaux.total} ({pct(etat.autresNouveaux.fideles, etat.autresNouveaux.total)})
            </b>
          </li>
        </ul>
        <p className="mt-2 text-xs text-gray-500">Avec peu de parrainages, ces pourcentages bougent beaucoup : attends plusieurs semaines avant de conclure.</p>
      </section>

      <section className="rounded-lg border border-gray-200 bg-white p-4">
        <h2 className="text-lg font-bold text-black">Les parrains</h2>
        {etat.parrains.length === 0 ? (
          <p className="mt-1 text-sm text-gray-500">Aucun parrainage pour l&apos;instant.</p>
        ) : (
          <table className="mt-2 w-full text-sm text-black">
            <thead>
              <tr className="text-left text-xs text-gray-500">
                <th className="py-1 font-medium">Parrain</th>
                <th className="py-1 text-right font-medium">Invités</th>
                <th className="py-1 text-right font-medium">Ont commandé</th>
                <th className="py-1 text-right font-medium">Points donnés</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {etat.parrains.map((p, i) => (
                <tr key={`${p.prenom}-${i}`}>
                  <td className="py-1 pr-2">{p.prenom}</td>
                  <td className="py-1 text-right">{p.invites}</td>
                  <td className="py-1 text-right">{p.ontCommande}</td>
                  <td className="py-1 text-right text-gray-600">{p.pointsDonnes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
