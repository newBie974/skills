# Publier une app sur l'App Store — mémo réutilisable

Banque de réponses aux questions **App Store Connect** (et pièges de review), à réutiliser pour
**toutes les apps** d'Aymeric. Quand il pose une question de formulaire ASC, réponds depuis ce mémo,
puis **ajoute la nouvelle Q/R ici** (question verbatim → réponse recommandée → pourquoi → condition).

Contexte fréquent : apps iOS-first, souvent régionales (La Réunion / 974), monétisation par abonnement
in-app (RevenueCat), parfois avec IA (Gemini/Claude) et données open data.

---

## App Store Connect — questions du formulaire

### Droits relatifs au contenu (Content Rights)
> *« Votre app contient-elle et affiche-t-elle des contenus tiers ou donne-t-elle accès à de tels
> contenus ? »*

**Réponse : ça dépend du contenu affiché.**
- **« Oui, …et je possède les droits nécessaires »** dès que l'app affiche des données/contenus produits
  par un tiers — **y compris de l'open data** (données publiques sous licence). L'open data reste du
  « contenu tiers » : la bonne case est **Oui**, pas Non.
- **« Non »** seulement si tout le contenu est **original / généré / saisi par l'utilisateur** (rien
  d'externe).

**Pourquoi / preuve :** les licences open data (ex. **Licence Ouverte / etalab 2.0** en France)
autorisent réutilisation + rediffusion + usage **commercial**, à condition de **citer la source et la
date**. → On a donc bien « les droits nécessaires ». **Condition impérative : l'attribution doit être
visible dans le build** (pied d'écran + écran légal). C'est la preuve si Apple demande.
> Cas Bazar Péi / Ti Boug : affiche les prix **DAAF Réunion** (etalab 2.0) → **Oui** + attribution
> etalab câblée dans l'app. Le contenu IA (recettes générées) ne change rien à la réponse.

### Catégories d'âge — Étape 1 : Contrôles intégrés & Capacités (questionnaire 2025+)
Toggles Non/Oui. Réponses type pour une app utilitaire régionale (prix/courses, IA, abonnement) :

- **Contrôle parental** → **Non** (sauf si l'app a de vrais outils parentaux de restriction).
- **Validation de l'âge** → **Non** (sauf contenu réservé aux adultes à gater).
- **Accès au Web sans restrictions** → **Non**. Ouvrir des **liens précis** (CGU, confidentialité) ≠
  navigateur libre. « Oui » seulement si WebView/onglet où l'user peut aller sur n'importe quelle page.
- **Messagerie et chat** → **Non** pour un chat **user ↔ IA**. ⚠️ Ce toggle = communication **entre
  utilisateurs** (user ↔ user). Un assistant IA ne compte PAS. « Oui » seulement s'il y a de la messagerie
  inter-utilisateurs.
- **Publicité** → **Non** si monétisation par abonnement/IAP sans pub. « Oui » si promo payante in-app.
- **Contenu généré par les utilisateurs (UGC)** → le seul délicat.
  - **Non** si le contenu user (photos, signalements, chat) n'est **pas largement distribué aux autres
    users** : chat IA privé/éphémère = non ; signalement soumis pour **modération** et visible seulement
    par son auteur = non.
  - **Oui** si on **affiche publiquement** du contenu créé par les users. → déclenche **Guideline 1.2** :
    filtrage, **signalement in-app** du contenu offensant, **blocage** d'utilisateurs, contact. La
    « modération back-office » seule ne suffit pas.
> Cas Bazar Péi : contrôle parental/validation âge/web/pub = **Non** ; chat IA (user↔IA) = **Non** en
> messagerie ; « Signaler un prix » fait de l'**OCR uniquement** (la photo n'est ni partagée ni affichée
> aux autres, seul le prix modéré en sort) = UGC **Non**. Repasser à Oui + report/block seulement si les
> signalements/photos deviennent un fil public.
> Note : une photo envoyée à un provider IA **pour OCR** relève du **consentement 5.1.2(i)** + privacy,
> PAS de l'UGC (question différente).

### Catégories d'âge — Étape 2 : Thèmes matures (fréquence : Aucun / Peu fréquent / Fréquent)
App utilitaire (prix/courses, recettes) → **Aucun** partout :
- **Vulgarité / humour grossier** → **Aucun** (ton neutre/chaleureux).
- **Horreur / peur** → **Aucun**.
- **Alcool / tabac / drogues** → **Aucun**. ⚠️ Une mention d'ingrédient alcoolisé anecdotique dans une
  recette générée par IA (verre de vin, rhum) n'est PAS un « thème » → reste **Aucun**. Passer à « Peu
  fréquent » seulement si l'app met régulièrement en avant alcool/tabac.
> Cas Bazar Péi : Aucun / Aucun / Aucun.

### Catégories d'âge — Étapes 4-6 : contenus matures → **Aucun / Non**
Pour une app utilitaire (prix/courses/recettes) :
- **Sexualité ou nudité** (suggestif / sexuel / explicite) → Aucun / Aucun / Aucun.
- **Violence** (animée/fantastique, réaliste, explicite-sadique) → Aucun. **Armes** → Aucun (un couteau
  de cuisine dans une recette = ustensile, pas une arme).
- **Activités basées sur le hasard** : simulation de jeu → Aucun ; **Concours** → **Aucun** si la
  gamification est **personnelle** (badges/rang selon SES contributions, pas de classement entre users
  ni récompense) ; **Jeux de hasard (argent réel)** → Non ; **Coffres à butin / loot boxes** → Non.
> Règle : « Peu fréquent/Fréquent » seulement si le contenu est réellement présent ; doute sur mention IA
> anecdotique → rester **Aucun** (cf. alcool étape 2).

### Catégories d'âge — Écran final : classification calculée & remplacement
- Résultat typique app utilitaire = **4+**.
- **Conçue pour les enfants (Made for Kids)** → **Non applicable** (une app avec IA + abonnement n'est
  PAS une app Kids ; la catégorie Kids impose des règles strictes — ne pas cocher).
- **Remplacer par une classification plus élevée** → non par défaut, garder le 4+ calculé.
- **URL d'adéquation à l'âge** → facultatif, laisser vide.
- ⚠️ **Assistant IA à saisie libre** : Apple peut pousser vers une note plus haute (12+/13+) pour un
  **chatbot LLM ouvert**. Un assistant **cadré** (outils + prompt scoping) + consentement 5.1.2(i) rend
  **4+ défendable**. Ne pas remonter préventivement ; ajuster seulement si le reviewer le demande.

### Catégories d'âge — Étape 3 : Médical ou bien-être
- **Informations médicales ou de traitement** (fréquence) → **Aucun** pour une app non-santé (des
  recettes ≠ du médical ; pas de diagnostic/gestion de condition).
- **Sujets de santé ou de bien-être** (Non/Oui) → **Non** pour un utilitaire prix/courses/recettes.
  ⚠️ « Manger de saison » / une recette ≠ recommandation de soins ou mode de vie. Passer à **Oui**
  seulement si l'app donne régulièrement des conseils nutrition/santé/fitness/bien-être.
> Cas Bazar Péi : Aucun / Non.

### URL de la Politique de confidentialité (+ Contrat de licence / CGU)
> *« URL de la Politique de confidentialité »* (champ obligatoire de la page App Store)

**Réponse : une URL publique, en ligne AVANT soumission, vers une page dédiée** (pas un PDF, pas une
ancre in-app). ASC teste la joignabilité → la page doit renvoyer **200**.
- Politique de confidentialité → champ obligatoire.
- Contrat de licence / CGU (EULA) → facultatif dans ASC (défaut = EULA standard Apple) mais **requis dès
  qu'il y a un abonnement** (guideline 3.1.2) → fournir sa propre URL.

**Pourquoi / conditions :**
- Héberger les pages sous **une seule source de vérité** réutilisée par l'app (écran légal, paywall,
  auth, consentement IA) → un seul endroit à maintenir, cohérence garantie.
