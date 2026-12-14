"use client";

import { useMemo, useState } from "react";
import type { Categorie } from "@3sauces/supabase";
import { CATEGORIES, type ProduitAdmin } from "@/lib/patron/produits-types";
import { FAMILLES_BOISSON, type FamilleBoisson } from "@/lib/boissons";
import type { OptionAdmin } from "@/lib/patron/options-types";
import { ListeOptions, type CompteOptions } from "./options-app";

interface CarteAppProps {
  produitsInitiaux: ProduitAdmin[];
  /** Listes de choix (viandes, sauces, parfums) : réservées au patron, absentes de l'espace équipe. */
  options?: { viandes: OptionAdmin[]; sauces: OptionAdmin[]; saveurs: OptionAdmin[]; parfums2l: OptionAdmin[] };
}

/** Rubriques qui sont des produits vendus, dans l'ordre de la grille. Les autres catégories n'apparaissent que si elles ont un produit. */
const RUBRIQUES_PRODUITS: { id: Categorie; libelle: string; emoji: string }[] = [
  { id: "grillade", libelle: "Grillades", emoji: "🍢" },
  { id: "snacking", libelle: "Tacos & barquettes", emoji: "🌮" },
  { id: "accompagnement", libelle: "Accompag\u00adnements", emoji: "🍟" },
  { id: "plat_du_jour", libelle: "Plats du jour", emoji: "🍲" },
  { id: "menu_special", libelle: "Menus", emoji: "🎓" },
  { id: "boisson", libelle: "Boissons", emoji: "🥤" },
  { id: "petit_dejeuner", libelle: "Petit déjeuner", emoji: "🥐" },
];

/** Listes de ce que le client choisit ou ajoute dans un plat. */
const RUBRIQUES_CHOIX = [
  { id: "viandes", libelle: "Viandes au choix", emoji: "🥩" },
  { id: "sauces", libelle: "Sauces au choix", emoji: "🥫" },
  { id: "supplement", libelle: "Supplé\u00adments payants", emoji: "➕" },
] as const;

type Rubrique = Categorie | "viandes" | "sauces";

interface Brouillon {
  nom: string;
  categorie: Categorie;
  description: string;
  prix: string;
  nbViandesMax: string;
  viandeImposee: string;
  nbSaucesIncluses: string;
  autoriseExtras: boolean;
  nbSaveursMax: boolean;
  canetteIncluse: boolean;
  saladeIncluse: boolean;
  saladePrixOption: string;
  accompagnementInclus: boolean;
  familleBoisson: string;
}

function versBrouillon(p: ProduitAdmin): Brouillon {
  return {
    nom: p.nom,
    categorie: p.categorie,
    description: p.description ?? "",
    prix: p.prix !== null ? String(p.prix) : "",
    nbViandesMax: String(p.nbViandesMax),
    viandeImposee: p.viandeImposee ?? "",
    nbSaucesIncluses: String(p.nbSaucesIncluses),
    autoriseExtras: p.autoriseExtras,
    nbSaveursMax: p.nbSaveursMax > 0,
    canetteIncluse: p.canetteIncluse,
    saladeIncluse: p.saladeIncluse,
    saladePrixOption: p.saladePrixOption !== null ? String(p.saladePrixOption) : "",
    accompagnementInclus: p.accompagnementInclus,
    familleBoisson: p.familleBoisson ?? "",
  };
}

function rangFamille(famille: ProduitAdmin["familleBoisson"]): number {
  const i = FAMILLES_BOISSON.findIndex((f) => f.valeur === famille);
  return i === -1 ? FAMILLES_BOISSON.length : i;
}

function libelleDe(categorie: Categorie): string {
  return CATEGORIES.find((c) => c.valeur === categorie)?.libelle ?? categorie;
}

const inputClasse = "w-full rounded-lg border border-gray-300 bg-white p-2 text-base text-gray-900";

/**
 * Quantité exacte d'un plat du jour : boutons − / + et saisie directe, avec
 * un bouton « Illimité » explicite (un champ vide avec un simple
 * placeholder ne ressemblait pas à quelque chose de modifiable, demande du
 * patron, 2026-10-26). Chaque action enregistre tout de suite.
 */
