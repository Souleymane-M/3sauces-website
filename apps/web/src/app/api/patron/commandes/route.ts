import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth/get-session";
import { listerHistoriqueCommandes } from "@/lib/patron/commandes-historique";

/**
 * Recherche dans l'historique des commandes depuis /patron (onglet « Commandes ») : par numéro (`?numero=1750`) ou par jour
 * (`?jour=2026-12-01`, heure de Mayotte). Lecture seule, réservée au patron.
 */
export async function GET(request: Request) {
  const session = await requireRole(["patron"]);
  if (!session) {
    return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const numeroBrut = params.get("numero");
  const jour = params.get("jour");

  try {
    if (numeroBrut) {
      const numero = Number(numeroBrut.replace(/\D/g, ""));
      if (!Number.isInteger(numero) || numero <= 0) {
        return NextResponse.json({ error: "Numéro de commande invalide." }, { status: 400 });
      }
      return NextResponse.json({ commandes: await listerHistoriqueCommandes({ numero }) });
    }
    if (jour) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(jour)) {
        return NextResponse.json({ error: "Date invalide." }, { status: 400 });
      }
      return NextResponse.json({ commandes: await listerHistoriqueCommandes({ jour }) });
    }
    return NextResponse.json({ error: "Indique un numéro de commande ou un jour." }, { status: 400 });
  } catch (e) {
    console.error("[/api/patron/commandes] échec recherche :", e);
    return NextResponse.json({ error: "Recherche impossible, réessaie." }, { status: 500 });
  }
}
