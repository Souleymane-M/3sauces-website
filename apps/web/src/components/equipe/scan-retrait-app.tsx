"use client";

import { useState } from "react";
import type { CommandeRetrait } from "@/lib/retrait/commande-retrait";
import { RemiseCommande, remiseDemandeDesChoix, type ChoixRemise } from "@/components/remise-commande";
import { libellePayee } from "@/lib/libelle-paiement";
import { libelleSupplementsLigne } from "@/lib/libelle-ligne";
import { piecesParPaquet, nomSansMultiplicateur } from "@/lib/pieces-produit";
import { regrouperLignesParCategorie } from "@/lib/caisse/regroupement-lignes";
import { formaterTelephoneAffichage } from "@/lib/telephone";

type Ligne = CommandeRetrait["lignes"][number];

function detailsLigne(l: Ligne): string[] {
  const d: string[] = [];
  if (l.viandes && l.viandes.length > 0) d.push(l.viandes.join(", "));
  if (l.sauces && l.sauces.length > 0) d.push(`Sauces : ${l.sauces.join(", ")}`);
  if (l.sansSauce) d.push("SANS SAUCE");
  if (l.saladeOption) d.push("+ SALADE");
  const supp = libelleSupplementsLigne(l);
  if (supp.viandes) d.push(`+ VIANDE EN PLUS : ${supp.viandes}`);
  if (supp.sauces) d.push(`+ SAUCE EN PLUS : ${supp.sauces}`);
  if (supp.oignons) d.push("+ OIGNONS FRITS");
  if (l.saveurs && l.saveurs.length > 0) d.push(l.saveurs.join(", "));
  if (l.boissonIncluse) d.push(`Boisson incluse : ${l.boissonIncluse}`);
  if (l.sansBoisson) d.push("SANS BOISSON — ne pas donner de canette");
  return d;
}

const numero = (n: number) => `#${String(n).padStart(4, "0")}`;

/**
 * Écran ouvert quand la caissière (ou la cuisine) scanne le QR du bon de cuisine d'une commande sur place / à emporter : la commande et
 * ce qu'il faut encaisser s'affichent tout de suite, puis un geste la remet au client (demande du patron, 2026-12-05).
 */
