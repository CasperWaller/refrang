/** The shared game in Firestore. The big screen owns the room, and each phone owns its name and answer. */

import { collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, query, runTransaction, serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch } from 'firebase/firestore'
import { db } from './firebase'
import type { Room } from './game'

/** Codes are free again after this long. firestore.rules has the same limit. */
export const HOURS = 12
/** Firestore removes everything in a game this long after it was opened, even if nobody ends it. The rules cap it at 48. */
const KEEP_HOURS = 47

export interface SharedRoom extends Room {
  host: string
  /** Tells this game from an older one that had the same code. */
  game: string
  /** When Firestore's TTL removes the room, and the players and answers in it. Games from before it was added don't have it. */
  expires?: Timestamp
}
export interface Joined {
  name: string
  /** Which step the player asked for by pressing the button on their phone, such as "reveal:3". */
  press: string
}
export interface Answer {
  round: number
  slot: number
  /** False while the player is still moving the card, so the big screen can show it. */
  sure: boolean
  /** What the player wrote for the artist and the title, if anything. Only the big screen can read it. */
  artist?: string
  title?: string
}
export const step = (room: Room): string => `${room.phase}:${room.round}`

const roomRef = (code: string) => doc(db, 'rooms', code)
const isOld = (created: Timestamp | null) => !!created && Date.now() - created.toMillis() > HOURS * 3600_000

/** What a player or answer needs to go away with its room. */
const goesWith = (room: SharedRoom): { expires?: Timestamp } => (room.expires ? { expires: room.expires } : {})

export async function openRoom(host: string, room: Room): Promise<{ code: string; game: string }> {
  const game = crypto.randomUUID()
  const expires = Timestamp.fromMillis(Date.now() + KEEP_HOURS * 3600_000)
  for (;;) {
    const code = String(1000 + Math.floor(Math.random() * 9000))
    const taken = await runTransaction(db, async (transaction) => {
      const existing = await transaction.get(roomRef(code))
      if (existing.exists() && !isOld(existing.data().created)) return null
      transaction.set(roomRef(code), { ...room, host, game, created: serverTimestamp(), expires })
      return { replaced: existing.exists() }
    })
    if (!taken) continue
    // The old game's names and answers are still under the code, and now this screen is allowed to remove them.
    if (taken.replaced) await forgetOlder(code, game).catch(() => {})
    return { code, game }
  }
}

async function forgetOlder(code: string, game: string): Promise<void> {
  const inside = await Promise.all(['players', 'answers'].map((kind) => getDocs(query(collection(db, 'rooms', code, kind), where('game', '!=', game)))))
  const batch = writeBatch(db)
  inside.flatMap((found) => found.docs).forEach((entry) => batch.delete(entry.ref))
  await batch.commit()
}

export const saveRoom = (code: string, room: Room): Promise<void> => updateDoc(roomRef(code), { ...room })

/** Removes everything about the game, so no names are left in the database. */
export async function closeRoom(code: string): Promise<void> {
  const inside = await Promise.all(['players', 'answers'].map((kind) => getDocs(collection(db, 'rooms', code, kind))))
  const batch = writeBatch(db)
  inside.flatMap((found) => found.docs).forEach((entry) => batch.delete(entry.ref))
  batch.delete(roomRef(code))
  await batch.commit()
}

export async function findRoom(code: string): Promise<SharedRoom | null> {
  const found = await getDoc(roomRef(code))
  return found.exists() && !isOld(found.data().created) ? (found.data() as SharedRoom) : null
}

export const watchRoom = (code: string, onChange: (room: SharedRoom | null) => void): (() => void) =>
  onSnapshot(roomRef(code), (found) => {
    // Without internet "nothing there" only means nothing is known yet.
    if (!found.exists() && found.metadata.fromCache) return
    onChange(found.exists() ? (found.data({ serverTimestamps: 'estimate' }) as SharedRoom) : null)
  })

function watchAll<T>(code: string, game: string, kind: 'players' | 'answers', onChange: (docs: Map<string, T>) => void): () => void {
  const mine = query(collection(db, 'rooms', code, kind), where('game', '==', game))
  return onSnapshot(mine, (found) => {
    if (found.empty && found.metadata.fromCache) return
    onChange(new Map(found.docs.map((entry) => [entry.id, entry.data() as T])))
  })
}
export const watchPlayers = (code: string, game: string, onChange: (players: Map<string, Joined>) => void) => watchAll(code, game, 'players', onChange)
export const watchAnswers = (code: string, game: string, onChange: (answers: Map<string, Answer>) => void) =>
  watchAll(code, game, 'answers', onChange)

export const join = (code: string, room: SharedRoom, me: string, name: string): Promise<void> =>
  setDoc(doc(db, 'rooms', code, 'players', me), { game: room.game, name, press: '', ...goesWith(room) })
export const leave = (code: string, me: string): Promise<void> => deleteDoc(doc(db, 'rooms', code, 'players', me))
export const press = (code: string, me: string, room: Room): Promise<void> =>
  updateDoc(doc(db, 'rooms', code, 'players', me), { press: step(room) })

/** Every phone says it's there when a song starts. The ones that don't are skipped until they do. */
export const here = (round: number): string => `here:${round}`
export const sayHere = (code: string, me: string, round: number): Promise<void> =>
  updateDoc(doc(db, 'rooms', code, 'players', me), { press: here(round) })

export const answer = (code: string, room: SharedRoom, me: string, now: Answer): Promise<void> =>
  setDoc(doc(db, 'rooms', code, 'answers', me), { game: room.game, ...now, ...goesWith(room) })
export async function myAnswer(code: string, game: string, me: string, round: number): Promise<Answer | null> {
  const found = (await getDoc(doc(db, 'rooms', code, 'answers', me))).data()
  return found && found.game === game && found.round === round ? (found as Answer) : null
}
