import { NextResponse } from "next/server";
import { requireRoleMetier } from "@/lib/auth/get-session";
import { basculerCaisseOuverte } from "@/lib/patron/parametres";

export async function PATCH(request: Request) {
  const session = await requireRoleMetier(["comptoir"]);
  if (!session) {
    return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { ouverte?: boolean } | null;
  if (typeof body?.ouverte !== "boolean") {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  try {
    await basculerCaisseOuverte(body.ouverte);
    return NextResponse.json({ ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erreur inconnue.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
