"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ClientWhatsapp, CibleWhatsapp, GroupeWhatsapp } from "@/lib/patron/whatsapp-jour";

const CLE_MESSAGE = "3sauces-whatsapp-message";
const CLE_CONTACTES = "3sauces-whatsapp-contactes";
/** Un client déjà contacté depuis moins de ce nombre de jours est masqué de la liste (on ne relance pas deux fois de suite). */
const JOURS_MASQUE = 14;

/** Message proposé par groupe (le patron peut le modifier : sa version est gardée sur cet appareil). */
const MESSAGES_PAR_DEFAUT: Record<GroupeWhatsapp, string> = {
  actifs:
    "Bonjour {prenom} 👋 C'est 3 Sauces.\n🍗 Nouveau : ½ poulet grillé + frites + salade + canette = 13 € (commande avant 12 h, quantité limitée).\nEt une canette offerte dès 10 € d'achat jusqu'au 11 janvier.\n👉 https://3sauces.fr/?src=wa-actifs",
  refroidis:
    "Bonjour {prenom} 👋 3 Sauces à Iloni. Ça fait un moment qu'on ne t'a pas vu !\nNouveau cette semaine : ½ poulet grillé + frites + salade + canette = 13 € (commande avant 12 h sur 3sauces.fr).\nEt une canette offerte dès 10 € d'achat jusqu'au 11 janvier.\nOn serait contents de te revoir 🙂\n👉 https://3sauces.fr/?src=whatsapp-reviens",
  partis:
    "Bonjour {prenom}, 3 Sauces à Iloni. Beaucoup de choses ont changé depuis ta dernière commande : poulet grillé, canette offerte dès 10 € d'achat, livraison dans toute la commune de Dembéni.\nVoilà le site pour commander :\n👉 https://3sauces.fr/?src=whatsapp-reviens",
};
const LIBELLES_GROUPES: Record<GroupeWhatsapp, string> = {
  actifs: "Actifs : dernière commande il y a moins de 30 jours",
  refroidis: "Refroidis : dernière commande il y a 31 à 60 jours",
  partis: "Partis : dernière commande il y a 61 à 120 jours",
};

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
  const [groupe, setGroupe] = useState<GroupeWhatsapp>("refroidis");
  const [cible, setCible] = useState<CibleWhatsapp>("sans_email");
  const [limite, setLimite] = useState(30);
  const [message, setMessage] = useState(MESSAGES_PAR_DEFAUT.refroidis);
  const [envoyes, setEnvoyes] = useState<Set<string>>(new Set());
  // Mémoire des clients déjà contactés (numéro -> jour), gardée plusieurs jours sur cet appareil pour ne pas les reproposer.
  const [contactes, setContactes] = useState<Record<string, string>>({});
  const cleEnvoyes = `3sauces-whatsapp-envoyes-${jourMayotte()}`;

  useEffect(() => {
    const m = lire(`${CLE_MESSAGE}-${groupe}`);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMessage(m ?? MESSAGES_PAR_DEFAUT[groupe]);
  }, [groupe]);

  useEffect(() => {
    try {
      const brut = lire(CLE_CONTACTES);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (brut) setContactes(JSON.parse(brut) as Record<string, string>);
    } catch {
      setContactes({});
    }
  }, []);

  useEffect(() => {
    const e = lire(cleEnvoyes);
    if (e) {
      try {
        // eslint-disable-next-line react-hooks/set-state-in-effect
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
      const reponse = await fetch(`/api/patron/whatsapp-jour?groupe=${groupe}&cible=${cible}&limite=${limite}`, { cache: "no-store" });
      const data = await reponse.json().catch(() => ({}));
      if (!reponse.ok) {
        setErreur(data.error ?? "Chargement impossible.");
        return;
      }
      setClients(data.clients as ClientWhatsapp[]);
    } catch {
      setErreur("Chargement impossible, réessaie.");
    }
  }, [groupe, cible, limite]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger();
  }, [charger]);

  function changerMessage(valeur: string) {
    setMessage(valeur);
    ecrire(`${CLE_MESSAGE}-${groupe}`, valeur);
  }

  function marquerEnvoye(numero: string) {
    setContactes((prec) => {
      const suivant = { ...prec, [numero]: jourMayotte() };
      ecrire(CLE_CONTACTES, JSON.stringify(suivant));
      return suivant;
    });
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

  // Masque ceux contactés depuis moins de JOURS_MASQUE jours, sauf ceux contactés aujourd'hui (ils restent visibles, en vert).
  const aujourdhui = jourMayotte();
  const [maintenant] = useState(() => Date.now());
  const clientsAffiches = useMemo(() => {
    const limiteMasque = maintenant - JOURS_MASQUE * 86_400_000;
    return (clients ?? []).filter((c) => {
      const jour = contactes[c.numeroWhatsapp];
      if (!jour || jour === aujourdhui) return true;
      return new Date(jour).getTime() < limiteMasque;
    });
  }, [clients, contactes, aujourdhui, maintenant]);
  const nbMasques = (clients ?? []).length - clientsAffiches.length;
  const nbEnvoyes = useMemo(() => clientsAffiches.filter((c) => envoyes.has(c.numeroWhatsapp)).length, [clientsAffiches, envoyes]);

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
        <select value={groupe} onChange={(e) => setGroupe(e.target.value as GroupeWhatsapp)} className="rounded border border-gray-600 bg-transparent px-2 py-1.5">
          {(Object.keys(LIBELLES_GROUPES) as GroupeWhatsapp[]).map((g) => (
            <option key={g} value={g}>
              {LIBELLES_GROUPES[g]}
            </option>
          ))}
        </select>
        <select value={cible} onChange={(e) => setCible(e.target.value as CibleWhatsapp)} className="rounded border border-gray-600 bg-transparent px-2 py-1.5">
          <option value="sans_email">Sans email seulement</option>
          <option value="tous">Avec ou sans email</option>
        </select>
        <select value={limite} onChange={(e) => setLimite(Number(e.target.value))} className="rounded border border-gray-600 bg-transparent px-2 py-1.5">
          {[30, 60, 100, 200, 400].map((n) => (
            <option key={n} value={n}>
              {n} plus fidèles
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
            {nbEnvoyes} envoyé{nbEnvoyes > 1 ? "s" : ""} sur {clientsAffiches.length} aujourd&apos;hui.{nbMasques > 0 ? ` ${nbMasques} déjà contacté${nbMasques > 1 ? "s" : ""} ces ${JOURS_MASQUE} derniers jours (masqué${nbMasques > 1 ? "s" : ""}).` : ""}{" "}
            <button type="button" onClick={reinitialiser} className="underline">
              Tout remettre à zéro
            </button>
          </p>
          <ul className="space-y-2">
            {clientsAffiches.map((c) => {
              const fait = envoyes.has(c.numeroWhatsapp);
              return (
                <li key={c.numeroWhatsapp} className={`flex items-center justify-between gap-3 rounded border p-3 ${fait ? "border-green-700 bg-green-950/30" : "border-gray-700"}`}>
                  <div className="min-w-0 text-sm">
                    <p className="truncate font-semibold">{c.prenom || "(sans prénom)"}</p>
                    <p className="text-xs text-gray-400">
                      {c.nbCommandes} commande{c.nbCommandes > 1 ? "s" : ""} · dernière le {dateCourte(c.derniereCommande)} · …{c.fin}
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
