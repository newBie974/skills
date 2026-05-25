# 🛠️ Claude Skills

Ma collection de [Claude Skills](https://www.anthropic.com/news/agent-skills) — des outils spécialisés que j'utilise au quotidien pour builder en solo.

Un skill = un fichier `SKILL.md` que Claude charge automatiquement quand tu l'invoques avec `/<nom-du-skill>`. Plutôt que de recopier un prompt à chaque fois, tu transformes Claude en outil persistant et reproductible.

---

## Skills disponibles

| Skill | Description | Statut |
|---|---|---|
| [`product-scout`](./product-scout/SKILL.md) | Génère 10 idées de produits digitaux pour une niche donnée, avec scoring sur 100, recherche web réelle, et plan marketing complet. | ✅ Stable |

---

## Installation

Cloner le repo dans le dossier des skills Claude :

```bash
git clone https://github.com/newBie974/skills.git ~/.claude/skills-newbie974
```

Ou installer un skill spécifique :

```bash
mkdir -p ~/.claude/skills/product-scout
curl -o ~/.claude/skills/product-scout/SKILL.md \
  https://raw.githubusercontent.com/newBie974/skills/main/product-scout/SKILL.md
```

Puis dans Claude Code ou Claude Desktop :

```
/product-scout [ta niche]
```

---

## Usage

### `product-scout`

Brainstorm structuré pour trouver ta prochaine app à shipper.

```
/product-scout freelances juridiques
/product-scout parents de bébés type: mobile
/product-scout créateurs TikTok audience: créateurs
/product-scout productivité dev type: extension
```

Le skill lance ~8 recherches web, agrège les pain points, et sort un rapport complet : 10 idées classées, scoring honnête, MVP détaillé, concurrents, pricing, plan d'acquisition 3 canaux par idée.

Plus d'infos : [article de blog](#) (à venir).

---

## Contribuer

Tu as une idée de skill ou tu veux améliorer un de ceux-là ? Pull requests bienvenues.

---

## Licence

MIT — fais-en ce que tu veux.
