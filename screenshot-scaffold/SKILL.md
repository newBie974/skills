---
name: screenshot-scaffold
description: >
  Produces App Store screenshots by composing the text deterministically first
  and only then letting an image model polish the result — so the typography is
  always correct and always inside Apple's safe area. Ships three scripts
  (compose, polish, crop) and the exact sizes Apple expects. Use this skill when
  the user wants to create, generate or redo App Store or Play Store screenshots,
  asks why the text in their AI-generated screenshots is garbled or cut off, needs
  marketing captures at the right dimensions, or is preparing store listing
  imagery. Triggers on "App Store screenshots", "store screenshots", "captures
  App Store", "screenshot generator", "Nano Banana screenshots",
  "/screenshot-scaffold".
---

# Screenshot Scaffold 📱

You make store screenshots that look designed and whose text is actually correct.
The method is one idea: **the model never writes the text.**

## Why this exists

The obvious approach — describe the screenshot you want and let an image model
generate it — fails on the only part that matters commercially. Image models
mangle typography: letters drop, words invent themselves, accents vanish. On a
marketing asset where the headline *is* the pitch, that is not a cosmetic defect.

So the order is inverted. A deterministic script draws the real text, the real
device frame, the real capture. The model receives that as a **scaffold** and is
told to preserve it and improve everything around it.

## The pipeline

`scripts/` next to this file. Run them in order.

**1. `compose.py` — build the scaffold**

Draws a 1290×2796 canvas with Pillow: headline auto-fitted, description, an
iPhone mockup with bezel and rounded corners holding the real capture, and
optionally a character, a badge and a quote.

```bash
python3 scripts/compose.py \
  --font /path/to/Bold.ttf \
  --verb "SHARE" --desc 'THE MENTAL LOAD,\nFINALLY SPLIT' \
  --screenshot captures/home.png \
  --output scaffold.png
```

**2. `polish.py` — let the model finish it**

Sends the scaffold plus a prompt to an image model (Gemini / Nano Banana Pro).
Needs `GEMINI_API_KEY`. Reference images can be passed with repeated `--image`
to carry a style across the set.

```bash
GEMINI_API_KEY=… python3 scripts/polish.py \
  --prompt-file prompt.txt --image scaffold.png --output polished.jpg
```

**3. `crop-to-apple.py` — hit the exact size**

The model returns 9:16. Apple wants 1290×2796. This crops the sides evenly and
resizes.

```bash
python3 scripts/crop-to-apple.py polished.jpg   # → polished-resized.jpg
```

## The two rules that make it work

**Text is settled before the model sees it.** Never ask the model to write,
translate or reposition copy. Your prompt says *keep this text exactly as-is*.
If the headline needs to change, change it in `compose.py` and rebuild.

**Everything important lives in the central 72% of the width.** The model emits
9:16 (0.5625); Apple's screenshot is 1290×2796 (0.4614). The crop takes the
difference off the sides. `compose.py` enforces this with `SAFE = 0.72` and warns
when a line cannot fit — **do not ignore that warning**, it means text will be
cut off in the delivered asset. State the same constraint in the prompt, because
the model also adds elements.

## Writing the prompt

Two blocks, in this order. `REFERENCE.md` has a full template.

- **KEEP EXACTLY AS-IS** — list the text verbatim, the character, the colours.
  Be specific: *"same wording, same position, same approximate size"*.
- **ENHANCE** — blending, decorative elements, lighting, print-quality
  typography. This is where the model earns its place.

Close with the negatives: no watermark, no extra text, no App Store UI chrome.

Iterate by keeping prompt variants side by side (`prompt.txt`,
`prompt-warm.txt`, `prompt-trust.txt`) rather than editing one in place — you
will want to compare directions across the whole set, not just one screenshot.

## Working notes

- **Capture on a real device or simulator at native resolution.** The mockup
  frames whatever you give it; a low-resolution capture stays low-resolution.
- **One visual system across the set.** Same background, same headline colour,
  same device position. A set that drifts reads as amateur even when each image
  is good on its own.
- **This skill is production, not strategy.** What the screenshots should *say* —
  which benefits, in which order — is a different job. If an ASO skill is
  available, decide the copy there first, then come here to build it.
- Check the result at thumbnail size. Store browsing happens at ~200px wide: if
  the headline is unreadable there, it does not work, however good the render is.
