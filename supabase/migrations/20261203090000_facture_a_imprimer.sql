-- Facture au nom d'un client, imprimée sur le ticket 80 mm depuis /patron (2026-12-03).
-- Le nom à facturer est mémorisé ici jusqu'à ce que l'imprimante confirme l'impression, puis effacé.
alter table commandes add column if not exists facture_a_imprimer text;
comment on column commandes.facture_a_imprimer is
  'Nom du client à facturer : si renseigné, l''imprimante sort une facture au lieu des tickets habituels. Effacé après impression.';
