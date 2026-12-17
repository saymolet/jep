# Feature 30 — Game night 3 fixes

**Branch:** `feat/game-night-3`
**Migration:** `20261217120000_clues_host_answer_for_all.sql` (additive: `clues.host_answer`,
`clues.for_all`) · **New dependencies:** none

## SIGame complex answers (hostAnswer)

**Branch:** `feat/siq-complex-answer` · **Status:** ✅ implemented & unit tested

Owner's spec (translated): a SIQuester question has two answers. The plain right answer
(`<right><answer>`) and, optionally, a "complex answer" (SIQuester "Добавить сложный ответ": the
content after the answer marker / the `answer` param — text and/or a picture, sound or video).
Without a complex answer the right answer is shown to everyone, as before. With one, players and
the TV see **only** the complex answer; the right answer becomes a hint for the **host only**.
Example: right answer "лох", complex answer "Красавчик" (or a video) → the host sees "Host hint:
лох" and "Красавчик"; players and the TV see only "Красавчик" (or the video).

### Data

- `Clue.answer`: what players see. May be `""` when `answerMedia` carries the answer (schema
  refine: text or media).
- `Clue.hostAnswer?`: the host's hint (non-empty when present). Stored in `clues.host_answer`.

### Import (`app/models/siq/convert.ts`)

- Complex answer present (answer part has text or media): `answer` = its text (joined like the
  question text; `""` when only media), `answerMedia` = its media, `hostAnswer` = the right
  answers " / "-joined, only when non-empty and different (ignoring case) from `answer`.
- No complex answer: `answer` = the right answers, no `hostAnswer` (unchanged).
- Missing answer (placeholder "(no answer in the pack)" + warning) only when there is no right
  answer, no answer text and no answer media.
- Multiple choice: unchanged — `answer` is the right option, no hint; answer media kept.
- The final (long-form) question uses the same rules.

### Who gets the hint (`app/models/withhold-answers.ts`)

- `canSeeHostAnswers(state, userId, isAdmin)`: the host or the site admin. Nobody else, ever:
  not players, not the TV, not anyone in a room without a host, not after the question is
  resolved.
- `withoutHostAnswers(game)` drops every `hostAnswer`; `withholdAnswers` also drops it on
  unresolved questions. `gameForViewer(game, state, userId, isAdmin)` combines both and returns
  `{ game, answersHidden, hostAnswersShown }`.
- Room loader and TV loader use `gameForViewer`. The room page refetches when either flag no
  longer matches the host seat (e.g. a player becomes the host), and `useGameEngine` rebuilds
  its state when either changes (`hostAnswersShown` option).
- Solo play and the room summary strip the hints (`withoutHostAnswers`).
- The `reveal_answer` payload (`getAnswerToReveal`) is only `answer` + `answerMedia`, never the
  hint.
- The `.jep.json` download is the whole pack and keeps `hostAnswer`; uploading JSON accepts it.
  `/game.schema.json` describes `hostAnswer` (and `forAll`, one line).

### Engine and players' screens

- A media-only answer has `answer: ""`. `withRevealedAnswers` treats a clue as withheld only when
  it has neither answer text nor answer media.
- The engine context has `answerArrived`: the open question's answer is on this page (revealed
  by the server per `state.revealed`, or not withheld). Players' "answer shown" screen uses it
  instead of the answer text, so a media-only answer doesn't show "Here comes the answer…"
  forever.
- Self-marking (no host): players see `answer` + media, never the hint (they don't get it).

### Host screen

`HostAnswer` (`app/components/host/host-prompt.tsx`) shows the hint line "Host hint: …" /
"Підказка ведучому: …" (`host.hint`, `host.hintHelp`; test id `host-hint`) above the answer
players will see (text, when there is any, and media). It shows for media-only answers too, and
during Final judging.

### Tests

- `app/models/siq/import.server.test.ts`: complex answer text, text + media, media-only, same
  as the right answer (no hint), media-only without right answers (no warning), no complex
  answer, the final question, multiple choice unchanged; fixtures updated (v4's text after the
  marker is now the answer players see).
- `app/models/withhold-answers.test.ts`: who may see hints; hints never reach players or the TV
  (resolved or not, with or without a host); the admin and the host get the whole game; the
  reveal of a media-only answer carries no hint and the engine stores it.
- `app/components/host/host-role.test.tsx`: the host's hint (English, Ukrainian, media-only);
  players see only the complex answer; a media-only answer revealed after the page loaded is
  shown, and "Here comes the answer…" shows only until it arrives.

### How to test by hand

Import a `.siq` with a question whose right answer is "лох" and whose complex answer is
"Красавчик" (and another with only a picture/video as the complex answer). Host a room: the
host sees "Host hint: лох" above "Красавчик"; players and the TV see "Красавчик" (or the media)
when the answer is shown, never "лох". A question with only a right answer shows it to everyone.

## Game logic (feature 30)

Owner's notes from game night 3 (2026-11-27), verbatim:

- "Іногда багає і все одно неправильно показує хто первий відповідає"
- "Добавить возможность начинать з якогось раунда"
- "В кіт у мішку не повинно бути каунтдаун до відповіді"; spec: in a cat in the bag with a
  video, the video's playing time must not count toward the receiver's answer time, which
  starts in full after the video.
- "Немає питань для всіх"

### Who answers first

Buzzes within 200 ms (`QUANTIZATION_FACTOR_MS`) tie and the engine breaks the tie, so the fastest
reaction time isn't always the one who answers. `Buzzes` (`app/components/prompt/buzz.tsx`)
now lists `winningBuzzer` first, then the others by time. As before (feature 29), the order is
hidden while the buzzers decide.

### Start from any round

- New `jump_round` event `{ userId, round, host|admin }`, sent through `POST /room/:id/round`.
- **When:** in a round's preview (`PreviewRound`), before it starts.
- **Who:** the host or the admin; in a room without a host, a player.
- **Effect:** the engine switches to that round: board, clue count, played questions of that
  round if it was played before.
- **UI:** the start dialog shows "Round to play" chips (`round-picker`) to the host/admin (or the
  board-control player without a host).

### A cat in the bag's answer time after its clip

- `giveSecretClue` sets `state.answerClockPending` when the secret question has audio/video:
  `answerStartedAt` stays null, so no answer timer runs and nobody is marked wrong.
- The room's opener device (`useBuzzerOpener`) waits for the clip's length (no random delay;
  10 s fallback when the length can't be read). It then sends `open_buzzers`, which the engine
  takes as "the clip is over": `answerStartedAt = event ts`.
- Secret questions without a clip start the time at once, as before.

### Questions for everyone

- `Clue.forAll` (+ `longForm`, not wagerable; column `clues.for_all`); SIGame `forAll` questions
  import as such (a multiple-choice forAll stays a normal question).
- `ChooseClue` on one goes straight to `ReadLongFormClue` with no wagers and every player
  answering. The host judges each answer: right +value, wrong −value. Board control stays with
  the chooser.
- Headers show "👥 Question for everyone · <category> for $<value>" (`ForAllTag`).

### Tests

- `app/engine/engine-night3.test.ts`: jump_round rules, the cat's pending answer clock,
  questions for everyone.
- `app/components/prompt/buzz.test.tsx`: the winner first.
- `app/routes/room.host-role.test.ts`: the round route.
- `app/models/siq/import.server.test.ts`: forAll import.

Picture grids, no overlap, audio after the answer and pictures after a clip are in
`30-media-layout.md`.
