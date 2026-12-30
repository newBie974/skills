# Critique sheet — view `VIEW-NAME` — round N — critic ID

One sheet per viewpoint. Fill it top to bottom, in this order, **from the capture**. Do not open
the code, the commit log or an owner's report before section 7 is written: a critic who knows what
was intended sees the intention instead of the picture.

- Capture: `captures/realism/round-N/VIEW-NAME.jpg`
- Subject (from the viewpoints file): …
- Lens for this critic: first glance / close-up / against the reference
- Reference used: `docs/visual-reference.md`, sections …

## 1. First glance (ten seconds, no zoom)

- A stranger would say this is a picture of: …
- Photo, game or scale model? The single thing that says so: …

## 2. Against the written reference

Quote the reference, not your memory of the place. Keep its marks: observed or inferred.

| the reference says (section, observed / inferred) | the capture shows | match |
|---|---|---|
| … | … | yes / no / cannot tell |

## 3. Walk the frame

Go through every line; write "ok" when you looked and found nothing. A category left blank was not
looked at.

| category | what to look for | found here |
|---|---|---|
| `bug` | broken texture, flicker of two coplanar surfaces, missing geometry, a page error | |
| `light` | clipped whites, black shadows, no shadows at all, noon-from-above flatness, colours that only work in the sun, haze that reads as weather the place does not have | |
| `ground` | one colour or one texture to the horizon, bare ground between things, nothing growing at the foot of walls | |
| `scale` | a door, a step, a bench, a leaf or a texture grain that is not the size it has in life | |
| `contact` | objects that float, sink, cross each other, or stand with no shadow under them | |
| `silhouette` | boxes, cylinders and spheres still readable as such; long blank walls; outlines that are too straight | |
| `place` | contradicts the reference: wrong colour, wrong roof, a signature element missing | |
| `material` | plastic shine, flat colour with no grain, everything brand new, no dirt where water runs | |
| `repetition` | visible tiling, the same object cloned, things planted on a grid | |
| `seam` | stair-stepped or razor-straight borders between surfaces, a visible mesh or pixel grid | |
| `lod` | detail that stops at a visible line; things that would pop when moving (say what motion would show it) | |

## 4. What holds

What already reads as real and must not be touched by the fixes: …

## 5. Not judged from this capture

What a still cannot show (motion, flicker, pops, sound, feel), what was hidden, and what capture
would be needed: …

## 6. Verdict for this viewpoint

`below` the bar / `near` (no first-glance defect, clear ones on a second look) / `at` the bar.

## 7. Defects

One entry per defect, worst first. One defect is one thing that one owner can fix: "the doors and
the bench are too big" is two entries, or half of it lands on the wrong desk. Severity: **3** breaks
the picture at first glance, or is a visible bug; **2** is clear on a second look; **1** is finish.
`owner` is a key of the ownership map, or `"?"` when unsure. `hint` is a guess at the cause: you
have not read the code.

```json
{
  "view": "VIEW-NAME",
  "round": 1,
  "critic": "A",
  "verdict": "below",
  "defects": [
    {
      "category": "ground",
      "severity": 3,
      "what": "what is seen, and where in the frame",
      "why": "why it does not read as real; what the reference says instead",
      "reference": "section of the reference, or none",
      "owner": "?",
      "hint": ""
    }
  ]
}
```
