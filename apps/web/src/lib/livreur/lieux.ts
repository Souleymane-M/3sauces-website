/**
 * Regroupement des livraisons par LIEU de livraison pour l'écran livreur : une tournée se fait établissement par établissement
 * (université, lycée, technopole) ou village par village (Dembéni, Iloni, Tsararano, Hajangoua, Ongojou), jamais commande par commande.
 * Les adresses sont saisies à la main (« Université », « Université de Mayotte », « College Iloni »…) : on les ramène à un même lieu.
 */
import { VILLAGES } from "@/lib/commande-publique/lieux-livraison";

const sansAccents = (texte: string) => texte.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Nom du lieu de livraison : un des 3 lieux principaux du site, sinon le village, sinon « Autres adresses ». */
export function lieuDeLivraison(adresse: string | null): string {
  const brute = (adresse ?? "").trim();
  if (!brute) return "Adresse non précisée";
  const a = sansAccents(brute);
  if (a.includes("sakouli")) return "Plage de Sakouli";
  if (a.includes("univ")) return "Université de Mayotte";
  if (a.includes("technopole")) return "Technopole";
  if (a.includes("lycee") && !a.includes("tsararano")) return "Lycée de Dembéni";
  // Adresses de village : « Village — précision » (c'est la partie avant « — » qui décide), sinon le village cité n'importe où.
  const avantTiret = sansAccents(brute.split("—")[0] ?? "");
  const village = VILLAGES.find((v) => avantTiret.includes(sansAccents(v.nom))) ?? VILLAGES.find((v) => a.includes(sansAccents(v.nom)));
  if (village) return village.nom;
  // Anciennes saisies sans village (« College », « College Iloni ») : le collège est à Iloni.
  if (a.includes("college")) return "Iloni";
  return "Autres adresses";
}

export interface LivraisonTriable {
  adresse: string | null;
  heureSouhaitee: string | null;
}

/**
 * Trie les livraisons par lieu (le lieu dont la première livraison est la plus proche en premier), puis par heure dans chaque lieu :
 * les livraisons d'un même lieu se suivent, ce qui permet d'afficher un en-tête par lieu.
 */
export function trierParLieu<T extends LivraisonTriable>(livraisons: T[]): T[] {
  const heure = (l: T) => (l.heureSouhaitee ? new Date(l.heureSouhaitee).getTime() : Number.MAX_SAFE_INTEGER);
  const premiere = new Map<string, number>();
  for (const l of livraisons) {
    const lieu = lieuDeLivraison(l.adresse);
    premiere.set(lieu, Math.min(premiere.get(lieu) ?? Number.MAX_SAFE_INTEGER, heure(l)));
  }
  return [...livraisons].sort((x, y) => {
    const lx = lieuDeLivraison(x.adresse);
    const ly = lieuDeLivraison(y.adresse);
    if (lx !== ly) return (premiere.get(lx) ?? 0) - (premiere.get(ly) ?? 0) || lx.localeCompare(ly);
    return heure(x) - heure(y);
  });
}

export interface GroupeParLieu<T> {
  lieu: string;
  livraisons: T[];
}

/**
 * Regroupe des livraisons par lieu SANS changer leur ordre à l'intérieur d'un lieu (l'appelant les a déjà triées). Les lieux sont classés
 * par heure demandée la plus proche, puis par nom.
 */
export function grouperParLieu<T extends LivraisonTriable>(livraisons: T[]): GroupeParLieu<T>[] {
  const heure = (l: T) => (l.heureSouhaitee ? new Date(l.heureSouhaitee).getTime() : Number.MAX_SAFE_INTEGER);
  const groupes = new Map<string, T[]>();
  for (const l of livraisons) {
    const lieu = lieuDeLivraison(l.adresse);
    const liste = groupes.get(lieu);
    if (liste) liste.push(l);
    else groupes.set(lieu, [l]);
  }
  const premiere = (liste: T[]) => Math.min(...liste.map(heure));
  return [...groupes]
    .map(([lieu, liste]) => ({ lieu, livraisons: liste }))
    .sort((a, b) => premiere(a.livraisons) - premiere(b.livraisons) || a.lieu.localeCompare(b.lieu));
}
