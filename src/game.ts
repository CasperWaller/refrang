/** The rules of the game, without any screen, sound or network. */

import { simple } from './apple'

export const MAX_PLAYERS = 10
export const MAX_NAME = 12
/** How long everyone has to guess. */
export const SECONDS = 30
/** Most stars a player can hold at once. */
export const MAX_STARS = 3

export interface Card {
  year: number
  title: string
}
export interface PlayedSong extends Card {
  artist: string
}
export interface Player {
  name: string
  cards: Card[]
  /** Earned by guessing the artist and the title. Games that were open before stars came have none saved. */
  stars?: number
}
export interface Result {
  /** Where the player put the song, or null if there was no guess in time. */
  slot: number | null
  ok: boolean
  /** Whether the artist and the title were right, or null if the player left that field empty. */
  artist: boolean | null
  title: boolean | null
}
/** What the player wrote for the artist and the title. */
export interface Said {
  artist: string
  title: string
}
export type Phase = 'lobby' | 'play' | 'reveal' | 'win'

/** What the big screen shares with every phone. The song is only in here once the year is revealed. */
export interface Room {
  phase: Phase
  round: number
  goal: number
  order: string[]
  players: Record<string, Player>
  /** Whose turn it is. Only this player guesses, and only they can win the song. */
  turn: string
  song: PlayedSong | null
  result: Result | null
}

export const newRoom = (goal: number): Room => ({
  phase: 'lobby', round: 0, goal, order: [], players: {}, turn: '', song: null, result: null,
})

/** A slot is the number of cards before the song. Two songs from the same year can go in either order. */
export const fits = (cards: Card[], slot: number, year: number): boolean =>
  slot >= 0 && slot <= cards.length && (slot === 0 || cards[slot - 1].year <= year) && (slot === cards.length || year <= cards[slot].year)

/** Where the card lies before the player has moved it. */
export const firstSlot = (cards: Card[]): number => Math.floor(cards.length / 2)

export const rightSlot = (cards: Card[], year: number): number => cards.filter((card) => card.year < year).length

/** The guess in words, such as "mellan 1983 och 2010". */
export function guess(cards: Card[], slot: number): string {
  if (!cards.length) return 'här'
  if (slot === 0) return `före ${cards[0].year}`
  if (slot === cards.length) return `efter ${cards[slot - 1].year}`
  const [from, to] = [cards[slot - 1].year, cards[slot].year]
  return from === to ? `${from}` : `mellan ${from} och ${to}`
}

export function insert(cards: Card[], card: Card): Card[] {
  const slot = rightSlot(cards, card.year)
  return [...cards.slice(0, slot), { year: card.year, title: card.title }, ...cards.slice(slot)]
}

/** Adds someone. Nobody can join once the game has started. Two people with the same name get a number. */
export function addPlayer(room: Room, id: string, name: string): Room {
  if (room.phase !== 'lobby' || room.players[id] || room.order.length >= MAX_PLAYERS) return room
  const taken = new Set(room.order.map((other) => room.players[other].name))
  let unique = name
  for (let n = 2; taken.has(unique); n++) unique = `${name.slice(0, MAX_NAME - 2)} ${n}`
  return { ...room, order: [...room.order, id], players: { ...room.players, [id]: { name: unique, cards: [], stars: 0 } } }
}

/** If it was their turn, the turn goes back one step, so the one after them is next. */
export function removePlayer(room: Room, id: string): Room {
  const { [id]: _gone, ...players } = room.players
  const order = room.order.filter((other) => other !== id)
  if (room.turn !== id) return { ...room, order, players }
  const before = (room.order.indexOf(id) - 1 + room.order.length) % room.order.length
  return { ...room, order, players, turn: order.length ? room.order[before] : '', result: null }
}

/** The next player in line whose phone is there. If none is, it's simply the next one. */
export function nextTurn(room: Room, isHere: (id: string) => boolean): string {
  const from = room.order.indexOf(room.turn) + 1
  const line = room.order.map((_, i) => room.order[(from + i) % room.order.length])
  return line.find(isHere) ?? line[0] ?? ''
}

export const startRound = (room: Room, turn: string): Room => ({ ...room, phase: 'play', round: room.round + 1, turn, song: null, result: null })

/** How many mistakes in a name still count as right: none in a short one, more in a long one. */
const allowed = (length: number): number => (length <= 4 ? 0 : length <= 9 ? 1 : 2)

function apart(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/** Capitals, accents, brackets, "The" and "feat." don't matter. */
const plain = (text: string): string => simple(text.replace(/[\s([]+(feat|ft|featuring)\b.*$/i, ''))

/** The whole artist, and each one of them if there are several, since "Abba" is enough for "ABBA & Friends". */
const artistNames = (artist: string): string[] => [artist, ...artist.split(/\s+(?:&|and|och|x|vs\.?)\s+|\s*[,/]\s*/i)]

/** Null if nothing was written. */
function right(written: string, names: string[]): boolean | null {
  const wanted = plain(written)
  if (!wanted) return written.trim() ? false : null
  return names.some((name) => {
    const real = plain(name)
    return !!real && apart(wanted, real) <= allowed(real.length)
  })
}

export function reveal(room: Room, song: PlayedSong, slot: number | null, said: Said = { artist: '', title: '' }): Room {
  const ok = slot !== null && fits(room.players[room.turn].cards, slot, song.year)
  return { ...room, phase: 'reveal', song, result: { slot, ok, artist: right(said.artist, artistNames(song.artist)), title: right(said.title, [song.title]) } }
}

/** Both the artist and the title were right, whether or not the year was. */
export const named = (result: Result | null): boolean => !!result?.artist && !!result.title

/** Stars a player has. The one whose turn it is gets theirs at the reveal, as with the card. */
export function stars(room: Room, id: string): number {
  const earned = room.phase === 'reveal' && room.turn === id && named(room.result) ? 1 : 0
  return Math.min(MAX_STARS, (room.players[id].stars ?? 0) + earned)
}

/** The artist and title in words, such as "Bara artisten var rätt". Nothing if nothing was written. */
export function namedWords(result: Result): string {
  if (result.artist === null && result.title === null) return ''
  if (result.artist && result.title) return 'Rätt artist och låt'
  if (result.artist) return 'Bara artisten var rätt'
  if (result.title) return 'Bara låten var rätt'
  return 'Fel artist och låt'
}

export const score = (room: Room, id: string): number =>
  room.players[id].cards.length + (room.phase === 'reveal' && room.turn === id && room.result?.ok ? 1 : 0)

/** The one who has reached the goal. Only one player gets each song, so there's never more than one. */
export const winner = (room: Room): string | undefined => room.order.find((id) => score(room, id) >= room.goal)

export const place = (room: Room, id: string): number =>
  1 + room.order.filter((other) => score(room, other) > score(room, id)).length

/** Puts the song on the player's timeline if they were right, once the reveal is over. */
export function settle(room: Room): Room {
  if (room.phase !== 'reveal' || !room.song) return room
  const player = room.players[room.turn]
  const players = player
    ? { ...room.players, [room.turn]: { ...player, cards: room.result?.ok ? insert(player.cards, room.song) : player.cards, stars: stars(room, room.turn) } }
    : room.players
  return { ...room, phase: 'win', players, song: null, result: null }
}

/** "Elsas", but "Mats" stays "Mats". */
export const whose = (name: string): string => (/[sxz]$/i.test(name) ? name : `${name}s`)

export const names = (list: string[]): string =>
  list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} och ${list[list.length - 1]}`
