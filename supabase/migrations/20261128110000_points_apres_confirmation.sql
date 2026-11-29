-- Points de fidélité crédités LE LENDEMAIN (demande du patron, 2026-11-29) : personne ne reçoit de points avant que la commande soit
-- confirmée (payée ET livrée / remise au client, non annulée). Le crédit est fait chaque matin pour les commandes de la veille et des jours
-- précédents encore en attente. Règle générale : gains normaux, canette (taux 0,5), points doublés exclus (aucun jour actif), parrainage.
-- La consommation des points utilisés par le client, elle, reste immédiate (au paiement).
-- Les commandes déjà payées avant cette migration ont déjà été créditées : elles sont marquées pour ne jamais l'être deux fois.
alter table commandes add column if not exists points_credites_le timestamptz;
update commandes set points_credites_le = coalesce(statut_change_le, created_at) where paiement_statut = 'paye' and points_credites_le is null;

-- Le parrainage est maintenant récompensé en même temps que le crédit de la commande du filleul (voir plus bas).
drop trigger if exists commandes_parrainage on commandes;
drop function if exists appliquer_parrainage_sur_commande();

create or replace function appliquer_fidelite_sur_commande()
returns trigger
language plpgsql
as $$
declare
  v_net numeric(10, 2);
  v_reste numeric(10, 2);
  v_nouvelle_expiration timestamptz;
