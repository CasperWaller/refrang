# Refräng

A music game for the whole family. A song plays on the big screen, and everyone puts it in the right
place on their own timeline, on their own phone. First to ten songs wins.

## How to play

1. Open the site on a computer connected to the TV and press **Öppna ett spel**.
2. Everyone scans the QR code, or opens the site on their phone and types the four digits.
3. Press **Starta spelet** on any phone.

Drag the blue card to where you think the song belongs and press **Gissa**. The year is shown as soon as
everyone has guessed, or after 30 seconds. Two songs from the same year can go in either order. Up to ten
people can play, and you can join in the middle.

A phone that has been closed is only waited for once. Click a name on the big screen to remove someone.

Move the mouse on the big screen for the buttons: settings (Swedish songs or not, from which year, how
many songs to win), another song, full screen and end.

## How it works

- `src/tv.ts` is the big screen. It picks the songs, keeps the score and is the only one that can change the room.
- `src/phone.ts` is the player's screen. It only sends a name, an answer and "next".
- `src/game.ts` has the rules, without any screen or network.
- `src/theme.ts` has every colour. Change `CURRENT` to try another scheme.
- `src/songs.json` is the song list, built from `data/`.
- Rooms live in Firestore. `firestore.rules` keeps answers secret until the year is shown, and makes sure
  the phones never get the song while it plays. Nobody makes an account.

The sound is the 30 second preview from Apple's open search, fetched right before it's played. Nothing is
stored. It's meant for playing at home, not for selling or running as a public service.

## The song list

Release years are written by hand in `data/songs-*.txt` as `year|title|artist`. A song is only used if
Wikidata or MusicBrainz has the same year. To add songs:

```sh
node scripts/check-years.mjs   # slow for many songs, can be stopped and started again
node scripts/build-songs.mjs
```

## Develop

```sh
npm install
npm run emulators   # needs Java and firebase-tools
npm run dev
```

| Command | Does |
| --- | --- |
| `npm run check` | Types, lint, tests and build |
| `npm run test:rules` | Who can read and write what |
| `npm run test:game` | Plays two whole games in a real browser |
| `npm run deploy` | Checks everything and publishes |
