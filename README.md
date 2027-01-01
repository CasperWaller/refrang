# Refräng

A music game for the whole family. You take turns: a song plays on the big screen, and the player whose turn
it is puts it in the right place on their timeline, on their own phone. First to ten songs wins.

## How to play

1. Open the site on a computer connected to the TV and press **Öppna ett spel**.
2. Everyone scans the QR code, or opens the site on their phone and types the four digits.
3. Press **Starta spelet** on any phone.

When it's your turn, drag the blue card to where you think the song belongs and press **Gissa**. The others
can follow the card on the big screen. If you're right, the song goes on your timeline. If you're wrong or
the 30 seconds run out, nobody gets it. Either way the next player gets a new song. Two songs from the same
year can go in either order.

You can also type the artist and the title of the song above the timeline. Get both right, and you earn a
star, whatever the year turns out to be. Capitals, accents, "feat." and small spelling mistakes don't matter.
Having one of them right gives nothing. Nobody can hold more than three stars. They are
shown under the names on the big screen.

Up to ten people can play. Someone at random begins, and then it goes round in the order people joined.
Nobody new can join once a game has started, but a phone that reloads gets back in. A phone that is closed
is skipped until it's back. Click a name on the big screen to remove someone.

Move the mouse on the big screen for the buttons: settings (Swedish songs or not, from which year, how
many songs to win), another song, pause, full screen and end. Press **P** to pause or continue. The pause
takes effect at the reveal, never while a song is playing.

## How it works

- `src/tv.ts` is the big screen. It picks the songs, keeps the score and is the only one that can change the room.
- `src/phone.ts` is the player's screen. It only sends a name, where the card is and "next".
- `src/game.ts` has the rules, without any screen or network.
- `src/theme.ts` has every colour. Change `CURRENT` to try another scheme.
- `src/songs.json` is the song list, built from `data/`.
- Rooms live in Firestore. `firestore.rules` only lets the player whose turn it is guess, and makes sure
  the phones never get the song while it plays. Nobody makes an account.

Names don't stay in the database. "Avsluta" removes the game at once. If a tab is just closed, Firestore's own
time limit (TTL) removes the room, its players and its answers 47 hours after it was opened. That needs a TTL
policy on the field `expires` for `rooms`, `players` and `answers`. `firestore.indexes.json` has it and
`npm run deploy` sets it up. It can take a while to start, and the Firebase console shows the status under
Firestore, TTL. Documents from before this was added have no `expires` and have to be removed by hand.

The sound is the 30 second preview from Apple's open search, fetched right before it's played. Nothing is
stored. It's meant for playing at home, not for selling or running as a public service.

## The song list

Release years are written by hand in `data/songs-*.txt` as `year|title|artist`. It's the year the song came
out as a single, or on an album if it never was one. A song is only used if Wikidata, MusicBrainz or
Wikipedia has the same year. To add songs:

```sh
node scripts/check-years.mjs   # slow for many songs, can be stopped and started again
node scripts/single-years.mjs  # lists the songs where Wikipedia has another year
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
| `npm run test:game` | Plays several games at once in a real browser |
| `npm run start-issue 12` | Creates the branch for an issue, unless it's blocked |
| `npm run deploy` | Checks everything and publishes |

How to make a change, for people and coding agents: [AGENTS.md](AGENTS.md).
