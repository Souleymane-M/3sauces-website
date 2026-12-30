"use client";

import { useState } from "react";
import { ChampMotDePasse } from "./champ-mot-de-passe";
import { PROFILS_CLIENT, type ProfilClient } from "@/lib/profil-client";

const champ = "w-full rounded-lg border border-gray-300 bg-white p-3 text-base text-black";
const bouton = "mt-4 block w-full rounded-lg bg-[#8B2020] py-3 text-center text-base font-bold text-white disabled:opacity-40";

interface Props {
  jeton: string;
  telephone: string;
  prenomInitial: string;
  nomInitial: string;
  profilInitial: ProfilClient | null;
  demanderEmail: boolean;
}

/** « Termine ta fiche » : le numéro est connu, le client ajoute prénom, e-mail et mot de passe. */
export function FicheApp({ jeton, telephone, prenomInitial, nomInitial, profilInitial, demanderEmail }: Props) {
  const [prenom, setPrenom] = useState(prenomInitial);
  const [nom, setNom] = useState(nomInitial);
  const [profil, setProfil] = useState<string>(profilInitial ?? "");
  const [email, setEmail] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [active, setActive] = useState(false);
  const complet = prenom.trim() && nom.trim() && motDePasse && (!demanderEmail || email.trim());

  async function valider() {
    if (!complet || enCours) return;
    setErreur(null);
    setEnCours(true);
    try {
      const reponse = await fetch("/api/compte/fiche", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jeton, prenom, nom, profil, email, motDePasse }),
      });
      const data = await reponse.json().catch(() => ({}));
      if (!reponse.ok) setErreur(data.error ?? "Impossible d'enregistrer.");
      else setActive(true);
    } catch {
      setErreur("Connexion impossible, réessaie.");
    } finally {
      setEnCours(false);
    }
  }

  if (active) {
    return (
      <div className="rounded-xl bg-white p-6 text-center shadow">
        <h1 className="text-2xl font-extrabold text-black">Ton compte est activé ✅</h1>
        <p className="mt-3 text-sm text-gray-700">Les points de fidélité d&apos;une commande sont ajoutés le lendemain.</p>
        <a href="/compte" className={bouton}>
          Voir mon espace 3 Sauces
        </a>
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-white p-6 shadow">
      <h1 className="text-2xl font-extrabold text-black">Termine ta fiche</h1>
      <p className="mt-1 text-sm text-gray-700">Tes points de fidélité, tes commandes, ton lien de parrainage.</p>
      <div className="mt-4 space-y-3">
        <div>
          <p className="mb-1 text-sm font-bold text-black">Ton numéro</p>
          <p className="rounded-lg border border-gray-300 bg-gray-100 p-3 font-bold text-black">{telephone}</p>
        </div>
        <label className="block text-sm font-bold text-black">
          Prénom
          <input type="text" value={prenom} onChange={(e) => setPrenom(e.target.value)} autoComplete="given-name" className={`${champ} mt-1 font-normal`} />
        </label>
        <label className="block text-sm font-bold text-black">
          Nom
          <input type="text" value={nom} onChange={(e) => setNom(e.target.value)} autoComplete="family-name" className={`${champ} mt-1 font-normal`} />
        </label>
        {demanderEmail && (
          <label className="block text-sm font-bold text-black">
            E-mail
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ton@email.com" autoComplete="email" className={`${champ} mt-1 font-normal`} />
          </label>
        )}
        <div>
          <p className="mb-1 text-sm font-bold text-black">Choisis ton mot de passe</p>
          <ChampMotDePasse valeur={motDePasse} onChange={setMotDePasse} placeholder="Mot de passe" autoComplete="new-password" onEntree={valider} />
        </div>
        <label className="block text-sm font-bold text-black">
          Tu es… <span className="font-normal text-gray-600">(facultatif)</span>
          <select value={profil} onChange={(e) => setProfil(e.target.value)} className={`${champ} mt-1 font-normal`}>
            <option value="">Choisir</option>
            {PROFILS_CLIENT.map((p) => (
              <option key={p.valeur} value={p.valeur}>
                {p.libelle}
              </option>
            ))}
          </select>
        </label>
      </div>
      {erreur && <p className="mt-3 rounded-lg border-2 border-red-600 bg-red-50 p-2 text-sm font-semibold text-red-800">⚠️ {erreur}</p>}
      <button type="button" onClick={valider} disabled={enCours || !complet} className={bouton}>
        {enCours ? "…" : "Activer mon compte"}
      </button>
    </div>
  );
}
