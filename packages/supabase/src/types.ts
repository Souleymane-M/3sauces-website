// Types Supabase écrits à la main d'après le schéma réel (migrations SQL +
// vérification directe des colonnes en base pour `commandes`/`paiements`,
// dont la création d'origine n'est pas versionnée).
//
// TODO: remplacer par `supabase gen types typescript` une fois la CLI Supabase
// connectée au projet distant. En attendant, ce fichier ne couvre que les
// tables réellement utilisées par le code (au fur et à mesure des modules) —
// complète-le si tu ajoutes une requête vers une table absente d'ici.

export type Role = "employe" | "livreur" | "patron";

export type RoleMetier = "cuisine" | "comptoir" | "livreur" | "patron" | "produits";

export type Categorie =
  | "menu_special"
  | "snacking"
  | "grillade"
  | "boisson"
  | "supplement"
  | "accompagnement"
  | "plat_du_jour"
  | "petit_dejeuner";

export type Canal = "sur_place" | "emporter" | "livraison" | "en_ligne";

// Valeurs confirmées par introspection directe des contraintes CHECK en base
// (`paiements_mode_check`, `commandes_mode_paiement_check`) — étendues par
// la migration 20260916120000_paiement_stripe.sql pour accepter "stripe"
// (paiement en ligne sur 3sauces.fr, confirmé par webhook).
export type ModePaiement = "especes" | "cb" | "stripe";

// `commandes.mode_paiement` seul accepte en plus "mixte" (paiement comptoir
// espèces + carte) — jamais `paiements.mode`, qui reste une ligne par mode
// réellement encaissé (migration 20261002000000_mode_paiement_mixte.sql).
export type ModePaiementCommande = ModePaiement | "mixte";

// Contrainte CHECK `commandes_statut_check` (migration
// 20260908090000_tracabilite_commandes.sql) : flux complet en_attente ->
// en_preparation -> pret -> remis_au_client (sur place/à emporter) ou
// pris_par_livreur -> livre (livraison, flash QR du livreur - Module 2).
export type StatutCommande =
  | "en_attente"
  | "en_preparation"
  | "pret"
  | "remis_au_client"
  | "pris_par_livreur"
  | "livre"
  | "annulee";

