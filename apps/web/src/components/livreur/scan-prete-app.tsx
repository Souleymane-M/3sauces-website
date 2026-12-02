"use client";

import { useEffect, useRef, useState } from "react";
import type { ResultatPreteParScan } from "@/lib/livreur/commandes";

type Etat =
  | { phase: "en_cours" }
  | { phase: "resultat"; resultat: ResultatPreteParScan }
  | { phase: "annule"; numero?: number }
  | { phase: "erreur"; message: string };

/**
 * Écran ouvert quand la cuisine ou le comptoir flashe le QR d'un ticket livraison : la commande passe « prête » toute seule dès l'ouverture
 * (un seul geste : scanner), avec un bouton « Annuler » en cas d'erreur de scan. Rien d'autre à cliquer entre deux tickets.
 */
export function ScanPreteApp({ qrCode }: { qrCode: string }) {
  const [etat, setEtat] = useState<Etat>({ phase: "en_cours" });
  const [annulationEnCours, setAnnulationEnCours] = useState(false);
  const dejaLance = useRef(false);

  useEffect(() => {
    // Un seul appel par ouverture de la page (le mode strict de développement monte deux fois le composant).
    if (dejaLance.current) return;
    dejaLance.current = true;
    fetch("/api/equipe/cuisine/prete-par-scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ qrCode }),
    })
      .then(async (reponse) => {
        const data = await reponse.json().catch(() => ({}));
        if (!reponse.ok) setEtat({ phase: "erreur", message: data.error ?? "Impossible de marquer la commande prête." });
        else setEtat({ phase: "resultat", resultat: data.resultat as ResultatPreteParScan });
        // Petite vibration de confirmation sur téléphone (silencieux ailleurs).
        if (reponse.ok && data.resultat?.type === "marquee") navigator.vibrate?.(80);
      })
      .catch(() => setEtat({ phase: "erreur", message: "Connexion impossible, réessaie de scanner." }));
  }, [qrCode]);

  async function annuler() {
    setAnnulationEnCours(true);
    try {
      const reponse = await fetch("/api/equipe/cuisine/prete-par-scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ qrCode, annuler: true }),
      });
      const data = await reponse.json().catch(() => ({}));
      if (reponse.ok && data.annule) setEtat({ phase: "annule", numero: data.numero });
      else setEtat({ phase: "erreur", message: reponse.ok ? "Trop tard : un livreur a déjà pris cette commande." : (data.error ?? "Annulation impossible.") });
    } catch {
      setEtat({ phase: "erreur", message: "Connexion impossible, réessaie." });
    } finally {
      setAnnulationEnCours(false);
    }
  }

  const numero = (n: number) => `#${String(n).padStart(4, "0")}`;
  const rappel = <p className="mt-6 text-lg text-gray-600">Scanne le ticket suivant avec l&apos;appareil photo.</p>;

  if (etat.phase === "en_cours") return <p className="mt-10 text-center text-2xl font-bold text-gray-700">Un instant…</p>;

  if (etat.phase === "erreur") {
    return (
      <div className="mt-10 rounded-2xl border-4 border-red-600 bg-red-50 p-6 text-center">
        <p className="text-3xl font-extrabold text-red-700">⚠️ Pas fait</p>
        <p className="mt-2 text-xl text-red-800">{etat.message}</p>
        {rappel}
      </div>
    );
  }

  if (etat.phase === "annule") {
    return (
      <div className="mt-10 rounded-2xl border-4 border-gray-400 bg-gray-50 p-6 text-center">
        <p className="text-3xl font-extrabold text-gray-800">↩️ {etat.numero ? `${numero(etat.numero)} ` : ""}remise en préparation</p>
        {rappel}
      </div>
    );
  }

  const r = etat.resultat;
  if (r.type === "marquee") {
    return (
      <div className="mt-10 rounded-2xl border-4 border-[#2D5A27] bg-green-50 p-6 text-center">
        <p className="text-5xl font-extrabold text-[#2D5A27]">✓ {numero(r.numero)}</p>
        <p className="mt-2 text-3xl font-extrabold text-[#2D5A27]">PRÊTE</p>
        <button
          type="button"
          onClick={annuler}
          disabled={annulationEnCours}
          className="mt-6 rounded-xl border-2 border-gray-400 px-5 py-3 text-lg font-bold text-gray-800 disabled:opacity-40"
        >
          {annulationEnCours ? "…" : "Annuler (erreur de scan)"}
        </button>
        {rappel}
      </div>
    );
  }
  if (r.type === "deja_prete") {
    return (
      <div className="mt-10 rounded-2xl border-4 border-orange-500 bg-orange-50 p-6 text-center">
        <p className="text-3xl font-extrabold text-orange-700">{numero(r.numero)} était déjà prête</p>
        {rappel}
      </div>
    );
  }
  if (r.type === "deja_prise") {
    return (
      <div className="mt-10 rounded-2xl border-4 border-gray-400 bg-gray-50 p-6 text-center">
        <p className="text-3xl font-extrabold text-gray-800">{numero(r.numero)} : déjà prise par un livreur</p>
        {rappel}
      </div>
    );
  }
  if (r.type === "annulee") {
    return (
      <div className="mt-10 rounded-2xl border-4 border-red-600 bg-red-50 p-6 text-center">
        <p className="text-3xl font-extrabold text-red-700">{numero(r.numero)} est ANNULÉE</p>
        {rappel}
      </div>
    );
  }
  return (
    <div className="mt-10 rounded-2xl border-4 border-red-600 bg-red-50 p-6 text-center">
      <p className="text-3xl font-extrabold text-red-700">Ticket introuvable</p>
      {rappel}
    </div>
  );
}
