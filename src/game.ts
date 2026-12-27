/** The rules of the game, without any screen, sound or network. */

export const MAX_PLAYERS = 10
export const MAX_NAME = 12
/** How long everyone has to guess. */
export const SECONDS = 30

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
}
export interface Result {
  /** Where the player put the song, or null if no answer came in time. */
  slot: number | null
  ok: boolean
}
export type Phase = 'lobby' | 'play' | 'reveal' | 'win'

/** What the big screen shares with every phone. The song is only in here once the year is revealed. */
export interface Room {
  phase: Phase
  round: number
  goal: number
  /** Time is up, so phones send in the answer they have. */
  closing: boolean
  order: string[]
  players: Record<string, Player>
  song: PlayedSong | null
  results: Record<string, Result>
}

export const newRoom = (goal: number): Room => ({
  phase: 'lobby', round: 0, goal, closing: false, order: [], players: {}, song: null, results: {},
})

/** A slot is the number of cards before the song. Two songs from the same year can go in either order. */
export const fits = (cards: Card[], slot: number, year: number): boolean =>
  slot >= 0 && slot <= cards.length && (slot === 0 || cards[slot - 1].year <= year) && (slot === cards.length || year <= cards[slot].year)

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

/** Adds someone, also in the middle of a game. Two people with the same name get a number. */
export function addPlayer(room: Room, id: string, name: string, first: Card[]): Room {
  if (room.players[id] || room.order.length >= MAX_PLAYERS) return room
  const taken = new Set(room.order.map((other) => room.players[other].name))
  let unique = name
  for (let n = 2; taken.has(unique); n++) unique = `${name.slice(0, MAX_NAME - 2)} ${n}`
  return { ...room, order: [...room.order, id], players: { ...room.players, [id]: { name: unique, cards: first } } }
}

export function removePlayer(room: Room, id: string): Room {
  const { [id]: _gone, ...players } = room.players
  const { [id]: _result, ...results } = room.results
  return { ...room, order: room.order.filter((other) => other !== id), players, results }
}

export function reveal(room: Room, song: PlayedSong, answers: Record<string, number>): Room {
  const results = Object.fromEntries(room.order.map((id) => {
    const slot = answers[id] ?? null
    return [id, { slot, ok: slot !== null && fits(room.players[id].cards, slot, song.year) }]
  }))
  return { ...room, phase: 'reveal', closing: false, song, results }
}

export const score = (room: Room, id: string): number =>
  room.players[id].cards.length + (room.phase === 'reveal' && room.results[id]?.ok ? 1 : 0)

/** Everyone who reached the goal. More than one when they get there on the same song. */
export const winners = (room: Room): string[] => room.order.filter((id) => score(room, id) >= room.goal)

export const place = (room: Room, id: string): number =>
  1 + room.order.filter((other) => score(room, other) > score(room, id)).length

/** Gives everyone who was right their card, once the reveal is over. */
export function settle(room: Room): Room {
  if (room.phase !== 'reveal' || !room.song) return room
  const song = room.song
  const players = Object.fromEntries(room.order.map((id) => {
    const player = room.players[id]
    return [id, room.results[id]?.ok ? { ...player, cards: insert(player.cards, song) } : player]
  }))
  return { ...room, phase: 'win', players, song: null, results: {} }
}

export const startRound = (room: Room): Room => ({ ...room, phase: 'play', round: room.round + 1, closing: false, song: null, results: {} })

export const names = (list: string[]): string =>
  list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} och ${list[list.length - 1]}`