function StockJourEditeur({ stockJour, onChanger }: { stockJour: number | null; onChanger: (valeur: string) => void }) {
  const [brouillon, setBrouillon] = useState<string | null>(null);
  const affiche = brouillon ?? (stockJour === null ? "" : String(stockJour));

  function valider(texte: string) {
    setBrouillon(null);
    onChanger(texte);
  }

  return (
    <div className="mt-2">
      <div className="text-xs text-gray-600">
        Quantité disponible aujourd&apos;hui :{" "}
        <span className={stockJour === null ? "font-semibold text-orange-700" : "font-semibold text-green-700"}>
          {stockJour === null ? "illimité" : `${stockJour} restant${stockJour > 1 ? "s" : ""}`}
        </span>
      </div>
      <div className="mt-1 flex items-center gap-2">
        <button
          type="button"
          aria-label="Retirer 1"
          onClick={() => valider(String(Math.max(0, (stockJour ?? 0) - 1)))}
          disabled={stockJour === null}
          className="h-9 w-9 rounded border border-gray-300 bg-white text-lg font-bold text-gray-900 disabled:opacity-40"
        >
          −
        </button>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={999}
          value={affiche}
          placeholder="0"
          onChange={(e) => setBrouillon(e.target.value)}
          onBlur={() => brouillon !== null && brouillon.trim() !== "" && valider(brouillon)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && brouillon !== null && brouillon.trim() !== "") valider(brouillon);
          }}
          className="h-9 w-20 rounded border border-gray-300 bg-white text-center text-base text-gray-900"
        />
        <button
          type="button"
          aria-label="Ajouter 1"
          onClick={() => valider(String((stockJour ?? 0) + 1))}
          className="h-9 w-9 rounded border border-gray-300 bg-white text-lg font-bold text-gray-900"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => valider("")}
          disabled={stockJour === null}
          className="h-9 rounded border border-gray-300 px-3 text-xs font-semibold text-gray-700 disabled:opacity-40"
        >
          Illimité
        </button>
      </div>
    </div>
  );
}

/**
 * Onglet « Carte » de /patron (demande du patron, 2026-12-14) : toutes les rubriques visibles d'un coup d'œil, sans faire défiler ; on en touche une
 * pour voir son contenu. Chaque chose n'est rangée qu'à un seul endroit (les parfums sont avec leur boisson).
 */
