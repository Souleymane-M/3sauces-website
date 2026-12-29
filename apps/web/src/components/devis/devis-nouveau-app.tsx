"use client";

import { useState } from "react";
import { arrondi, euros, type LieuFrais, type ModeDevis } from "@/lib/devis/types";

const champ = "w-full rounded-lg border border-gray-300 bg-white px-3 py-3 text-base text-black";
const bouton = "w-full rounded-lg bg-[#8B2020] py-3 text-base font-bold text-white disabled:opacity-40";
const carteBlanche = "rounded-xl bg-white p-5 shadow space-y-3";
const choix = (on: boolean) => `w-full rounded-lg border-2 py-3 text-base font-bold text-black ${on ? "border-[#2D5A27] bg-[#eaf3e8]" : "border-gray-300 bg-white"}`;

const TITRES: Record<string, string> = {
  plat_du_jour: "Plats",
  menu_special: "Menus",
  snacking: "Tacos et barquettes",
  grillade: "Grillades",
  accompagnement: "Accompagnements",
  supplement: "Suppléments",
  boisson: "Boissons",
};

interface Props {
  carte: { id: string; nom: string; prix: number; categorie: string }[];
  lieux: LieuFrais[];
  client: { nom: string; telephone: string; email: string };
  aujourdhui: string;
}

