# Référence — lancement d'app mobile en solo

Cadres réutilisables extraits de lancements réels (apps iOS, dev solo, budget marketing ~0).
Générique : aucun produit nommé. Les seuils sont ceux constatés, pas des moyennes du marché.

---

## 1. Triage — ce qui s'applique à un solo, ce qui ne s'applique pas

La plupart des playbooks de growth sont écrits pour des équipes financées. Le premier travail
est de **couper**, pas d'exécuter. Grille utilisée :

| Tactique | Solo, budget ~0 |
|---|---|
| Itérer l'onboarding (commitment psychology) | ✅ gratuit, effet direct sur la rétention |
| Notifications carrot **et** stick (loss aversion) | ✅ la plupart des apps n'ont que le carrot |
| Paywall en 3 étapes | ✅ refonte UI, pas de budget |
| Billing grace period | ✅ un toggle App Store Connect, 5 min |
| Flux anti-churn (pause + remise à l'annulation) | ✅ récupère une part des annulations |
| Contenu vidéo court, 1 ou 2 comptes | ✅ le canal organique le plus rentable |
| Seeding Reddit / Discord ciblé | ✅ gratuit, mais demande un compte crédible |
| **Device farm** (10 téléphones) | ❌ coût matériel + fingerprinting. 1-2 comptes solides d'abord |
| **Squad UGC / influenceurs** | ❌ à revisiter après les 1000 premiers users |
| **Paid ads à l'échelle** | ❌ organique d'abord. Le paid avant d'avoir validé la LTV brûle du cash |
| **Design produit TikTok-first** | ❌ inapplicable si l'app est déjà live |

> Règle : une tactique qui suppose un budget, une équipe ou un produit pas encore construit
> sort du plan. L'écrire explicitement évite d'y revenir tous les quinze jours.

---

## 2. Contenu vidéo court — structure et lecture des chiffres

**Structure d'un script de 45 s** :

| Segment | Durée | Rôle |
|---|---|---|
| Hook | 0–3 s | Seul segment qui décide de la diffusion. À A/B tester en priorité |
| Problème | 3–18 s | Le spectateur doit se reconnaître avant de voir l'app |
| Solution | 18–35 s | L'app en usage réel, pas une démo de features |
| CTA | 35–45 s | Une seule action |

**Lecture des vues — ce que chaque palier veut dire** :

| Vues | Interprétation | Action |
|---|---|---|
| < 300 | 🔴 Shadowban probable | Ne pas insister sur ce compte |
| 300 – 1 000 | 🟡 Le hook ne marche pas | A/B test sur la première seconde uniquement |
| 1 000 – 5 000 | 🟢 Format validé | Scaler ce format |
| > 5 000 | 🟠 Gagnant | Doubler la cadence sur ce format |

Le palier bas est le plus mal interprété : en dessous de 300 vues, le problème n'est presque
jamais le contenu — inutile de réécrire le script.

**Colonnes de suivi minimales** (une feuille de calcul suffit) :
`Date · Compte · Vidéo · Format · Hook (A/B/C) · Vues 1 h · Vues 24 h · Vues 7 j · CTR bio ·
Téléchargements attribués · Commentaires · Note`

---

## 3. Métriques hebdomadaires

À relever une fois par semaine, toujours le même jour.

| Métrique | Cible M1 | Cible M3 | Source |
|---|---|---|---|
| Téléchargements | 1 000 | 10 000 | App Store Connect → Analytics |
| Essais démarrés | 5 % des DL | 5 % des DL | RevenueCat |
| Conversion payante | 2 % | 3 % | RevenueCat |
| Rétention J30 | 15 % | 30 % | Analytics produit |
| Abonnés réseau | 100 | 1 000 | Direct |
| Avis App Store | 10 (5★) | 50 (4,7★+) | App Store Connect |

> **Seuil d'intervention** : une métrique qui décroche **deux semaines consécutives** déclenche
> une action ciblée. Une seule semaine est du bruit ; trois, c'est déjà une habitude prise.

---

## 4. Automatisable par agent vs manuel

Le partage compte plus que la liste : tenter d'automatiser la colonne de droite coûte des
comptes bannis et des utilisateurs perdus.

**Délégable à un agent**
- Génération de scripts à partir d'un prompt de marque + transcripts des vidéos qui ont marché
- Assemblage et rendu de variantes vidéo (hook A/B/C) depuis un script et un montage
- Classification automatique des performances selon les paliers ci-dessus
- Brouillons de réponse aux avis App Store (relus avant envoi)
- Rappels planifiés : publier, relever les métriques, rétro à J+14

**Non délégable**
- Filmer en face caméra — sauf à passer par un créateur
- Répondre aux commentaires : les plateformes détectent les bots et sanctionnent
- Contacter les modérateurs d'une communauté : demande humaine obligatoire
- Entretiens et DM utilisateurs
- **Décisions de prix** : toucher au paywall casse le tunnel, ça doit être un choix conscient

---

## 5. Ordre de priorité — une seule chose par semaine

Pensé pour tenir quand la semaine dérape. L'ordre a une logique : mesurer avant de produire,
retenir avant de convertir.

| Semaine | Action unique |
|---|---|
| S0 | Comptes sociaux de marque + adresse e-mail de contact |
| S1 | Installer l'analytics produit — sans données, tout le reste se pilote à l'aveugle |
| S2 | Tourner et publier, une vidéo par jour, alimenter le suivi |
| S3 | Rétention : push de retour + flux anti-churn (le seau percé se répare avant d'être rempli) |
| S4 | Conversion : paywall en 3 étapes + billing grace period |
| S5+ | Scaler le contenu et répondre aux avis |

> L'erreur classique est d'inverser S2 et S1 : produire du contenu avant d'avoir de quoi
> mesurer ce qu'il rapporte.
