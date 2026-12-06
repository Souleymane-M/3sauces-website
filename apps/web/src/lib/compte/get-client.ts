import "server-only";
import { cookies } from "next/headers";
import { COOKIE_CLIENT, verifierJetonClient } from "./session";

/** Client connecté (espace client), ou null. À utiliser dans les pages et routes serveur. */
export async function getClientConnecte(): Promise<{ telephone: string } | null> {
  const jeton = (await cookies()).get(COOKIE_CLIENT)?.value;
  if (!jeton) return null;
  return verifierJetonClient(jeton);
}
