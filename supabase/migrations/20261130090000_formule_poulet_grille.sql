-- Formule « 1/2 poulet grillé + frites + salade + 1 canette » à 13 € (patron, 2026-11-29) : produit à tester, puis permanent selon les résultats.
--  - `commande_avant_heure` : heure limite (Mayotte) pour commander ce produit le jour même sur le site (11 = avant 11 h). null = aucune limite.
--  - `stock_jour_initial` : quantité remise à zéro chaque matin par la tâche quotidienne (20 formules par jour) ; `stock_jour` reste le compteur du jour.
-- Le produit est créé INACTIF : il n'apparaît pas sur le site tant que le patron ne l'active pas (écran Produits de /patron).
alter table produits add column if not exists commande_avant_heure smallint
  check (commande_avant_heure is null or commande_avant_heure between 1 and 24);
alter table produits add column if not exists stock_jour_initial integer
  check (stock_jour_initial is null or stock_jour_initial >= 0);

create or replace function reinitialiser_stocks_du_jour()
returns void
language sql
as $$
  update produits set stock_jour = stock_jour_initial
  where stock_jour_initial is not null and stock_jour is distinct from stock_jour_initial;
$$;

insert into produits (nom, categorie, prix, description, canette_incluse, actif, ordre, nb_viandes_max, nb_sauces_incluses, nb_saveurs_max,
                      autorise_extras, salade_incluse, accompagnement_inclus, salade_ou_boisson, est_desactivable, commande_avant_heure, stock_jour_initial, stock_jour)
select '1/2 poulet grillé', 'plat_du_jour', 13, '+ frites + salade + 1 canette', true, false, -1, 0, 0, 0,
       false, false, false, false, false, 11, 20, 20
where not exists (select 1 from produits where nom = '1/2 poulet grillé');
