-- Interrupteur « caisse ouverte / fermée » (/patron et espace équipe). Ouverte par défaut.
alter table parametres_livraison add column if not exists caisse_ouverte boolean not null default true;
