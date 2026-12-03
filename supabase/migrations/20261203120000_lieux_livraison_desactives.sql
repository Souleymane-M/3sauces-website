-- Livraison activable / désactivable lieu par lieu (2026-12-03) : ids des lieux coupés
-- (universite, lycee, technopole, village-dembeni, village-iloni, village-tsararano, village-hajangoua, village-ongojou).
-- L'interrupteur général `livraison_active` reste prioritaire.
alter table parametres_livraison add column if not exists lieux_livraison_desactives text[] not null default '{}';
comment on column parametres_livraison.lieux_livraison_desactives is
  'Ids des lieux de livraison désactivés (voir lieux-livraison.ts). Vide = tous les lieux sont livrés.';
