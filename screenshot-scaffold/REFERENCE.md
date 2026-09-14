# Référence — captures d'écran pour les stores

Valeurs mesurées sur des soumissions réelles. Ne pas répondre de mémoire : Apple
change les tailles requises d'une génération d'iPhone à l'autre.

---

## Tailles attendues

| Cible | Dimensions | Remarque |
|---|---|---|
| **iPhone 6,9"** (obligatoire) | **1290 × 2796** | La seule réellement exigée aujourd'hui pour une nouvelle app |
| iPhone 6,5" | 1242 × 2688 | Encore accepté ; Apple dérive du 6,9" si absent |
| iPad 13" | 2064 × 2752 | Requis **uniquement** si l'app cible l'iPad |
| Play Store | 1080 × 1920 min | Ratio libre entre 16:9 et 9:16, 8 images max |

Jusqu'à **10 captures** par langue sur l'App Store. Les trois premières sont les
seules vues sans défilement — c'est là que se joue la conversion.

> ⚠️ **Captures et mots-clés sont gelés entre deux versions.** Les changer impose
> une nouvelle soumission. À traiter comme du code livré, pas comme du marketing
> qu'on ajuste en continu.

---

## Le calcul qui impose la zone sûre

C'est le point que tout le monde découvre trop tard.

```
Sortie du modèle   9:16        = 0,5625
Capture Apple      1290 × 2796 = 0,4614
```

Le modèle produit une image **plus large** que la cible. Le recadrage retire la
différence **sur les côtés**, à parts égales :

```
largeur conservée = hauteur × 1290 / 2796 = hauteur × 0,4614
sur une image 9:16 → environ 82 % de la largeur survit
```

82 % survivent, donc la marge de sécurité est fixée à **72 %** : les 10 points
d'écart absorbent la dérive du modèle, qui ne respecte jamais exactement le cadre
qu'on lui décrit. Tout élément qui doit survivre — texte, badge, décor signifiant
— vit dans ces 72 % centraux.

La contrainte est posée **deux fois** : `SAFE = 0.72` dans `compose.py`, et une
phrase explicite dans le prompt. Le script contrôle ce qu'il dessine ; le prompt
contrôle ce que le modèle ajoute.

---

## Gabarit de prompt

```
This is a SCAFFOLD for the <position> App Store screenshot of "<app>", a
<audience> app (<aesthetic: background, text colour, accents>). Transform it
into a polished, professional App Store asset that would make <persona> tap
Download.

KEEP EXACTLY AS-IS:
- The headline text: "<VERB>" in <colour>, then "<DESCRIPTION>" in <colour> —
  same wording, same position, same approximate size, same colours
- <the character / the device mockup / the capture inside it>
- The badge line "<BADGE>" and the bottom quote — same wording
- The background colour

ENHANCE AND POLISH:
- <blend the character into the background, remove any visible bounding box>
- <decorative elements: framing, small flat icons, subtle shadow>
- Typography crisp and bold, professional print quality
- ALL text must stay well within the central 70% of the canvas width —
  generous side margins (the sides will be cropped)

The result should look like a high-budget <tone> App Store asset. Flat solid
background — no gradients, no glow. No watermarks, no extra text, no App Store
UI chrome.
```

**Ce qui fait la différence dans ce gabarit** :

- Le bloc `KEEP` **cite le texte mot pour mot**. Dire « garde le titre » ne
  suffit pas — le modèle le réécrit. Le recopier lui donne la référence exacte.
- « no App Store UI chrome » évite que le modèle ajoute un faux bouton
  *Télécharger* ou une barre de statut — motif de rejet en review.
- La contrainte de largeur est répétée en majuscules, sinon elle est ignorée dès
  que le modèle ajoute un élément décoratif.

---

## Pièges rencontrés

| Piège | Ce qui se passe | Parade |
|---|---|---|
| **Texte généré par le modèle** | Lettres perdues, accents mangés, mots inventés | Le composer dessine le texte ; le prompt le préserve |
| **Débordement latéral** | Le titre tient à l'écran, il est coupé après recadrage | Zone sûre à 72 % + avertissement du composer |
| **Boîte visible autour du personnage** | Le scaffold colle un PNG, le rectangle reste | Demander explicitement de fondre l'élément |
| **Jeu incohérent** | Chaque image est bonne, le set paraît bricolé | Même fond, même couleur de titre, même position d'appareil |
| **Illisible en vignette** | Superbe en plein écran, flou dans la liste | Contrôler à ~200 px de large avant de livrer |
| **Faux chrome iOS** | Le modèle ajoute un bouton ou une barre de statut | Le refuser dans les négatifs du prompt |

---

## Notes d'usage

- `polish.py` demande `imageSize: 4K` : on recadre ensuite vers le bas, jamais
  vers le haut. Partir plus petit coûte de la netteté sur la capture embarquée.
- Passer les captures **natives** (1290 × 2796 sur iPhone 6,9") au composer. Le
  mockup encadre ce qu'on lui donne, il ne l'améliore pas.
- Les images de référence passées à `polish.py` avec plusieurs `--image`
  transportent un style d'une capture à l'autre. C'est le moyen le plus fiable de
  tenir la cohérence du set.
- Conserver les variantes de prompt côte à côte plutôt que d'éditer un seul
  fichier : la comparaison se fait sur l'ensemble du set, pas sur une image.