/** 1. À livrer ou à récupérer, jour, heure. 2. Les articles, avec le total. */
export function DevisNouveauApp({ carte, lieux, client, aujourdhui }: Props) {
  const [etape, setEtape] = useState<1 | 2>(1);
  const [mode, setMode] = useState<ModeDevis | null>(null);
  const [jour, setJour] = useState("");
  const [heure, setHeure] = useState("");
  const [lieu, setLieu] = useState("");
  const [repere, setRepere] = useState("");
  const [quantites, setQuantites] = useState<Record<string, number>>({});
  const [nom, setNom] = useState(client.nom);
  const [telephone, setTelephone] = useState(client.telephone);
  const [email, setEmail] = useState(client.email);
  const [precisions, setPrecisions] = useState("");
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const frais = mode === "livraison" ? (lieux.find((l) => l.nom === lieu)?.frais ?? 0) : 0;
  const articles = carte.filter((p) => (quantites[p.id] ?? 0) > 0);
  const total = arrondi(articles.reduce((t, p) => t + p.prix * quantites[p.id], 0) + frais);
  // Les plats d'abord, puis le reste, dans l'ordre des titres.
  const ordre = Object.keys(TITRES);
  const categories = [...new Set(carte.map((p) => p.categorie))].sort((a, b) => ordre.indexOf(a) - ordre.indexOf(b));
  const pretEtape1 = mode !== null && jour >= aujourdhui && heure !== "" && (mode === "retrait" || lieu !== "");

  const changer = (id: string, n: number) => setQuantites((q) => ({ ...q, [id]: Math.min(10000, Math.max(0, n)) }));

  async function creer() {
    setEnCours(true);
    setErreur(null);
    try {
      const r = await fetch("/api/devis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nom, telephone, email, mode, jour, heure, lieu, repere, precisions, articles: articles.map((p) => ({ produitId: p.id, quantite: quantites[p.id] })) }),
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok) window.location.assign(`/devis/${data.id}`);
      else {
        setErreur(data.error ?? "Impossible d'enregistrer.");
        setEnCours(false);
      }
    } catch {
      setErreur("Connexion impossible, réessayez.");
      setEnCours(false);
    }
  }

  if (etape === 1) {
    return (
      <div className={carteBlanche}>
        <h1 className="text-2xl font-extrabold text-black">Votre devis est pour :</h1>
        <button type="button" className={choix(mode === "livraison")} onClick={() => setMode("livraison")}>À livrer</button>
        <button type="button" className={choix(mode === "retrait")} onClick={() => setMode("retrait")}>À récupérer</button>
        <label className="block text-sm font-bold text-black">
          Quel jour ?
          <input type="date" min={aujourdhui} value={jour} onChange={(e) => setJour(e.target.value)} className={champ} />
        </label>
        <label className="block text-sm font-bold text-black">
          À quelle heure ?
          <input type="time" value={heure} onChange={(e) => setHeure(e.target.value)} className={champ} />
        </label>
        {mode === "livraison" && (
          <>
            <label className="block text-sm font-bold text-black">
              Où livrer ?
              <select value={lieu} onChange={(e) => setLieu(e.target.value)} className={champ}>
                <option value="">Choisir un lieu</option>
                {lieux.map((l) => (
                  <option key={l.nom} value={l.nom}>{l.frais > 0 ? `${l.nom} (livraison ${euros(l.frais)})` : l.nom}</option>
                ))}
              </select>
            </label>
            <input value={repere} onChange={(e) => setRepere(e.target.value)} placeholder="Un repère pour vous trouver" aria-label="Repère" className={champ} />
          </>
        )}
        <button type="button" className={bouton} disabled={!pretEtape1} onClick={() => { setEtape(2); window.scrollTo(0, 0); }}>Choisir mes plats</button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <button type="button" onClick={() => setEtape(1)} className="text-sm font-bold text-[#8B2020]">‹ Retour</button>
      {categories.map((c) => (
        <div key={c} className={carteBlanche}>
          <h2 className="text-lg font-extrabold text-black">{TITRES[c] ?? c}</h2>
          {carte.filter((p) => p.categorie === c).map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 border-b border-gray-200 pb-2">
              <div>
                <p className="text-base text-black">{p.nom}</p>
                <p className="text-sm text-gray-600">{euros(p.prix)}</p>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" aria-label={`Retirer ${p.nom}`} onClick={() => changer(p.id, (quantites[p.id] ?? 0) - 1)} className="h-10 w-10 rounded-full border-2 border-[#8B2020] text-xl font-bold text-[#8B2020]">−</button>
                <input inputMode="numeric" aria-label={`Quantité ${p.nom}`} value={quantites[p.id] ?? 0} onChange={(e) => changer(p.id, Number(e.target.value.replace(/\D/g, "")))} className="w-14 rounded border border-gray-300 py-2 text-center text-base font-bold text-black" />
                <button type="button" aria-label={`Ajouter ${p.nom}`} onClick={() => changer(p.id, (quantites[p.id] ?? 0) + 1)} className="h-10 w-10 rounded-full bg-[#8B2020] text-xl font-bold text-white">+</button>
              </div>
            </div>
          ))}
        </div>
      ))}
      <div className={carteBlanche}>
        <input value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Votre nom, ou celui de l'entreprise" aria-label="Nom" className={champ} />
        <input type="tel" value={telephone} onChange={(e) => setTelephone(e.target.value)} placeholder="Téléphone" aria-label="Téléphone" className={champ} />
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="E-mail" aria-label="E-mail" className={champ} />
        <textarea value={precisions} onChange={(e) => setPrecisions(e.target.value)} placeholder="Précisions (viandes, sauces…)" aria-label="Précisions" rows={3} className={champ} />
      </div>
      <div className="sticky bottom-0 space-y-2 rounded-t-xl border-t-2 border-[#8B2020] bg-white p-4">
        {frais > 0 && <p className="flex justify-between text-sm text-gray-700"><span>Frais de livraison</span><span>{euros(frais)}</span></p>}
        <p className="flex justify-between text-xl font-extrabold text-black"><span>Total</span><span>{euros(total)}</span></p>
        {erreur && <p className="rounded-lg border-2 border-red-600 bg-red-50 p-2 text-sm font-semibold text-red-800">⚠️ {erreur}</p>}
        <button type="button" className={bouton} disabled={enCours || articles.length === 0 || !nom.trim() || !telephone.trim() || !email.trim()} onClick={creer}>
          {enCours ? "…" : "Voir mon devis"}
        </button>
      </div>
    </div>
  );
}
