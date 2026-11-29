"use client";

import { useState } from "react";
import { messageInvitationAmi } from "@/lib/parrainage-textes";

/** Page « Invite un(e) ami(e) » : le message est déjà écrit, le parrain n'a qu'à choisir un contact (ou à le copier). */
export function InviterApp({ code, prenom }: { code: string; prenom: string | null }) {
  const [copie, setCopie] = useState(false);
  const message = messageInvitationAmi(code);

  async function copier() {
    try {
      await navigator.clipboard.writeText(message);
      setCopie(true);
      setTimeout(() => setCopie(false), 2500);
    } catch {
      setCopie(false);
    }
  }

  return (
    <div className="mx-auto max-w-md space-y-4 pt-4">
      <div className="rounded-xl bg-[#8B2020] p-4 text-white">
        <h1 className="text-xl font-extrabold">Invite un(e) ami(e), vous gagnez tous les deux</h1>
        <p className="mt-1 text-sm">
          {prenom ? `${prenom}, ton` : "Ton"} ami(e) a ses <b>points de fidélité doublés</b> sur sa 1ʳᵉ commande de 10 € ou plus, et toi tu gagnes <b>1 point de fidélité</b> pour chaque ami(e) qui commande.
        </p>
      </div>
      <div className="rounded-xl border border-gray-300 bg-white p-4">
        <p className="text-sm font-semibold text-gray-700">Voici le message qui sera envoyé à ton ami(e) :</p>
        <p className="mt-2 whitespace-pre-line rounded-lg bg-[#F5F0E8] p-3 text-sm leading-relaxed text-gray-900">{message}</p>
      </div>
      <a
        href={`https://wa.me/?text=${encodeURIComponent(message)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="block rounded-xl bg-[#2D5A27] px-4 py-3.5 text-center text-base font-extrabold text-white"
      >
        Envoyer à un(e) ami(e) sur WhatsApp
      </a>
      <button type="button" onClick={copier} className="block w-full rounded-xl border-2 border-gray-500 bg-white px-4 py-3 text-center text-base font-extrabold text-gray-900">
        {copie ? "✓ Message copié" : "Copier le message"}
      </button>
      <p className="text-center text-xs text-gray-600">10 points de fidélité = 10 € offerts. Tu peux inviter autant de personnes que tu veux.</p>
    </div>
  );
}
