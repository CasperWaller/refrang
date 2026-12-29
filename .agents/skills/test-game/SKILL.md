---
name: test-game
description: Check that a change to this game works, with the right tests, a played game and pictures of the screens. Use before every pull request, when reviewing one, and when asked to run or try the game.
---

# Test the game

| Changed | Run |
| --- | --- |
| Anything | `npm run check` |
| `firestore.rules` or what's sent in `src/rooms.ts` | `npm run test:rules` |
| Rules, turns, big screen or phone | `npm run test:game` |

- The last two need Java and firebase-tools (`npm install --global firebase-tools`). They use the same emulator port, so run
  them one at a time.
- `npm run test:game` also needs internet, and Edge or Chrome. Set `BROWSER` to its path if it isn't found. `ONLY=<part of a
  name>` plays only the matching games. The names are in `games` in `tests/game/play.mjs`.
- When a change adds something players do, add it to `tests/game/play.mjs` too.
- `npm run test:live` and `npm run deploy` use the real site. Never run them unless the developer asks.

## Look at it

`npm run test:game` saves pictures in `tests/game/shots/`. Open the ones your change affects, and look at them. Check a
small phone, a phone held sideways and the big screen, with long names and a full timeline.

To play yourself, run `npm run emulators` and `npm run dev` in two terminals. Open the address in one window for the big screen,
and with the game's code after it in private windows for the players.

## Report

Say what you ran and what you saw. If something failed or couldn't be run, say that too. Only a person can judge the sound, and how it
feels on a real phone and TV, so ask the developer to try those.
