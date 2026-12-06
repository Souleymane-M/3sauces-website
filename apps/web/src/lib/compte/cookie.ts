import "server-only";
import { cookies } from "next/headers";
import { COOKIE_CLIENT, DUREE_SESSION_CLIENT_S, creerJetonClient } from "./session";

export async function ouvrirSessionClient(telephone: string): Promise<void> {
  const jeton = await creerJetonClient(telephone);
  (await cookies()).set(COOKIE_CLIENT, jeton, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: DUREE_SESSION_CLIENT_S,
  });
}

export async function fermerSessionClient(): Promise<void> {
  (await cookies()).delete(COOKIE_CLIENT);
}
