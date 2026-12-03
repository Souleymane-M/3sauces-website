import { NextResponse } from "next/server";
import { requireRoleMetier } from "@/lib/auth/get-session";
import { basculerLivraisonActive } from "@/lib/patron/parametres";
import { basculerLieuLivraison } from "@/lib/commande-publique/lieux-desactives";

export async function PATCH(request: Request) {
  const session = await requireRoleMetier(["comptoir"]);
  if (!session) {
    return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { actif?: boolean; lieuId?: string } | null;
  if (typeof body?.actif !== "boolean") {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  try {
    // Avec `lieuId` : active/désactive un seul lieu ; sans : interrupteur général.
    if (typeof body.lieuId === "string") await basculerLieuLivraison(body.lieuId, body.actif);
    else await basculerLivraisonActive(body.actif);
    return NextResponse.json({ ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erreur inconnue.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