export function ScanRetraitApp({ code, commande }: { code: string; commande: CommandeRetrait }) {
  const [fait, setFait] = useState<"prete" | "remise" | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [remiseOuverte, setRemiseOuverte] = useState(false);

  async function envoyer(action: "prete" | "remise", choix?: ChoixRemise) {
    setEnCours(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/equipe/retrait", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          action,
          modePaiementReel: choix?.modePaiementReel,
          paiements: choix?.paiements,
          imprimerTicketClient: choix?.imprimerTicketClient === true,
        }),
      });
      const data = await reponse.json().catch(() => ({}));
      if (!reponse.ok) {
        setErreur(data.error ?? "Impossible de valider.");
        return;
      }
      navigator.vibrate?.(80);
      setFait(action);
    } catch {
      setErreur("Connexion impossible, réessaie.");
    } finally {
      setEnCours(false);
    }
  }

  const rappel = <p className="mt-6 text-lg text-gray-600">Scanne le ticket suivant avec l&apos;appareil photo.</p>;

  if (fait === "remise") {
    return (
      <div className="mt-10 rounded-2xl border-4 border-[#2D5A27] bg-green-50 p-6 text-center">
        <p className="text-5xl font-extrabold text-[#2D5A27]">✓ {numero(commande.numero)}</p>
        <p className="mt-2 text-3xl font-extrabold text-[#2D5A27]">REMISE AU CLIENT</p>
        {rappel}
      </div>
    );
  }
  if (fait === "prete") {
    return (
      <div className="mt-10 rounded-2xl border-4 border-[#2D5A27] bg-green-50 p-6 text-center">
        <p className="text-5xl font-extrabold text-[#2D5A27]">✓ {numero(commande.numero)}</p>
        <p className="mt-2 text-3xl font-extrabold text-[#2D5A27]">PRÊTE</p>
        {rappel}
      </div>
    );
  }

  const estPrete = commande.statut === "pret";
  return (
    <div className="mx-auto max-w-xl">
      <p className="text-3xl font-extrabold text-black">
        {numero(commande.numero)} {commande.nom && `— ${commande.nom}`}
      </p>
      <p className="mt-1 text-lg text-gray-600">
        {commande.canal === "sur_place" ? "Sur place" : "À emporter"} · {estPrete ? "Prête" : "Pas encore marquée prête"}
        {commande.telephone ? ` · ${formaterTelephoneAffichage(commande.telephone)}` : ""}
      </p>

      {commande.dejaPayee ? (
        <p className="mt-3 rounded-lg bg-[#2D5A27] px-3 py-3 text-center text-xl font-extrabold text-white">
          ✅ {libellePayee(commande.modePaiement as Parameters<typeof libellePayee>[0])} — NE RIEN ENCAISSER
        </p>
      ) : commande.paiementEnLigneNonAbouti ? (
        <p className="mt-3 rounded-lg bg-red-700 px-3 py-3 text-center text-xl font-extrabold text-white">⚠️ PAIEMENT EN LIGNE NON ABOUTI — ne pas remettre</p>
      ) : (
        <p className="mt-3 rounded-lg bg-orange-100 px-3 py-3 text-center text-2xl font-extrabold text-orange-900">À ENCAISSER : {commande.montant.toFixed(2)} €</p>
      )}

      <div className="mt-4 space-y-3">
        {regrouperLignesParCategorie(commande.lignes).map((groupe) => (
          <div key={groupe.categorie}>
            <p className="text-xs font-bold uppercase tracking-wide text-gray-500">{groupe.titre}</p>
            <ul className="mt-1 space-y-1">
              {groupe.lignes.map((ligne, i) => (
                <li key={i} className="text-lg text-black">
                  <span className="font-semibold">
                    {ligne.quantite * piecesParPaquet(ligne.nom)}x {nomSansMultiplicateur(ligne.nom)}
                  </span>
                  {detailsLigne(ligne).map((d, j) => (
                    <div key={j} className="text-base text-gray-700">
                      {d}
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="mt-4 rounded bg-gray-100 py-2 text-center text-2xl font-extrabold text-black">Total : {commande.montant.toFixed(2)} €</p>

      {erreur && <p className="mt-3 rounded border-2 border-red-600 bg-red-50 p-3 text-base font-bold text-red-800">⚠️ {erreur}</p>}

      {!commande.paiementEnLigneNonAbouti && (
        <>
          <button
            type="button"
            disabled={enCours}
            onClick={() => {
              if (remiseDemandeDesChoix({ canal: commande.canal, modePaiement: commande.modePaiement, dejaPayee: commande.dejaPayee, ticketClientImprime: commande.ticketClientImprime })) {
                setRemiseOuverte((v) => !v);
              } else {
                envoyer("remise");
              }
            }}
            className="mt-4 w-full rounded-xl bg-[#2D5A27] py-4 text-2xl font-extrabold text-white disabled:opacity-40"
          >
            ✅ Remettre au client
          </button>
          {remiseOuverte && (
            <RemiseCommande
              numero={commande.numero}
              montant={commande.montant}
              dejaPayee={commande.dejaPayee}
              ticketClientImprime={commande.ticketClientImprime}
              enCours={enCours}
              onValider={(choix) => envoyer("remise", choix)}
              onFermer={() => setRemiseOuverte(false)}
            />
          )}
          {!estPrete && (
            <button
              type="button"
              disabled={enCours}
              onClick={() => envoyer("prete")}
              className="mt-3 w-full rounded-xl border-2 border-gray-400 py-3 text-lg font-bold text-gray-800 disabled:opacity-40"
            >
              Seulement marquer « prête » (cuisine)
            </button>
          )}
        </>
      )}
    </div>
  );
}
