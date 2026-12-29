"use client";

export function BoutonImprimer() {
  return (
    <button type="button" onClick={() => window.print()} className="w-full rounded-lg bg-[#8B2020] py-3 text-base font-bold text-white print:hidden">
      Imprimer ou enregistrer en PDF
    </button>
  );
}
