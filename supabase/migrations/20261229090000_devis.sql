-- Devis faits par le client, paiements (acompte 50 % ou totalité) et factures.
create table if not exists public.devis (
  id uuid primary key default gen_random_uuid(),
  numero int generated always as identity,
  cree_le timestamptz not null default now(),
  client_telephone text not null,
  client_nom text not null,
  client_email text not null,
  mode text not null check (mode in ('livraison', 'retrait')),
  jour date not null,
  heure text not null,
  lieu text,
  repere text,
  lignes jsonb not null,
  precisions text,
  total_articles numeric(10,2) not null,
  frais_livraison numeric(10,2) not null default 0,
  total numeric(10,2) not null check (total > 0),
  commande_le timestamptz,
  moyen_prevu text check (moyen_prevu in ('carte', 'comptoir', 'virement')),
  paye numeric(10,2) not null default 0,
  facture_numero int unique,
  facture_le timestamptz
);
create index if not exists devis_telephone on public.devis (client_telephone, cree_le desc);

create table if not exists public.devis_paiements (
  id uuid primary key default gen_random_uuid(),
  devis_id uuid not null references public.devis (id),
  montant numeric(10,2) not null check (montant > 0),
  -- carte = en ligne ; especes et cb = au comptoir.
  moyen text not null check (moyen in ('carte', 'especes', 'cb', 'virement')),
  stripe_session_id text unique,
  recu_par uuid,
  cree_le timestamptz not null default now()
);

create table if not exists public.devis_lieux (
  id uuid primary key default gen_random_uuid(),
  nom text not null unique,
  frais numeric(10,2) not null check (frais >= 0)
);

create table if not exists public.devis_reglages (
  id boolean primary key default true check (id),
  rib_titulaire text,
  rib_iban text,
  rib_bic text,
  derniere_facture int not null default 0
);
insert into public.devis_reglages (id) values (true) on conflict (id) do nothing;

alter table public.devis enable row level security;
alter table public.devis_paiements enable row level security;
alter table public.devis_lieux enable row level security;
alter table public.devis_reglages enable row level security;

-- Enregistre un paiement et, si tout est payé, attribue le numéro de facture suivant (sans trou).
create or replace function public.devis_enregistrer_paiement(
  p_devis uuid, p_montant numeric, p_moyen text, p_session text default null, p_par uuid default null
) returns void language plpgsql set search_path = public as $$
declare d public.devis%rowtype; n int;
begin
  select * into d from public.devis where id = p_devis for update;
  if not found then raise exception 'Devis introuvable'; end if;
  -- Stripe peut renvoyer deux fois le même paiement : la seconde fois ne fait rien.
  if p_session is not null and exists (select 1 from public.devis_paiements where stripe_session_id = p_session) then return; end if;
  -- Un paiement en ligne déjà encaissé est toujours noté ; une saisie à la main ne peut pas dépasser le reste.
  if p_session is null and p_montant > d.total - d.paye then raise exception 'Montant supérieur au reste à payer'; end if;
  insert into public.devis_paiements (devis_id, montant, moyen, stripe_session_id, recu_par)
  values (p_devis, p_montant, p_moyen, p_session, p_par);
  update public.devis set paye = paye + p_montant, commande_le = coalesce(commande_le, now()) where id = p_devis;
  if d.facture_numero is null and d.paye + p_montant >= d.total then
    update public.devis_reglages set derniere_facture = derniere_facture + 1 where id returning derniere_facture into n;
    update public.devis set facture_numero = n, facture_le = now() where id = p_devis;
  end if;
end $$;
revoke all on function public.devis_enregistrer_paiement(uuid, numeric, text, text, uuid) from public, anon, authenticated;
grant execute on function public.devis_enregistrer_paiement(uuid, numeric, text, text, uuid) to service_role;
