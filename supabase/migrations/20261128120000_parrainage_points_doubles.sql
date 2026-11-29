-- Parrainage, règle corrigée (patron, 2026-11-29) : pas de cadeau de bienvenue en plus. Sur sa 1re commande payée de 10 € minimum,
-- le filleul gagne ses points de fidélité DOUBLÉS (10 € = 2 points au lieu de 1, 20 € = 4, 30 € = 6) ; le parrain gagne 1 point de fidélité.
-- Le bonus du filleul = les points qu'il vient de gagner sur cette commande (offre canette comprise), crédités le lendemain avec le reste.
alter table parrainages add column if not exists bonus_filleul integer not null default 0;

create or replace function crediter_points_commande(p_commande uuid)
returns boolean
language plpgsql
as $$
declare
  c commandes%rowtype;
  p parrainages%rowtype;
  v_net numeric(10, 2);
  v_avant numeric(10, 2);
  v_points integer;
begin
  select * into c from commandes where id = p_commande for update;
  if not found or c.points_credites_le is not null then
    return false;
  end if;
  if c.client_telephone is null or c.paiement_statut is distinct from 'paye' or c.statut not in ('livre', 'remis_au_client') then
    return false;
  end if;

  update commandes set points_credites_le = now() where id = c.id;
  insert into clients (telephone) values (c.client_telephone) on conflict (telephone) do nothing;
  select coalesce(montant_cumule, 0) into v_avant from clients where telephone = c.client_telephone;

  -- `commandes.montant` est le montant réellement payé. Offre spéciale (`sans_points`) : rien. Offre canette : `taux_points` = 0,5.
  v_net := case when c.sans_points then 0 else round(greatest(0, c.montant) * c.taux_points, 2) end;
  if v_net > 0 then
    perform crediter_compteur_fidelite_type(c.client_telephone, v_net, c.id, 'accumulation');
  end if;

  -- Parrainage : points du filleul DOUBLÉS sur cette 1re commande (10 € minimum), parrain +1 point de fidélité.
  if not c.sans_points and c.montant >= 10 then
    select * into p from parrainages where commande_id = c.id and statut = 'en_attente' for update;
    if found then
      v_points := floor((v_avant + v_net) / 10)::int - floor(v_avant / 10)::int;
      if v_points > 0 then
        perform crediter_compteur_fidelite(p.filleul_telephone, v_points * 10, c.id);
      end if;
      perform crediter_compteur_fidelite(p.parrain_telephone, p.points_parrain * 10, c.id);
      update parrainages set statut = 'recompense', recompense_le = now(), bonus_filleul = v_points where id = p.id;
    end if;
  end if;
  return true;
end;
$$;
