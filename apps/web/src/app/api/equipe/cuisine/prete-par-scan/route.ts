import { NextResponse } from "next/server";
import { requireRoleMetier } from "@/lib/auth/get-session";
import { annulerPretePourScan, marquerPretePourScan } from "@/lib/livreur/commandes";

/**
 * « Prête » par scan du ticket : la cuisine ou le comptoir (et le patron) flashe le QR du ticket livraison, la commande passe « prête ».
 * Body : `{ qrCode, annuler?: true }` — `annuler` remet une commande « prête » en préparation (erreur de scan).
 */
export async function POST(request: Request) {
  const session = await requireRoleMetier(["cuisine", "comptoir"]);
  if (!session) {
    return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { qrCode?: string; annuler?: boolean } | null;
  const qrCode = typeof body?.qrCode === "string" ? body.qrCode.trim() : "";
  if (!qrCode || qrCode.length > 100) {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  // Le patron n'a pas forcément de rôle métier : l'événement est alors enregistré au nom de la cuisine.
  const roleMetier = session.rolesMetier.includes("comptoir") && !session.rolesMetier.includes("cuisine") ? "comptoir" : "cuisine";

  try {
    if (body?.annuler === true) {
      return NextResponse.json({ ok: true, ...(await annulerPretePourScan(qrCode, session.profilId, roleMetier)) });
    }
    return NextResponse.json({ ok: true, resultat: await marquerPretePourScan(qrCode, session.profilId, roleMetier) });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erreur inconnue.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
