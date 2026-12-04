"use client";

import { useEffect, useState } from "react";
import type { CommandeAncienneNonTraitee } from "@/lib/cuisine/commandes";

const LIBELLE_STATUT: Record<string, string> = {
  en_attente: "En attente",
  en_preparation: "En préparation",
  pret: "Prête",
  pris_par_livreur: "Prise par un livreur",
};
const LIBELLE_PAIEMENT: Record<string, string> = { especes: "Espèces", cb: "Carte", stripe: "En ligne", mixte: "Mixte" };

function dateCourte(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: "Indian/Mayotte", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

/**
 * « À traiter plus tard » : commandes des jours précédents restées non terminées, retirées de la caisse (demande du patron, 2026-12-04).
 * Lecture seule : rien n'est modifié ici. Pour les traiter, chercher le numéro dans l'historique ci-dessous.
 */
export function AnciennesCommandesApp() {
  const [commandes, setCommandes] = useState<CommandeAncienneNonTraitee[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [ouvert, setOuvert] = useState(true);

  useEffect(() => {
    fetch("/api/patron/anciennes-commandes", { cache: "no-store" })
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => (ok ? setCommandes(d.commandes as CommandeAncienneNonTraitee[]) : setErreur(d.error ?? "Chargement impossible.")))
      .catch(() => setErreur("Chargement impossible, réessaie."));
  }, []);

  if (erreur) return <p className="mb-4 text-sm text-red-500">{erreur}</p>;
  if (!commandes) return null;
  if (commandes.length === 0) return null;

  // Un paiement en ligne jamais payé n'est pas de l'argent à récupérer : le client n'a rien versé (commande abandonnée).
  const aEncaisser = commandes.filter((c) => c.paiementStatut !== "paye" && c.modePaiement !== "stripe").reduce((t, c) => t + c.montant, 0);

  return (
    <section className="mb-4 rounded-lg border border-amber-600 bg-amber-950/20 p-3">
      <button type="button" onClick={() => setOuvert((o) => !o)} className="flex w-full items-center justify-between text-left" aria-expanded={ouvert}>
        <span className="font-semibold text-amber-200">
          ⏳ À traiter plus tard : {commandes.length} commande{commandes.length > 1 ? "s" : ""} des jours précédents
          <span className="ml-2 text-sm font-normal text-amber-300">dont {aEncaisser.toFixed(2)} € à encaisser (espèces / carte)</span>
        </span>
        <span>{ouvert ? "▾" : "▸"}</span>
      </button>
      {ouvert && (
        <>
          <p className="mt-1 text-xs text-gray-400">
            Retirées de la caisse et de la cuisine pour ne pas gêner le service. Rien n&apos;est modifié : pour en traiter une, cherche son numéro dans l&apos;historique plus bas.
          </p>
          <ul className="mt-2 divide-y divide-gray-800 text-sm">
            {commandes.map((c) => (
              <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
                <span className="font-semibold text-white">
                  #{c.numero} <span className="font-normal text-gray-400">· {dateCourte(c.creeLe)}</span>
                </span>
                <span className="text-gray-300">
                  {c.client || "—"}
                  {c.adresse ? ` · ${c.adresse}` : ""}
                </span>
                <span className="text-gray-300">
                  {LIBELLE_STATUT[c.statut] ?? c.statut} · {c.montant.toFixed(2)} € ·{" "}
                  <span className={c.paiementStatut === "paye" ? "text-green-400" : "text-orange-300"}>
                    {c.paiementStatut === "paye" ? "payée" : `non payée (${LIBELLE_PAIEMENT[c.modePaiement] ?? c.modePaiement})`}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
