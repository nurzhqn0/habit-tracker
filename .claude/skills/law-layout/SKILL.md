---
name: law-layout
description: Lens of screen-check for what the eye groups, notices and skips on a HabitFlow screen. Use alone for a question about spacing, cards, borders, emphasis, order or a change people do not notice.
---

# Layout and grouping

Open the 390px screenshot first, then 1280px, then dark. Before reading any text, write down which groups you see and the first thing you notice. Compare that with the frame of the check. Each difference is a candidate.

## Checks

1. **Space says what belongs together.** Each label is nearer to its own field than to the one above. A heading is nearer to its content than to what precedes it. `measure.mjs` lists stray labels. Check again at 390px, where stacking joins and splits groups. (Proximity)
2. **Space before boxes.** Add a border or fill only when the group is unclear without it. A border overrides spacing, so everything inside one card has to belong together. A card inside a card needs a reason. (Common Region)
3. **No false bottom.** Screenshots show the whole page, so the fold is at 844px on the phone and 800px at 1280. A full-width block or line there makes the screen look finished. Something has to be visibly cut off when there is more below or to the side. (Common Region, Zeigarnik)
4. **Lines join related things.** Connected streak bars, chart lines and joined buttons read as one unit, more strongly than spacing or color does. (Uniform Connectedness)
5. **Same look, same meaning.** A day, a streak and a score look as they do on every other screen. The emerald accent marks what can be tapped or is selected, nothing else. A habit's color marks that habit only. (Similarity)
6. **One thing stands out.** At most one solid button per view, and it is the main action. A disabled one counts. A chosen option, such as a weekday, does not. When two things compete, quiet one instead of making the other louder. The difference has to survive without color. (Von Restorff)
7. **Simple outline.** Look at the screenshot at about 100px wide. The remaining shapes line up on a few edges. A chart or icon reads correctly at a glance, because people settle on the simplest reading, even a wrong one. (Prägnanz)
8. **Ends carry weight.** The most important item comes first and the second most important last in a tab bar, menu or row of actions. This does not apply to a list the person sorts. (Serial Position)
9. **Changes get seen.** Read the tap output of `measure.mjs`. A result more than about 200px from the finger, one that arrives with a reload, or several at once are easily missed. Move it nearer or show one change. (Selective Attention)
10. **Nothing looks like an ad.** A banner, a tinted promo box or a block that moves gets skipped, whatever it says. Put the message where the task is. (Selective Attention)
11. **Looks do not excuse faults.** If a screen looks good, check its empty, loading, failed and long-text states before you say so. `measure.mjs` prints what it says while its data loads and when loading fails. "No habits yet" or "0 friends" in either is a Must, because it is false. (Aesthetic-Usability)

## When cues disagree

A connecting line or a border beats spacing, and spacing usually beats color and shape. No source ranks a line against a border. Fix the strongest cue that says the wrong thing. Do not add another cue on top.

## Not a finding

- A dense grid. Days in rows and columns are one learned shape, and density serves the daily user.
- Empty space, or a plain screen, that makes the task clear. The brief asks for quiet.
- A fixed ratio between inner and outer gaps. The sources give none. Outer has to be clearly larger.

## Sources

Our own words, from the pages of [Laws of UX](https://lawsofux.com/) and their further reading: [Proximity](https://lawsofux.com/law-of-proximity/), [Common Region](https://lawsofux.com/law-of-common-region/), [Similarity](https://lawsofux.com/law-of-similarity/), [Uniform Connectedness](https://lawsofux.com/law-of-uniform-connectedness/), [Prägnanz](https://lawsofux.com/law-of-pr%C3%A4gnanz/), [Von Restorff](https://lawsofux.com/von-restorff-effect/), [Serial Position](https://lawsofux.com/serial-position-effect/), [Selective Attention](https://lawsofux.com/selective-attention/), [Aesthetic-Usability](https://lawsofux.com/aesthetic-usability-effect/).
