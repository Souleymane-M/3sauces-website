"use client";

import { useState } from "react";
import type { AccueilClient } from "@/lib/compte/compte";
import { ChampMotDePasse } from "./champ-mot-de-passe";

const champ = "w-full rounded-lg border border-gray-300 bg-white px-3 py-3 text-base text-black";
const bouton = "w-full rounded-lg bg-[#8B2020] py-3 text-base font-bold text-white disabled:opacity-40";

type Retour = { ok: boolean; texte: string } | null;

function Message({ retour }: { retour: Retour }) {
  if (!retour) return null;
  return (
    <p className={`mt-3 rounded-lg border-2 p-2 text-sm font-semibold ${retour.ok ? "border-[#2D5A27] bg-green-50 text-green-900" : "border-red-600 bg-red-50 text-red-800"}`}>
      {retour.ok ? "✅" : "⚠️"} {retour.texte}
    </p>
  );
}

async function envoyer(url: string, corps: object): Promise<Retour & { ok: boolean }> {
  try {
    const reponse = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
    const data = await reponse.json().catch(() => ({}));
    return reponse.ok ? { ok: true, texte: "" } : { ok: false, texte: data.error ?? "Impossible d'enregistrer." };
  } catch {
    return { ok: false, texte: "Connexion impossible, réessaie." };
  }
}

/** « Mes informations » : prénom et nom, mot de passe, e-mail (le téléphone identifie le compte et ne se change pas ici). */
export function InfosCompteApp({ accueil }: { accueil: AccueilClient }) {
  const [prenom, setPrenom] = useState(accueil.prenom ?? "");
  const [nom, setNom] = useState(accueil.nom ?? "");
  const [retourIdentite, setRetourIdentite] = useState<Retour>(null);
  const [actuel, setActuel] = useState("");
  const [nouveau, setNouveau] = useState("");
  const [retourMdp, setRetourMdp] = useState<Retour>(null);
  const [nouvelEmail, setNouvelEmail] = useState("");
  const [mdpEmail, setMdpEmail] = useState("");
  const [retourEmail, setRetourEmail] = useState<Retour>(null);
  const [enCours, setEnCours] = useState<string | null>(null);

  async function enregistrerIdentite() {
    setEnCours("identite");
    const r = await envoyer("/api/compte/infos", { prenom, nom });
    setRetourIdentite(r.ok ? { ok: true, texte: "Tes informations sont enregistrées." } : r);
    setEnCours(null);
  }
  async function changerMdp() {
    setEnCours("mdp");
    const r = await envoyer("/api/compte/changer-mot-de-passe", { actuel, nouveau });
    setRetourMdp(r.ok ? { ok: true, texte: "Ton mot de passe est changé." } : r);
    if (r.ok) {
      setActuel("");
      setNouveau("");
    }
    setEnCours(null);
  }
  async function changerEmail() {
    setEnCours("email");
    const r = await envoyer("/api/compte/changer-email", { motDePasse: mdpEmail, email: nouvelEmail });
    setRetourEmail(r.ok ? { ok: true, texte: "On t'a envoyé un e-mail à ta nouvelle adresse : clique sur le bouton pour confirmer le changement." } : r);
    if (r.ok) setMdpEmail("");
    setEnCours(null);
  }

  return (
    <details className="rounded-xl bg-white p-6 shadow">
      <summary className="cursor-pointer text-lg font-extrabold text-black">⚙️ Mes informations</summary>

      <section className="mt-4">
        <h3 className="font-bold text-black">Mon nom</h3>
        <div className="mt-2 space-y-2">
          <input value={prenom} onChange={(e) => setPrenom(e.target.value)} placeholder="Prénom" aria-label="Prénom" autoComplete="given-name" className={champ} />
          <input value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Nom" aria-label="Nom" autoComplete="family-name" className={champ} />
        </div>
        <button type="button" onClick={enregistrerIdentite} disabled={enCours !== null || !prenom.trim()} className={`${bouton} mt-3`}>
          {enCours === "identite" ? "…" : "Enregistrer"}
        </button>
        <Message retour={retourIdentite} />
      </section>

      <section className="mt-6 border-t border-gray-200 pt-4">
        <h3 className="font-bold text-black">Mon e-mail</h3>
        <p className="mt-1 text-sm text-gray-700">Actuel : {accueil.email ?? "—"}</p>
        <div className="mt-2 space-y-2">
          <input type="email" value={nouvelEmail} onChange={(e) => setNouvelEmail(e.target.value)} placeholder="Nouvel e-mail" aria-label="Nouvel e-mail" autoComplete="email" className={champ} />
          <ChampMotDePasse valeur={mdpEmail} onChange={setMdpEmail} placeholder="Ton mot de passe" autoComplete="current-password" />
        </div>
        <button type="button" onClick={changerEmail} disabled={enCours !== null || !nouvelEmail.trim() || !mdpEmail} className={`${bouton} mt-3`}>
          {enCours === "email" ? "…" : "Changer mon e-mail"}
        </button>
        <Message retour={retourEmail} />
      </section>

      <section className="mt-6 border-t border-gray-200 pt-4">
        <h3 className="font-bold text-black">Mon mot de passe</h3>
        <div className="mt-2 space-y-2">
          <ChampMotDePasse valeur={actuel} onChange={setActuel} placeholder="Mot de passe actuel" autoComplete="current-password" />
          <ChampMotDePasse valeur={nouveau} onChange={setNouveau} placeholder="Nouveau mot de passe" autoComplete="new-password" onEntree={changerMdp} />
        </div>
        <button type="button" onClick={changerMdp} disabled={enCours !== null || !actuel || !nouveau} className={`${bouton} mt-3`}>
          {enCours === "mdp" ? "…" : "Changer mon mot de passe"}
        </button>
        <Message retour={retourMdp} />
      </section>

      <p className="mt-6 text-xs text-gray-600">Ton numéro de téléphone identifie ton compte : pour le changer, écris-nous sur WhatsApp au 06 39 63 81 78.</p>
    </details>
  );
}
