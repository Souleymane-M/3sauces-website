-- Espace client (demande du patron, 2026-12-06) : connexion par téléphone ou email + mot de passe.
-- Le mot de passe est toujours défini depuis un lien envoyé par email : seul le propriétaire de la boîte mail peut ouvrir ou récupérer le compte.

alter table clients
  add column if not exists mot_de_passe_hash text;

-- Liens « définir mon mot de passe » : seule l'empreinte du lien est conservée, jamais le lien lui-même.
create table if not exists liens_compte_client (
  id uuid primary key default gen_random_uuid(),
  telephone text not null,
  email text not null,
  jeton_hash text not null unique,
  expire_le timestamptz not null,
  utilise_le timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists liens_compte_client_telephone_idx on liens_compte_client (telephone, created_at desc);
alter table liens_compte_client enable row level security;
