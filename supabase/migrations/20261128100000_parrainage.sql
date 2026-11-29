-- Parrainage (demande du patron, 2026-11-29) : tout client qui a déjà commandé peut inviter un ami avec son lien personnel.
-- Récompense : le filleul reçoit 2 points de fidélité à sa 1re commande PAYÉE de 10 € minimum, le parrain 1 point de fidélité.
-- Aucun plafond. Le filleul doit être un numéro jamais vu (aucune commande avant) et différent de celui du parrain ; l'email partagé est autorisé.
-- Les points sont crédités dans le compteur en euros (1 point de fidélité = 10 €), comme les points doublés : `fidelite_mouvements` garde la trace.
-- Une commande « sans points » (offre spéciale, ex. Menu Étudiant offert) ne déclenche pas la récompense.

alter table clients add column if not exists code_parrainage text unique
  check (code_parrainage is null or code_parrainage ~ '^[A-Z0-9]{4,8}$');

create table if not exists parrainages (
  id bigint generated always as identity primary key,
  parrain_telephone text not null references clients (telephone) on delete cascade deferrable initially deferred,
  filleul_telephone text not null unique,
  commande_id uuid not null unique references commandes (id) on delete cascade,
  cree_le timestamptz not null default now(),
  statut text not null default 'en_attente' check (statut in ('en_attente', 'recompense')),
  recompense_le timestamptz,
  points_filleul integer not null default 2,
  points_parrain integer not null default 1
);
create index if not exists parrainages_parrain_idx on parrainages (parrain_telephone);
alter table parrainages enable row level security;

-- Crédite un nombre d'euros de compteur à un client (créant les tampons de 10 € à chaque tranche de 100 €), avec journal.
create or replace function crediter_compteur_fidelite(p_telephone text, p_euros numeric, p_commande uuid)
returns void
language plpgsql
as $$
declare
  v_reste numeric(10, 2);
  v_expiration timestamptz;
begin
  if p_euros <= 0 then
    return;
  end if;
  insert into clients (telephone) values (p_telephone) on conflict (telephone) do nothing;
  select montant_cumule into v_reste from clients where telephone = p_telephone;
  v_reste := coalesce(v_reste, 0) + p_euros;
  insert into fidelite_mouvements (client_telephone, type, montant, commande_id)
  values (p_telephone, 'modification', p_euros, p_commande);
  if v_reste >= 100 then
    v_expiration := now() + interval '3 months';
    while v_reste >= 100 loop
      insert into fidelite_tampons (client_telephone, date_expiration, commande_obtention_id)
      values (p_telephone, v_expiration, p_commande);
      v_reste := v_reste - 100;
      insert into fidelite_mouvements (client_telephone, type, montant, commande_id)
      values (p_telephone, 'tampon_obtenu', 10, p_commande);
    end loop;
  end if;
  update clients set montant_cumule = v_reste where telephone = p_telephone;
end;
$$;

create or replace function appliquer_parrainage_sur_commande()
returns trigger
language plpgsql
as $$
declare
  p parrainages%rowtype;
begin
  if new.paiement_statut is distinct from 'paye' or new.statut = 'annulee' or new.sans_points then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.paiement_statut = 'paye' then
    return new;
  end if;
  if new.montant < 10 then
    return new;
  end if;
  select * into p from parrainages where commande_id = new.id and statut = 'en_attente' for update;
  if not found then
    return new;
  end if;
  perform crediter_compteur_fidelite(p.filleul_telephone, p.points_filleul * 10, new.id);
  perform crediter_compteur_fidelite(p.parrain_telephone, p.points_parrain * 10, new.id);
  update parrainages set statut = 'recompense', recompense_le = now() where id = p.id;
  return new;
end;
$$;

-- Nom alphabétiquement APRÈS « commandes_appliquer_fidelite » et « commandes_bonus_points_doubles » : le crédit normal passe d'abord.
drop trigger if exists commandes_parrainage on commandes;
create trigger commandes_parrainage
  after insert or update of paiement_statut, statut, montant on commandes
  for each row execute function appliquer_parrainage_sur_commande();
