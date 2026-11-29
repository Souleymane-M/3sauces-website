import { redirect } from "next/navigation";
import { normaliserSourceCampagne } from "@/lib/campagne";
import { normaliserCodeParrainage } from "@/lib/parrainage";

/** L'étiquette de campagne (`?src=`) doit survivre à la redirection, sinon elle est perdue avant d'être lue. */
export default async function Home({ searchParams }: PageProps<"/">) {
  const { src, offre, parrain } = await searchParams;
  const source = normaliserSourceCampagne(Array.isArray(src) ? src[0] : src);
  const parametres = new URLSearchParams();
  if (source) parametres.set("src", source);
  // Lien direct vers une offre : Menu Étudiant ou formule poulet grillé (seules valeurs acceptées).
  const offreBrute = Array.isArray(offre) ? offre[0] : offre;
  if (offreBrute === "menu-etudiant" || offreBrute === "poulet-grille") parametres.set("offre", offreBrute);
  // Lien d'un ami (parrainage) : le code survit à la redirection.
  const codeParrain = normaliserCodeParrainage(Array.isArray(parrain) ? parrain[0] : parrain);
  if (codeParrain) parametres.set("parrain", codeParrain);
  const suite = parametres.toString();
  redirect(suite ? `/commander?${suite}` : "/commander");
}
