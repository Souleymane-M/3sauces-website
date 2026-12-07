import { NextResponse } from "next/server";
import { createServiceSupabaseClient } from "@3sauces/supabase";
import { normaliserTelephone } from "@/lib/telephone";
import { resoudreTelephoneClient } from "@/lib/telephone-client";
import { normaliserEmail } from "@/lib/email";
import { limiterDebit } from "@/lib/auth/rate-limit";
import { compterTamponsDisponibles } from "@/lib/fidelite/tampons";
import { getClientConnecte } from "@/lib/compte/get-client";

/**
 * Solde fidélité par téléphone + email — remplace l'ancienne vérification
 * par code SMS (abandonnée le 2026-10-05 : trop de clientes ne recevaient
 * jamais le SMS). Les deux doivent correspondre à la même fiche client :
 * moins robuste qu'un vrai code à usage unique, mais suffisant pour un
 * simple affichage de solde (aucun montant en jeu ici) — demandé
 * explicitement par le patron pour ne plus dépendre d'un envoi externe.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { telephone?: string; email?: string } | null;
  if (!body) {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  const telephoneSaisi = normaliserTelephone(body.telephone ?? "");
  const email = normaliserEmail(body.email ?? "");
  if (!telephoneSaisi || !email) {
    return NextResponse.json({ error: "Numéro de téléphone ou email invalide." }, { status: 400 });
  }

  // Points, nom et adresse : seulement pour le client connecté à « Mon espace 3 Sauces », jamais sur la seule foi d'un numéro et d'un e-mail
  // (le numéro figure sur les tickets) — demande du patron, 2026-12-07.
  const connecte = await getClientConnecte();
  if (!connecte) {
    return NextResponse.json({ error: "Connecte-toi à Mon espace 3 Sauces pour voir tes points de fidélité.", raison: "connexion" }, { status: 401 });
  }

  if (limiterDebit(`fidelite-solde:${telephoneSaisi}`, 10, 5 * 60 * 1000)) {
    return NextResponse.json({ error: "Trop de tentatives, réessaie plus tard." }, { status: 429 });
  }

  const supabase = createServiceSupabaseClient();
  const telephone = await resoudreTelephoneClient(supabase, telephoneSaisi);
  if (telephone !== connecte.telephone) {
    return NextResponse.json({ error: "Connecte-toi à Mon espace 3 Sauces pour voir tes points de fidélité.", raison: "connexion" }, { status: 401 });
  }
  const { data, error } = await supabase
    .from("clients")
    .select("email, email_confirme_le, montant_cumule, nom, prenom")
    .eq("telephone", telephone)
    .maybeSingle();

  if (error) {
    console.error("[/api/fidelite/solde] échec lecture client :", error.message);
    return NextResponse.json({ error: "Erreur serveur, réessaie." }, { status: 500 });
  }

  // Numéro totalement inconnu, ou email qui ne correspond pas à un numéro
  // qui EN A un : même message générique, jamais révéler laquelle des deux
  // infos est fausse.
  if (!data || (data.email && data.email.toLowerCase() !== email)) {
    return NextResponse.json({ error: "Numéro de téléphone ou email incorrect." }, { status: 404 });
  }

  // Le numéro existe mais n'a jamais eu d'email associé (commande en
  // caisse, email facultatif) : jamais traité comme "numéro inconnu" —
  // l'historique (tampons) existe déjà, juste pas encore relié à un email.
  // Demande explicite du patron, 2026-10-21 : un numéro doit être lié à un
  // email pour voir/utiliser ses tampons, donc on propose de le lier ici
  // plutôt que de prétendre qu'il n'y a pas de compte.
  if (!data.email) {
    return NextResponse.json({ error: "Email pas encore associé à ce numéro.", raison: "email_manquant" }, { status: 404 });
  }

  // Email présent mais jamais confirmé (lien non cliqué) : ni solde, ni nom, ni adresse — compte non activé.
  if (!data.email_confirme_le) {
    return NextResponse.json({ error: "Compte pas encore activé.", raison: "email_non_confirme" }, { status: 404 });
  }

  const tampons = await compterTamponsDisponibles(supabase, telephone);

  // Dernière adresse de livraison connue — purement un confort de
  // pré-remplissage (le client peut toujours la modifier), jamais une
  // source de vérité : une commande peut très bien être livrée ailleurs.
  const { data: derniereLivraison } = await supabase
    .from("commandes")
    .select("adresse_livraison, zone_livraison")
    .eq("client_telephone", telephone)
    .eq("canal", "livraison")
    .not("adresse_livraison", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return NextResponse.json({
    telephone,
    tamponsDisponibles: tampons.nombre,
    prochaineExpiration: tampons.prochaineExpiration,
    montantCumule: data.montant_cumule,
    nom: data.nom,
    prenom: data.prenom,
    derniereAdresseLivraison: derniereLivraison?.adresse_livraison ?? null,
    derniereZoneLivraison: derniereLivraison?.zone_livraison ?? null,
  });
}
