/**
 * French is the reference catalog: every other locale is typed as `Catalog`,
 * so adding, renaming or dropping a key here is a compile error everywhere
 * else until the translations follow. Keep the tree shallow and grouped by the
 * surface that renders it.
 */
import { legalFr } from './legal/fr';

export const fr = {
  nav: {
    brandAria: 'QatliA — accueil',
    login: 'Connexion',
    tryFree: 'Essayer gratuitement',
    tryFreeShort: 'Essayer',
    // Header anchor links (desktop only). They point at the two sections that
    // really exist on the landing page — no FAQ anchor, no FAQ section.
    features: 'Fonctionnalités',
    pricing: 'Tarifs',
    languageAria: 'Choisir la langue',
    languageOptionAria: 'Afficher le site en {language}',
    lightMode: 'Mode clair',
    darkMode: 'Mode sombre',
  },
  /** The bar under the header, the same on every screen of the app. */
  workspaceNav: {
    aria: 'Écrans de l’application',
    atelier: 'Atelier débitage',
    atelierShort: 'Atelier',
    history: 'Historique des débits',
    historyShort: 'Historique',
    panels: 'Configuration des panneaux',
    panelsShort: 'Panneaux',
    busy: 'Patientez : la lecture ou le calcul en cours serait perdu.',
  },
  language: {
    fr: 'français',
    en: 'anglais',
    ar: 'arabe',
  },
  hero: {
    badge: 'Optimisation de découpe pour menuisiers',
    titleLead: 'Optimisez vos panneaux',
    titleHighlight: 'en quelques secondes',
    // Slogan 1 (client copy): gain framed in two beats, second beat highlighted.
    taglineGain: 'Plus de panneaux rentabilisés,',
    taglineSave: 'moins de bois gaspillé',
    // Slogan 2 (client copy): three action beats, rendered as a standalone band.
    actionSlogan: 'Mesurez. Prenez la photo. Économisez',
    // No promised waste percentage: QatlIA reports the chute rate it actually
    // measured on the artisan's own plan, and never a fleet-wide average it
    // has no measurement for.
    subtitle:
      'Scannez vos fiches de débit, optimisez le placement, exportez votre plan en PDF avec plan de coupe, cotes et nomenclature. Le taux de chute affiché est celui calculé sur votre plan.',
    ctaPrimary: 'Essayer gratuitement',
    ctaSecondary: 'J’ai déjà un compte',
    note: '{count} crédits gratuits à l’inscription · 1 crédit par analyse complète · Sans carte bancaire',
    screenshotAlt: 'Plan de découpe optimisé dans l\'atelier QatliA : visualiseur 2D, métriques de récupération et chutes',
    // Labels of the four figures in the navy band. The figures themselves are
    // never written here: they come from the sign-up grant, the billing catalog
    // and the list of shipped locales, so a translation cannot promise a number
    // the product does not honour.
    stats: {
      credits: 'crédits offerts à l’inscription',
      free: 'exports PDF, DXF et PNG gratuits',
      max: 'crédits (pack max)',
      langs: 'langues — FR · EN · AR',
    },
  },
  // Each tile states something the product can actually demonstrate. Only the
  // credit count is a figure, and it is the one the sign-up flow really grants.
  stats: {
    waste: { title: 'Chutes mesurées', label: 'Le taux de chute vient de votre plan, pas d’une moyenne annoncée.' },
    surface: { title: 'Surface utile calculée', label: 'Calculée à partir des pièces réellement placées sur vos panneaux.' },
    time: { title: 'Plan en quelques secondes', label: 'De la liste de pièces au plan de coupe en quelques secondes.' },
    credits: { title: '{count} crédits offerts', label: '1 crédit par analyse complète, recalculs gratuits 24 h.' },
  },
  features: {
    eyebrow: 'Fonctionnalités',
    title: 'Tout ce dont votre atelier a besoin',
    scan: {
      title: 'Scan manuscrit IA',
      desc: 'Photographiez votre carnet de mesures. L’IA extrait automatiquement les cotes.',
    },
    guillotine: {
      title: 'Coupe guillotine',
      desc: 'Algorithme de coupe linéaire traversante, le standard des ateliers de menuiserie.',
    },
    report: {
      title: 'Rapport PDF pro',
      desc: 'Plan de coupe avec cotes, nomenclature, chutes. Prêt pour l’atelier ou le client.',
    },
    waste: {
      title: 'Réduction des chutes',
      desc: 'Visualisez le taux de chute et la surface utile. Moins de perte = plus de rentabilité.',
    },
    edges: {
      title: 'Gestion des chants',
      desc: 'Bandes de chant gauche, droite, haut et bas par pièce, chiffrées au mètre linéaire.',
    },
    langs: {
      title: 'Interface multilingue',
      desc: 'Français, anglais et arabe, avec une mise en page qui passe en lecture de droite à gauche.',
    },
  },
  steps: {
    eyebrow: 'Comment ça marche',
    title: 'Trois étapes pour votre plan de coupe',
    one: {
      title: 'Ajoutez vos pièces',
      desc: 'Scannez une fiche ou saisissez les dimensions manuellement en centimètres.',
    },
    two: {
      title: 'Lancez l’optimisation',
      desc: 'L’algorithme génère un placement optimisé en quelques secondes.',
    },
    three: {
      title: 'Exportez le rapport',
      desc: 'Téléchargez le PDF avec le plan de coupe et la nomenclature.',
    },
  },
  /**
   * Landing pricing section. Every figure (`{price}`, `{count}`) is passed in
   * from `src/lib/billing/catalog.ts`, so the cards can only ever quote what the
   * checkout really charges and what the ledger really grants.
   */
  pricing: {
    eyebrow: 'Tarifs',
    title: 'Essai gratuit : {count} crédits offerts',
    popular: 'Populaire',
    freeName: 'Gratuit',
    freeDesc: 'Créez un compte, testez avec vos {count} crédits.',
    freeOptimize: '1 crédit par analyse complète',
    freeExports: 'Exports PDF, CSV, DXF et JSON inclus',
    freeNoScan: 'Scan IA inclus avec les crédits offerts, puis par crédits',
    freeCredits: '{count} crédits offerts à l’inscription — 1 crédit par analyse complète (scan IA + optimisation). Échec = non débité.',
    freeCta: 'Créer un compte gratuit',
    packSuffix: '/ {count} crédits',
    packAllFree: 'Fonctions complètes incluses',
    packScan: 'Scan IA + optimisation — 1 crédit par analyse',
    packCta: 'Voir les crédits',
  },
  faq2: {
    eyebrow: 'Questions fréquentes',
    title: 'Ce que QatliA fait (et ne promet pas)',
    q1: 'Puis-je régler la largeur du trait de scie (kerf) ?',
    a1: 'Oui — l’épaisseur de lame est paramétrable (0,1 mm de précision) et elle est déduite du plan.',
    q2: 'Le sens du bois (ramage) est-il respecté ?',
    a2: 'Oui — déclarez un panneau avec ramage, choisissez son sens, et marquez les pièces à contraindre : elles ne seront jamais placées à contre-fil.',
    q3: 'Plusieurs tailles de panneaux et matériaux ?',
    a3: 'Oui — chaque projet garde son format, son matériau et son kerf ; les formats favoris sont sauvegardables.',
    q4: 'Que se passe-t-il si une pièce ne tient pas ?',
    a4: 'Elle apparaît dans une alerte claire avec sa raison (trop grande pour le panneau, stock épuisé) — rien n’est silencieux.',
    q5: 'Puis-je vérifier les dimensions extraites par l’IA ?',
    a5: 'Oui — la liste extraite est modifiable pièce par pièce avant l’optimisation ; un scan raté ne coûte aucun crédit.',
    q6: 'Les projets sont-ils sauvegardés ?',
    a6: 'Oui — chaque optimisation est conservée dans votre historique et rouvrable en un clic.',
  },
  finalCta: {
    title: 'Prêt à optimiser votre atelier ?',
    body: 'Commencez gratuitement avec {count} crédits d’analyse photo. Les exports restent gratuits. Pas de carte bancaire, pas d’engagement.',
    button: 'Essayer QatliA maintenant',
  },
  footer: {
    brand: 'QatliA',
    tagline: 'Maroc · MAD · Optimisation de découpe pour menuisiers',
    /**
     * Only routes that exist. `features`/`pricing`/`login` reuse the header
     * wording (`nav.*`), and the legal links reuse `legal.nav.*`.
     */
    links: {
      credits: 'Crédits',
    },
  },
  common: {
    cancel: 'Annuler',
    add: 'Ajouter',
    close: 'Fermer',
    delete: 'Supprimer',
    yes: 'Oui',
    no: 'Non',
    loading: 'Chargement…',
  },
  /**
   * Display labels for the `MaterialType` enum. The stable values (`mdf`,
   * `verre`, …) are what the optimizer, the API schema and every saved project
   * carry; only these labels are ever translated.
   */
  materials: {
    mdf: 'MDF / Bois',
    melamine: 'Mélaminé',
    chene: 'Chêne Massif',
    contreplaques: 'Contreplaqué',
    stratifie: 'Stratifié',
    medium: 'Médium (MDF Sup.)',
    aluminium: 'Aluminium',
    verre: 'Verre',
    /**
     * Short form for the badges of the history cards, where the full label does
     * not fit. `mdf` stays the industry abbreviation in every locale.
     */
    badge: {
      mdf: 'MDF',
      melamine: 'Mélaminé',
      chene: 'Chêne',
      contreplaques: 'CTP',
      stratifie: 'Stratifié',
      medium: 'Médium',
      aluminium: 'Alu',
      verre: 'Verre',
    },
  },
  atelier: {
    header: {
      tagline: 'Atelier de découpe & calepinage',
      actionsAria: 'Actions de coupe',
      cutMode2dAria: 'Découpe 2D — panneaux',
      cutMode1dAria: 'Découpe 1D — barres',
      history: 'Historique',
      credits: 'crédits',
      creditsAria: 'Crédits d’analyse photo restants',
    },
    /**
     * Name given to the project saved after an optimization. `{material}` is the
     * stable `MaterialType` value upper-cased, not a translated label: it is what
     * the history list, `/api/projects` and the PDF all identify the record by.
     */
    project: {
      nameBars: 'Barres {material} — {count} pcs',
      nameSheets: 'Débit {material} — {count} pcs',
      nameLabel: 'Nom de l’affaire (optionnel)',
      namePlaceholder: 'Ex. : Cuisine M. Alami',
      nameSaved: 'Nom enregistré',
      namePending: 'Le nom sera enregistré avec le plan',
      nameFailed: 'Nom non enregistré. Réessayez.',
      optimized: 'Optimisation réussie',
      rerun: 'Relancer l’optimisation',
      newJob: 'Nouveau débit',
      newJobConfirm: 'Effacer les pièces non enregistrées ?',
    },
    photoPreview: {
      banner: '📄 Créez votre compte gratuit pour télécharger le PDF et enregistrer votre plan.',
      cta: 'Créer mon compte gratuit',
    },
    restored: {
      notice: 'Plan enregistré le {date}. Rouvert tel quel, sans nouvelle optimisation.',
    },
    scan: {
      cameraTitle: 'Appareil photo',
      cameraDesc: 'Scanner une fiche de débit papier',
      cameraBadge: '📷 Scan IA',
      uploadTitle: 'Importer un fichier',
      uploadDesc: 'Photo, scan ou capture d’écran',
      visionBadge: 'Vision IA · Extraction automatique',
      previewAlt: 'Aperçu de la fiche de débit scannée',
      analyzedTitle: 'Fiche analysée',
      analyzedCount: { one: '{count} cote extraite', many: '{count} cotes extraites' },
      processingTitle: 'Analyse en cours…',
      processingDesc: 'Extraction des dimensions et quantités',
      addSheetTitle: 'Ajouter une fiche',
      sheetsHint: 'Jusqu’à {max} fiches par analyse',
      sheetsTitle: 'Fiches lues',
      sheetLabel: 'Fiche {index}',
      sheetOpenAria: 'Voir la fiche {index} en grand',
      removeSheetAria: 'Retirer la fiche {index}',
      removeSheetConfirm: 'Retirer la fiche {index} et ses pièces ?',
      removeSheetYes: 'Retirer',
      removeSheetNo: 'Annuler',
      sheetsFull: '{max} fiches sur {max}. Retirez-en une ou commencez un nouveau débit.',
      extraPhotosIgnored: 'Photos en trop ignorées : {max} fiches au plus par projet.',
      signInFirstPhoto: 'Connectez-vous pour lire vos fiches. Seule la première photo est gardée.',
    },
    /** One entry per machine-readable code returned by /api/vision. */
    visionError: {
      generic: 'Aucune mesure détectée dans l’image.',
      network: 'Erreur réseau lors de l’analyse de l’image.',
      authRequired: 'Connectez-vous pour analyser une photo de fiche de débit.',
      invalidInput: 'Cette image ne peut pas être analysée. Utilisez une photo JPG, PNG ou WebP.',
      rateLimited: 'Trop d’analyses en peu de temps. Patientez un instant avant de réessayer.',
      visionUnavailable: 'L’analyse photo est momentanément indisponible. Réessayez dans un instant.',
      creditLedgerUnavailable: 'Le décompte des crédits est indisponible. Réessayez dans un instant.',
      insufficientCredits: 'Votre solde de crédits est épuisé. Achetez des crédits pour analyser une nouvelle photo.',
      // Inside the Play Store app: where to buy, in words only (src/lib/store-app.ts).
      insufficientCreditsApp: 'Vous n’avez plus de crédits. Vous pouvez en acheter sur notre site qatlia.ma.',
      aiRateLimit: 'Service temporairement saturé. Veuillez réessayer dans un instant.',
      aiServiceError: 'Erreur d’analyse. Veuillez réessayer avec une photo plus nette.',
      aiParseError: 'La lecture n’a trouvé aucune mesure. Réessayez ; si ça recommence, reprenez la photo de plus près, la fiche bien à plat.',
      processingFailed: 'L’analyse a échoué. Réessayez avec une photo plus nette.',
    },
    stock: {
      titleBar: 'Barre en stock',
      titleSheet: 'Panneau brut en stock',
      subtitleBar: 'Longueur de la barre',
      subtitleSheet: 'Dimensions du panneau',
      unitGroupAria: 'Unité d’affichage du projet',
      presetAria: 'Choisir un panneau prédéfini',
      presetPlaceholder: 'Choisir un de mes panneaux…',
      presetSaved: 'Mes panneaux sauvegardés',
      savePreset: 'Sauvegarder',
      savePresetAria: 'Sauvegarder le panneau actuel comme préréglage',
      updatePreset: 'Mettre à jour',
      updatePresetAria: 'Mettre à jour ce panneau dans ma liste',
      managePresets: 'Gérer mes panneaux',
      panelNameLabel: 'Nom du panneau',
      panelNamePlaceholder: 'Ex : MDF 19mm atelier',
      nameDuplicate: 'Ce nom est déjà utilisé par un autre panneau.',
      presetColorLabel: 'Couleur / décor (optionnel)',
      presetColorPlaceholder: 'Ex : Blanc, Noyer',
      panelPriceLabel: 'Prix du panneau ({currency})',
      panelPricePlaceholder: 'Tarif catalogue : {price} {currency} le panneau',
      presetPriceTag: '{price} {currency}',
      savedPriceChanged: 'Le prix de « {name} » est maintenant de {price} {currency}.',
      applySavedPrice: 'Appliquer ce prix',
      keepPrice: 'Garder le prix actuel',
      presetDuplicate: 'Ce panneau (mêmes dimensions, matériau, couleur et ramage) est déjà sauvegardé sous « {name} ».',
      presetSaveFailed: 'La liste de panneaux n’a pas pu être mise à jour. Réessayez.',
      presetLimit: 'Vous avez atteint le nombre maximum de panneaux sauvegardés. Supprimez-en un pour en ajouter un autre.',
      presetSavedOk: 'Panneau « {name} » sauvegardé.',
      presetUpdatedOk: 'Panneau « {name} » mis à jour.',
      presetDeleted: 'Panneau supprimé de la liste.',
      grainToggle: 'Panneau avec ramage',
      grainToggleAria: 'Ce panneau présente un ramage (veine du bois)',
      grainOrientationAria: 'Sens du ramage du panneau',
      grainVertical: 'Ramage vertical',
      grainHorizontal: 'Ramage horizontal',
      heightLabel: 'Hauteur (Y) — {unit}',
      widthLabel: 'Largeur (X) — {unit}',
      lengthLabel: 'Longueur ({unit})',
      heightAria: 'Hauteur {unit}',
      widthAria: 'Largeur {unit}',
      lengthAria: 'Longueur {unit}',
      materialLabel: 'Matériau',
      materialAria: 'Matériau du panneau',
    },
    /** Offered when work kept across a sign-in comes back in another tab. */
    resume: {
      scan: 'Votre photo de fiche vous attend.',
      optimize: 'Vos pièces vous attendent.',
      runScan: 'Analyser ma fiche',
      runOptimize: 'Lancer l’optimisation',
      dismiss: 'Ignorer',
    },
    advanced: {
      title: 'Réglages de coupe',
      toggle: 'Plus de réglages',
    },
    optimize: {
      authRequired: 'Connectez-vous pour lancer une optimisation.',
      noCredits: 'Crédits épuisés — 1 crédit par analyse complète.',
      // Inside the Play Store app: where to buy, in words only (src/lib/store-app.ts).
      noCreditsApp: 'Vous n’avez plus de crédits. Vous pouvez en acheter sur notre site qatlia.ma.',
      failed: 'L’optimisation a échoué. Réessayez.',
      tooLarge: 'Plan trop volumineux : {max} pièces maximum par optimisation. Découpez le projet en plusieurs lots — aucun crédit n’a été débité.',
      network: 'Erreur réseau. Vérifiez votre connexion.',
      running: 'Calcul du calepinage…',
      cta: 'Optimiser le plan de coupe',
      first: 'Calculer le plan',
      again: 'Recalculer le plan',
      stale: 'Le plan n’est plus à jour : les pièces ou les réglages ont changé.',
    },
    cost: {
      bannerLabel: 'Coût total estimé',
      uncounted: 'Les chants ({meters} m) ne sont pas comptés dans ce prix.',
      uncountedSet: 'Mettre le prix du chant',
      uncountedCount: 'Compter les chants',
      currency: '{currency}',
      amount: '{value} {currency}',
      bannerMeta: '{meters} m linéaires de coupe · {sheets}',
      sheetsCount: { one: '{count} panneau', many: '{count} panneaux' },
      breakdownTitle: 'Estimation du coût',
      panels: 'Panneaux',
      edges: 'Chants',
      labor: 'Main d’œuvre',
      total: 'Total',
      detail: {
        title: 'Détail du prix',
        panel: 'Panneau',
        edge: 'Chant',
        laborFixed: 'Main d’œuvre (forfait)',
        laborPerMeter: 'Main d’œuvre (au mètre de coupe)',
        perPanel: '{count} × {price} {currency}',
        perM2: '{count} × {area} m² × {price} {currency}/m²',
        perMeter: '{length} m × {price} {currency}/m',
      },
    },
    metrics: {
      sheets: 'Feuilles',
      usable: 'Utile',
      usableSub: '{value} m² exploités',
      waste: 'Chute',
      wasteSub: 'Kerf {kerf} mm inclus',
      pieces: 'Pièces',
      piecesSub: 'placées',
      efficiency: 'Rendement',
      cuts: 'Coupes scie',
    },
    unplaced: {
      count: { one: '{count} pièce non placée', many: '{count} pièces non placées' },
      fallbackName: 'Pièce {index}',
      noStock: 'pas assez de panneaux en stock',
      more: '+ {count} autres pièces non placées',
    },
    plan: {
      sheetTab: 'Panneau {index}',
      barTab: 'Barre {index}',
      prevSheet: 'Précédent',
      nextSheet: 'Suivant',
      zoomOut: 'Zoom arrière',
      zoomIn: 'Zoom avant',
      zoomReset: 'Réinitialiser le zoom',
      zoomLevelAria: 'Niveau de zoom',
      edgeLegend: 'Chant à plaquer',
      edgeToggle: 'Afficher et imprimer les chants',
    },
    exports: {
      csv: 'CSV',
      json: 'JSON',
      png: 'PNG',
      dxf: 'DXF',
      csvAria: 'Télécharger les mesures des pièces au format CSV (Excel)',
      jsonAria: 'Télécharger le plan au format JSON',
      pngAria: 'Télécharger le plan au format PNG',
      dxfAria: 'Télécharger le plan au format DXF pour CNC',
      pdfGenerating: 'Génération…',
      pdf: 'Exporter le rapport PDF',
      /** Default PDF project title when the artisan never named the project. */
      pdfDefaultProjectName: 'Plan Découpe QatliA',
    },
    cutOrder: {
      title: 'Ordre de coupe',
      count: { one: '{count} pièce', many: '{count} pièces' },
      number: '#',
      piece: 'Pièce',
      dimensions: 'H × L ({unit})',
      rotation: 'Rotation',
      rotated: 'Oui (90°)',
      notRotated: 'Non',
    },
    offcuts: {
      title: 'Chutes ({count})',
      item: 'Chute #{index}',
    },
  },
  pieces: {
    // Name given to a piece the artisan did not name (scan, quick add, import).
    defaultName: 'Pièce {index}',
    filterPlaceholder: 'Filtrer...',
    filterAria: 'Filtrer les pièces',
    counts: '{qty} pcs · {rows}',
    rowCount: { one: '{count} ligne', many: '{count} lignes' },
    pasteExcel: 'Coller Excel',
    templates: 'Modèles',
    deselectAll: 'Désél.',
    selectAll: 'Tout',
    swapAll: 'Permuter tout',
    swapAllTitle: 'Permuter hauteur ↔ largeur de toutes les pièces (ou de la sélection)',
    swapAllAria: 'Permuter hauteur et largeur de toutes les pièces',
    deleteSelectedAria: 'Supprimer la sélection',
    exportCsv: 'Exporter en CSV',
    // Column names of the exported file. Only the header row is localized: the
    // data rows below it stay canonical (figures, piece name, hex color), so an
    // export opened in any language still describes the same cut list.
    exportCsvHeader: 'Numéro,Hauteur ({unit}),Largeur ({unit}),Quantité,Référence,Couleur',
    addPiece: 'Ajouter une pièce',
    import: {
      label: 'Coller une liste de pièces',
      // The `{format}` token is a data format, not prose: the import parser
      // only recognises those French column headers, so it is rendered
      // verbatim in every locale (see PiecesManager).
      formatHint: 'Format accepté : {format} ou collage Excel avec tabulations.',
      unitLabel: 'Unité des dimensions collées',
      // Sample piece name shown in the textarea placeholder. Only the name is
      // translated: the column separators and the figures around it are the
      // format the parser reads.
      exampleName: 'Joue TV',
      submit: 'Importer',
      importedCount: { one: '{count} pièce importée', many: '{count} pièces importées' },
      ignoredCount: { one: '{count} ligne ignorée', many: '{count} lignes ignorées' },
      summary: '{imported} · {ignored}',
    },
    template: {
      label: 'Ajouter un modèle de meuble',
      hint: 'Chaque choix ajoute des pièces prêtes à optimiser, sans remplacer la liste existante.',
      // `{name}` is the stable template value, never translated.
      option: '{name} · {count} pièces',
      added: {
        one: '{count} pièce ajoutée depuis {template}.',
        many: '{count} pièces ajoutées depuis {template}.',
      },
      empty: 'Le modèle sélectionné ne contient aucune pièce.',
    },
    feedback: {
      noneValid: 'Aucune pièce valide à ajouter.',
      invalidDimensions: 'Renseignez des dimensions valides en {unit}.',
      addedOne: '1 pièce ajoutée.',
      addedNone: 'Aucune pièce ajoutée.',
    },
    columns: {
      number: '#',
      piece: 'Pièce',
      dimensions: 'H × L ({unit})',
      quantity: 'Qté',
      edges: 'Chants',
      color: 'Coul.',
    },
    empty: {
      filtered: 'Aucun résultat pour ce filtre.',
      none: 'Aucune pièce. Ajoutez la première ci-dessous.',
    },
    row: {
      selectAria: 'Sélectionner',
      namePlaceholder: 'Nom',
      heightAria: 'Hauteur {unit}',
      widthAria: 'Largeur {unit}',
      quantityAria: 'Quantité',
      colorLabel: 'Couleur de la pièce',
      colorAria: 'Couleur {name}',
      fallbackName: 'pièce {index}',
      swapTitle: 'Permuter hauteur ↔ largeur',
      grainTitle: {
        none: 'Ramage : aucun (cliquer pour verrouiller vertical)',
        vertical: 'Ramage vertical verrouillé',
        horizontal: 'Ramage horizontal verrouillé',
      },
      grainAria: 'Changer le ramage de {name}',
      swapAria: 'Permuter hauteur et largeur de {name}',
      deleteAria: 'Supprimer',
      materialAria: 'Matériau : {material}',
      duplicateAria: 'Dupliquer {name}',
      duplicateTitle: 'Dupliquer la pièce',
      sheetMark: 'F{index}',
      sheetMarkTitle: 'Lue sur la fiche {index}',
    },
    edge: {
      left: 'Gauche',
      right: 'Droite',
      top: 'Haut',
      bottom: 'Bas',
      leftShort: 'G',
      rightShort: 'D',
      topShort: 'H',
      bottomShort: 'B',
      title: 'Chant {side}',
      pickerAria: 'Chants de {name} ({count} actifs)',
      pickerTitle: 'Chants de {name}',
    },
    edgeBanding: {
      none: 'Sans couleur',
      white: 'Blanc',
      beech: 'Hêtre',
      oak: 'Chêne',
      grey: 'Gris',
      black: 'Noir',
      walnut: 'Noyer',
      price: ' ({price} {currency}/m)',
      selectAria: 'Couleur du chant',
    },
    quickAdd: {
      heightLabel: 'H ({unit})',
      widthLabel: 'L ({unit})',
      quantityLabel: 'Qté',
      nameLabel: 'Nom',
      namePlaceholder: 'ex: Côté G',
      submitAria: 'Ajouter la pièce',
      edgesLabel: 'Chants :',
      colorLabel: 'Couleur',
    },
    inlineAdd: {
      rowAria: 'Nouvelle ligne — saisie directe',
      nameAria: 'Nom de la nouvelle pièce',
      namePlaceholder: 'Nouvelle pièce…',
      heightAria: 'Hauteur de la nouvelle pièce ({unit})',
      widthAria: 'Largeur de la nouvelle pièce ({unit})',
      quantityAria: 'Quantité de la nouvelle pièce',
      submitAria: 'Ajouter cette ligne',
      hint: 'Saisissez H et L puis Entrée',
    },
  },
  options: {
    kerf: {
      chip: 'Kerf {value} mm',
      tooltip: 'Épaisseur de matière retirée par le trait de scie entre chaque coupe. À 0, le plan ne la compte pas. Standard : 3 mm pour lame carbure.',
      title: 'Épaisseur de lame (Kerf)',
      desc: 'Trait de scie retiré entre chaque coupe',
      unit: 'mm',
      aria: 'Épaisseur de lame en millimètres',
      scaleMax: '10 mm',
    },
    margin: {
      tooltip: 'Bande laissée libre le long des quatre bords du panneau, pour rafraîchir des chants abîmés. À 0, les pièces partent du bord.',
      title: 'Marge de bord',
      desc: 'Bande laissée libre sur chaque bord du panneau',
      aria: 'Marge de bord en millimètres',
    },
    priority: {
      tooltip: 'Algorithme de placement : Guillotine = coupes droites traversantes (standard atelier). Min chutes = meilleur rendement surface.',
      aria: 'Objectif d’optimisation',
      linearGuillotine: 'Coupe linéaire traversante (atelier)',
      minWaste: 'Minimiser les chutes (%)',
      minSheets: 'Minimiser les panneaux',
      balanced: 'Équilibré (facilité de coupe)',
    },
    labels: {
      label: 'Étiquettes sur les pièces',
      desc: 'N° et dimensions visibles sur le plan',
      tooltip: 'Affiche sur le schéma de coupe le numéro de chaque pièce et ses mesures, écrites chacune le long de son côté.',
    },
    singleSheet: {
      label: 'Mode 1 feuille unique',
      desc: 'Limite stricte, alerte si des pièces restent',
      tooltip: 'Force l’optimisation sur un seul panneau. Utile si vous n’avez qu’une chute à optimiser.',
    },
    multiMaterial: {
      label: 'Répartition multi-matériaux',
      desc: 'Isole MDF, aluminium et verre',
      tooltip: 'Sépare les pièces par matériau. Chaque matériau est optimisé sur ses propres panneaux.',
    },
    grain: {
      label: 'Verrouiller le sens du fil',
      desc: 'Interdit la rotation 90° des pièces',
      tooltip: 'Empêche la rotation des pièces. À activer pour le bois massif ou le stratifié avec sens de veinage.',
    },
    pricing: {
      tooltip: 'Tarifs utilisés pour le chiffrage. Par défaut : main d’œuvre à 0 {currency}, panneau au tarif catalogue du matériau.',
      title: 'Tarification',
      laborLabel: 'Main d’œuvre / découpe',
      laborModeAria: 'Mode de tarification de la main d’œuvre',
      laborValueAria: 'Montant de la main d’œuvre',
      laborFixed: 'Forfait ({currency})',
      laborPerMeter: 'Au mètre ({currency}/m)',
      stockPerM2: '{currency} / m²',
      stockPerSheet: '{currency} / panneau',
      edgeLabel: 'Prix du chant ({currency} le mètre, toutes couleurs)',
      edgePlaceholder: 'Tarif catalogue : {range} {currency}/m selon la couleur',
      edgeSaveFailed: 'Ce prix n’a pas pu être enregistré dans votre compte. Réessayez.',
    },
  },
  emptyState: {
    loadingAria: 'Chargement du plan de coupe',
    noResultsTitle: 'Aucun résultat',
    noResultsBody: 'Aucun projet ne correspond à cette recherche. Essayez un autre filtre.',
    readyTitle: 'Prêt pour le calepinage',
    readyBody: 'Ajoutez vos pièces et lancez l’optimisation pour visualiser le plan de coupe 2D.',
    step1: '1. Photo',
    step1Desc: 'Scannez une fiche',
    step2: '2. Pièces',
    step2Desc: 'Ajoutez les dimensions',
    step3: '3. Optimiser',
    step3Desc: 'Générez le plan',
  },
  tour: {
    button: 'Guide',
    buttonTitle: 'Visite guidée',
    /**
     * `{current}`/`{total}` are filled by the tour (it counts the steps on
     * screen), so the copy never hardcodes "sur 4".
     */
    next: 'Suivant',
    previous: 'Précédent',
    done: 'Terminer',
    close: 'Fermer',
    progress: 'Étape {current} sur {total}',
    // One step per element of the atelier, in the order of the work (owner, 27/11/2026).
    step1Title: 'La fiche',
    step1Desc: 'Prenez votre fiche de débit en photo, ou choisissez la photo. QatliA lit les mesures toute seule.',
    step2Title: 'Les pièces',
    step2Desc: 'Vérifiez les mesures avec votre fiche. Vous pouvez ajouter, modifier ou supprimer une pièce.',
    step3Title: 'Le panneau',
    step3Desc: 'Choisissez le panneau dans lequel vous coupez, ou entrez ses mesures. S’il a un ramage, cochez la case.',
    step4Title: 'Le plan',
    step4Desc: 'Touchez ce bouton : le plan apparaît, chaque pièce à sa place. Ensuite, imprimez-le.',
  },
  lowCredits: {
    left: { one: 'Il vous reste {count} crédit.', many: 'Il vous reste {count} crédits.' },
    empty: 'Vous n’avez plus de crédits.',
  },
  account: {
    menuAria: 'Menu du compte {email}',
    sectionTitle: 'Compte atelier',
    myAccount: 'Mon compte',
    buyCredits: 'Acheter des crédits',
    creditsUsage: 'Usage des crédits',
    referral: 'Parrainage',
    changePassword: 'Changer le mot de passe',
    logout: 'Déconnexion',
  },
  /** Contact channels; the address and number themselves live in `@/lib/support`. */
  currency: {
    label: 'Devise',
    names: { MAD: 'DH (dirham)', EUR: '€ (euro)', USD: '$ (dollar)' },
  },
  support: {
    footerHeading: 'Contact',
    menuEntry: 'Contacter le support',
    /** The WhatsApp button of every page: it leads to the bot (src/lib/whatsapp/site-contact.ts). */
    whatsappButton: 'Écrire à QatliA sur WhatsApp',
    needHelp: 'Besoin d’aide ? Écrivez-nous :',
    paymentHelp: 'Un souci avec un paiement ? Écrivez-nous avec votre numéro de commande :',
    /** Prefilled in WhatsApp / the email body so the first message is never blank. */
    prefill: 'Bonjour QatliA, ',
    prefillOrder: 'Bonjour QatliA, j’ai une question sur ma commande {orderNumber}.',
  },
  auth: {
    defaultTitle: 'Télécharger le rapport PDF',
    defaultSubtitle: '{count} crédits offerts à la création du compte.',
    loginSubtitle: 'Connectez-vous pour enregistrer ce débit et exporter.',
    perk: 'Historique cloud + {count} crédits Vision à l’inscription',
    google: 'Continuer avec Google',
    googleRedirect: 'Redirection Google…',
    googleHint: 'En un clic, sans mot de passe ni e-mail à confirmer.',
    useEmail: 'Utiliser mon adresse e-mail',
    googleError: 'Erreur lors de la connexion Google',
    genericError: 'Une erreur est survenue',
    /**
     * Customer-facing copy for the Supabase auth failures an artisan can
     * actually trigger. The upstream messages are English server strings and
     * are never shown: `authErrorKey()` maps message and code variants onto
     * these keys, and anything unrecognised falls back to `genericError`.
     */
    errors: {
      invalidCredentials: 'Email ou mot de passe incorrect.',
      alreadyRegistered: 'Un compte existe déjà avec cet email. Connectez-vous, avec Google si vous l’avez créé avec Google.',
      emailNotConfirmed: 'Confirmez votre email avant de vous connecter.',
      weakPassword: 'Le mot de passe doit contenir au moins {min} caractères.',
      rateLimited: 'Trop de tentatives. Réessayez dans quelques minutes.',
      passwordMismatch: 'Les deux mots de passe ne correspondent pas.',
    },
    orEmail: 'ou email',
    namePlaceholder: 'Nom d’atelier',
    emailLabel: 'Adresse email',
    emailPlaceholder: 'artisan@atelier.ma',
    passwordPlaceholder: 'Mot de passe',
    confirmPasswordLabel: 'Confirmer le mot de passe',
    showPassword: 'Afficher le mot de passe',
    hidePassword: 'Masquer le mot de passe',
    submitLogin: 'Se connecter & exporter',
    checkEmail: 'Compte créé. Ouvrez le lien envoyé à {email} pour confirmer votre adresse, puis connectez-vous ici : votre travail vous attend.',
    /** Wording when sign-in interrupts a scan or an optimization: the work is kept and resumes. */
    scan: {
      title: 'Analysez votre fiche de débit',
      subtitle: 'Créez votre compte gratuit ({count} crédits offerts) : votre photo est gardée et sera analysée dès que vous serez connecté.',
      loginSubtitle: 'Connectez-vous : votre photo est gardée et sera analysée juste après.',
      submitLogin: 'Se connecter et analyser',
    },
    optimize: {
      title: 'Lancez votre optimisation',
      subtitle: 'Créez votre compte gratuit ({count} crédits offerts) : vos pièces sont gardées et l’optimisation se lancera dès que vous serez connecté.',
      loginSubtitle: 'Connectez-vous : vos pièces sont gardées et l’optimisation se lancera juste après.',
      submitLogin: 'Se connecter et optimiser',
    },
    submitSignup: 'Créer le compte',
    switchToSignup: 'Créer un compte (+ {count} crédits)',
    switchToLogin: 'Déjà un compte ? Se connecter',
  },
  /**
   * Wording for the packs of `src/lib/billing/catalog.ts`, keyed by the stable
   * `PackId`. The catalog stays the single source of truth for the figures: the
   * MAD price arrives as `{price}` and the monthly allowance as `{count}`, so a
   * translation can never promise an amount the ledger will not honour.
   */
  billing: {
    packs: {
      starter: {
        name: 'Pack Découverte',
        description: 'Idéal pour tester ou pour quelques chantiers',
        badge: '{price} DH',
      },
      standard: {
        name: 'Pack Artisan',
        description: 'Le choix populaire des menuisiers actifs',
        badge: 'Populaire ({price} DH)',
      },
      pro: {
        name: 'Pack Atelier Pro',
        description: 'Pour les ateliers à fort volume de débit',
        badge: 'Économique ({price} DH)',
      },
      atelierMax: {
        name: 'Pack Atelier Max',
        description: 'Le meilleur prix par analyse, pour les ateliers à très fort volume',
        badge: 'Meilleur prix ({price} DH)',
      },
    },
  },
  creditsPage: {
    back: 'Retour au Dashboard',
    balanceUnknown: 'Solde indisponible',
    balance: { one: 'Solde actuel : {count} crédit', many: 'Solde actuel : {count} crédits' },
    eyebrow: 'Recharge de Crédits',
    // `{price}` is the entry pack's MAD price and `{count}` its credits, both
    // read from the billing catalog.
    headline: '{price} = {count} crédits',
    policy:
      'Une analyse complète coûte {cost} crédit : le scan de la fiche, jusqu’à {sheets} photos s’il faut plusieurs feuilles, et tous les recalculs pendant {hours} h. Tous les exports (PDF, DXF, JSON, PNG, devis) sont gratuits et illimités.',
    recommended: 'Recommandé',
    /** Dirham symbol as printed on the cards; identical in every locale. */
    currency: 'DH',
    // Rendered in two parts around {count} so the allowance stays bold.
    packAnalyses: '{count} crédits',
    freePlans: 'Recalculs gratuits pendant 24 h',
    freeExports: 'Exports PDF, DXF, JSON et PNG inclus',
    choose: 'Choisir ce pack',
    chooseAria: 'Choisir le {pack}',
    redirecting: 'Redirection vers le paiement…',
    // Rendered around {provider} so the payment provider stays bold.
    securePayment: 'Paiement sécurisé par {provider} — cartes Visa / Mastercard, débitées en dirhams ({currency})',
    manualPaymentOnly: 'Paiement par virement bancaire ou en espèces (CashPlus / Wafacash), en dirhams ({currency})',
    securePaymentInternational:
      'Paiement sécurisé par {provider} — cartes bancaires internationales, Apple Pay et Google Pay, débitées en dollars ({currency})',
    securePaymentInternationalEur:
      'Paiement sécurisé par {provider} — cartes bancaires internationales, Apple Pay et Google Pay, débitées en euros ({currency})',
    // Shown under the card button: the amount the card payment really charges.
    cardPrice: 'Par carte : {price}',
    invoiceNote: 'Facture et reçu instantanés par email',
    manual: {
      button: 'Payer en espèces / virement',
      dialogTitle: 'Commande créée — payez avec ce numéro',
      orderNumberLabel: 'Numéro de commande (référence)',
      step1: 'Payez {amount} MAD par virement bancaire ou en espèces (agence CashPlus / Wafacash).',
      step2: 'Utilisez le numéro de commande ci-dessus comme référence du paiement.',
      step3: 'Vos crédits sont ajoutés automatiquement dès validation (souvent sous quelques heures).',
      keepReference: 'Notez ou capturez ce numéro : il est votre preuve de paiement.',
      close: 'J’ai noté ma référence',
      historyTitle: 'Mes commandes de paiement',
      status: { pending: 'En attente', granted: 'Crédits ajoutés', refused: 'Refusée', expired: 'Annulée', refunded: 'Remboursée' },
      existingTitle: 'Vous avez déjà une commande en attente',
      existingNotice: 'Une seule commande à la fois : payez celle-ci avec son numéro, ou annulez-la (en bas) pour choisir un autre pack.',
      cancel: 'Annuler cette commande',
      cancelShort: 'Annuler',
      cancelConfirm: 'Annulez seulement si vous n’avez pas encore payé cette commande. Si vous avez déjà payé, envoyez-nous plutôt la preuve.',
      cancelYes: 'Oui, annuler',
      cancelKeep: 'Garder la commande',
      cancelFailed: 'L’annulation n’a pas abouti. Réessayez, ou écrivez-nous sur WhatsApp.',
      sendProof: 'Envoyer la preuve de paiement sur WhatsApp',
      sendProofHint: 'Après le paiement, envoyez une photo du reçu : le message avec votre numéro de commande est déjà rempli. Numéro :',
      emailAlternative: 'Ou par email :',
      proofMessage: 'Bonjour QatliA, voici la preuve de paiement de ma commande {orderNumber}.',
      // Cash at a counter or from the apps: only the phone number is needed.
      wallet: {
        title: 'Cash Plus / Wafacash',
        send: 'Envoyez {amount} DH à ce numéro, dans une agence Cash Plus ou Wafacash, ou depuis leur application.',
        number: 'Numéro',
      },
      bank: {
        title: 'Coordonnées pour le virement',
        holder: 'Titulaire du compte',
        rib: 'RIB (24 chiffres)',
        iban: 'IBAN',
        bic: 'BIC / SWIFT',
        copy: 'Copier',
        copied: 'Copié',
        copyAria: 'Copier : {label}',
      },
    },
    /**
     * One entry per machine-readable code returned by /api/credits/checkout. The
     * route keeps answering in French for non-browser callers; the customer sees
     * their own language, and never the provider's own message.
     */
    errors: {
      manualMadOnly: 'Le virement et le paiement en espèces se font en dirhams. Passez votre devise en DH pour les utiliser.',
      authRequired: 'Connectez-vous pour acheter des crédits.',
      invalidSelection: 'Ce pack n’est plus disponible. Choisissez-en un autre.',
      unavailable: 'Le paiement est momentanément indisponible. Réessayez plus tard.',
      cardFallback: 'Paiement par carte bientôt disponible — commande espèces/virement créée ci-dessous.',
      network: 'Erreur réseau. Vérifiez votre connexion et réessayez.',
      generic: 'Le paiement n’a pas pu être lancé. Réessayez dans un instant.',
    },
  },
  creditsSuccess: {
    title: 'Paiement reçu',
    body: 'Votre paiement a été reçu. Votre solde sera mis à jour dès confirmation du paiement.',
    balance: 'Solde de crédits mis à jour',
    demoTitle: 'Mode démonstration',
    demoBody:
      'Aucun paiement n’a été effectué et aucun crédit n’a été ajouté : le paiement n’est pas configuré sur cet environnement.',
    demoBalance: 'Solde inchangé',
    back: 'Retourner au Débit de Panneaux',
  },
  /** The panel page: the list of panels the artisan works with. */
  panelsPage: {
    eyebrow: 'Atelier',
    heading: 'Configuration des panneaux',
    subtitle: 'La liste des panneaux avec lesquels vous travaillez. Vous les retrouvez dans l’atelier, au moment de choisir le panneau d’un débit.',
    addTitle: 'Ajouter un panneau',
    editTitle: 'Modifier « {name} »',
    standardSizes: 'Catalogue QatliA',
    standardSizeAria: 'Préremplir avec {name}',
    addSubmit: 'Ajouter à ma liste',
    save: 'Enregistrer',
    cancel: 'Annuler',
    listTitle: 'Mes panneaux',
    edit: 'Modifier',
    editAria: 'Modifier {name}',
    delete: 'Supprimer',
    deleteAria: 'Supprimer {name}',
    confirmDelete: 'Supprimer ce panneau ?',
    confirmDeleteAria: 'Confirmer la suppression de {name}',
    empty: 'Aucun panneau enregistré. Ajoutez le premier : vous n’aurez plus à ressaisir ses dimensions.',
    deviceNote: 'Cette liste est gardée sur cet appareil. Connectez-vous pour la retrouver partout.',
    accountUnreachable: 'Votre compte ne répond pas pour l’instant. Rechargez la page dans un moment pour modifier votre liste.',
    loadingAria: 'Chargement de vos panneaux',
    pricePlaceholder: 'Facultatif',
    grainDirectionLabel: 'Sens du ramage',
    savedOk: 'Panneau « {name} » enregistré.',
    deleteFailed: 'Le panneau n’a pas pu être supprimé. Réessayez.',
    errorName: 'Donnez-lui un nom, 80 caractères au plus.',
    errorHeight: 'Hauteur à vérifier.',
    errorWidth: 'Largeur à vérifier.',
    errorPrice: 'Prix à vérifier.',
  },
  historyPage: {
      pdfAria: 'Télécharger le PDF du projet {name}',
      pdfLabel: 'PDF',
      renameAria: 'Renommer le projet {name}',
      renameSave: 'Enregistrer le nom',
      renameCancel: 'Annuler',
      renameFailed: 'Nom non enregistré. Réessayez.',
    backToAtelier: 'Atelier',
    eyebrow: 'Atelier',
    heading: 'Vos débits',
    subtitle: 'Rouvrir un plan, relancer le calepinage ou réexporter le PDF.',
    refresh: 'Actualiser',
    loadingAria: 'Chargement de l’historique',
    filterPlaceholder: 'Filtrer par nom ou dimension...',
    filterAria: 'Filtrer les débits',
    materialFilterAria: 'Filtrer par matériau',
    allMaterials: 'Tous matériaux',
    resultCount: { one: '{count} résultat', many: '{count} résultats' },
    stats: {
      panel: 'Panneau',
      pieces: 'Pièces',
      waste: 'Chute',
      sheets: 'Feuilles',
    },
    /** Table headers the stats above do not already name. */
    columns: {
      preview: 'Aperçu',
      name: 'Nom',
      date: 'Enregistré le',
      material: 'Matériau',
      actions: 'Actions sur le débit',
    },
    /** The two ways of showing the list. */
    view: {
      label: 'Affichage',
      cards: 'Cartes',
      table: 'Tableau',
    },
    pdfFailed: 'Le PDF n’a pas pu être créé. Réessayez.',
    // Canonical panel size. `{unit}` is the SI symbol, not prose.
    sheetSize: '{height} × {width} {unit}',
    piecesValue: '{count} pcs',
    sheetsUsed: { one: '{count} feuille', many: '{count} feuilles' },
    scanSheetsBadge: { one: '{count} fiche', many: '{count} fiches' },
    open: 'Ouvrir',
    openAria: 'Ouvrir {name}',
    /** What the artisan is told when the cloud history is not the source shown. */
    sync: {
      localOnly: 'Plans enregistrés sur cet appareil. La sync cloud se fera dès que la base atelier sera prête.',
      cloudDisabled: 'Historique cloud pas encore activé — vos débits de cet appareil s’affichent ci-dessous.',
      cloudUnavailable: 'Historique cloud indisponible — affichage local.',
      offline: 'Impossible de joindre le serveur — historique local affiché.',
    },
  },
  /** The scan image of a project, seen full size (atelier and history). */
  scanViewer: {
    title: 'Image scannée',
    openAria: "Voir l'image de {name}",
    reducedNote: "Aperçu réduit : l'image d'origine n'a pas été gardée pour ce projet.",
    linkFailedNote: 'L’image complète n’a pas pu être chargée. Aperçu réduit affiché.',
    close: 'Fermer',
    openImage: "Ouvrir l'image",
    sheetTitle: 'Fiche {index} sur {count}',
    previousSheet: 'Fiche précédente',
    nextSheet: 'Fiche suivante',
  },
  accountPage: {
    eyebrow: 'Compte',
    title: 'Votre espace artisan',
    creditsRemaining: 'crédits restants',
    ledgerAria: 'Mouvements de crédits',
    noMovements:
      'Aucun mouvement pour l’instant. Une analyse complète coûte 1 crédit ; les exports sont gratuits.',
    /** Shown only for a ledger row saved without its own description. */
    txDebit: 'Analyse photo IA',
    txCredit: 'Achat de crédits',
    googleNote: 'Si vous vous connectez uniquement via Google, un mot de passe n’est pas obligatoire.',
    newPassword: 'Nouveau mot de passe',
    confirmPassword: 'Confirmer',
    confirmPasswordAria: 'Confirmer le nouveau mot de passe',
    saving: 'Enregistrement…',
    submit: 'Mettre à jour le mot de passe',
    passwordUpdated: 'Mot de passe mis à jour.',
    business: {
      title: 'Mon entreprise',
      hint: 'Ces informations apparaissent sur vos plans de débit et vos devis imprimés.',
      name: 'Nom de l’entreprise',
      phone: 'Téléphone',
      address: 'Adresse',
      email: 'Adresse email',
      ice: 'ICE (identifiant commun)',
      taxId: 'IF (identifiant fiscal)',
      logo: 'Logo de l’entreprise',
      logoHint: 'Une image PNG ou JPG.',
      logoChoose: 'Choisir une image',
      removeLogo: 'Retirer',
      save: 'Enregistrer',
      saved: 'Enregistré.',
      errors: {
        invalidLogo: 'Cette image ne peut pas servir de logo. Choisissez une autre image PNG ou JPG.',
        saveFailed: 'L’enregistrement a échoué. Réessayez.',
        invalidData: 'Vérifiez les informations saisies (par exemple l’email), puis réessayez.',
        loadFailed: 'Impossible de charger vos informations. Rechargez la page.',
      },
    },
    currencyTitle: 'Devise',
    currencyHint: 'Vos packs, chiffrages, devis et PDF sont dans cette devise. Elle a été choisie selon votre pays ; vous pouvez la changer. Les prix que vous avez enregistrés ne sont pas convertis.',
    // Inside the Play Store app, which sells nothing.
    currencyHintApp: 'Vos chiffrages, devis et PDF sont dans cette devise. Elle a été choisie selon votre pays ; vous pouvez la changer. Les prix que vous avez enregistrés ne sont pas convertis.',
    errors: {
      tooShort: '{min} caractères minimum.',
      mismatch: 'Les mots de passe ne correspondent pas.',
      generic: 'La mise à jour du mot de passe a échoué. Réessayez.',
    },
  },
  loginPage: {
    brandTagline: 'Atelier de calepinage',
    eyebrow: 'Compte artisan',
    asideTitle: 'Vos plans de coupe, synchronisés.',
    asideBody:
      'Historique des débits, crédits Vision IA, export PDF industriel. Un compte, tous vos ateliers.',
    perkCredits: '{count} crédits offerts à l’inscription',
    perkHistory: 'Historique de chaque plan généré',
    perkSecurity: 'Connexion Google ou email sécurisée',
    asideFooter: 'QatliA · Maroc · MAD',
    titleSignup: 'Créer un compte',
    subtitleLogin: 'Retrouvez vos débits et crédits.',
    subtitleSignup: '{count} crédits offerts pour lancer vos premiers scans.',
    /** Sample workshop name; a name, so it is localized like the copy around it. */
    namePlaceholder: 'Menuiserie Atlas',
    submitLogin: 'Se connecter',
    signupPending: 'Compte créé. Vérifiez votre email, puis reconnectez-vous.',
    switchToSignup: 'Pas de compte ? Créer un compte (+ {count} crédits)',
    backToAtelier: 'Retour à l’atelier',
  },
  /**
   * The client-quotation dialog (Task 8). This UI can run in all three app
   * locales; the generated PDF *document* itself is only ever French or
   * Arabic (see src/lib/quotation.ts's `QUOTATION_LOCALES` and
   * src/lib/exports/quotation-catalog.ts) — `outputLocale` below is that
   * document-language choice, independent of the UI locale showing this
   * dialog.
   */
  quotation: {
    openButton: 'Devis client',
    openButtonAria: 'Générer un devis client au format PDF',
    title: 'Devis client',
    subtitle: 'Génère un devis PDF prêt à envoyer, à partir du chiffrage actuel du plan.',
    authRequired: 'Connectez-vous pour générer un devis client.',
    companySection: 'Votre entreprise',
    editBusiness: 'Modifier mon entreprise',
    companyCardHint: 'C’est ce qui sera imprimé en haut du devis.',
    clientSection: 'Client',
    fields: {
      companyName: 'Nom de l’entreprise',
      companyAddress: 'Adresse',
      companyPhone: 'Téléphone',
      companyEmail: 'Email',
      companyIce: 'ICE',
      companyTaxId: 'IF',
      clientName: 'Nom du client',
      clientAddress: 'Adresse',
      clientPhone: 'Téléphone',
      clientEmail: 'Email',
      quoteNumber: 'N° de devis',
      issueDate: 'Date d’émission',
      expiryDate: 'Validité jusqu’au',
      /** Optional artisan-facing reference (e.g. a client's own order/PO number) — bounded, never required. */
      projectReference: 'Référence projet',
      notes: 'Notes',
    },
    delivery: {
      label: 'Livraison',
      amount: 'Montant ({currency})',
    },
    discount: {
      label: 'Remise',
      modeNone: 'Aucune',
      modePercentage: 'Pourcentage',
      modeFixed: 'Montant fixe',
      value: 'Valeur',
    },
    vat: {
      enable: 'Appliquer la TVA',
      rate: 'Taux (%)',
      disabledNote: 'Aucune TVA appliquée par défaut — cochez la case pour en ajouter une.',
    },
    outputLocale: {
      label: 'Langue du document',
      fr: 'Français',
      ar: 'Arabe',
    },
    amountInWords: 'Indiquer le montant en toutes lettres',
    logo: {
      label: 'Logo (optionnel)',
      hint: 'PNG ou JPEG, 500 Ko maximum.',
      remove: 'Retirer le logo',
      tooLarge: 'Ce fichier dépasse 500 Ko.',
      badType: 'Seuls les fichiers PNG ou JPEG sont acceptés.',
    },
    submit: 'Générer le PDF',
    generating: 'Génération…',
    savedToProject: 'Devis enregistré sur le projet.',
    notSaved: 'Devis généré (non enregistré sur un projet).',
    errors: {
      authRequired: 'Connectez-vous pour générer un devis.',
      rateLimited: 'Trop de devis générés en peu de temps. Patientez un instant avant de réessayer.',
      invalidLogo: 'Le logo est invalide (format ou taille non accepté).',
      invalidInput: 'Certains champs du devis sont invalides. Vérifiez le formulaire.',
      payloadTooLarge: 'Le devis est trop volumineux à envoyer. Raccourcissez les notes ou les détails.',
      amountInWordsTooLarge: 'Le montant total est trop élevé pour être exprimé en toutes lettres.',
      projectNotFound: 'Ce projet est introuvable.',
      generic: 'La génération du devis a échoué. Réessayez.',
      tooManyPanelGroups: 'Ce plan utilise {count} formats de panneaux distincts, plus que les {max} qu’un devis peut lister. Simplifiez le plan ou contactez le support.',
      tooManyPieceGroups: 'Ce plan utilise {count} formats de pièces distincts, plus que les {max} qu’un devis peut lister. Simplifiez le plan ou contactez le support.',
    },
    closeAria: 'Fermer',
  },
  // The link the WhatsApp bot sends after reading a photographed cut list (/w/<code>).
  photoLink: {
    opening: 'Ouverture de votre fiche…',
    expiredTitle: 'Ce lien a expiré',
    expiredBody: 'Prenez votre fiche en photo dans l’atelier : l’IA lit les pièces pour vous.',
    openAtelier: 'Ouvrir l’atelier',
  },
  // Parrainage (docs/adr/0001 and 0002). {percent} is REFERRAL_BONUS_PERCENT.
  referral: {
    page: {
      title: 'Parrainage',
      intro: 'Invitez un autre menuisier. À chaque achat qu’il fait, vous recevez {percent} % de ses crédits.',
      introFriend: 'Lui reçoit {percent} % de crédits en plus sur son premier achat.',
      codeLabel: 'Votre code',
      linkLabel: 'Votre lien',
      copy: 'Copier',
      copied: 'Copié',
      shareWhatsapp: 'Envoyer à un ami sur WhatsApp',
      shareMessage: 'Salam ! J’utilise QatliA pour mes plans de découpe : tu prends la fiche en photo et il fait le plan. Inscris-toi avec mon lien, tu auras {percent} % de crédits en plus sur ton premier achat : {link}',
      statsSignedUp: 'Amis inscrits',
      statsPurchased: 'Amis qui ont acheté',
      statsEarned: 'Crédits gagnés',
      listTitle: 'Vos amis invités',
      empty: 'Personne pour l’instant. Envoyez votre lien à un ami menuisier.',
      statusSignedUp: 'Inscrit',
      statusPurchased: 'A acheté',
      unknownName: 'Un ami',
      ownWelcome: 'Un ami vous a invité : vous recevrez {percent} % de crédits en plus sur votre premier achat.',
      unavailable: 'Le parrainage n’est pas encore disponible. Revenez bientôt.',
    },
    signup: {
      kept: 'Code d’un ami : +{percent} % sur votre premier achat.',
      change: 'Changer',
      haveCode: 'J’ai un code de parrainage',
      label: 'Code de parrainage (facultatif)',
      hint: 'Le code d’un ami vous donne {percent} % de crédits en plus sur votre premier achat.',
      invalid: 'Un code a 6 caractères, par exemple K7F4QM.',
    },
    purchase: {
      title: 'Un ami vous a donné son code ?',
      label: 'Code de parrainage',
      apply: 'Valider',
      applying: 'Vérification…',
      attached: 'C’est noté : {percent} % de crédits en plus sur votre premier achat.',
      errors: {
        INVALID_CODE: 'Ce code n’existe pas. Vérifiez-le avec votre ami.',
        OWN_CODE: 'C’est votre propre code : il faut celui d’un ami.',
        ALREADY_ATTACHED: 'Un ami vous a déjà invité.',
        ALREADY_PURCHASED: 'Le code se donne avant le premier achat.',
        CIRCULAR: 'Cet ami utilise déjà votre code : vous ne pouvez pas prendre le sien.',
        generic: 'Le code n’a pas pu être vérifié. Réessayez.',
      },
    },
    banner: {
      single: 'Vous avez gagné {count} crédits grâce à {name}, qui vient d’acheter.',
      several: 'Vous avez gagné {count} crédits grâce aux achats de vos amis.',
      see: 'Voir',
      close: 'Fermer',
    },
  },
  legal: legalFr,
};

export type Catalog = typeof fr;
