import { SignJWT, jwtVerify } from "jose";

/** Session de l'espace client — jamais mélangée à celle de l'équipe (autre cookie, autre type de jeton). */
export const COOKIE_CLIENT = "3sauces_client";
export const DUREE_SESSION_CLIENT_S = 30 * 24 * 3600;

function cle(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET doit être défini pour signer les sessions.");
  return new TextEncoder().encode(secret);
}

export async function creerJetonClient(telephone: string): Promise<string> {
  return new SignJWT({ typ: "client", telephone })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${DUREE_SESSION_CLIENT_S}s`)
    .sign(cle());
}

export async function verifierJetonClient(jeton: string): Promise<{ telephone: string } | null> {
  try {
    const { payload } = await jwtVerify(jeton, cle());
    if (payload.typ === "client" && typeof payload.telephone === "string") return { telephone: payload.telephone };
    return null;
  } catch {
    return null;
  }
}
