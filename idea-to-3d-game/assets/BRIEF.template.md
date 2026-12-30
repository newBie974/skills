# Brief

One page. The agent fills it from the idea and the answers, the human corrects it, and every
later phase is judged against it. Lines marked (assumed) were not said by the human: they are
defaults, also recorded in `DECISIONS.md`. Replace every `{{...}}`.

## The idea, in the human's words

> {{IDEA: the sentence as it was given, unchanged}}

## What it is

- **Place:** {{PLACE: name, region, country, and lat/lon once resolved}}
- **Playable area:** {{EXTENT: for example "400 x 400 m around the main square, widened later"}}
- **You are:** {{VIEWPOINT: who or what the player is, eye height in metres, how it moves}}
- **What you do:** {{ACTIVITY: walk and look, find N named places, nothing to win...}}
- **Tone:** {{TONE: three adjectives, and one thing it must never feel like}}

## Who opens it, and on what

- **Audience:** {{AUDIENCE: who, how they get the link, how much time they give it}}
- **Devices:** {{DEVICES: for example "phones first, the human's own model is ...; desktop second"}}
- **People who will not play:** {{NON_PLAYERS: none / a guided tour / a fly-over / a video}}

## What must be recognisable

Someone who knows the place must be able to say "this is it" about:

- {{RECOGNISABLE_1: for example "the main street, walked from the square to the church"}}
- {{RECOGNISABLE_2}}
- {{RECOGNISABLE_3}}

**Who can judge that:** {{JUDGE: the human / a resident they can ask / nobody, then say so in every report}}

## Mandatory landmarks

Each one gets its own model and its own comparison sheet. Everything not listed here is
generated in the local style and is announced as such.

| landmark | why it matters | what people know it by | status |
|---|---|---|---|
| {{LANDMARK}} | {{WHY}} | {{FEATURE: the outline or detail that names it}} | todo |

## The realism bar, in words

- **The sentence we stop on:** {{BAR: for example "from the six frozen viewpoints, a stranger does not say 'scale model' in the first ten seconds, and someone who knows the village names the street"}}
- **What it will not be:** {{NOT: for example "a photo, a console game, or right at arm's length from any wall"}}
- **Rounds agreed for the realism pass:** {{ROUNDS: a number, for example 2}}
- **Frame rate floor and device it is measured on:** {{FPS: for example "45 on the human's laptop, low tier on phones"}}

## Out of scope

- {{OUT_1: for example "interiors"}}
- {{OUT_2: for example "people and traffic"}}
- {{OUT_3}}

## Public or private

- **Where it will live:** {{HOSTING: not decided / a private link / a public address}}
- **Code published:** {{CODE: not decided / no / yes, licence ...}}
- **Names and links in the credits:** {{CREDITS: not decided / exactly these: ...}}

All three are gated: "not decided" is a valid answer until the release phase.

## Phase log

Kept by `phases.py`. `built` = the evidence exists; `shown` = the human was pointed at it;
`accepted` = they said yes, and the note quotes them; `skipped` = with the reason.

| # | phase | status | evidence | note |
|---|---|---|---|---|
| 1 | brief | todo | | |
| 2 | world data | todo | | |
| 3 | walkable world | todo | | |
| 4 | landmarks | todo | | |
| 5 | realism | todo | | |
| 6 | phones | todo | | |
| 7 | non-player modes | todo | | |
| 8 | text pages | todo | | |
| 9 | release | todo | | |
