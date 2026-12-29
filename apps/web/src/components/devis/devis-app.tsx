"use client";

import { useState } from "react";
import { acompte, euros, jourLisible, reste, type Devis, type MoyenDevis, type Rib } from "@/lib/devis/types";
import { LignesDevis } from "./lignes-devis";

const bouton = "block w-full rounded-lg bg-[#8B2020] py-3 text-center text-base font-bold text-white disabled:opacity-40";
const contour = "block w-full rounded-lg border-2 border-[#8B2020] py-3 text-center text-base font-bold text-[#8B2020]";
const choix = (on: boolean) => `w-full rounded-lg border-2 py-3 text-base text-black ${on ? "border-[#2D5A27] bg-[#eaf3e8] font-bold" : "border-gray-300 bg-white"}`;

/** Le devis du client : commander, payer, suivre, puis la facture. */
export function DevisApp({ devis, rib, retourPaiement }: { devis: Devis; rib: Rib | null; retourPaiement: boolean }) {
  const [paiement, setPaiement] = useState(false);
  const [tout, setTout] = useState(false);
  const [moyen, setMoyen] = useState<MoyenDevis>("carte");
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const solde = reste(devis);
  const montant = devis.paye > 0 || tout ? solde : acompte(devis.total);

  async function valider() {
    setEnCours(true);
    setErreur(null);
    try {
      const r = await fetch(`/api/devis/${devis.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ moyen, tout }) });
      const data = await r.json().catch(() => ({}));
      if (r.ok) {
        if (data.url) window.location.assign(data.url);
        else window.location.reload();
        return;
      }
      setErreur(data.error ?? "Impossible.");
    } catch {
      setErreur("Connexion impossible, réessayez.");
    }
    setEnCours(false);
  }

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-xl bg-white p-5 shadow">
        <h1 className="text-2xl font-extrabold text-black">{devis.commandeLe ? "Ma commande" : "Devis"} n° {devis.numero}</h1>
        <p className="text-sm text-gray-700">
          3 Sauces · Iloni<br />Pour : <strong>{devis.nom}</strong><br />
          {devis.mode === "livraison" ? `À livrer : ${devis.lieu}${devis.repere ? `, ${devis.repere}` : ""}` : "À récupérer"}<br />
          Le {jourLisible(devis.jour)} à {devis.heure}
        </p>
        {solde <= 0 ? (
          <p className="rounded-lg bg-[#eaf3e8] p-3 font-bold text-[#2D5A27]">Payée : {euros(devis.paye)}</p>
        ) : devis.paye > 0 ? (
          <p className="rounded-lg bg-[#eaf3e8] p-3 font-bold text-[#2D5A27]">Acompte reçu : {euros(devis.paye)} · Reste à payer : {euros(solde)}</p>
        ) : devis.commandeLe ? (
          <p className="rounded-lg bg-[#fff3c4] p-3 font-bold text-black">En attente de votre paiement : {euros(acompte(devis.total))} au minimum. La commande est prise en compte dès que le paiement est reçu.</p>
        ) : null}
        {retourPaiement && solde > 0 && devis.paye === 0 && <p className="text-sm text-gray-700">Paiement en cours de confirmation : rechargez la page dans un instant.</p>}
        <LignesDevis devis={devis} />
        {devis.precisions && <p className="text-sm text-gray-700">Précisions : {devis.precisions}</p>}
        {devis.commandeLe && solde > 0 && devis.moyenPrevu === "virement" && rib && (
          <div className="rounded-lg border-2 border-[#2D5A27] p-3 text-sm text-black">
            <p className="font-bold">Pour payer par virement</p>
            <p>Titulaire : {rib.titulaire}</p>
            <p className="break-all">IBAN : {rib.iban}</p>
            {rib.bic && <p>BIC : {rib.bic}</p>}
            <p>Montant : {euros(devis.paye > 0 ? solde : acompte(devis.total))} (ou la totalité)</p>
            <p>À écrire dans le virement : <strong>DEVIS {devis.numero}</strong></p>
          </div>
        )}
        {devis.commandeLe && solde > 0 && devis.moyenPrevu === "comptoir" && <p className="text-sm font-semibold text-black">Passez au comptoir avec le numéro {devis.numero}.</p>}

        {devis.factureNumero && <a href={`/devis/${devis.id}/facture`} className={`${bouton} print:hidden`}>Ma facture</a>}
        {solde > 0 && !paiement && (
          <button type="button" className={`${bouton} print:hidden`} onClick={() => setPaiement(true)}>
            {devis.paye > 0 ? "Payer le reste" : devis.commandeLe ? "Changer ma façon de payer" : "Commander"}
          </button>
        )}
        {!devis.commandeLe && <button type="button" className={`${contour} print:hidden`} onClick={() => window.print()}>Enregistrer en PDF</button>}
      </div>

      {solde > 0 && paiement && (
        <div className="space-y-2 rounded-xl bg-white p-5 shadow print:hidden">
          {devis.paye === 0 && (
            <>
              <button type="button" className={choix(!tout)} onClick={() => setTout(false)}>Acompte 50 % : {euros(acompte(devis.total))}</button>
              <button type="button" className={choix(tout)} onClick={() => setTout(true)}>La totalité : {euros(devis.total)}</button>
            </>
          )}
          <h2 className="pt-2 text-lg font-extrabold text-black">Comment ?</h2>
          <button type="button" className={choix(moyen === "carte")} onClick={() => setMoyen("carte")}>En ligne par carte</button>
          <button type="button" className={choix(moyen === "comptoir")} onClick={() => setMoyen("comptoir")}>Au comptoir</button>
          {rib && <button type="button" className={choix(moyen === "virement")} onClick={() => setMoyen("virement")}>Par virement</button>}
          {erreur && <p className="rounded-lg border-2 border-red-600 bg-red-50 p-2 text-sm font-semibold text-red-800">⚠️ {erreur}</p>}
          <button type="button" className={bouton} disabled={enCours} onClick={valider}>{enCours ? "…" : moyen === "carte" ? `Payer ${euros(montant)}` : "Valider"}</button>
        </div>
      )}
    </div>
  );
}
