---
name: law-touch
description: Lens of screen-check for reaching, hitting and waiting on a HabitFlow screen, from measured numbers. Use alone for a question about tap targets, thumb reach, slow feedback, loading states or losing one's place.
---

# Touch and speed

Every finding here has a measured number, from `.claude/skills/screen-check/scripts/measure.mjs` or from a script of your own where that one does not reach.

## Checks

1. **Size.** A control under 24px with no room around it is a Must. An action people repeat every day is a Should under 44px. On a phone people hit about 7mm in the middle of the screen and need about 12mm in the corners, near 42px and 72px on an iPhone. So an action people repeat belongs in the middle, and a corner needs a larger one. (Fitts)
2. **The whole thing is the target.** Icon, label and the padding of a row respond as one. A larger invisible area helps, but people still slow down for what looks small. (Fitts)
3. **Distance.** The next step is near the finger: save after the last field, a popover at its cell. A destructive action is not beside the main one. Undo is better than a question when the action can be undone. (Fitts)
4. **Telegram's corners.** Nothing to tap is above 85px on a phone or inside the bottom inset. The script lists what is covered. (Fitts)
5. **Answer within 400ms.** The script holds the server for 1500ms and dates the first change that lasts. A log or toggle shows its new state at once. Anything that has to wait shows that it is waiting, at the place that was tapped. An instant feel takes about 100ms. (Doherty)
6. **The answer is the right one.** Read which element changed. A spinner in a corner, a focus ring or a closing menu does not tell the person that the day is logged. (Doherty, Flow)
7. **A failed save shows.** The script fails the save and prints the end state. The old value has to return, and a message has to say what happened. A screen that keeps the new value is a Must. (Flow)
8. **The place is kept.** After a tap, the scroll position, the open section and the other rows stay. Any "moved" count needs a reason. On a list, coming back from an item lands where the person left. (Flow)
9. **Log the next one.** On a screen with several habits, logging three habits in a row needs three taps, with no wait, dialog or return trip between them. (Flow)

## Not a finding

- A standard Nuxt UI button at its 32px, in a screen people open now and then. Stage 43 holds that for the whole app. Changing one screen makes it differ from the rest.
- Existing day cells, stage 42, unless this change made them smaller.
- A slow number from one run. Run it again, and report it when it repeats.
- "Edges are easiest to hit." That holds for a mouse, not for a thumb.
- A skeleton for a wait nobody notices. Never add a delay to look busy, although Laws of UX mentions it.

## Sources

Our own words, from the pages of [Laws of UX](https://lawsofux.com/) and their further reading: [Fitts](https://lawsofux.com/fittss-law/), [Doherty Threshold](https://lawsofux.com/doherty-threshold/), [Flow](https://lawsofux.com/flow/). The millimetres are from [Hoober, UXmatters 2017](https://www.uxmatters.com/mt/archives/2017/03/design-for-fingers-touch-and-people-part-1.php). The pixels are our conversion at about 6px per mm.
