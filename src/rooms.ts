/** The shared game in Firestore. The big screen owns the room, and each phone owns its name and answer. */

import { collection, deleteDoc, doc, getDoc, onSnapshot, query, runTransaction, serverTimestamp, setDoc, Timestamp, updateDoc, where } from 'firebase/firestore'
import { db } from './firebase'
import type { Room } from './game'

/** Codes are free again after this long. firestore.rules has the same limit. */
const HOURS = 12

export interface SharedRoom extends Room {
  host: string
  /** Tells this game from an older one that had the same code. */
  game: string
}
export interface Joined {
  name: string
  /** Which step the player asked for by pressing the button on their phone, such as "reveal:3". */
  press: string
}
export const step = (room: Room): string => `${room.phase}:${room.round}`

const roomRef = (code: string) => doc(db, 'rooms', code)
const isOld = (created: Timestamp | null) => !!created && Date.now() - created.toMillis() > HOURS * 3600_000

export async function openRoom(host: string, room: Room): Promise<{ code: string; game: string }> {
  const game = crypto.randomUUID()
  for (;;) {
    const code = String(1000 + Math.floor(Math.random() * 9000))
    const free = await runTransaction(db, async (transaction) => {
      const existing = await transaction.get(roomRef(code))
      if (existing.exists() && !isOld(existing.data().created)) return false
      transaction.set(roomRef(code), { ...room, host, game, created: serverTimestamp() })
      return true
    })
    if (free) return { code, game }
  }
}

export const saveRoom = (code: string, room: Room): Promise<void> => updateDoc(roomRef(code), { ...room })

export const closeRoom = (code: string): Promise<void> => deleteDoc(roomRef(code))

export async function findRoom(code: string): Promise<SharedRoom | null> {
  const found = await getDoc(roomRef(code))
  return found.exists() && !isOld(found.data().created) ? (found.data() as SharedRoom) : null
}

export const watchRoom = (code: string, onChange: (room: SharedRoom | null) => void): (() => void) =>
  onSnapshot(roomRef(code), (found) => onChange(found.exists() ? (found.data({ serverTimestamps: 'estimate' }) as SharedRoom) : null))

function watchAll<T>(code: string, game: string, kind: 'players' | 'answers', onChange: (docs: Map<string, T>) => void): () => void {
  const mine = query(collection(db, 'rooms', code, kind), where('game', '==', game))
  return onSnapshot(mine, (found) => onChange(new Map(found.docs.map((entry) => [entry.id, entry.data() as T]))))
}
export const watchPlayers = (code: string, game: string, onChange: (players: Map<string, Joined>) => void) => watchAll(code, game, 'players', onChange)
export const watchAnswers = (code: string, game: string, onChange: (answers: Map<string, { round: number; slot: number }>) => void) =>
  watchAll(code, game, 'answers', onChange)

export const join = (code: string, game: string, me: string, name: string): Promise<void> =>
  setDoc(doc(db, 'rooms', code, 'players', me), { game, name, press: '' })
export const leave = (code: string, me: string): Promise<void> => deleteDoc(doc(db, 'rooms', code, 'players', me))
export const press = (code: string, me: string, room: Room): Promise<void> =>
  updateDoc(doc(db, 'rooms', code, 'players', me), { press: step(room) })

/** Every phone says it's there when a song starts. If it was gone for a while, the others wait for it again. */
export const here = (round: number): string => `here:${round}`
export const sayHere = (code: string, me: string, round: number): Promise<void> =>
  updateDoc(doc(db, 'rooms', code, 'players', me), { press: here(round) })

export const answer = (code: string, game: string, me: string, round: number, slot: number): Promise<void> =>
  setDoc(doc(db, 'rooms', code, 'answers', me), { game, round, slot })
export async function myAnswer(code: string, game: string, me: string, round: number): Promise<number | null> {
  const found = (await getDoc(doc(db, 'rooms', code, 'answers', me))).data()
  return found && found.game === game && found.round === round ? found.slot : null
}