begin
  -- 1) Annulation : libère toute réservation de tampon pas encore payée
  -- sur cette commande, puis (cas déjà existant) reverse une commande qui
  -- avait déjà été payée sans tampon utilisé.
  if tg_op = 'UPDATE' and new.statut = 'annulee' and old.statut is distinct from 'annulee' then
    update fidelite_tampons set commande_reservation_id = null where commande_reservation_id = new.id;

    if new.client_telephone is not null and new.paiement_statut = 'paye' and new.tampons_utilises = 0 and not new.sans_points and new.points_credites_le is not null then
      delete from fidelite_tampons
      where commande_obtention_id = new.id and not utilise;

      update clients set montant_cumule = greatest(0, montant_cumule - round(new.montant * new.taux_points, 2))
      where telephone = new.client_telephone;

      insert into fidelite_mouvements (client_telephone, type, montant, commande_id)
      values (new.client_telephone, 'annulation', -round(new.montant * new.taux_points, 2), new.id);
    end if;
    return new;
  end if;

  -- 2) Modification du montant d'une commande déjà payée, non annulée,
  -- sans tampon utilisé : ajuste le reliquat par le delta, et
  -- mint/retire des tampons si le delta franchit un seuil de 100€.
  if tg_op = 'UPDATE'
     and new.paiement_statut = 'paye' and old.paiement_statut = 'paye'
     and new.statut is distinct from 'annulee' and old.statut is distinct from 'annulee'
     and new.montant is distinct from old.montant
     and new.tampons_utilises = 0 and old.tampons_utilises = 0 and not new.sans_points and new.points_credites_le is not null then
    if new.client_telephone is not null then
      select montant_cumule into v_reste from clients where telephone = new.client_telephone;
      v_reste := greatest(0, coalesce(v_reste, 0) + round((new.montant - old.montant) * new.taux_points, 2));

      if new.montant < old.montant then
        delete from fidelite_tampons
        where id in (
          select id from fidelite_tampons
          where commande_obtention_id = new.id and not utilise
          order by date_obtention desc
          limit floor(((old.montant - new.montant) * new.taux_points) / 100)::int
        );
      end if;

      if v_reste >= 100 then
        v_nouvelle_expiration := now() + interval '3 months';
        while v_reste >= 100 loop
          insert into fidelite_tampons (client_telephone, date_expiration, commande_obtention_id)
          values (new.client_telephone, v_nouvelle_expiration, new.id);
          v_reste := v_reste - 100;
        end loop;
      end if;

      update clients set montant_cumule = v_reste where telephone = new.client_telephone;

      insert into fidelite_mouvements (client_telephone, type, montant, commande_id)
      values (new.client_telephone, 'modification', round((new.montant - old.montant) * new.taux_points, 2), new.id);
    end if;
    return new;
  end if;

  -- 3) Passage initial à "paye" (idempotent).
  if new.client_telephone is null or new.paiement_statut is distinct from 'paye' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.paiement_statut = 'paye' then
    return new;
  end if;

  insert into clients (telephone) values (new.client_telephone) on conflict (telephone) do nothing;

  -- Consomme les tampons demandés : en priorité ceux déjà réservés pour
  -- CETTE commande (posés par reserver_tampons_fidelite à la création),
  -- puis en repli les plus proches de l'expiration parmi les non réservés
  -- (ne devrait normalement jamais être nécessaire, filet de sécurité
  -- seulement — ex: réservation jamais posée sur une très vieille
  -- commande d'avant cette migration).
  if new.tampons_utilises > 0 then
    update fidelite_tampons
    set utilise = true, commande_utilisation_id = new.id, commande_reservation_id = null
    where id in (
      select id from fidelite_tampons
      where client_telephone = new.client_telephone and not utilise and date_expiration > now()
        and (commande_reservation_id = new.id or commande_reservation_id is null)
      order by (commande_reservation_id = new.id) desc, date_expiration asc
      limit new.tampons_utilises
    );

    insert into fidelite_mouvements (client_telephone, type, montant, commande_id)
    select new.client_telephone, 'tampon_utilise', montant, new.id
    from fidelite_tampons
    where commande_utilisation_id = new.id;
  end if;

  -- Les points gagnés ne sont PLUS crédités ici : ils le sont le lendemain, une fois la commande livrée ou remise et payée
  -- (fonction `crediter_points_de_la_veille`, tâche quotidienne). Seule la consommation des points utilisés reste immédiate.
  return new;
end;
$$;


-- Crédite les points d'UNE commande confirmée (idempotent : `points_credites_le`). Renvoie vrai si elle vient d'être créditée.
create or replace function crediter_points_commande(p_commande uuid)
returns boolean
language plpgsql
as $$
declare
  c commandes%rowtype;
  p parrainages%rowtype;
  v_net numeric(10, 2);
  v_reste numeric(10, 2);
  v_expiration timestamptz;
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

  -- `commandes.montant` est le montant réellement payé. Offre spéciale (`sans_points`) : rien. Offre canette : `taux_points` = 0,5.
  v_net := case when c.sans_points then 0 else round(greatest(0, c.montant) * c.taux_points, 2) end;
  if v_net > 0 then
    perform crediter_compteur_fidelite_type(c.client_telephone, v_net, c.id, 'accumulation');
  end if;

  -- Parrainage : filleul +2 points de fidélité, parrain +1 point, à la 1re commande confirmée de 10 € minimum.
  if not c.sans_points and c.montant >= 10 then
    select * into p from parrainages where commande_id = c.id and statut = 'en_attente' for update;
    if found then
      perform crediter_compteur_fidelite(p.filleul_telephone, p.points_filleul * 10, c.id);
      perform crediter_compteur_fidelite(p.parrain_telephone, p.points_parrain * 10, c.id);
      update parrainages set statut = 'recompense', recompense_le = now() where id = p.id;
    end if;
  end if;
  return true;
end;
$$;

-- Variante du crédit avec le type de mouvement choisi ('accumulation' pour un achat, 'modification' pour un bonus).
create or replace function crediter_compteur_fidelite_type(p_telephone text, p_euros numeric, p_commande uuid, p_type text)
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
  insert into fidelite_mouvements (client_telephone, type, montant, commande_id) values (p_telephone, p_type, p_euros, p_commande);
  if v_reste >= 100 then
    v_expiration := now() + interval '3 months';
    while v_reste >= 100 loop
      insert into fidelite_tampons (client_telephone, date_expiration, commande_obtention_id) values (p_telephone, v_expiration, p_commande);
      v_reste := v_reste - 100;
      insert into fidelite_mouvements (client_telephone, type, montant, commande_id) values (p_telephone, 'tampon_obtenu', 10, p_commande);
    end loop;
  end if;
  update clients set montant_cumule = v_reste where telephone = p_telephone;
end;
$$;

-- Tâche quotidienne : crédite toutes les commandes confirmées dont le jour de service est passé (heure de Mayotte). Renvoie le nombre de commandes créditées.
create or replace function crediter_points_de_la_veille()
returns integer
language plpgsql
as $$
declare
  r record;
  n integer := 0;
  v_aujourdhui date := (now() + interval '3 hours')::date;
begin
  for r in
    select id from commandes
    where points_credites_le is null
      and paiement_statut = 'paye'
      and statut in ('livre', 'remis_au_client')
      and client_telephone is not null
      and (coalesce(heure_souhaitee, created_at) + interval '3 hours')::date < v_aujourdhui
    order by created_at
  loop
    if crediter_points_commande(r.id) then
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;
