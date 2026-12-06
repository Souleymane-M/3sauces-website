"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Choix du mot de passe depuis le lien reçu par e-mail ; le client est ensuite connecté et envoyé sur son espace. */
export function MotDePasseCompteApp({ jeton }: { jeton: string }) {
  const routeur = useRouter();
  const [motDePasse, setMotDePasse] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function valider() {
    setErreur(null);
    if (motDePasse.length < 6) return setErreur("Ton mot de passe doit faire au moins 6 caractères.");
    if (motDePasse !== confirmation) return setErreur("Les deux mots de passe ne sont pas identiques.");
    setEnCours(true);
    try {
      const reponse = await fetch("/api/compte/mot-de-passe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jeton, motDePasse }),
      });
      const data = await reponse.json().catch(() => ({}));
      if (!reponse.ok) setErreur(data.error ?? "Impossible d'enregistrer.");
      else routeur.push("/compte");
    } catch {
      setErreur("Connexion impossible, réessaie.");
    } finally {
      setEnCours(false);
    }
  }

  const champ = "w-full rounded-lg border border-gray-300 bg-white px-3 py-3 text-base text-black";
  return (
    <div className="rounded-xl bg-white p-6 shadow">
      <h1 className="text-2xl font-extrabold text-black">Choisis ton mot de passe</h1>
      <p className="mt-1 text-sm text-gray-700">6 caractères minimum, comme tu veux. Ton e-mail est confirmé en même temps.</p>
      <div className="mt-5 space-y-3">
        <input type="password" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} placeholder="Mot de passe" autoComplete="new-password" aria-label="Mot de passe" className={champ} />
        <input
          type="password"
          value={confirmation}
          onChange={(e) => setConfirmation(e.target.value)}
          placeholder="Répète le mot de passe"
          autoComplete="new-password"
          aria-label="Répète le mot de passe"
          className={champ}
          onKeyDown={(e) => e.key === "Enter" && valider()}
        />
      </div>
      {erreur && <p className="mt-3 rounded-lg border-2 border-red-600 bg-red-50 p-2 text-sm font-semibold text-red-800">⚠️ {erreur}</p>}
      <button type="button" onClick={valider} disabled={enCours || !motDePasse} className="mt-4 w-full rounded-lg bg-[#8B2020] py-3 text-base font-bold text-white disabled:opacity-40">
        {enCours ? "…" : "Valider"}
      </button>
    </div>
  );
}
