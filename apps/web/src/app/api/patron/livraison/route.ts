import { NextResponse } from "next/server";
import { requireRoleMetier } from "@/lib/auth/get-session";
import { basculerLivraisonActive } from "@/lib/patron/parametres";
import { basculerLieuLivraison } from "@/lib/commande-publique/lieux-desactives";
import { basculerCreneau, chargerCreneauxFermes } from "@/lib/commande-publique/creneaux-fermes-base";
import { createServiceSupabaseClient } from "@3sauces/supabase";

export async function GET() {
  if (!(await requireRoleMetier(["comptoir"]))) {
    return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  }
  const supabase = createServiceSupabaseClient();
  const { data, error } = await supabase.from("parametres_livraison").select("heure_debut, heure_fin").eq("id", true).single();
  if (error || !data) return NextResponse.json({ error: "Horaires introuvables." }, { status: 500 });
  return NextResponse.json({ fermes: await chargerCreneauxFermes(supabase), heureDebut: data.heure_debut, heureFin: data.heure_fin });
}

export async function PATCH(request: Request) {
  const session = await requireRoleMetier(["comptoir"]);
  if (!session) {
    return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { actif?: boolean; lieuId?: string; creneau?: string } | null;
  if (typeof body?.actif !== "boolean") {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  try {
    // Avec `creneau` : un créneau (pour un lieu ou « tous ») ; avec `lieuId` seul : un lieu ; sans : interrupteur général.
    if (typeof body.creneau === "string") await basculerCreneau(body.lieuId ?? "tous", body.creneau, body.actif);
    else if (typeof body.lieuId === "string") await basculerLieuLivraison(body.lieuId, body.actif);
    else await basculerLivraisonActive(body.actif);
    return NextResponse.json({ ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erreur inconnue.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
