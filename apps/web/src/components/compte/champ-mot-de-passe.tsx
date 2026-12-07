"use client";

import { useState } from "react";

interface ChampMotDePasseProps {
  valeur: string;
  onChange: (valeur: string) => void;
  placeholder: string;
  autoComplete: "current-password" | "new-password";
  onEntree?: () => void;
  /** Quand fourni, l'affichage est piloté par le parent (plusieurs champs qui s'affichent ensemble). */
  visible?: boolean;
  onBasculer?: () => void;
}

/** Champ de mot de passe avec un bouton « Afficher / Masquer » (demande du patron, 2026-12-07). */
export function ChampMotDePasse({ valeur, onChange, placeholder, autoComplete, onEntree, visible, onBasculer }: ChampMotDePasseProps) {
  const [visibleLocal, setVisibleLocal] = useState(false);
  const montre = visible ?? visibleLocal;
  const basculer = onBasculer ?? (() => setVisibleLocal((v) => !v));
  return (
    <div className="relative">
      <input
        type={montre ? "text" : "password"}
        value={valeur}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        aria-label={placeholder}
        onKeyDown={(e) => e.key === "Enter" && onEntree?.()}
        className="w-full rounded-lg border border-gray-300 bg-white py-3 pl-3 pr-24 text-base text-black"
      />
      <button
        type="button"
        onClick={basculer}
        aria-pressed={montre}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md px-2 py-1 text-sm font-bold text-[#8B2020]"
      >
        {montre ? "🙈 Masquer" : "👁 Afficher"}
      </button>
    </div>
  );
}