export function CarteApp({ produitsInitiaux, options }: CarteAppProps) {
  const [rubrique, setRubrique] = useState<Rubrique>("grillade");
  const [comptes, setComptes] = useState<Record<"viandes" | "sauces", CompteOptions>>({
    viandes: compter(options?.viandes ?? []),
    sauces: compter(options?.sauces ?? []),
  });
  const [produits, setProduits] = useState<ProduitAdmin[]>(produitsInitiaux);
  const [erreur, setErreur] = useState<string | null>(null);

  const [produitEnEdition, setProduitEnEdition] = useState<string | null>(null);
  const [brouillon, setBrouillon] = useState<Brouillon | null>(null);
  const [enregistrementEnCours, setEnregistrementEnCours] = useState(false);

  const [sectionAjout, setSectionAjout] = useState<string | null>(null);
  const [familleAjout, setFamilleAjout] = useState<FamilleBoisson | null>(null);
  const [categorieAjout, setCategorieAjout] = useState<Categorie>("grillade");
  const [nouveau, setNouveau] = useState({ nom: "", description: "", prix: "" });
  const [ajoutEnCours, setAjoutEnCours] = useState(false);

  // Toutes les catégories s'affichent toujours, même vides — structure
  // stable, jamais une catégorie qui "disparaît" parce qu'elle n'a plus de
  // produit. Triées par `ordre` (pas alphabétique) : c'est justement ce que
  // les flèches ▲▼ permettent de changer.
  const parCategorie = useMemo(() => {
    const groupes = new Map<Categorie, ProduitAdmin[]>();
    for (const p of produits) {
      const liste = groupes.get(p.categorie) ?? [];
      liste.push(p);
      groupes.set(p.categorie, liste);
    }
    return CATEGORIES.map((c) => ({
      ...c,
      // Boissons : regroupées par famille (canettes, 2L, 50cl, eau, puis à classer), puis par `ordre`.
      produits: (groupes.get(c.valeur) ?? []).sort((a, b) =>
        c.valeur === "boisson"
          ? rangFamille(a.familleBoisson) - rangFamille(b.familleBoisson) || a.ordre - b.ordre
          : a.ordre - b.ordre
      ),
    }));
  }, [produits]);

  function ouvrirEdition(produit: ProduitAdmin) {
    setErreur(null);
    setProduitEnEdition(produit.id);
    setBrouillon(versBrouillon(produit));
  }

  function fermerEdition() {
    setProduitEnEdition(null);
    setBrouillon(null);
  }

  function modifierBrouillon<K extends keyof Brouillon>(champ: K, valeur: Brouillon[K]) {
    setBrouillon((precedent) => (precedent ? { ...precedent, [champ]: valeur } : precedent));
  }

  async function basculerActif(produit: ProduitAdmin) {
    setErreur(null);
    const nouvelActif = !produit.actif;
    setProduits((precedent) => precedent.map((p) => (p.id === produit.id ? { ...p, actif: nouvelActif } : p)));

    const reponse = await fetch("/api/patron/produits", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: produit.id, actif: nouvelActif }),
    });
    if (!reponse.ok) {
      setProduits((precedent) => precedent.map((p) => (p.id === produit.id ? { ...p, actif: produit.actif } : p)));
      const data = await reponse.json().catch(() => ({}));
      setErreur(data.error ?? "Échec de la mise à jour.");
    }
  }

  /** Saisie quotidienne du stock (plats du jour) — `valeur` vide = illimité. */
  async function mettreAJourStock(produit: ProduitAdmin, valeur: string) {
    setErreur(null);
    const stockJour = valeur.trim() === "" ? null : Number(valeur);
    if (stockJour !== null && (!Number.isInteger(stockJour) || stockJour < 0)) return;

    const ancienStock = produit.stockJour;
    setProduits((precedent) => precedent.map((p) => (p.id === produit.id ? { ...p, stockJour } : p)));

    const reponse = await fetch("/api/patron/produits", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: produit.id, stockJour }),
    });
    if (!reponse.ok) {
      setProduits((precedent) => precedent.map((p) => (p.id === produit.id ? { ...p, stockJour: ancienStock } : p)));
      const data = await reponse.json().catch(() => ({}));
      setErreur(data.error ?? "Échec de la mise à jour.");
    }
  }

  // Échange l'`ordre` du produit avec son voisin dans la même catégorie —
  // toujours recalculé depuis l'état courant (jamais depuis la liste déjà
  // triée passée au rendu, qui peut être obsolète après un clic précédent).
  async function deplacer(produit: ProduitAdmin, direction: "haut" | "bas") {
    const memeCategorie = produits
      .filter(
        (p) =>
          p.categorie === produit.categorie && (produit.categorie !== "boisson" || p.familleBoisson === produit.familleBoisson)
      )
      .sort((a, b) => a.ordre - b.ordre);
    const index = memeCategorie.findIndex((p) => p.id === produit.id);
    const voisinIndex = direction === "haut" ? index - 1 : index + 1;
    if (voisinIndex < 0 || voisinIndex >= memeCategorie.length) return;
    const voisin = memeCategorie[voisinIndex];

    setErreur(null);
    const ordreProduit = produit.ordre;
    const ordreVoisin = voisin.ordre;
    setProduits((precedent) =>
      precedent.map((p) => {
        if (p.id === produit.id) return { ...p, ordre: ordreVoisin };
        if (p.id === voisin.id) return { ...p, ordre: ordreProduit };
        return p;
      })
    );

    const [r1, r2] = await Promise.all([
      fetch("/api/patron/produits", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: produit.id, ordre: ordreVoisin }),
      }),
      fetch("/api/patron/produits", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: voisin.id, ordre: ordreProduit }),
      }),
    ]);
    if (!r1.ok || !r2.ok) {
      setProduits((precedent) =>
        precedent.map((p) => {
          if (p.id === produit.id) return { ...p, ordre: ordreProduit };
          if (p.id === voisin.id) return { ...p, ordre: ordreVoisin };
          return p;
        })
      );
      setErreur("Échec du déplacement.");
    }
  }

  async function enregistrer() {
    const produit = produits.find((p) => p.id === produitEnEdition);
    if (!produit || !brouillon) return;

    const nom = brouillon.nom.trim();
    if (!nom) {
      setErreur("Le nom ne peut pas être vide.");
      return;
    }
    const prix = brouillon.prix.trim() === "" ? null : Number(brouillon.prix.replace(",", "."));
    if (prix !== null && (!Number.isFinite(prix) || prix < 0)) {
      setErreur("Prix invalide.");
      return;
    }
    const nbViandesMax = Number(brouillon.nbViandesMax);
    const nbSaucesIncluses = Number(brouillon.nbSaucesIncluses);
    if (!Number.isInteger(nbViandesMax) || nbViandesMax < 0 || nbViandesMax > 4) {
      setErreur("Nombre de viandes invalide (0 à 4).");
      return;
    }
    if (!Number.isInteger(nbSaucesIncluses) || nbSaucesIncluses < 0) {
      setErreur("Nombre de sauces incluses invalide.");
      return;
    }
    const saladePrixOption =
      brouillon.saladePrixOption.trim() === "" ? null : Number(brouillon.saladePrixOption.replace(",", "."));
    if (saladePrixOption !== null && (!Number.isFinite(saladePrixOption) || saladePrixOption < 0)) {
      setErreur("Prix de l'option salade invalide.");
      return;
    }

    setErreur(null);
    setEnregistrementEnCours(true);
    try {
      const payload = {
        id: produit.id,
        nom,
        categorie: brouillon.categorie,
        description: brouillon.description.trim() || null,
        prix,
        nbViandesMax,
        viandeImposee: brouillon.viandeImposee.trim() || null,
        nbSaucesIncluses,
        autoriseExtras: brouillon.autoriseExtras,
        nbSaveursMax: brouillon.nbSaveursMax ? 1 : 0,
        canetteIncluse: brouillon.canetteIncluse,
        saladeIncluse: brouillon.saladeIncluse,
        saladePrixOption,
        accompagnementInclus: brouillon.accompagnementInclus,
        familleBoisson: brouillon.categorie === "boisson" && brouillon.familleBoisson ? brouillon.familleBoisson : null,
      };
      const reponse = await fetch("/api/patron/produits", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!reponse.ok) {
        const data = await reponse.json().catch(() => ({}));
        setErreur(data.error ?? "Échec de l'enregistrement.");
        return;
      }
      const produitMisAJour: ProduitAdmin = {
        ...produit,
        nom,
        categorie: brouillon.categorie,
        description: payload.description,
        prix,
        nbViandesMax,
        viandeImposee: payload.viandeImposee,
        nbSaucesIncluses,
        autoriseExtras: brouillon.autoriseExtras,
        nbSaveursMax: payload.nbSaveursMax,
        canetteIncluse: brouillon.canetteIncluse,
        saladeIncluse: brouillon.saladeIncluse,
        saladePrixOption,
        accompagnementInclus: brouillon.accompagnementInclus,
        familleBoisson: payload.familleBoisson as ProduitAdmin["familleBoisson"],
      };
      setProduits((precedent) => precedent.map((p) => (p.id === produit.id ? produitMisAJour : p)));
      fermerEdition();
    } finally {
      setEnregistrementEnCours(false);
    }
  }

  async function supprimer(produit: ProduitAdmin) {
    if (!confirm(`Supprimer définitivement « ${produit.nom} » ?`)) return;
    setErreur(null);
    const precedents = produits;
    setProduits((precedent) => precedent.filter((p) => p.id !== produit.id));
    if (produitEnEdition === produit.id) fermerEdition();

    const reponse = await fetch("/api/patron/produits", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: produit.id }),
    });
    if (!reponse.ok) {
      setProduits(precedents);
      const data = await reponse.json().catch(() => ({}));
      setErreur(data.error ?? "Échec de la suppression.");
    }
  }

  function ouvrirAjout(categorie: Categorie, famille: FamilleBoisson | null) {
    setErreur(null);
    setCategorieAjout(categorie);
    setFamilleAjout(famille);
    setSectionAjout(famille ?? categorie);
    setNouveau({ nom: "", description: "", prix: "" });
  }

  async function ajouter() {
    if (!sectionAjout) return;
    const nom = nouveau.nom.trim();
    if (!nom) {
      setErreur("Indique un nom pour le nouveau produit.");
      return;
    }
    const prix = nouveau.prix.trim() === "" ? null : Number(nouveau.prix.replace(",", "."));
    if (prix !== null && (!Number.isFinite(prix) || prix < 0)) {
      setErreur("Prix invalide.");
      return;
    }

    setErreur(null);
    setAjoutEnCours(true);
    try {
      const reponse = await fetch("/api/patron/produits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nom,
          categorie: categorieAjout,
          familleBoisson: familleAjout,
          description: nouveau.description.trim() || null,
          prix,
        }),
      });
      const data = await reponse.json().catch(() => ({}));
      if (!reponse.ok) {
        setErreur(data.error ?? "Échec de la création.");
        return;
      }
      const relecture = await fetch("/api/patron/produits", { cache: "no-store" });
      const relectureData = await relecture.json().catch(() => ({ produits: [] }));
      setProduits(relectureData.produits ?? []);
      setSectionAjout(null);
    } finally {
      setAjoutEnCours(false);
    }
  }

  function rendreGroupe(groupe: { valeur: Categorie; famille: FamilleBoisson | null; libelle: string | null; produits: ProduitAdmin[] }) {
    const cle = groupe.famille ?? groupe.valeur;
    return (
      <div className="space-y-2">
        {groupe.libelle && <h3 className="text-sm font-bold uppercase tracking-wide text-[#8B2020]">{groupe.libelle}</h3>}

        {groupe.produits.length === 0 && <p className="text-sm text-gray-600">Aucun produit.</p>}

        <ul className="space-y-2">
          {groupe.produits.map((produit, index) =>
            produitEnEdition === produit.id && brouillon ? (
              <li key={produit.id} className="space-y-2 rounded border border-[#8B2020] bg-white p-3">
                <input
                  value={brouillon.nom}
                  onChange={(e) => modifierBrouillon("nom", e.target.value)}
                  placeholder="Nom du produit"
                  className={inputClasse}
                />

                <CategorieChamp
                  categorieActuelle={brouillon.categorie}
                  onConfirmer={(c) => modifierBrouillon("categorie", c)}
                />
                {brouillon.categorie === "boisson" && (
                  <label className="block text-sm text-gray-600">
                    Type de boisson (pour bien les séparer sur le site et en caisse)
                    <select
                      value={brouillon.familleBoisson}
                      onChange={(e) => modifierBrouillon("familleBoisson", e.target.value)}
                      className={`mt-1 ${inputClasse}`}
                    >
                      <option value="">À classer</option>
                      {FAMILLES_BOISSON.map((f) => (
                        <option key={f.valeur} value={f.valeur}>
                          {f.libelle}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <input
                  value={brouillon.description}
                  onChange={(e) => modifierBrouillon("description", e.target.value)}
                  placeholder="Description courte (optionnel)"
                  className={inputClasse}
                />
                <input
                  value={brouillon.prix}
                  onChange={(e) => modifierBrouillon("prix", e.target.value)}
                  placeholder="Prix en € (vide = prix libre)"
                  inputMode="decimal"
                  className={inputClasse}
                />

                <details className="rounded border border-gray-300 p-2">
                  <summary className="cursor-pointer text-xs text-gray-700">Options avancées</summary>
                  <div className="mt-2 space-y-2">
                    <label className="block text-sm text-gray-600">
                      Viande imposée (ex: Poulet — laisser vide sinon)
                      <input
                        value={brouillon.viandeImposee}
                        onChange={(e) => modifierBrouillon("viandeImposee", e.target.value)}
                        className={`mt-1 ${inputClasse}`}
                      />
                    </label>
                    <label className="block text-sm text-gray-600">
                      Nombre de viandes à choisir (0 à 4)
                      <input
                        value={brouillon.nbViandesMax}
                        onChange={(e) => modifierBrouillon("nbViandesMax", e.target.value)}
                        inputMode="numeric"
                        className={`mt-1 ${inputClasse}`}
                      />
                    </label>
                    <label className="block text-sm text-gray-600">
                      Nombre de sauces incluses
                      <input
                        value={brouillon.nbSaucesIncluses}
                        onChange={(e) => modifierBrouillon("nbSaucesIncluses", e.target.value)}
                        inputMode="numeric"
                        className={`mt-1 ${inputClasse}`}
                      />
                    </label>
                    <label className="flex items-center gap-2 text-sm text-gray-600">
                      <input
                        type="checkbox"
                        checked={brouillon.autoriseExtras}
                        onChange={(e) => modifierBrouillon("autoriseExtras", e.target.checked)}
                      />
                      Autorise les extras (viande/sauce supplémentaire)
                    </label>
                    <label className="flex items-center gap-2 text-sm text-gray-600">
                      <input
                        type="checkbox"
                        checked={brouillon.nbSaveursMax}
                        onChange={(e) => modifierBrouillon("nbSaveursMax", e.target.checked)}
                      />
                      Propose un choix de saveur (boisson)
                    </label>
                    <label className="flex items-center gap-2 text-sm text-gray-600">
                      <input
                        type="checkbox"
                        checked={brouillon.canetteIncluse}
                        onChange={(e) => modifierBrouillon("canetteIncluse", e.target.checked)}
                      />
                      Canette incluse dans le prix
                    </label>
                    <label className="flex items-center gap-2 text-sm text-gray-600">
                      <input
                        type="checkbox"
                        checked={brouillon.saladeIncluse}
                        onChange={(e) => modifierBrouillon("saladeIncluse", e.target.checked)}
                      />
                      Salade incluse (le client doit choisir de la garder ou non)
                    </label>
                    <label className="block text-sm text-gray-600">
                      Prix salade en option, en € (vide = non proposée)
                      <input
                        value={brouillon.saladePrixOption}
                        onChange={(e) => modifierBrouillon("saladePrixOption", e.target.value)}
                        placeholder="Vide = non proposée"
                        inputMode="decimal"
                        className={`mt-1 ${inputClasse}`}
                      />
                    </label>
                    <label className="flex items-center gap-2 text-sm text-gray-600">
                      <input
                        type="checkbox"
                        checked={brouillon.accompagnementInclus}
                        onChange={(e) => modifierBrouillon("accompagnementInclus", e.target.checked)}
                      />
                      Accompagnement inclus (choix gratuit obligatoire parmi les accompagnements actifs, ex: Plat du jour)
                    </label>
                  </div>
                </details>

                <div className="flex items-center gap-2 text-sm">
                  <span className="text-gray-600">Ordre sur le site :</span>
                  <button type="button" onClick={() => deplacer(produit, "haut")} disabled={index === 0} aria-label="Monter" className="rounded border border-gray-300 px-3 py-1 text-gray-900 disabled:opacity-30">
                    ▲
                  </button>
                  <button type="button" onClick={() => deplacer(produit, "bas")} disabled={index === groupe.produits.length - 1} aria-label="Descendre" className="rounded border border-gray-300 px-3 py-1 text-gray-900 disabled:opacity-30">
                    ▼
                  </button>
                  <button type="button" onClick={() => supprimer(produit)} className="ml-auto text-red-700 underline">
                    Supprimer
                  </button>
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={enregistrer}
                    disabled={enregistrementEnCours}
                    className="flex-1 rounded bg-[#8B2020] py-2 text-sm font-semibold text-white disabled:opacity-40"
                  >
                    {enregistrementEnCours ? "Enregistrement…" : "Enregistrer"}
                  </button>
                  <button
                    onClick={fermerEdition}
                    disabled={enregistrementEnCours}
                    className="rounded border border-gray-300 px-4 py-2 text-sm text-gray-700 disabled:opacity-40"
                  >
                    Annuler
                  </button>
                </div>
              </li>
            ) : (
              <li key={produit.id} className={`rounded-lg border border-gray-200 bg-white px-3 py-2 ${produit.actif ? "" : "opacity-60"}`}>
                <div className="flex items-center gap-3">
                  <button type="button" onClick={() => ouvrirEdition(produit)} className="min-w-0 flex-1 text-left">
                    <span className="block text-base font-semibold text-gray-900">{produit.nom}</span>
                    <span className="block text-sm text-gray-600">
                      {produit.prix !== null ? `${produit.prix.toFixed(2)} €` : "Prix libre"} · <span className="text-blue-700 underline">Modifier</span>
                    </span>
                  </button>
                  <InterrupteurActif actif={produit.actif} onBasculer={() => basculerActif(produit)} />
                </div>
                {produit.categorie === "plat_du_jour" && produit.actif && (
                  <StockJourEditeur stockJour={produit.stockJour} onChanger={(valeur) => mettreAJourStock(produit, valeur)} />
                )}
              </li>
            )
          )}
        </ul>

        {sectionAjout === cle ? (
          <div className="space-y-2 rounded border border-dashed border-gray-300 p-3">
            <input
              value={nouveau.nom}
              onChange={(e) => setNouveau((p) => ({ ...p, nom: e.target.value }))}
              placeholder="Nom du produit"
              className={inputClasse}
            />
            <input
              value={nouveau.description}
              onChange={(e) => setNouveau((p) => ({ ...p, description: e.target.value }))}
              placeholder="Description courte (optionnel)"
              className={inputClasse}
            />
            <input
              value={nouveau.prix}
              onChange={(e) => setNouveau((p) => ({ ...p, prix: e.target.value }))}
              placeholder="Prix en € (vide = prix libre)"
              inputMode="decimal"
              className={inputClasse}
            />
            <p className="text-sm text-gray-600">
              Les options avancées (viandes, sauces, saveur, canette) se règlent après création, via « Modifier ».
            </p>
            <div className="flex gap-2">
              <button
                onClick={ajouter}
                disabled={ajoutEnCours}
                className="flex-1 rounded bg-[#8B2020] py-2 text-sm font-semibold text-white disabled:opacity-40"
              >
                {ajoutEnCours ? "Ajout…" : "Ajouter"}
              </button>
              <button
                onClick={() => setSectionAjout(null)}
                disabled={ajoutEnCours}
                className="rounded border border-gray-300 px-4 py-2 text-sm text-gray-700 disabled:opacity-40"
              >
                Annuler
              </button>
            </div>
          </div>
        ) : (
          <button
            onClick={() => ouvrirAjout(groupe.valeur, groupe.famille)}
            className="w-full rounded-lg border border-dashed border-gray-400 py-2 text-sm font-semibold text-gray-700"
          >
            {groupe.famille === "canette" || groupe.famille === "boisson_2l" ? "+ Autre format ou autre prix (un parfum s’ajoute plus bas)" : "+ Ajouter un produit"}
          </button>
        )}
      </div>
    );
  }

  const deCategorie = (c: Categorie) => parCategorie.find((g) => g.valeur === c)?.produits ?? [];
  const tuiles = RUBRIQUES_PRODUITS.filter((t) => t.id !== "petit_dejeuner" || deCategorie(t.id).length > 0);

  function tuile(id: Rubrique, libelle: string, emoji: string) {
    const compte = id === "viandes" || id === "sauces" ? comptes[id] : compter(deCategorie(id));
    const choisie = rubrique === id;
    return (
      <button
        key={id}
        type="button"
        aria-pressed={choisie}
        onClick={() => {
          setRubrique(id);
          fermerEdition();
          setSectionAjout(null);
          setErreur(null);
        }}
        className={`flex min-h-[78px] flex-col items-center justify-center rounded-xl border-2 px-1 py-1.5 text-center leading-tight ${
          choisie ? "border-[#8B2020] bg-[#8B2020] text-white" : "border-gray-200 bg-white text-gray-900"
        }`}
      >
        <span className="text-xl">{emoji}</span>
        <span className="text-[13px] font-bold">{libelle}</span>
        <span className={`text-[11px] ${choisie ? "text-white/90" : "text-gray-500"}`}>
          {compte.actifs} actif{compte.actifs > 1 ? "s" : ""} sur {compte.total}
        </span>
      </button>
    );
  }

  const groupesAffiches: Parameters<typeof rendreGroupe>[0][] =
    rubrique === "viandes" || rubrique === "sauces"
      ? []
      : rubrique === "boisson"
        ? [
            ...FAMILLES_BOISSON.map((f) => ({ valeur: rubrique, famille: f.valeur, libelle: f.libelle, produits: deCategorie(rubrique).filter((p) => p.familleBoisson === f.valeur) })),
            ...(deCategorie(rubrique).some((p) => !p.familleBoisson)
              ? [{ valeur: rubrique, famille: null, libelle: "À classer", produits: deCategorie(rubrique).filter((p) => !p.familleBoisson) }]
              : []),
          ]
        : [{ valeur: rubrique, famille: null, libelle: null, produits: deCategorie(rubrique) }];

  return (
    <div className="mx-auto max-w-lg space-y-3">
      <div className="grid grid-cols-3 gap-2">{tuiles.map((t) => tuile(t.id, t.libelle, t.emoji))}</div>
      {options ? (
        <>
          <p className="text-xs font-bold uppercase tracking-wide text-gray-500">Ce que le client choisit dans son plat</p>
          <div className="grid grid-cols-3 gap-2">{RUBRIQUES_CHOIX.map((t) => tuile(t.id, t.libelle, t.emoji))}</div>
        </>
      ) : (
        <div className="grid grid-cols-3 gap-2">{tuile("supplement", "Supplé\u00adments payants", "➕")}</div>
      )}

      <div className="space-y-4 border-t-2 border-gray-200 pt-3">
        {erreur && <p className="text-sm font-semibold text-orange-700">{erreur}</p>}
        {groupesAffiches.map((groupe) => (
          <section key={groupe.famille ?? groupe.libelle ?? groupe.valeur} className="space-y-2">
            {rendreGroupe(groupe)}
            {options && groupe.famille === "canette" && <ListeOptions type="saveurs" titre="Parfums des canettes" optionsInitiales={options.saveurs} />}
            {options && groupe.famille === "boisson_2l" && <ListeOptions type="parfums2l" titre="Parfums des 2 L" optionsInitiales={options.parfums2l} />}
          </section>
        ))}
        {/* Toujours montées, seulement masquées : leurs changements restent quand on change de rubrique. */}
        {options && (
          <>
            <div className={rubrique === "viandes" ? "" : "hidden"}>
              <ListeOptions type="viandes" titre="Viandes au choix" optionsInitiales={options.viandes} onCompte={(c) => setComptes((p) => ({ ...p, viandes: c }))} />
            </div>
            <div className={rubrique === "sauces" ? "" : "hidden"}>
              <ListeOptions type="sauces" titre="Sauces au choix" optionsInitiales={options.sauces} onCompte={(c) => setComptes((p) => ({ ...p, sauces: c }))} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function compter(liste: { actif: boolean }[]): CompteOptions {
  return { actifs: liste.filter((e) => e.actif).length, total: liste.length };
}

function InterrupteurActif({ actif, onBasculer }: { actif: boolean; onBasculer: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <button
        type="button"
        role="switch"
        aria-checked={actif}
        onClick={onBasculer}
        className={`relative h-6 w-11 rounded-full transition-colors ${actif ? "bg-green-600" : "bg-gray-300"}`}
      >
        <span
          className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
            actif ? "translate-x-5" : "translate-x-0"
          }`}
        />
      </button>
      <span className="w-12 text-xs text-gray-600">{actif ? "Actif" : "Inactif"}</span>
    </div>
  );
}

/**
 * Catégorie affichée en lecture seule par défaut ("Menu spécial") avec un
 * lien pour la changer — le changement n'est appliqué au brouillon qu'après
 * confirmation explicite du message "passera de X à Y", jamais via un
 * simple <select> qu'on peut modifier par inadvertance.
 */
function CategorieChamp({
  categorieActuelle,
  onConfirmer,
}: {
  categorieActuelle: Categorie;
  onConfirmer: (c: Categorie) => void;
}) {
  const [enCours, setEnCours] = useState(false);
  const [choix, setChoix] = useState<Categorie>(categorieActuelle);

  if (!enCours) {
    return (
      <div className="text-xs text-gray-600">
        Catégorie : <span className="text-gray-900">{libelleDe(categorieActuelle)}</span>{" "}
        <button
          type="button"
          onClick={() => {
            setChoix(categorieActuelle);
            setEnCours(true);
          }}
          className="text-blue-700 underline"
        >
          Changer de catégorie
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded border border-orange-300 bg-orange-50 p-2">
      <select value={choix} onChange={(e) => setChoix(e.target.value as Categorie)} className={inputClasse}>
        {CATEGORIES.map((c) => (
          <option key={c.valeur} value={c.valeur}>
            {c.libelle}
          </option>
        ))}
      </select>
      {choix !== categorieActuelle && (
        <p className="text-xs text-orange-800">
          Ce produit passera de « {libelleDe(categorieActuelle)} » à « {libelleDe(choix)} ».
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => {
            onConfirmer(choix);
            setEnCours(false);
          }}
          disabled={choix === categorieActuelle}
          className="flex-1 rounded bg-[#8B2020] py-1.5 text-xs font-semibold text-white disabled:opacity-40"
        >
          Confirmer
        </button>
        <button
          type="button"
          onClick={() => setEnCours(false)}
          className="rounded border border-gray-300 px-3 py-1.5 text-xs text-gray-700"
        >
          Annuler
        </button>
      </div>
    </div>
  );
}
