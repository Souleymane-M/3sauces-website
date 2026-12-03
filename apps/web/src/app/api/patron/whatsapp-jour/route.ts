import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/get-session";
import { listerClientsWhatsapp, type CibleWhatsapp, type GroupeWhatsapp } from "@/lib/patron/whatsapp-jour";

/** Clients à relancer par WhatsApp (`?groupe=actifs|refroidis|partis&cible=sans_email|tous&limite=60`) — lecture seule, réservée au patron. */
export async function GET(request: Request) {
  const session = await requireRole(["patron"]);
  if (!session) {
    return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const groupeBrut = params.get("groupe");
  const groupe: GroupeWhatsapp = groupeBrut === "refroidis" || groupeBrut === "partis" ? groupeBrut : "actifs";
  const cible: CibleWhatsapp = params.get("cible") === "tous" ? "tous" : "sans_email";
  const limiteBrute = Number(params.get("limite"));
  const limite = Number.isFinite(limiteBrute) && limiteBrute > 0 ? Math.floor(limiteBrute) : 60;

  try {
    return NextResponse.json({ clients: await listerClientsWhatsapp(groupe, cible, limite) });
  } catch (e) {
    console.error("[/api/patron/whatsapp-jour] échec :", e);
    return NextResponse.json({ error: "Chargement impossible, réessaie." }, { status: 500 });
  }
}
