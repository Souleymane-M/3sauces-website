import Link from "next/link";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/get-session";
import { devisCommandes } from "@/lib/devis/devis";
import { DevisEquipeApp } from "@/components/devis/devis-equipe-app";

export const dynamic = "force-dynamic";

export default async function CaisseDevisPage() {
  if (!(await requireRole(["employe"]))) redirect("/caisse");
  // Tant que la base n'est pas prête, la page le dit au lieu de planter.
  const devis = await devisCommandes();
  return (
    <main className="min-h-screen bg-[#F5F0E8] p-4 sm:p-8">
      <div className="mx-auto max-w-2xl space-y-4">
        <Link href="/caisse" className="font-bold text-[#8B2020]">‹ Caisse</Link>
        <h1 className="text-2xl font-bold text-gray-900">Devis commandés</h1>
        <DevisEquipeApp devis={devis} />
      </div>
    </main>
  );
}
