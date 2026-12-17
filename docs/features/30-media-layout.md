# Feature 30 — Media layout: the answer never under a picture, picture grids, clips that play on

**Branch:** `feat/media-layout-3`
**Status:** ✅ implemented & unit tested (e2e not run)
**Migration:** none · **New dependencies:** none

## Goal

Owner's feedback after the third game night (translated):

1. "The right answer is sometimes hidden behind a picture." The spec: the answer heading/text
   is a separate zone of the layout — a flex column, the top block is the heading/answer text,
   the bottom block (`flex: 1; min-height: 0`) is the media area. Nothing is positioned over
   the picture/video, the media never covers the answer text and is never covered by it.
2. "If there are many photos, show them horizontally, not vertically." An adaptive grid by
   the number of pictures: one as large as possible; two side by side; three in a row (or two
   on top and one centered below); four and more in an even grid. Phones keep it readable.
3. A video in the answer is "as large as possible within the game area, keeping proportions
   (object-fit: contain), not a small window".
4. "After the answer, the audio track is not listened to the end." When someone buzzes in or
   the answer is shown, the question's clip was cut off.
5. "There is no function where a picture is shown after the audio has played." In SIGame a
   question can be [audio, then picture]: the picture should appear once the audio is over.

## Design

### Two zones (1, 3) — `ClueText` in `app/components/prompt/prompt.tsx`

- A column: the text (`clue-text`, `shrink-0`) on top, the media below. The text never
  shrinks under its content: fit-text makes the font smaller to fit its strip (14dvh, 20dvh
  once the answer is shown, 20dvh on phones), so the media can't cover it and it can't
  cover the media. No `position: absolute` anywhere near the media.
- Fill sizes (the TV, desktop players): the picture grid or the video takes the room left
  (`flex-1 min-h-0`), `object-contain`. A video (also the answer's video) is outside the
  picture grid, so it is never limited by it.
- Fixed sizes (the host's view, multiple choice): `ClueText` no longer shrinks below its
  content (`shrink-0` instead of `min-h-0`), so the host's answer box, the options and the
  status lines below are pushed down (the prompt scrolls) instead of being drawn over.
- Phones keep feature 28's heights (32dvh, 20dvh for multiple choice), so the BUZZ bar and the
  options still fit (`e2e/choices.spec.ts`).

### Picture grid (2) — `MediaGrid` in `app/components/prompt/clue-media.tsx`

`imageGridColumns(n)` / `mediaGridClass(size, n)`:

| Pictures | Wide screens | Phones (`buzzbar:`)                        |
| -------- | ------------ | ------------------------------------------ |
| 1        | 1 column     | 1                                          |
| 2        | 2 columns    | 2                                          |
| 3        | 3 columns    | 2, the third centered below (`col-span-2`) |
| 4        | 2 × 2        | 2                                          |
| 5–6      | 3 columns    | 2                                          |
| 7–10     | 4 columns    | 2                                          |

Rows share the height (`auto-rows-fr`, i.e. `minmax(0, 1fr)`); each picture fills its cell
with `object-contain`. With at most 10 media blocks per clue there are at most 3 rows, so
each picture stays at least about a third of the media area. On phones, 3+ pictures get rows
of 20dvh and the prompt scrolls. The TV never gets the phone layout, whatever its pointer.
Fixed sizes keep their total height (host 30dvh, the host's answer box 22dvh). The host's
answer pictures use the grid too (`HostAnswer`; its text part is unchanged).

### Clips play on through the answer (4) — `app/components/prompt/media-pool.tsx`

- The players' prompt is a different component per phase (`ReadCluePrompt`,
  `RevealAnswerToBuzzerPrompt`, `RevealAnswerToAllPrompt`), so its players remounted and the
  clip stopped. Now a **media pool** (`MediaPoolProvider`, inside `PromptFrame` and around
  the TV's `ViewerPromptContent` in `Presenter`) owns the open question's `<audio>`/`<video>`
  elements. A player puts the pool's element into its slot; when it unmounts it hands the
  element back, and the next phase's player picks up **the same element**, still playing, in
  the same commit. An element nobody picked up is paused right after the commit (the answer
  brought its own media, or the question closed). The pool drops the elements of a previous
  question.
- Playback starts by itself only when the element is new (`fresh`), never when a later
  phase picks it up: a re-read after a wrong answer doesn't restart the clip.
- The TV and the host's view no longer key `ClueText` by the phase (`key={type}` is gone).
- The host's replay (feature 23) still restarts the first clip (`useReplay` on the pooled
  element). Outside a prompt (no pool) a player owns its element and stops it on unmount,
  as before.
- YouTube embeds aren't pooled (moving an iframe reloads it).
- `revealMedia` still switches to the answer's media on reveal; then the clip stops.

### Pictures after a clip (5) — `useImagesAfterClip` in `prompt.tsx`

- In `media` order, a picture after an audio/video block waits for that clip. Pictures before
  it (or without a clip) show at once. Waiting pictures are rendered `hidden` (so they load)
  and the clip gets the room (the video fills it; the audio player stays centered).
- They show when **any** of these happens (on every device):
  - the clip ends on this device (`ended`);
  - the clip doesn't play here (muted, no autoplay on phones, the sound is on the TV) and its
    length has passed (from its metadata);
  - the room's buzzers open (`buzzersOpen`; the opener waits for the clip, feature 27);
  - a re-read after a wrong answer;
  - the question leaves its reading phase (someone answers, the answer is shown).
    Once shown, they stay.
- `getClueMedia` keeps the pack's order (a legacy `imageSrc` comes first, so it never waits).
  The opener's `useMediaDurationMs` uses the first clip, which is the clip that pictures
  after it wait for; pictures after a second clip wait for that one locally, and for the
  buzzers otherwise.

## Files

- `app/components/prompt/media-pool.tsx` (new): `MediaPoolProvider`, `useMediaElement`.
- `app/components/prompt/clue-media.tsx`: `MediaGrid`, `imageGridColumns`, `mediaGridClass`;
  `AudioPlayer` / `VideoPlayer` use pooled elements and report `onEnded`; `PlayableMedia`
  takes `poolKey` and `onEnded`.
- `app/components/prompt/prompt.tsx`: `ClueText` zones and grid, `useImagesAfterClip`,
  `PromptFrame` provides the pool.
- `app/components/watch/viewer-prompt.tsx`, `app/components/watch/presenter.tsx`,
  `app/components/host/host-prompt.tsx`: no per-phase key, the pool on the TV, the answer
  pictures' grid.

## Tests

- `app/components/prompt/media-layout.test.tsx` (new):
  - the grid's columns by count, the phone layout (three: two + one centered), fixed sizes,
    the text zone above the grid;
  - pictures after a clip: hidden while it plays, shown on `ended`, after the clip's length
    on a device that doesn't play it, when the buzzers open, when someone answers;
    pictures before a clip show at once;
  - the same `<audio>` / `<video>` element survives ReadClue → RevealAnswerToBuzzer →
    RevealAnswerToAll on the TV, without a restart or a pause; a re-read doesn't restart it;
    the host's replay still restarts it; the answer's media replaces (and pauses) it; the
    players' prompt (different components per phase) keeps the same element too.
- `app/components/prompt/clue-media.test.tsx`: the size tests check the grid's classes.
- Not run here: Playwright e2e. Likely affected: `e2e/choices.spec.ts` (the phone layout's
  heights are unchanged, but worth a run), `e2e/media.spec.ts` (audio elements are now
  inserted by the player after mount; `src` is set as an attribute) and
  `e2e/host-role-room.spec.ts` (replay).
