-- Créneaux de livraison fermés par l'équipe : « tous|12:00 » (tous les lieux) ou « universite|13:00 » (un seul lieu).
alter table parametres_livraison
  add column if not exists creneaux_livraison_fermes text[] not null default '{}';
