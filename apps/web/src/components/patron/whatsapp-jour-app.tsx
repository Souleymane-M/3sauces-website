"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ClientWhatsapp, SegmentWhatsapp } from "@/lib/patron/whatsapp-jour";

const CLE_MESSAGE = "3sauces-whatsapp-message";
const MESSAGE_PAR_DEFAUT =
  "Bonjour {prenom} 👋 C'est 3 Sauces.\n🍗 AUJOURD'HUI SEULEMENT : le 2ᵉ demi-poulet grillé à -50 % !\n1/2 poulet + frites + salade + canette = 13 €, le 2ᵉ à 6,50 €.\nCommande avant 12 h (quantité limitée) :\n👉 https://3sauces.fr/?src=wa-poulet-2e";

/** Jour (heure de Mayotte) : la liste des « envoyés » repart de zéro chaque jour. */
function jourMayotte(): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "Indian/Mayotte" }).format(new Date());
}

function lire(cle: string): string | null {
  try {
    return localStorage.getItem(cle);
  } catch {
    return null;
  }
}
function ecrire(cle: string, valeur: string) {
  try {
    localStorage.setItem(cle, valeur);
  } catch {
    // stockage indisponible : la liste des envoyés ne sera simplement pas conservée
  }
}

function dateCourte(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: "Indian/Mayotte", day: "2-digit", month: "2-digit" }).format(new Date(iso));
}

/**
 * Relance WhatsApp à un clic (demande du patron, 2026-12-02) : le message est écrit une fois (avec {prenom}), chaque client a son bouton qui
 * ouvre WhatsApp avec le message prêt à envoyer. Rien n'est envoyé automatiquement : le patron (ou un employé) appuie sur « Envoyer » dans WhatsApp.
 */
export function WhatsappJourApp() {
  const [clients, setClients] = useState<ClientWhatsapp[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [segment, setSegment] = useState<SegmentWhatsapp>("sans_email");
  const [limite, setLimite] = useState(60);
  const [message, setMessage] = useState(MESSAGE_PAR_DEFAUT);
  const [envoyes, setEnvoyes] = useState<Set<string>>(new Set());
  const cleEnvoyes = `3sauces-whatsapp-envoyes-${jourMayotte()}`;

  useEffect(() => {
    const m = lire(CLE_MESSAGE);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (m) setMessage(m);
    const e = lire(cleEnvoyes);
    if (e) {
      try {
        setEnvoyes(new Set(JSON.parse(e) as string[]));
      } catch {
        setEnvoyes(new Set());
      }
    }
  }, [cleEnvoyes]);

  const charger = useCallback(async () => {
    setErreur(null);
    setClients(null);
    try {
      const reponse = await fetch(`/api/patron/whatsapp-jour?segment=${segment}&limite=${limite}`, { cache: "no-store" });
      const data = await reponse.json().catch(() => ({}));
      if (!reponse.ok) {
        setErreur(data.error ?? "Chargement impossible.");
        return;
      }
      setClients(data.clients as ClientWhatsapp[]);
    } catch {
      setErreur("Chargement impossible, réessaie.");
    }
  }, [segment, limite]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger();
  }, [charger]);

  function changerMessage(valeur: string) {
    setMessage(valeur);
    ecrire(CLE_MESSAGE, valeur);
  }

  function marquerEnvoye(numero: string) {
    setEnvoyes((prec) => {
      const suivant = new Set(prec);
      suivant.add(numero);
      ecrire(cleEnvoyes, JSON.stringify([...suivant]));
      return suivant;
    });
  }

  function reinitialiser() {
    setEnvoyes(new Set());
    ecrire(cleEnvoyes, "[]");
  }

  const texteDe = (c: ClientWhatsapp) => {
    const avecPrenom = message.replace(/\{prenom\}/g, c.prenom || "");
    // Sans prénom connu : pas d'espace en double ni avant la ponctuation (« Bonjour  👋 » devient « Bonjour 👋 »).
    return avecPrenom.replace(/[ \t]+(?=[,!.]|\u{1F44B})/gu, " ").replace(/[ \t]{2,}/g, " ");
  };

  const nbEnvoyes = useMemo(() => (clients ?? []).filter((c) => envoyes.has(c.numeroWhatsapp)).length, [clients, envoyes]);

  return (
    <div className="space-y-4">
      <div className="space-y-2 rounded border border-gray-700 p-3">
        <p className="text-sm font-semibold">Message (écris {"{prenom}"} là où le prénom doit apparaître)</p>
        <textarea
          value={message}
          onChange={(e) => changerMessage(e.target.value)}
          rows={7}
          className="w-full rounded border border-gray-600 bg-transparent p-2 text-sm"
        />
        <p className="text-xs text-gray-400">
          Rien ne part tout seul : chaque bouton ouvre WhatsApp avec ce message prêt, et tu appuies sur « Envoyer ». Ne relance pas une personne qui t&apos;a demandé d&apos;arrêter.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <select value={segment} onChange={(e) => setSegment(e.target.value as SegmentWhatsapp)} className="rounded border border-gray-600 bg-transparent px-2 py-1.5">
          <option value="sans_email">Clients sans email (actifs 30 jours)</option>
          <option value="tous">Tous les clients actifs (30 jours)</option>
        </select>
        <select value={limite} onChange={(e) => setLimite(Number(e.target.value))} className="rounded border border-gray-600 bg-transparent px-2 py-1.5">
          {[30, 60, 100, 200, 400].map((n) => (
            <option key={n} value={n}>
              {n} plus actifs
            </option>
          ))}
        </select>
        <button type="button" onClick={() => void charger()} className="rounded bg-white px-3 py-1.5 font-semibold text-black">
          Actualiser
        </button>
      </div>

      {erreur && <p className="text-sm text-red-500">{erreur}</p>}
      {!clients && !erreur && <p className="text-gray-500">Chargement…</p>}
      {clients && (
        <>
          <p className="text-sm text-gray-300">
            {nbEnvoyes} envoyé{nbEnvoyes > 1 ? "s" : ""} sur {clients.length} aujourd&apos;hui.{" "}
            <button type="button" onClick={reinitialiser} className="underline">
              Tout remettre à zéro
            </button>
          </p>
          <ul className="space-y-2">
            {clients.map((c) => {
              const fait = envoyes.has(c.numeroWhatsapp);
              return (
                <li key={c.numeroWhatsapp} className={`flex items-center justify-between gap-3 rounded border p-3 ${fait ? "border-green-700 bg-green-950/30" : "border-gray-700"}`}>
                  <div className="min-w-0 text-sm">
                    <p className="truncate font-semibold">{c.prenom || "(sans prénom)"}</p>
                    <p className="text-xs text-gray-400">
                      {c.nbCommandes} commande{c.nbCommandes > 1 ? "s" : ""} en 30 jours · dernière le {dateCourte(c.derniereCommande)} · …{c.fin}
                    </p>
                  </div>
                  <a
                    href={`https://wa.me/${c.numeroWhatsapp}?text=${encodeURIComponent(texteDe(c))}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => marquerEnvoye(c.numeroWhatsapp)}
                    className={`shrink-0 rounded px-4 py-3 text-sm font-extrabold ${fait ? "border border-green-600 text-green-400" : "bg-[#25D366] text-black"}`}
                  >
                    {fait ? "✓ Envoyé" : "WhatsApp"}
                  </a>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
