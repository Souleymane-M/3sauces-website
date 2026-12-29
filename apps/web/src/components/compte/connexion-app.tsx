"use client";

import { useState } from "react";
import { ChampMotDePasse } from "./champ-mot-de-passe";

type Mode = "connexion" | "lien";

const champ = "w-full rounded-lg border border-gray-300 bg-white px-3 py-3 text-base text-black";
const bouton = "w-full rounded-lg bg-[#8B2020] py-3 text-base font-bold text-white disabled:opacity-40";

/** Connexion à l'espace client, et « créer mon compte / mot de passe oublié » (même chemin : un lien par e-mail pour choisir son mot de passe). */
export function ConnexionCompteApp() {
  const [mode, setMode] = useState<Mode>("connexion");
  const [identifiant, setIdentifiant] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [email, setEmail] = useState("");
  const [besoinEmail, setBesoinEmail] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoye, setEnvoye] = useState<{ emailMasque: string | null } | null>(null);

  async function seConnecter() {
    setEnCours(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/compte/connexion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifiant, motDePasse }),
      });
      const data = await reponse.json().catch(() => ({}));
      if (!reponse.ok) setErreur(data.error ?? "Connexion impossible.");
      else window.location.reload();
    } catch {
      setErreur("Connexion impossible, réessaie.");
    } finally {
      setEnCours(false);
    }
  }

  async function demanderLien() {
    setEnCours(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/compte/lien", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifiant, email: besoinEmail ? email : undefined }),
      });
      const data = await reponse.json().catch(() => ({}));
      if (!reponse.ok) setErreur(data.error ?? "Impossible d'envoyer l'e-mail.");
      else if (data.besoinEmail) {
        setBesoinEmail(true);
        if (besoinEmail) setErreur("Vérifie ton e-mail.");
      } else setEnvoye({ emailMasque: typeof data.emailMasque === "string" ? data.emailMasque : null });
    } catch {
      setErreur("Connexion impossible, réessaie.");
    } finally {
      setEnCours(false);
    }
  }

  if (envoye) {
    return (
      <div className="rounded-xl bg-white p-6 text-center shadow">
        <p className="text-4xl">📧</p>
        <p className="mt-2 text-xl font-extrabold text-black">Regarde ta boîte mail</p>
        <p className="mt-2 text-sm text-gray-700">
          {envoye.emailMasque ? (
            <>
              On t&apos;a envoyé un e-mail à <strong>{envoye.emailMasque}</strong> avec un bouton pour choisir ton mot de passe.
            </>
          ) : (
            "On t'a envoyé un e-mail avec un bouton pour choisir ton mot de passe."
          )}{" "}
          Pense à regarder dans les courriers indésirables.
        </p>
        {erreur && <p className="mt-3 rounded-lg border-2 border-red-600 bg-red-50 p-2 text-sm font-semibold text-red-800">⚠️ {erreur}</p>}
        <button type="button" onClick={demanderLien} disabled={enCours} className={`${bouton} mt-5`}>
          {enCours ? "…" : "Renvoyer l'e-mail"}
        </button>
        <button type="button" onClick={() => { setEnvoye(null); setMode("connexion"); setBesoinEmail(false); setErreur(null); }} className="mt-4 w-full text-center text-sm font-semibold text-gray-700 underline">
          Retour à la connexion
        </button>
        <p className="mt-4 text-xs text-gray-600">Toujours rien ? Écris-nous sur WhatsApp au 06 39 63 81 78.</p>
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-white p-6 shadow">
      <h1 className="text-2xl font-extrabold text-black">{mode === "connexion" ? "Mon espace 3 Sauces" : "Créer mon compte / mot de passe oublié"}</h1>
      <p className="mt-1 text-sm text-gray-700">Tes points de fidélité, tes commandes, ton lien de parrainage.</p>

      <div className="mt-5 space-y-3">
        <input
          type="text"
          value={identifiant}
          onChange={(e) => setIdentifiant(e.target.value)}
          placeholder={mode === "lien" ? "Ton numéro de téléphone" : "Téléphone ou e-mail"}
          autoComplete="username"
          aria-label={mode === "lien" ? "Ton numéro de téléphone" : "Téléphone ou e-mail"}
          className={champ}
        />
        {mode === "connexion" && (
          <ChampMotDePasse
            valeur={motDePasse}
            onChange={setMotDePasse}
            placeholder="Mot de passe"
            autoComplete="current-password"
            onEntree={() => identifiant && motDePasse && seConnecter()}
          />
        )}
        {mode === "lien" && besoinEmail && (
          <>
            <p className="text-sm text-gray-700">Indique ton e-mail : on t&apos;envoie un lien pour choisir ton mot de passe.</p>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ton@email.com" autoComplete="email" aria-label="E-mail" className={champ} />
          </>
        )}
      </div>

      {erreur && <p className="mt-3 rounded-lg border-2 border-red-600 bg-red-50 p-2 text-sm font-semibold text-red-800">⚠️ {erreur}</p>}

      {mode === "connexion" ? (
        <>
          <button type="button" onClick={seConnecter} disabled={enCours || !identifiant.trim() || !motDePasse} className={`${bouton} mt-4`}>
            {enCours ? "…" : "Me connecter"}
          </button>
          <button type="button" onClick={() => { setMode("lien"); setErreur(null); }} className="mt-4 w-full text-center text-sm font-semibold text-[#8B2020] underline">
            Créer mon compte · Mot de passe oublié
          </button>
          <a href="/devis" className="mt-4 block rounded-lg border-2 border-[#8B2020] py-3 text-center text-base font-bold text-[#8B2020]">
            Faire un devis (sans compte)
          </a>
        </>
      ) : (
        <>
          <button type="button" onClick={demanderLien} disabled={enCours || !identifiant.trim() || (besoinEmail && !email.trim())} className={`${bouton} mt-4`}>
            {enCours ? "…" : besoinEmail ? "Envoyer le lien" : "Continuer"}
          </button>
          <button type="button" onClick={() => { setMode("connexion"); setBesoinEmail(false); setErreur(null); }} className="mt-4 w-full text-center text-sm font-semibold text-gray-700 underline">
            Retour à la connexion
          </button>
        </>
      )}
    </div>
  );
}