- Les deux liens doivent AUSSI figurer **dans la description** de l'app ET sur le **paywall**, pas
  seulement dans les champs URL.
- La page privacy en ligne doit rester **cohérente avec le privacy label** ASC + l'écran de consentement
  5.1.2(i) : nommer le provider IA, RevenueCat, le backend, et le traitement hors UE.
- Vérifier avant soumission : `curl -s -o /dev/null -w "%{http_code}" -L <url>` doit donner **200**.
> Cas Bazar Péi / Ti Boug : `https://tiboug.re/confidentialite` (privacy) + `https://tiboug.re/conditions`
> (CGU), tous deux 200. Câblés dans `constants/config.ts` (`PRIVACY_URL`/`TERMS_URL`).

### Confidentialité de l'app (privacy label / nutrition label)
« Collecter » = donnée transférée hors de l'appareil et conservée au-delà du traitement temps réel.
Un backend (Convex/Firebase), l'auth (email/nom), les achats (RevenueCat) et l'envoi à une IA tierce
comptent → **« Oui, nous collectons des données »** dès qu'il y a compte/backend/IA/abonnement.

Pattern app utilitaire avec compte + IA + abonnement (but = **Fonctionnement de l'app**, lié à
l'identité = **Oui**, suivi = **Non**) :
- **Coordonnées** : e-mail, nom (souvent renvoyés par Sign in with Apple/Google + stockés par l'auth →
  déclarer même si l'app ne les affiche pas).
- **Identifiants** : ID utilisateur (auth + RevenueCat). Jeton de push = identifiant appareil, usage app,
  déclaration facultative, **hors Suivi**.
- **Achats** : historique des achats (abonnement).
- **Contenu utilisateur** : messages envoyés à l'IA, contenu soumis (signalements) ; **Photos/vidéos**
  si l'app envoie une image (ex. OCR) même **non conservée** (elle quitte l'appareil).
- **Suivi (Tracking) → NON** si aucun IDFA / SDK pub / analytics tiers (à vérifier dans le code : pas de
  Sentry/Firebase/Amplitude → pas de « Données de diagnostic »).
- **Non collecté** (laisser décoché) : localisation (si pas de GPS), santé, finances (hors achats),
  contacts, navigation, recherche. Aucune donnée **vendue**.
- Sous-traitants à lister dans la privacy policy : fournisseurs IA (traitement possible hors UE/USA,
  clauses contractuelles types), RevenueCat, backend (Convex).
> La privacy label DOIT rester cohérente avec la page de confidentialité en ligne + l'écran de
> consentement IA in-app. Tenir un `docs/app-privacy.md` par app.

---

## Cas app GRATUITE (sans IAP/abonnement)

Quand une app n'a **aucune monétisation** (pas de RevenueCat, pas de paywall), tout un pan du guide de
publication **tombe** — ne pas le réclamer par réflexe :
- **N/A** : règles paywall (3.1.2), IAP à soumettre avec le binaire (2.1(b)), groupe d'abonnement,
  Sandbox tester, clés `.p8` RevenueCat, webhook premium, bouton « Restaurer les achats », « Accords Paid
  Apps » / infos bancaires-fiscales. Le **DSA / statut commerçant** ne bloque que la distribution payante
  et l'UE — sans paiement, pas de blocage abonnement (vérifier au cas par cas).
- **Restent obligatoires même en gratuit** : suppression de compte (5.1.1 dès qu'il y a un compte), **URL
  privacy** (champ ASC obligatoire, page en ligne → 200), privacy nutrition label, consentement IA
  5.1.2(i) si IA tierce, icône 1024² opaque sans alpha, screenshots 6.7". Les **CGU/EULA** deviennent
  **facultatives** (défaut Apple) sans abonnement — la privacy, elle, reste obligatoire.
> Cas familyOS (2026-07, app foyer, gratuite V1) : monétisation coupée → tout le volet IAP/RevenueCat
> ignoré ; bloquants réels restants = consentement IA (assistant → Anthropic) + page privacy en ligne.

## Sign in with Apple — quand est-ce EXIGÉ (4.8)

- **Exigé** uniquement si l'app propose **au moins un login social tiers** (Google, Facebook, X…). Alors
  SIWA doit être offert **en option équivalente** (souvent affiché en premier).
- **NON exigé** si l'auth est **email/mot de passe seule** (ex. Convex Auth provider Password) ou si
  l'app n'a pas de login. → ne pas ajouter SIWA « pour être safe », c'est du travail inutile.
> Cas familyOS : Convex Auth **Password only** → 4.8 non déclenché.

## Login OBLIGATOIRE sans mode invité (5.1.1(v))

> Piège : Apple **rejette** en général une app qui **force la création de compte** dès l'ouverture pour du
> contenu consultable sans identité → d'où le « soft wall » (ex. Bazar consultable sans compte).

**Exception admise** : le login peut être obligatoire quand la **fonctionnalité cœur est intrinsèquement
liée au compte** — données **partagées entre plusieurs utilisateurs** (espace collaboratif, foyer,
équipe) ou sync multi-appareils d'un contenu personnel.
- **Réponse recommandée** : garder le login obligatoire MAIS (1) fournir un **compte de démo** dans
  « Informations pour la vérification », (2) ajouter une **note de review** expliquant que c'est un espace
  partagé multi-utilisateur (donc pas de contenu public à exposer sans compte), (3) ne demander à
  l'inscription que le strict nécessaire (5.1.1(i)).
> Cas familyOS : app de **foyer partagé** (tâches/agenda/courses co-édités) → données multi-utilisateurs
> par essence → login obligatoire **défendable** (5.1.1(v)). Prévoir compte démo + note review.

## Pièges de review récurrents (rappels)

- **5.1.2(i) — données envoyées à une IA tierce** : écran de **consentement bloquant** AVANT le 1er envoi
  de données perso à un provider IA (nommer le provider), avec Accepter/Refuser. Un par flux (chat, OCR…).
- **5.1.1(iv) — écran d'amorce AVANT une permission système** (caméra / photos / micro / localisation) :
  un message maison qui précède la demande de permission ne doit **PAS** avoir de bouton de sortie
  (« Non merci », ✕, « Plus tard »). Après le message, l'utilisateur doit **toujours** aboutir au dialogue
  système. Rejet vécu (Ti Boug, caméra) : le modal de consentement IA (bouton « Non merci ») + un message
  maison s'affichaient AVANT la permission caméra → Apple l'a lu comme une amorce avec sortie. **Fix** :
  demander la permission système **en premier** (sans amorce), et si un consentement 5.1.2(i) est requis,
  le placer **après** l'action (ex. après la capture, juste avant l'envoi à l'IA), jamais avant la
  permission. Permission refusée → autorisé d'afficher un message + **lien Réglages**
  (`Linking.openSettings()`), jamais un bouton mort qui re-demande. ⚠️ **Tension à gérer** : 5.1.2(i)
  EXIGE un « Refuser », 5.1.1(iv) l'INTERDIT avant une permission → **séparer les deux moments** résout
  les deux (permission d'abord, consentement IA ensuite).
- **2.1(b) — achats in-app non soumis alors que l'app y fait référence** : si l'app montre « Premium » /
  un paywall, les produits IAP / abonnements doivent être **soumis EN MÊME TEMPS que le binaire**, pas
  seulement créés dans le catalogue. Dans ASC : ouvrir **la version de l'app** → section « In-App Purchases
  and Subscriptions » → **ajouter** l'abonnement à cette version ; chaque produit doit être **« Ready to
  Submit »** (prix + localisation + **capture d'écran de review** du paywall — obligatoire, sinon
  impossible de soumettre l'IAP) et rattaché à un groupe d'abonnement. Puis re-soumettre le binaire. Le
  reviewer doit pouvoir déclencher l'achat en sandbox (cf. Sandbox Tester + product IDs sensibles à la casse).
  > Rejet vécu (Bazar Péi, 10/07/2026, build 1.0 (11)) : *« the app includes references to a yearly plan
  > but the associated In-App Purchase products have not been submitted for review… you must provide an
  > App Review screenshot in App Store Connect in order to submit In-App Purchases. »* → Le binaire était
  > OK ; l'abonnement **annuel** n'avait pas été rattaché à la version + il manquait la **capture d'écran
  > de review** de l'IAP (bloquant absolu : sans elle, impossible de soumettre le produit). **Fix, zéro
  > code, sans nouveau build** : dans la page de la version, ajouter l'abonnement (mensuel **et** annuel)
  > via le « + », passer chaque produit à « Ready to Submit » (prix + localisation + **screenshot du
  > paywall**), même groupe d'abonnement, puis **re-soumettre le même binaire** (l'IAP part avec lui).
- **3.1.2 — abonnements** : chaque offre montre durée + prix ; texte d'essai gratuit précise que le
  montant est prélevé « automatiquement » ; auto-renouvellement + résiliation + liens CGU/Confidentialité
  sur le paywall ; bouton « Restaurer les achats » présent.
- **Langue** : Apple n'impose PAS une UI en anglais. Une app régionale (FR + créole) est légitime ;
  déclarer la langue principale (`fr`) et fournir un **walkthrough EN dans la note de review** + un
  **compte de test** (sandbox pour les achats).
- **Icône** : 1024² **opaque, sans canal alpha** (sinon rejet). Vérifier : `magick icon.png -format
  '%[channels]' info:` doit donner `srgb` (3), pas `srgba`.
- **Confidentialité (nutrition label)** : déclarer les données collectées/transmises (dont l'IA tierce).
- **Liens légaux** : CGU + Politique de confidentialité doivent être **dans la description** ET dans les
  champs URL, et les pages **en ligne** avant soumission.

## Demandes de note dans l'app (5.6.1)

**Question posée (2026-09-03, Noan)** : quel est le meilleur moment pour demander une note, et
existe-t-il un moyen « plus puissant » d'en recueillir vite ?

**Règle** — Guideline **5.6.1** : *« Use the provided API to prompt users to review your app […]
and we will disallow custom review prompts. »*

- ✅ **`SKStoreReviewController`** (RN : `expo-store-review` → `requestReview()`). **Aucun App ID
  nécessaire** : iOS sait quelle app appelle.
- ❌ **Le pré-prompt maison** — « Tu aimes l'app ? » → si oui, prompt natif ; si non, formulaire de
  feedback. C'est LE pattern que recommandent tous les guides de croissance (on ne dépense une
  cartouche que sur des gens contents) et il est **explicitement interdit**. Beaucoup d'apps passent,
  mais c'est un risque de rejet gratuit.
- ✅ **Un lien permanent « Noter l'app »** vers `https://apps.apple.com/app/id<APP_ID>?action=write-review`.
  Ce n'est pas un prompt, donc autorisé, **illimité**, et il **ne consomme pas le quota**. C'est le vrai
  levier de volume. Nécessite l'**App ID** (10 chiffres, ASC → Informations sur l'app → « Apple ID ») ;
  en Expo, le renseigner dans `app.json` sous `expo.ios.appStoreUrl`, pas en dur dans le code.

**Le quota commande tout** : **3 affichages par an et par utilisateur**. Au-delà, iOS ignore l'appel
**silencieusement** — le code croit avoir demandé, rien ne s'est affiché. Et on ne peut savoir ni si le
prompt est apparu, ni ce que l'utilisateur a répondu. D'où : ne jamais demander à quelqu'un qui vient
d'installer, et prévoir **plusieurs points de déclenchement** plutôt qu'un seul (ça ne triple pas les
demandes — iOS plafonne — ça triple les chances qu'UNE tombe au bon moment).

**Choisir le moment** : viser un instant où quelque chose se **referme** et produit une satisfaction,
jamais après une corvée ni après une erreur. Pour Noan → **après une covalidation** (reconnaître le
travail de l'autre), pas après avoir coché une tâche (on rappellerait à l'utilisateur qu'il a du
travail). Garde-fous testables : N interactions réussies, N jours depuis l'installation, N jours depuis
la dernière demande.

> ⚠️ **Réalisme** : le prompt in-app convertit ~1-2 % des éligibles. Sur une app neuve, une quinzaine
> d'avis change la note affichée — les demander directement à des proches en fait plus en une semaine
> que le prompt en trois mois. Le code prépare le long terme, le démarrage se fait à la main.

## URLs légales — les changer AU MOMENT DE LA RELEASE

**Constat (2026-09-03, Noan)** : les URL de **politique de confidentialité** et d'**assistance**
déclarées dans ASC ne sont pas modifiables librement à tout moment ; le bon moment pour les aligner est
**la création de la nouvelle version** dans App Store Connect.

Conséquence pratique quand le site change de domaine (ex. GitHub Pages → domaine dédié) : le code de
l'app peut passer au nouveau domaine tout de suite, **mais la fiche ASC reste sur l'ancien jusqu'à la
prochaine release**. Ce n'est pas bloquant tant que **les deux URLs répondent en 200** — vérifier
l'ancienne AVANT de la laisser diverger, et ne pas la débrancher tant que la fiche la référence.

Checklist à la création de la release : politique de confidentialité, URL d'assistance, et les liens
légaux **dans la description** (cf. §Pièges de review récurrents).

## « Nouveautés de cette version » (release notes) — que mettre

**Question posée (2026-09-10, Noan 1.1.0)** : quel texte envoyer au moment de publier une mise à jour ?

**Trois champs seulement changent d'une mise à jour à l'autre** — le reste de la fiche est repris tel
quel par ASC :
1. **Nouveautés de cette version** (obligatoire, 4000 car. max, par langue).
2. **Notes pour l'App Review** — reprises de la version précédente, à **relire** : le compte de démo
   doit encore fonctionner **sur le backend de PROD**, sinon rejet immédiat pour « impossible de se
   connecter ».
3. **URL de confidentialité / d'assistance** — c'est LE moment de les aligner (cf. §URLs légales).

**Ce qui marche dans les release notes** : des **bénéfices**, pas un changelog technique. Une ligne
d'accroche qui dit le gain principal, puis 3 à 5 puces courtes formulées du point de vue de
l'utilisateur (« tu ne ressaisis plus », pas « refonte du module X »). Garder le **tutoiement/vouvoiement
de l'app** — une incohérence de ton se voit plus dans ce texte que partout ailleurs.

**Ce qu'il ne faut PAS mettre** :
- Les corrections **invisibles** (logs, refactor, tests, scripts de dev) : elles diluent le message.
- Un correctif qui vit **côté serveur** (prompt LLM, backend) : il est déjà live pour tout le monde,
  **y compris ceux qui ne mettent pas à jour** → l'annoncer comme une nouveauté de la version est faux.
  ⚠️ Corollaire : **déployer le backend AVANT de publier**, sinon la version décrit des choses absentes.
- « Corrections de bugs et améliorations diverses » seul : c'est l'aveu qu'on n'a rien à dire.
- Des promesses non vérifiées **sur un appareil** — le reviewer teste ce que le texte annonce.

**Mentionner les retours utilisateurs** quand des corrections en viennent (« plusieurs de ces
corrections viennent de vos retours ») : c'est le seul argument de release notes qui améliore la
perception, et Apple ne l'interdit pas — à condition de **ne pas demander d'avis** dans le texte
(sollicitation d'avis = 5.6.1, réservé à `SKStoreReviewController`).

> Cas Noan 1.1.0 (build 12) : tâches récurrentes + lien d'invitation + étape placard/remplacement de
> plat + les corrections de visibilité des tâches issues des retours de la 1.0. Les règles de prompt
> (étapes détaillées, poids crus) ont été **exclues du texte** tant que `npx convex deploy` n'était pas
> passé — côté serveur, donc indépendantes de la version installée.

## Contenu de la fiche — sous-titre, mots-clés, description, texte promotionnel

**Question posée (2026-09-10, Noan 1.1.0)** : la fiche de la 1.0 était bâclée ; peut-on profiter de la
mise à jour pour la refaire entièrement ?

**Oui, et c'est même la SEULE fenêtre.** Sur une app déjà en ligne, **sous-titre, description,
mots-clés et captures sont gelés entre deux versions** : ils ne s'éditent qu'en soumettant une version.
D'où la règle : ne jamais publier une version sans avoir relu toute la fiche, on ne rouvre pas la porte
avant la suivante.

**L'exception : le texte promotionnel** (170 car.), modifiable **à tout moment sans soumettre**. C'est
le seul levier libre entre deux releases → le réserver à ce qui bouge : une nouveauté, une saison
(rentrée, fêtes), une actualité. Ne JAMAIS y mettre le positionnement de fond, qui appartient au
sous-titre et à la description.

**Limites** : nom 30 · sous-titre 30 · texte promotionnel 170 · mots-clés 100 · description 4000 ·
nouveautés 4000.

**Mots-clés — trois règles qui font la différence** :
- **Aucun espace après les virgules** (chaque espace est un caractère perdu sur 100).
- **Ne jamais répéter** un mot déjà présent dans le **nom** ou le **sous-titre** : Apple les indexe
  déjà, les redoubler gaspille le champ.
- **Singulier uniquement**, l'algorithme gère les pluriels. Pas de nom de concurrent (rejet 4.1 / 5.2.1).

**Description** : seules les **3 premières lignes** s'affichent avant le « plus ». Y mettre la promesse
puis ce qui distingue, jamais une liste de fonctionnalités. Ensuite des sections courtes en capitales.
Les **liens légaux (confidentialité + CGU) doivent figurer DANS la description**, pas seulement dans les
champs URL (cf. §Pièges de review récurrents).

**Nom (30 car.)** : champ le plus fortement pondéré du référencement. Une marque courte (« Noan », 4
car.) laisse 26 caractères inutilisés — « Marque : bénéfice » (« Noan : organisation familiale ») gagne
deux mots-clés forts sans dépenser le champ dédié. Arbitrage marque vs découvrabilité : à trancher avec
le user, jamais unilatéralement.

**Cohérence fiche ↔ captures** : reprendre dans le sous-titre la phrase de la capture de couverture.
La fiche et les captures doivent raconter la même chose dans la seconde où l'utilisateur décide de
scroller ou pas.

## Cas app FOYER PARTAGÉ (Noan) — spécificités du questionnaire

- **Messagerie et chat (toggle âge)** : un tableau de post-its / notes partagées entre membres du foyer
  (ex. Frigo Virtuel) EST de la communication **user ↔ user** → strictement **Oui**. Défense possible du
  **Non** : le « chat » est confiné à un **groupe privé sur invitation** (pas de mise en relation avec des
  inconnus) — si doute, répondre Oui (impact âge faible) plutôt que risquer une incohérence relevée.
- **UGC (toggle âge)** : contenu créé par les users mais visible **uniquement du foyer privé invité**
  (tâches, notes, recettes) = pas de « large distribution » publique → **Non** défendable, pas besoin
  de report/block in-app (Guideline 1.2 non déclenchée).
- **`supportsTablet: true` (app.json iOS)** ⚠️ : rend l'app installable iPad → ASC **exige des
  screenshots iPad 13"** en plus des 6,7"/6,5", et le reviewer teste souvent SUR iPad. Soit fournir les
  screenshots iPad + vérifier les layouts, soit passer à `false` pour V1 (quitte à réactiver plus tard —
  attention : retirer le support iPad après coup est interdit par Apple, y entrer tard est OK).
- **Backend dev vs prod** ⚠️ : vérifier AVANT le build de prod que `eas.json` (profil `production`) ou
  les env EAS pointent vers un **déploiement Convex de PRODUCTION** (`npx convex deploy`), avec les
  secrets (clé IA, credentials OAuth Google/Apple) posés sur CE déploiement. Un build de prod branché sur
  le deployment `dev:` = données de dev exposées + risque de casse pendant la review.

## App Preview (vidéo de la fiche) — ce qu'Apple accepte, et le piège du film marketing

**Question type** : « j'ai fait une belle vidéo pour l'App Store, je peux la mettre ? »
**Réponse recommandée** : presque jamais telle quelle. Un **App Preview n'est pas une pub** — c'est une
**capture d'écran animée**. Apple exige des images **capturées sur l'appareil**, montrant l'app **en
fonctionnement**, et **majoritairement** cela.

**Interdit / motif de rejet éditorial dans un App Preview :**
- Écran de marque plein cadre : logo, mascotte, splash (une brève signature de fin est tolérée, pas 5 s).
- **Call-to-action** : bouton ou texte « Télécharge », « Découvre X », flèche vers un bouton — l'App Store
  fournit déjà le bouton d'installation.
- Cartes de texte publicitaire occupant l'écran sans l'app dessous.
- App réduite en vignette dans un habillage marketing : l'interface doit remplir le cadre.
- Cadre de téléphone (device frame), curseur de souris, mains filmées en studio.
- Prix, mentions promotionnelles, comparaison concurrents, musique/voix sous licence tierce.
- Montrer une fonctionnalité **inexistante** (ex. fausses notifications/messages mis en scène) → 2.3.

**Autorisé** : bandeau de titre en surimpression (masque utilement la barre système), texte court par
séquence, transitions sobres, prolonger la dernière image d'une capture pour laisser lire, musique
**originale** — mais **muet est plus sûr** (la fiche se lit souvent sans son ; ASC accepte une piste AAC
silencieuse).

**Technique** : 15–30 s obligatoires (hors bornes = refus automatique à l'upload), < 500 Mo,
H.264/HEVC, 30 fps, pixels **yuv420p**, piste **AAC stéréo 48 kHz** requise même silencieuse.
Portrait iPhone 6,5"/6,7"/6,9" : **886 × 1920** ou 1080 × 1920. Image de couverture = une **position dans
la vidéo** choisie dans ASC, pas un PNG téléversé. Jusqu'à 3 previews par localisation.
⚠️ Comme les captures, **previews et mots-clés sont gelés entre deux versions** (cf. § fiche).

**Le piège pratique** : il faut **deux fichiers distincts**, et ne pas les confondre.
| | App Preview (fiche ASC) | Film marketing (réseaux, landing) |
|---|---|---|
| Contenu | capture device quasi exclusive | copy, mascotte, CTA, musique |
| Format | 886 × 1920, 15–30 s | 1080 × 1920, libre |
| Son | silencieux de préférence | musique originale |
| Objectif | prouver que l'app marche | donner envie de cliquer |

> Cas Noan (13/09/2026) : deux vidéos coexistaient dans le dépôt et ont failli être confondues.
> `marketing/app-store/.../noan-app-preview-fr-886x1920.mp4` (28 s, capture pure + bandeau de titre,
> muette) = **soumissible**. `marketing/campaigns/.../noan-le-quotidien-se-partage-1080x1920.mp4`
> (24 s, dont **10 s sans une seule image de l'app**, mascotte plein écran, bouton « Découvre Noan »,
> musique) = **très bon film social, rejet quasi certain en App Preview**. Règle mnémotechnique :
> *si on peut en retirer l'app et que le film tient encore debout, ce n'est pas un App Preview.*

---

## Compte de démo pour la review (Guideline 2.1)

Toute app avec un login doit fournir des identifiants **qui marchent**. Une review sans accès =
rejet immédiat, sans que le reste soit lu.

Où : Version iOS → **Informations destinées à l'équipe de vérification**. Email + mot de passe +
**instructions d'usage**. Le reviewer teste avec le minimum d'effort : s'il ne comprend pas en
15 secondes comment faire fonctionner l'app, il rejette.

> Modèle de note review (VoiceJournal, en anglais — le reviewer est anglophone) :
> ```
> On first launch after login, an AI data consent screen appears.
> Tap "I accept and continue" to proceed.
> Then tap the central orb to start recording. Speak for at least
> 30 seconds. Tap again to stop. Then tap "Analyze my entry".
> ```

Écrire les contraintes non devinables (durée minimale d'enregistrement, écran de consentement,
parcours obligatoire) **dans la note**, pas seulement dans l'app.

---

## Permissions iOS — chaînes d'usage

- **En anglais** (ou bilingue) : le reviewer est anglophone et lit ce texte tel quel.
- **Descriptif et spécifique**, jamais générique. « pour améliorer votre expérience » = motif de rejet.

```
NSMicrophoneUsageDescription
  ✅ "VoiceJournal needs microphone access to record your voice journal."
  ❌ "Cette app a besoin du micro."
```

Même règle pour `NSSpeechRecognitionUsageDescription`, `NSLocationWhenInUseUsageDescription`,
`NSPhotoLibraryUsageDescription`, `NSCameraUsageDescription`.

---

## Abonnements & IAP — App Store Connect

### Groupe d'abonnements
> ⚠️ **Le nom du groupe doit correspondre au nom de l'app.** Un nom différent → abonnements
> **refusés**. Piège silencieux : le refus porte sur l'abonnement, pas sur l'app, et le message
> ne dit pas pourquoi.

### Produits — champs obligatoires
Nom de référence (interne — absent = « Métadonnées manquantes ») · Product ID (`monthly`,
`yearly`) · durée · prix (via « Ajouter la tarification ») · langues FR + EN avec nom d'affichage
et description · **capture d'écran du paywall** (obligatoire).

### Free trial
Page produit → « Prix de l'abonnement » → **Offres d'introduction**. N'apparaît qu'**après** la
configuration du prix — c'est ce qui fait croire que l'option n'existe pas.

### Rattachement à la version
Le **premier** abonnement doit être soumis **avec une nouvelle version de l'app**. Les produits
ne sont pas testables avec la clé production avant soumission — c'est normal, ne pas chercher à
corriger.

### RevenueCat — 2 clés `.p8` DIFFÉRENTES
| Clé | Où la générer | Section RevenueCat |
|---|---|---|
| In-App Purchase Key (obligatoire) | Users & Access → Integrations → In-App Purchase | « In-app purchase key configuration » |
| App Store Connect API Key (recommandée) | Users & Access → Integrations → App Store Connect API | « App Store Connect API » |

Ne jamais réutiliser le même fichier pour les deux.

Côté build : clé `appl_` (pas `test_`) dans les secrets EAS production · entitlement `pro` avec
les produits attachés · offering `default` avec **un seul produit par package**.

---

## Exigences Apple DANS l'app — rejet immédiat si absentes

| # | Guideline | Exigence |
|---|---|---|
| 1 | **5.1.1** | **Suppression de compte** dans Settings. Doit supprimer *toutes* les données **et** le compte auth. Le client ne peut pas supprimer `auth.users` → Edge Function avec service role key. Apple vérifie que le bouton marche. |
| 2 | **5.1.2(i)** *(2025)* | **Consentement IA** avant toute transmission à un service tiers. Nommer les services explicitement (« Google Gemini reçoit le texte »). Boutons J'accepte / Non merci + lien privacy. |
| 3 | **3.1.2(c)** | **Paywall complet** : titre, durée, prix, texte d'essai, texte légal de renouvellement, liens cliquables Terms + Privacy, et **bouton « Restaurer les achats »**. |
| 4 | **5.1.1** | **Privacy Policy** cliquable depuis Settings ou le paywall. Utiliser `WebBrowser.openBrowserAsync()` — `Linking.openURL` peut crasher. |
| 5 | **5.2.1** | **Terms of Service** cliquables depuis Settings **et** le paywall. Obligatoire dès qu'il y a un abonnement. |
| 6 | **4.8** | **Sign in with Apple** via le composant officiel `AppleAuthenticationButton` d'`expo-apple-authentication`. Un bouton générique est rejeté. |
| 7 | — | **Disclaimer santé** si l'app produit un score ou un conseil bien-être : « Ne constitue pas un avis médical ou psychologique. » |

### Formulation exacte du texte d'essai (3.1.2c)
> ✅ « Essai gratuit de 7 jours. Ensuite 4,99 €/mois sera **automatiquement** débité. »
> ❌ « 7 jours gratuits, puis 4,99 € »

Le mot **automatiquement** est ce qui manque dans le rejet type.

### Interdits absolus
« Coming Soon » ou feature non implémentée · mock data visible · **bouton mort** · `console.log`
en production · revendiquer un « chiffrement de bout en bout » quand c'est du HTTPS · clés API
exposées côté client.

---

## Rejets réellement encaissés — cause et correctif

Les deux derniers sont les plus instructifs : ni l'un ni l'autre n'est un manquement de
conformité. Ce sont des **comportements d'UI** qu'un reviewer pressé interprète comme une app
cassée.

| Rejet | Ce qui s'est passé | Correctif |
|---|---|---|
| **3.1.2(c)** — Terms of Use manquant | Pas de lien CGU dans l'app **ni** dans la description ASC | Les deux sont nécessaires : liens cliquables sur le paywall **et** URLs en fin de description |
| **3.1.2(c)** — Free trial pas clair | Texte sans le mot « automatiquement » | Reformuler (cf. § ci-dessus) |
| **2.1(b)** — IAP error | Erreur au clic sur acheter | Désactiver le bouton quand les offerings ne chargent pas · produits en « Ready to Submit » |
| **5.1.1** — Account deletion | Suppression absente ou partielle | Edge Function service role : entries + profiles + `auth.users` |
| **5.1.2(i)** — AI data disclosure | Données envoyées à l'IA sans consentement | Écran de consentement nommant les services |
| Abonnement « Refusé » | Nom du groupe ≠ nom de l'app | Renommer le groupe à l'identique |

### Rejet Design 4 — UI coupée sur iPad
**Apple teste TOUJOURS sur iPad, même avec `supportsTablet: false`.**

`paddingBottom: 48` était insuffisant : la tab bar iPad fait ~83 px et le safe area inset diffère.
Les boutons « I accept and continue » (consent) et « Analyze my entry » (record) étaient
**entièrement cachés derrière la tab bar**.

Correctif : écran scrollable (`ScrollView` / `ScreenContainer scrollable`) · **ne pas** combiner
`flex: 1` avec `justifyContent: 'space-between'` ou `'center'` sur un écran à bouton bas ·
**`paddingBottom` de 140 px minimum**, posé globalement dans `ScreenContainer` · pour les écrans
non scrollables (record), le padding va sur la `bottomArea`.
Écrans concernés : paywall, consent, login, record, settings — **tout écran avec un bouton en bas**.

### Rejet 2.1(a) — « No action when tapping Analyze my entry »
Le reviewer a enregistré **1 seconde**. `handleAnalyze` vérifiait `isValidDuration()` et
retournait `false` **silencieusement**. Le bouton paraissait mort.

Correctif : toujours un retour visible quand une action n'aboutit pas — alerte, toast, animation ·
expliquer la raison (« Recording too short. Speak for at least 15 seconds. ») · durée minimale
réaliste · et **le mentionner dans la note review**.

> **Règle générale** : Apple teste avec le minimum d'effort. Un bouton cliquable qui ne produit
> rien de visible est un rejet automatique. Chaque élément cliquable doit toujours produire un
> résultat perceptible.

---

## Build & soumission (EAS)

```bash
eas env:create --name EXPO_PUBLIC_RC_API_KEY --value appl_xxx --environment production
eas build  --profile production --platform ios
eas submit --platform ios
```

Si erreur de capabilities : `"env": { "EXPO_NO_CAPABILITY_SYNC": "1" }` dans le profil production
d'`eas.json`, puis activer **Sign in with Apple** manuellement sur l'App ID dans le portail Apple
Developer.

Après `submit` : vérifier que le build apparaît → attacher les abonnements à la version →
métadonnées → screenshots → « Soumettre pour vérification ».

---

## Versions — les trains Apple (ITMS-90186 / ITMS-90062)

```
ITMS-90186: Invalid Pre-Release Train — The train version '1.0.0' is closed
ITMS-90062: CFBundleShortVersionString [1.0.0] must contain a higher version
            than that of the previously approved version [1.0.0]
```

**Cause** : un nouveau build soumis avec la **même version marketing** qu'une version déjà
approuvée. Une fois `1.0.0` approuvée, son train est **fermé** définitivement.

| Champ | Rôle | Doit changer ? |
|---|---|---|
| `version` (`CFBundleShortVersionString`) | Version marketing visible sur le Store | **Oui**, à chaque soumission après approbation |
| `buildNumber` (`CFBundleVersion`) | Build interne | Incrémenté automatiquement par EAS |

**Workflow avant chaque release** : bump `version` dans `app.json` → commit (`chore: bump to
v1.1.0`) → créer la version dans ASC (**+ Version**) → `eas build` → `eas submit` → release notes
→ soumettre.

> Le build est perdu si l'erreur est commise, et il a consommé un crédit EAS. Le rebuild en
> consomme un second. Bumper la version **avant** le build, pas après le mail d'Apple.

---

## Après l'approbation — ce qui bloque encore la publication

### Piège 1 — Bouton « Publier cette version » absent (DSA)
App approuvée, statut **« Prête pour la distribution »**, « Publier manuellement » coché mais
grisé, aucun bouton de publication.

**Cause** : statut **DSA / commerçant** en cours de vérification. Apple bloque la publication
tant que le compte développeur n'est pas **« Vérifié »**.
Vérifier : **Business → Informations sur le commerçant** → doit être **« Vérifié »** en vert.

Options : attendre (1–7 jours ouvrés), ou publier hors-UE en décochant les pays UE dans
**Tarifs et disponibilité** — le bouton réapparaît alors.

### Piège 2 — 175 pays « Non disponible » après approbation
> Cas réel (v1.0) : 174 « Non disponible » + 1 « Vente impossible » = **tous** les pays, avec le
> message *« Le statut de commerçant est requis pour distribuer du contenu dans l'App Store au
> sein de l'Union européenne. »*

Le DSA ne concerne que 27 pays, mais ASC avait décoché **tous** les pays. Comportement surprenant,
donc à connaître.

**Résolution en 2 temps** : (1) cocher tous les pays **sauf l'UE** → live sur ~170 pays en
30 min–4 h ; (2) une fois le SIREN/RIB validés et le statut vert, recocher l'UE.
Ne pas attendre le DSA pour publier hors UE : le launch partiel est légitime et ne coûte que
quelques jours sur l'UE.

### Piège 3 — Lien App Store en 404 après approbation
Par ordre de fréquence : (1) le bouton **« Publier cette version » n'a pas été cliqué** — une app
en publication manuelle ne se publie jamais toute seule ; (2) pays décochés restés exclus ;
(3) confusion de statut — **« Prête pour la distribution »** (pastille jaune) = approuvée mais
**pas publiée** ; seul **« Disponible sur l'App Store »** (vert) est live.

```bash
for country in fr us gb de es ca; do
  echo -n "$country: "; curl -sI "https://apps.apple.com/$country/app/id<APP_ID>" | head -1
done
# 200 = dispo · 404 = non publiée ou exclue · 429 = rate-limit, réessayer
```

**Délai de propagation : 30 min à 4 h** après le clic sur Publier. Ne pas diagnostiquer un 404
avant 30 minutes.

---

## ⚠️ Trous connus du mémo — à remplir à la prochaine soumission

Ces entrées sont **des questions identifiées, pas des réponses**. Ne jamais y répondre de
mémoire : les remplir depuis une soumission réelle, puis supprimer la ligne d'ici et l'écrire
dans la section thématique qui convient.

| Manque | Où sera la réponse | Pourquoi ça compte |
|---|---|---|
| **Export compliance** — `ITSAppUsesNonExemptEncryption` dans `app.json` / la question ASC à chaque build | Prochaine soumission, quelle que soit l'app | Posée à **chaque** envoi de build. HTTPS seul = exemption, mais la déclaration reste obligatoire et bloque tant qu'elle manque |
| **Étape « Médical ou bien-être »** — ce qui a été répondu pour une app à score de bien-être | VoiceJournal (Mind Score) | Le § existe, rempli pour Noan seulement. Le disclaimer in-app est documenté ; la **réponse au questionnaire ASC** ne l'est pas |
| **TestFlight** — review de build externe, ce qui diffère de la review Store | Prochain test externe | Mêmes pièges sur les permissions et le compte de démo, process différent |

> Règle : si une soumission fait apparaître une de ces questions, la réponse s'écrit **le jour
> même**. Une réponse trouvée et non notée est une réponse que la soumission suivante repaiera.

---

## Sources fusionnées dans ce mémo

- Soumissions Noan (09/2026) — questionnaire 2025+, foyer partagé, App Preview
- Ti Boug — app régionale, données open data
- `voicejournal-retention/docs/apple-publish-guide.md` (719 lignes) — fusionné le 14/09/2026 :
  compte de démo, permissions, IAP/RevenueCat, exigences in-app, rejets encaissés, EAS, DSA,
  trains de version