export interface Database {
  public: {
    Tables: {
      profils: {
        Row: {
          id: string;
          nom: string;
          role: Role;
          pin_hash: string | null;
          mot_de_passe_hash: string | null;
          actif: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          nom: string;
          role: Role;
          pin_hash?: string | null;
          mot_de_passe_hash?: string | null;
          actif?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["profils"]["Insert"]>;
        Relationships: [];
      };

      produits: {
        Row: {
          id: string;
          nom: string;
          categorie: Categorie;
          prix: number | null;
          description: string | null;
          cout_matiere: number | null;
          canette_incluse: boolean;
          nb_viandes_max: number;
          grammage_kebab_g: number | null;
          actif: boolean;
          est_plat_du_jour: boolean;
          est_desactivable: boolean;
          viande_imposee: string | null;
          nb_sauces_incluses: number;
          autorise_extras: boolean;
          nb_saveurs_max: number;
          ordre: number;
          salade_incluse: boolean;
          salade_prix_option: number | null;
          accompagnement_inclus: boolean;
          salade_ou_boisson: boolean;
          famille_boisson: "canette" | "boisson_2l" | "boisson_50cl" | "eau" | null;
          stock_jour: number | null;
          /** Heure limite (Mayotte) pour commander ce produit le jour même sur le site ; null = aucune — migration 20261130090000. */
          commande_avant_heure: number | null;
          /** Quantité remise dans `stock_jour` chaque matin ; null = pas de remise à zéro automatique. */
          stock_jour_initial: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["produits"]["Row"]> & {
          nom: string;
          categorie: Categorie;
        };
        Update: Partial<Database["public"]["Tables"]["produits"]["Row"]>;
        Relationships: [];
      };

      viandes: {
        Row: {
          id: string;
          nom: string;
          unite_deduction: "grammes" | "pieces";
          actif: boolean;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["viandes"]["Row"]> & {
          nom: string;
          unite_deduction: "grammes" | "pieces";
        };
        Update: Partial<Database["public"]["Tables"]["viandes"]["Row"]>;
        Relationships: [];
      };

      sauces: {
        Row: {
          id: string;
          nom: string;
          actif: boolean;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["sauces"]["Row"]> & {
          nom: string;
        };
        Update: Partial<Database["public"]["Tables"]["sauces"]["Row"]>;
        Relationships: [];
      };

      saveurs: {
        Row: {
          id: string;
          nom: string;
          actif: boolean;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["saveurs"]["Row"]> & {
          nom: string;
        };
        Update: Partial<Database["public"]["Tables"]["saveurs"]["Row"]>;
        Relationships: [];
      };

      parfums_2l: {
        Row: {
          id: string;
          nom: string;
          actif: boolean;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["parfums_2l"]["Row"]> & {
          nom: string;
        };
        Update: Partial<Database["public"]["Tables"]["parfums_2l"]["Row"]>;
        Relationships: [];
      };

      articles_stock: {
        Row: {
          id: string;
          nom: string;
          unite_achat: "kg" | "pieces" | "cartons" | "litres";
          unite_deduction: "grammes" | "pieces" | "portions_3" | "portion_standard";
          portion_standard: number | null;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["articles_stock"]["Row"]> & {
          nom: string;
          unite_achat: "kg" | "pieces" | "cartons" | "litres";
          unite_deduction: "grammes" | "pieces" | "portions_3" | "portion_standard";
        };
        Update: Partial<Database["public"]["Tables"]["articles_stock"]["Row"]>;
        Relationships: [];
      };

      lots: {
        Row: {
          id: string;
          article_stock_id: string;
          fournisseur_id: string | null;
          quantite_achetee: number;
          unite: string;
          prix_paye: number;
          date_achat: string;
          statut: "actif" | "epuise";
          date_ouverture: string;
          date_cloture: string | null;
          facture_id: string | null;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["lots"]["Row"]> & {
          article_stock_id: string;
          quantite_achetee: number;
          unite: string;
          prix_paye: number;
        };
        Update: Partial<Database["public"]["Tables"]["lots"]["Row"]>;
        Relationships: [];
      };

      lot_mouvements: {
        Row: {
          id: string;
          lot_id: string;
          commande_id: string | null;
          quantite_deduite: number;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["lot_mouvements"]["Row"]> & {
          lot_id: string;
          quantite_deduite: number;
        };
        Update: Partial<Database["public"]["Tables"]["lot_mouvements"]["Row"]>;
        Relationships: [];
      };

      clients: {
        Row: {
          telephone: string;
          nom: string | null;
          prenom: string | null;
          /** Reliquat (< 10€) pas encore converti en tampon — plus le cumul total. Voir `fidelite_tampons`. */
          montant_cumule: number;
          email: string | null;
          /** Date à laquelle le client a cliqué sur le lien de confirmation reçu par email — null = compte non activé (récompenses verrouillées). */
          email_confirme_le: string | null;
          /** Code du lien de parrainage (3sauces.fr/inviter/CODE), créé à la première utilisation — migration 20261128100000. */
          code_parrainage: string | null;
          /** Empreinte bcrypt du mot de passe de l'espace client — null = aucun mot de passe défini (migration 20261206100000). */
          mot_de_passe_hash: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          telephone: string;
          nom?: string | null;
          prenom?: string | null;
          montant_cumule?: number;
          email?: string | null;
          email_confirme_le?: string | null;
          code_parrainage?: string | null;
          mot_de_passe_hash?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["clients"]["Insert"]>;
        Relationships: [];
      };

      liens_compte_client: {
        Row: {
          id: string;
          telephone: string;
          email: string;
          jeton_hash: string;
          expire_le: string;
          utilise_le: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          telephone: string;
          email: string;
          jeton_hash: string;
          expire_le: string;
          utilise_le?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["liens_compte_client"]["Insert"]>;
        Relationships: [];
      };

      fidelite_mouvements: {
        Row: {
          id: string;
          client_telephone: string;
          type: "accumulation" | "tampon_obtenu" | "tampon_utilise" | "expiration" | "annulation" | "modification";
          montant: number | null;
          commande_id: string | null;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["fidelite_mouvements"]["Row"]> & {
          client_telephone: string;
          type: "accumulation" | "tampon_obtenu" | "tampon_utilise" | "expiration" | "annulation" | "modification";
        };
        Update: Partial<Database["public"]["Tables"]["fidelite_mouvements"]["Row"]>;
        Relationships: [];
      };

      /** Un tampon = 10€ de récompense, individuellement daté et expirable (3 mois depuis son obtention). Disponible = `!utilise && date_expiration > now()`. */
      fidelite_tampons: {
        Row: {
          id: string;
          client_telephone: string;
          montant: number;
          date_obtention: string;
          date_expiration: string;
          utilise: boolean;
          commande_obtention_id: string | null;
          commande_utilisation_id: string | null;
          commande_reservation_id: string | null;
        };
        Insert: {
          id?: string;
          client_telephone: string;
          montant?: number;
          date_obtention?: string;
          date_expiration: string;
          utilise?: boolean;
          commande_obtention_id?: string | null;
          commande_utilisation_id?: string | null;
          commande_reservation_id?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["fidelite_tampons"]["Insert"]>;
        Relationships: [];
      };

      commandes: {
        Row: {
          id: string;
          canal: Canal;
          session_table_id: string | null;
          contenu: unknown;
          montant: number;
          statut: StatutCommande;
          paiement_statut: "non_paye" | "declare" | "paye" | "remboursee" | string;
          mode_paiement: ModePaiementCommande | null;
          zone_livraison: string | null;
          created_at: string;
          client_telephone: string | null;
          commande_par: string | null;
          cout_matiere_total: number | null;
          /** Nombre de tampons fidélité demandés sur cette commande — revérifié et effectivement consommés (FIFO) par le trigger au paiement confirmé. */
          tampons_utilises: number;
          nom_livraison: string | null;
          prenom: string | null;
          adresse_livraison: string | null;
          heure_souhaitee: string | null;
          numero: number;
          alerte_signalee: boolean;
          alerte_note: string | null;
          alerte_signalee_par: string | null;
          alerte_signalee_le: string | null;
          consentement_cgv_le: string | null;
          nb_plats: number;
          ticket_imprime_le: string | null;
          ticket_remis_le: string | null;
          palier_groupe: string | null;
          motif_annulation: string | null;
          commentaire_livreur: string | null;
          /** Étiquette de campagne (lien ?src=) — voir migration 20261113100000. */
          source_campagne: string | null;
          statut_change_le: string | null;
          imprimer_ticket_client: boolean;
          /** Vrai = la prochaine impression ne sort que le ticket client (voir migration 20261116090000). */
          ticket_client_seul: boolean;
          /** Nom du client à facturer en attente d'impression (migration 20261203090000). */
          facture_a_imprimer: string | null;
          points_doubles: boolean;
          /** Offres ouvertes pour cette commande du site (migration 20261127100000), déclenchées ou non. */
          offres_disponibles: string[];
          /** Offres réellement déclenchées : canette, box, boisson_2l, menu_etudiant. */
          offres_appliquees: string[];
          nb_canettes_offertes: number;
          /** Vrai = offre spéciale : cette commande ne rapporte aucun point de fidélité (migration 20261126090000). */
          sans_points: boolean;
          /** Moment où les points de cette commande ont été crédités (le lendemain, une fois livrée/remise et payée) — migration 20261128110000 ; null = pas encore. */
          points_credites_le: string | null;
          /** Part du montant payé qui compte pour les points de fidélité (1 = normal, 0,5 = offre canette) — migration 20261127110000. */
          taux_points: number;
          mode_prise: string | null;
          bonus_fidelite: number;
        };
        Insert: {
          id?: string;
          canal: Canal;
          session_table_id?: string | null;
          contenu: unknown;
          montant: number;
          statut?: StatutCommande;
          paiement_statut?: "non_paye" | "declare" | "paye" | "remboursee" | string;
          mode_paiement?: ModePaiementCommande | null;
          zone_livraison?: string | null;
          client_telephone?: string | null;
          commande_par?: string | null;
          cout_matiere_total?: number | null;
          tampons_utilises?: number;
          nom_livraison?: string | null;
          prenom?: string | null;
          adresse_livraison?: string | null;
          heure_souhaitee?: string | null;
          numero?: number;
          alerte_signalee?: boolean;
          alerte_note?: string | null;
          alerte_signalee_par?: string | null;
          alerte_signalee_le?: string | null;
          consentement_cgv_le?: string | null;
          nb_plats?: number;
          ticket_imprime_le?: string | null;
          ticket_remis_le?: string | null;
          palier_groupe?: string | null;
          motif_annulation?: string | null;
          commentaire_livreur?: string | null;
          source_campagne?: string | null;
          statut_change_le?: string | null;
          imprimer_ticket_client?: boolean;
          ticket_client_seul?: boolean;
          facture_a_imprimer?: string | null;
          points_doubles?: boolean;
          offres_disponibles?: string[];
          offres_appliquees?: string[];
          nb_canettes_offertes?: number;
          sans_points?: boolean;
          taux_points?: number;
          mode_prise?: string | null;
          bonus_fidelite?: number;
        };
        Update: Partial<Database["public"]["Tables"]["commandes"]["Insert"]>;
        Relationships: [];
      };

      paiements: {
        Row: {
          id: string;
          session_table_id: string | null;
          commande_id: string | null;
          montant: number;
          mode: ModePaiement;
          stripe_payment_id: string | null;
          sumup_transaction_id: string | null;
          declare_par_livreur_id: string | null;
          payeur: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          session_table_id?: string | null;
          commande_id?: string | null;
          montant: number;
          mode: ModePaiement;
          stripe_payment_id?: string | null;
          sumup_transaction_id?: string | null;
          declare_par_livreur_id?: string | null;
          payeur?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["paiements"]["Insert"]>;
        Relationships: [];
      };

      parametres_livraison: {
        Row: {
          id: boolean;
          heure_debut: string; // "HH:MM:SS"
          heure_fin: string;
          minimum_commande: number;
          site_ouvert: boolean;
          jours_fermeture: number[]; // 0 = dimanche ... 6 = samedi
          remise_lancement_debut: string | null; // "YYYY-MM-DD"
          remise_lancement_fin: string | null;
          message_moment: string | null;
          message_moment_actif: boolean;
          livraison_active: boolean;
          /** Ids des lieux de livraison désactivés (migration 20261203120000). */
          lieux_livraison_desactives: string[];
          creneaux_livraison_fermes: string[];
          caisse_ouverte: boolean;
          updated_at: string;
        };
        Insert: {
          id?: boolean;
          heure_debut?: string;
          heure_fin?: string;
          minimum_commande?: number;
          site_ouvert?: boolean;
          jours_fermeture?: number[];
          remise_lancement_debut?: string | null;
          remise_lancement_fin?: string | null;
          message_moment?: string | null;
          message_moment_actif?: boolean;
          livraison_active?: boolean;
          lieux_livraison_desactives?: string[];
          creneaux_livraison_fermes?: string[];
          caisse_ouverte?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["parametres_livraison"]["Insert"]>;
        Relationships: [];
      };

      zones_livraison: {
        Row: {
          id: string;
          commune: string;
          actif: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          commune: string;
          actif?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["zones_livraison"]["Insert"]>;
        Relationships: [];
      };

      imprimantes: {
        Row: {
          id: string;
          role: "comptoir" | "cuisine";
          nom: string;
          adresse_ip: string | null;
          port: number;
          relais_url: string | null;
          direct_print_token: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          role: "comptoir" | "cuisine";
          nom: string;
          adresse_ip?: string | null;
          port?: number;
          relais_url?: string | null;
          direct_print_token?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["imprimantes"]["Insert"]>;
        Relationships: [];
      };

      terminaux_sumup: {
        Row: {
          id: string;
          nom: string;
          reader_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          nom: string;
          reader_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["terminaux_sumup"]["Insert"]>;
        Relationships: [];
      };

      commandes_en_attente_caisse: {
        Row: {
          id: string;
          contenu: Record<string, unknown>;
          cree_par: string | null;
          created_at: string;
        };
        Insert: {
          id: string;
          contenu: Record<string, unknown>;
          cree_par?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["commandes_en_attente_caisse"]["Insert"]>;
        Relationships: [];
      };

      inscriptions_information: {
        Row: {
          id: string;
          email: string;
          accepte_offres: boolean;
          consentement_le: string;
          texte_consentement: string;
          source: string;
          jeton_desinscription: string;
          desinscrit_le: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          email: string;
          accepte_offres?: boolean;
          consentement_le?: string;
          texte_consentement: string;
          source?: string;
          jeton_desinscription?: string;
          desinscrit_le?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["inscriptions_information"]["Insert"]>;
        Relationships: [];
      };

      campagnes_auto: {
        Row: {
          jour_semaine: number;
          actif: boolean;
          mode: "points" | "recompense" | "relance" | "tous";
          jours_inactivite: number;
          sujet: string;
          message: string;
          etiquette: string;
          dernier_envoi_le: string | null;
          dernier_nb_envoyes: number | null;
          dernier_nb_echecs: number | null;
          updated_at: string;
        };
        Insert: {
          jour_semaine: number;
          actif?: boolean;
          mode?: "points" | "recompense" | "relance" | "tous";
          jours_inactivite?: number;
          sujet?: string;
          message?: string;
          etiquette?: string;
          dernier_envoi_le?: string | null;
          dernier_nb_envoyes?: number | null;
          dernier_nb_echecs?: number | null;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["campagnes_auto"]["Insert"]>;
        Relationships: [];
      };

      confirmations_email: {
        Row: {
          id: string;
          telephone: string;
          email: string;
          jeton_hash: string;
          accepte_offres: boolean;
          expire_le: string;
          utilise_le: string | null;
          created_at: string;
          /** Date d'envoi réussi de l'email (null = pas encore parti : renvoyé automatiquement) — migration 20261127090000. */
          envoye_le: string | null;
          derniere_erreur: string | null;
        };
        Insert: {
          id?: string;
          telephone: string;
          email: string;
          jeton_hash: string;
          accepte_offres?: boolean;
          expire_le: string;
          utilise_le?: string | null;
          created_at?: string;
          envoye_le?: string | null;
          derniere_erreur?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["confirmations_email"]["Insert"]>;
        Relationships: [];
      };

      campagnes_auto_envois: {
        Row: { jour: string; email: string; envoye_le: string };
        Insert: { jour: string; email: string; envoye_le?: string };
        Update: Partial<Database["public"]["Tables"]["campagnes_auto_envois"]["Insert"]>;
        Relationships: [];
      };

      depenses: {
        Row: {
          id: string;
          date_depense: string;
          fournisseur: string | null;
          description: string | null;
          categorie: string;
          montant: number;
          mode_paiement: string | null;
          lignes: unknown;
          facture_chemin: string | null;
          facture_type: string | null;
          saisi_par: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          date_depense: string;
          fournisseur?: string | null;
          description?: string | null;
          categorie: string;
          montant: number;
          mode_paiement?: string | null;
          lignes?: unknown;
          facture_chemin?: string | null;
          facture_type?: string | null;
          saisi_par?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["depenses"]["Insert"]>;
        Relationships: [];
      };

      visiteurs_site: {
        Row: { visiteur: string; etape: string; premiere_vue: string; derniere_activite: string };
        Insert: { visiteur: string; etape: string; premiere_vue?: string; derniere_activite?: string };
        Update: Partial<Database["public"]["Tables"]["visiteurs_site"]["Insert"]>;
        Relationships: [];
      };

      evenements_site: {
        Row: {
          id: number;
          visiteur: string;
          type: "visite" | "mode_choisi" | "ajout_panier" | "produit_ajoute" | "commande_validee";
          produit: string;
          date_jour: string;
          created_at: string;
        };
        Insert: {
          visiteur: string;
          type: "visite" | "mode_choisi" | "ajout_panier" | "produit_ajoute" | "commande_validee";
          produit?: string;
          date_jour: string;
        };
        Update: Partial<Database["public"]["Tables"]["evenements_site"]["Insert"]>;
        Relationships: [];
      };

      parrainages: {
        Row: {
          id: number;
          parrain_telephone: string;
          filleul_telephone: string;
          commande_id: string;
          cree_le: string;
          statut: "en_attente" | "recompense";
          recompense_le: string | null;
          points_filleul: number;
          points_parrain: number;
          /** Points de fidélité gagnés en plus par le filleul (doublement de sa 1re commande) — migration 20261128120000. */
          bonus_filleul: number;
        };
        Insert: {
          parrain_telephone: string;
          filleul_telephone: string;
          commande_id: string;
          statut?: "en_attente" | "recompense";
          points_filleul?: number;
          points_parrain?: number;
        };
        Update: Partial<Database["public"]["Tables"]["parrainages"]["Insert"]>;
        Relationships: [];
      };

      visites_site: {
        Row: {
          visiteur: string;
          date_jour: string;
          premiere_vue: string;
          source: string | null;
          referent: string | null;
          page_arrivee: string | null;
          appareil: "telephone" | "tablette" | "ordinateur" | null;
          systeme: "android" | "ios" | "windows" | "macos" | "linux" | "autre" | null;
          navigateur: "chrome" | "safari" | "firefox" | "edge" | "samsung" | "instagram" | "facebook" | "tiktok" | "autre" | null;
          a_commande: boolean;
        };
        Insert: {
          visiteur: string;
          date_jour: string;
          premiere_vue?: string;
          source?: string | null;
          referent?: string | null;
          page_arrivee?: string | null;
          appareil?: "telephone" | "tablette" | "ordinateur" | null;
          systeme?: "android" | "ios" | "windows" | "macos" | "linux" | "autre" | null;
          navigateur?: "chrome" | "safari" | "firefox" | "edge" | "samsung" | "instagram" | "facebook" | "tiktok" | "autre" | null;
          a_commande?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["visites_site"]["Insert"]>;
        Relationships: [];
      };

      clics_site: {
        Row: {
          id: number;
          visiteur: string;
          date_jour: string;
          created_at: string;
          type: "clic" | "produit_vu" | "temps_etape" | "temps_produit";
          cible: string;
          duree_ms: number | null;
        };
        Insert: {
          visiteur: string;
          date_jour: string;
          type: "clic" | "produit_vu" | "temps_etape" | "temps_produit";
          cible: string;
          duree_ms?: number | null;
        };
        Update: Partial<Database["public"]["Tables"]["clics_site"]["Insert"]>;
        Relationships: [];
      };

      corrections_paiement: {
        Row: {
          id: string;
          commande_id: string;
          ancien_mode: string;
          nouveau_mode: string;
          profil_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          commande_id: string;
          ancien_mode: string;
          nouveau_mode: string;
          profil_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["corrections_paiement"]["Insert"]>;
        Relationships: [];
      };

      produits_historique_dispo: {
        Row: {
          id: number;
          produit_id: string;
          produit_nom: string;
          evenement: "active" | "desactive" | "epuise" | "reapprovisionne" | "etat_initial_actif" | "etat_initial_inactif";
          created_at: string;
        };
        Insert: {
          produit_id: string;
          produit_nom: string;
          evenement: "active" | "desactive" | "epuise" | "reapprovisionne" | "etat_initial_actif" | "etat_initial_inactif";
        };
        Update: Partial<Database["public"]["Tables"]["produits_historique_dispo"]["Insert"]>;
        Relationships: [];
      };

      mouvements_caisse: {
        Row: {
          id: string;
          date_jour: string;
          type: "ouverture" | "sortie" | "cloture";
          montant: number;
          detail: Record<string, number> | null;
          motif: string | null;
          attendu: number | null;
          ecart: number | null;
          profil_id: string;
          created_at: string;
          annule_le: string | null;
          annule_par: string | null;
        };
        Insert: {
          id?: string;
          date_jour: string;
          type: "ouverture" | "sortie" | "cloture";
          montant: number;
          detail?: Record<string, number> | null;
          motif?: string | null;
          attendu?: number | null;
          ecart?: number | null;
          profil_id: string;
          annule_le?: string | null;
          annule_par?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["mouvements_caisse"]["Insert"]>;
        Relationships: [];
      };

      commandes_evenements: {
        Row: {
          id: string;
          commande_id: string;
          statut: "en_preparation" | "pret" | "remis_au_client" | "pris_par_livreur" | "livre" | "annulee";
          profil_id: string;
          role_metier: RoleMetier | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          commande_id: string;
          statut: "en_preparation" | "pret" | "remis_au_client" | "pris_par_livreur" | "livre" | "annulee";
          profil_id: string;
          role_metier?: RoleMetier | null;
        };
        Update: Partial<Database["public"]["Tables"]["commandes_evenements"]["Insert"]>;
        Relationships: [];
      };

      profil_roles: {
        Row: {
          profil_id: string;
          role_metier: RoleMetier;
          created_at: string;
        };
        Insert: {
          profil_id: string;
          role_metier: RoleMetier;
        };
        Update: Partial<Database["public"]["Tables"]["profil_roles"]["Insert"]>;
        Relationships: [];
      };

      tentatives_connexion: {
        Row: {
          cle: string;
          tentatives: number;
          reinitialise_a: string;
          updated_at: string;
        };
        Insert: {
          cle: string;
          tentatives?: number;
          reinitialise_a: string;
        };
        Update: Partial<Database["public"]["Tables"]["tentatives_connexion"]["Insert"]>;
        Relationships: [];
      };

      parametres: {
        Row: {
          cle: string;
          valeur: unknown;
          description: string | null;
          updated_at: string;
        };
        Insert: {
          cle: string;
          valeur: unknown;
          description?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["parametres"]["Insert"]>;
        Relationships: [];
      };

      livraisons: {
        Row: {
          id: string;
          commande_id: string;
          livreur_id: string | null;
          qr_code: string;
          heure_commande: string;
          heure_souhaitee: string | null;
          heure_depart_cuisine: string | null;
          heure_livraison_effective: string | null;
          statut: "en_attente" | "en_livraison" | "livre";
          livreur_exclu_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          commande_id: string;
          livreur_id?: string | null;
          qr_code?: string;
          heure_souhaitee?: string | null;
          heure_depart_cuisine?: string | null;
          heure_livraison_effective?: string | null;
          statut?: "en_attente" | "en_livraison" | "livre";
          livreur_exclu_id?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["livraisons"]["Insert"]>;
        Relationships: [];
      };
    };
    Views: {
      v_encaissements_jour: {
        Row: {
          mode: ModePaiement;
          total: number;
        };
        Relationships: [];
      };
      v_marge_brute_jour: {
        Row: {
          ca_jour: number | null;
          cout_matiere_jour: number | null;
          marge_brute_jour: number | null;
          commandes_sans_cout: number | null;
        };
        Relationships: [];
      };
      v_produit_plus_rentable_jour: {
        Row: {
          produit_id: string | null;
          nom: string | null;
          quantite_vendue: number | null;
          marge_totale: number | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      purger_suivi_site: {
        Args: Record<string, never>;
        Returns: void;
      };
      reinitialiser_stocks_du_jour: {
        Args: Record<string, never>;
        Returns: void;
      };
      crediter_points_de_la_veille: {
        Args: Record<string, never>;
        Returns: number;
      };
      decrementer_stocks_produits: {
        Args: { items: { produitId: string; quantite: number }[] };
        Returns: void;
      };
      incrementer_stocks_produits: {
        Args: { items: { produitId: string; quantite: number }[] };
        Returns: void;
      };
      ajuster_stocks_produits: {
        Args: { anciens: { produitId: string; quantite: number }[]; nouveaux: { produitId: string; quantite: number }[] };
        Returns: void;
      };
      corriger_telephone_client: {
        Args: { ancien: string; nouveau: string };
        Returns: void;
      };
      reserver_tampons_fidelite: {
        Args: { p_telephone: string; p_nombre: number; p_commande_id: string };
        Returns: number;
      };
    };
    Enums: {};
    CompositeTypes: {};
  };
}
