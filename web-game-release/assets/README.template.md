<!--
  README template for a playable web project. Replace every {{...}}, delete what does
  not apply, delete these comments.

  Order matters: a visitor decides in one screen. Picture, name, one sentence, a button
  that opens the game. Everything for developers comes after, folded where it is long.

  - Every image is a real capture of the game, committed in the repo (relative path), so
    it renders on the repo host without any external service. Say so under the gallery.
  - Every badge is a claim. No licence badge before the LICENSE file exists; no
    "mobile" badge before someone has played on a real phone.
  - Do not put private context here: the README is the most public page of the project.
  - Links to pages of the site use the address the host really serves: /credits on a
    host that drops ".html", /credits.html on one that keeps it.
-->
<div align="center">

<a href="{{LIVE_URL}}"><img src="{{PATH_TO_SHARE_CARD, e.g. web/public/share.jpg}}" alt="{{GAME_NAME}}: {{WHAT THE PICTURE SHOWS}}" width="100%"></a>

# {{GAME_NAME}}

**{{ONE SENTENCE: what it is, for someone who has never heard of it.}}<br>{{SECOND LINE: where and how you play, e.g. Walk through it in your browser.}}**

[![Play](https://img.shields.io/badge/Play-in_your_browser-1f7a4d?style=for-the-badge)]({{LIVE_URL}})
<!-- a second way in, if there is one (guided tour, fly-over): for people who will not play -->
[![{{SECOND_MODE}}](https://img.shields.io/badge/{{SECOND_MODE_LABEL}}-{{SECOND_MODE_HINT}}-1d4e8f?style=for-the-badge)]({{LIVE_URL}}/?{{SECOND_MODE_PARAM}})

![Licence {{CODE_LICENCE}}](https://img.shields.io/badge/licence-{{CODE_LICENCE}}-b8322a)
![{{ENGINE}}](https://img.shields.io/badge/{{ENGINE}}-{{ENGINE_VERSION}}-222)
![No install](https://img.shields.io/badge/install-none-222)

</div>

<a href="{{LIVE_URL}}"><img src="{{PATH_TO_BEST_CAPTURE, e.g. docs/readme/hero.jpg}}" alt="{{WHAT IT SHOWS}}" width="100%"></a>

## In short

{{THREE OR FOUR SENTENCES. What the place or subject is. What the project does with it.
What is real (which data) and what is generated. Keep the honest distinction here too.}}

No download, no account: open the link and play.

## What you can do

| | |
|---|---|
| **{{VERB 1, e.g. Walk around}}** | {{What that means in practice, keyboard and touch.}} |
| **{{VERB 2, e.g. Find the landmarks}}** | {{Name three or four of them.}} |
| **{{VERB 3, e.g. Follow the guided tour}}** | {{For those who do not want to play.}} |
| **{{VERB 4, e.g. Read}}** | {{The sourced pages, if any.}} |

<table>
<tr>
<td width="33%"><a href="{{LIVE_URL}}/{{PAGE_1}}"><img src="{{IMG_1}}" alt="{{ALT_1}}"></a><br><sub><b>{{NAME_1}}</b>, {{FIVE WORDS}}</sub></td>
<td width="33%"><a href="{{LIVE_URL}}/{{PAGE_2}}"><img src="{{IMG_2}}" alt="{{ALT_2}}"></a><br><sub><b>{{NAME_2}}</b>, {{FIVE WORDS}}</sub></td>
<td width="33%"><a href="{{LIVE_URL}}/{{PAGE_3}}"><img src="{{IMG_3}}" alt="{{ALT_3}}"></a><br><sub><b>{{NAME_3}}</b>, {{FIVE WORDS}}</sub></td>
</tr>
</table>

<sub>All images come from the game. They are not photographs.</sub>

## Run locally

```bash
git clone {{REPO_CLONE_URL}}
cd {{REPO_DIR}}/{{APP_DIR}}
npm install
npm run dev        # {{LOCAL_URL}}
```

<details>
<summary>Controls</summary>

{{KEYS AND TOUCH GESTURES, one line}}

</details>

<details>
<summary>Useful URL parameters</summary>

{{e.g. `?auto` starts at once · `?at=x,z,heading` picks the spawn point · `?low` / `?high` forces the quality tier}}

</details>

<details>
<summary>Tests and deployment</summary>

```bash
{{TEST_COMMAND}}        # {{what it covers}}
{{DEPLOY_COMMAND}}      # builds and publishes; then verify the live site before announcing it
```

</details>

## Where the world comes from

| Element | Source |
|---|---|
| {{e.g. Terrain}} | {{SOURCE and LICENCE}} |
| {{e.g. Streets, footprints, names}} | {{SOURCE and LICENCE}} |

{{ONE PARAGRAPH: what is taken from data, what is modelled from reference, what is
generated and therefore plausible rather than exact.}}

Full credits: [{{CREDITS_LABEL}}]({{LIVE_URL}}/credits).

## Under the hood

- {{STACK, e.g. three.js and Vite, no game engine}}
- {{HOW THE WORLD IS BUILT, e.g. one script rebuilds the whole world from open data}}
- {{QUALITY TIERS, e.g. lighter assets and simpler rendering on phones}}
- {{HOSTING, e.g. a static site}}

## Contributing

Found a mistake in a place, a date, a name? [Open an issue]({{REPO_URL}}/issues) or propose a fix: {{WHERE THE TEXTS LIVE}}. Ideas and code fixes are welcome too.

## Licence

The code is under the [{{CODE_LICENCE}}](LICENSE) licence. The texts are not covered: {{CONTENT_TERMS}} (see [CONTENT-RIGHTS.md](CONTENT-RIGHTS.md)). Third-party data and assets keep their own licences, listed in the [credits]({{LIVE_URL}}/credits).

Independent project, not affiliated with {{WHO}}.

<div align="center">
<sub>Made by <a href="{{AUTHOR_SITE}}">{{AUTHOR_NAME}}</a>.</sub>
</div>
