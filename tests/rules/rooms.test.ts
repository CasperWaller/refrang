import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch } from 'firebase/firestore'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'
import { addPlayer, newRoom, reveal, settle, startRound, type Room } from '../../src/game'

const GAME = '00000000-0000-0000-0000-000000000000'
const playing = startRound(addPlayer(addPlayer(newRoom(10), 'mamma', 'Mamma'), 'elsa', 'Elsa'), 'mamma')
const shown = reveal(playing, { year: 1985, title: 'Låt', artist: 'Någon' }, 1)
const shared = (room: Room, created: unknown = serverTimestamp()) => ({ ...room, host: 'tv', game: GAME, created })

let env: RulesTestEnvironment
const as = (id: string) => env.authenticatedContext(id).firestore()
const put = (room: Room, created = Timestamp.now()) =>
  env.withSecurityRulesDisabled((admin) => setDoc(doc(admin.firestore(), 'rooms/4827'), shared(room, created)))
const player = { game: GAME, name: 'Mamma', press: '' }
const answer = { game: GAME, round: 1, slot: 0, sure: false }

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-refrang', firestore: { rules: readFileSync('firestore.rules', 'utf8') } })
})
beforeEach(() => env.clearFirestore())
afterAll(() => env.cleanup())

describe('rooms', () => {
  it('are opened by the screen that will run them', async () => {
    await assertSucceeds(setDoc(doc(as('tv'), 'rooms/4827'), shared(newRoom(10))))
    await assertFails(setDoc(doc(as('other'), 'rooms/4828'), shared(newRoom(10))))
    await assertFails(setDoc(doc(as('tv'), 'rooms/abcd'), shared(newRoom(10))))
    await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), 'rooms/4829'), shared(newRoom(10))))
  })
  it('can be read with the code, but not listed', async () => {
    await put(playing)
    await assertSucceeds(getDoc(doc(as('mamma'), 'rooms/4827')))
    await assertFails(getDocs(collection(as('mamma'), 'rooms')))
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'rooms/4827')))
  })
  it('are only changed and closed by their own screen', async () => {
    await put(playing)
    await assertSucceeds(updateDoc(doc(as('tv'), 'rooms/4827'), { ...shown }))
    await assertFails(updateDoc(doc(as('mamma'), 'rooms/4827'), { ...shown }))
    await assertFails(updateDoc(doc(as('tv'), 'rooms/4827'), { host: 'mamma' }))
    await assertFails(deleteDoc(doc(as('mamma'), 'rooms/4827')))
    await assertSucceeds(deleteDoc(doc(as('tv'), 'rooms/4827')))
  })
  it('are removed with everything in them', async () => {
    await put(playing)
    await assertSucceeds(setDoc(doc(as('mamma'), 'rooms/4827/players/mamma'), player))
    await assertSucceeds(setDoc(doc(as('mamma'), 'rooms/4827/answers/mamma'), answer))
    const remove = (id: string) => {
      const db = as(id)
      const batch = writeBatch(db)
      for (const path of ['rooms/4827/players/mamma', 'rooms/4827/answers/mamma', 'rooms/4827']) batch.delete(doc(db, path))
      return batch.commit()
    }
    await assertFails(remove('elsa'))
    await assertSucceeds(remove('tv'))
  })
  it('show who was right about the artist and the title, and the stars, at the reveal', async () => {
    await put(playing)
    const right = reveal(playing, { year: 1985, title: 'Låt', artist: 'Någon' }, 1, { artist: 'Någon', title: 'Låt' })
    await assertSucceeds(updateDoc(doc(as('tv'), 'rooms/4827'), { ...right }))
    await assertFails(updateDoc(doc(as('tv'), 'rooms/4827'), { result: { ...right.result, extra: 1, more: 2 } }))
    await assertSucceeds(updateDoc(doc(as('tv'), 'rooms/4827'), { ...settle(right) }))
  })
  it('never carry the song while it is playing', async () => {
    await put(playing)
    await assertFails(updateDoc(doc(as('tv'), 'rooms/4827'), { song: shown.song }))
  })
  it('can be taken over only when they are old', async () => {
    await put(playing)
    const mine = { ...shared(newRoom(10)), host: 'other' }
    await assertFails(setDoc(doc(as('other'), 'rooms/4827'), mine))
    await put(playing, Timestamp.fromMillis(Date.now() - 13 * 3600_000))
    await assertSucceeds(setDoc(doc(as('other'), 'rooms/4827'), mine))
  })
})

describe('expiry', () => {
  const hours = (n: number) => Timestamp.fromMillis(Date.now() + n * 3600_000)
  const open = (expires?: unknown) => setDoc(doc(as('tv'), 'rooms/4827'), { ...shared(newRoom(10)), ...(expires === undefined ? {} : { expires }) })
  it('is optional on a room, so a game that was open at the release still works', async () => {
    await assertSucceeds(open())
  })
  it('on a room may be at most two days away', async () => {
    await assertSucceeds(open(hours(47)))
    await assertFails(open(hours(49)))
    await assertFails(open(hours(24 * 365)))
    await assertFails(open('tomorrow'))
  })
  it('cannot be moved on an open room', async () => {
    await open(hours(47))
    await assertFails(updateDoc(doc(as('tv'), 'rooms/4827'), { expires: hours(48) }))
  })
  it('on players and answers is the same as on their room', async () => {
    const expires = hours(47)
    await env.withSecurityRulesDisabled((admin) => setDoc(doc(admin.firestore(), 'rooms/4827'), { ...shared(playing, Timestamp.now()), expires }))
    await assertSucceeds(setDoc(doc(as('mamma'), 'rooms/4827/players/mamma'), { ...player, expires }))
    await assertSucceeds(setDoc(doc(as('mamma'), 'rooms/4827/answers/mamma'), { ...answer, expires }))
    await assertFails(setDoc(doc(as('elsa'), 'rooms/4827/players/elsa'), { ...player, expires: hours(24 * 365) }))
    await assertFails(setDoc(doc(as('mamma'), 'rooms/4827/answers/mamma'), { ...answer, expires: hours(24 * 365) }))
  })
  it('is missing from players in a room that has none', async () => {
    await put(playing)
    await assertSucceeds(setDoc(doc(as('mamma'), 'rooms/4827/players/mamma'), player))
    await assertFails(setDoc(doc(as('mamma'), 'rooms/4827/players/mamma'), { ...player, expires: hours(47) }))
  })
  it('lets a new screen remove what is left from an older game with the same code', async () => {
    await put(playing, Timestamp.fromMillis(Date.now() - 13 * 3600_000))
    await assertSucceeds(setDoc(doc(as('mamma'), 'rooms/4827/players/mamma'), player))
    await assertSucceeds(setDoc(doc(as('other'), 'rooms/4827'), { ...shared(newRoom(10)), host: 'other', game: 'f'.repeat(36) }))
    const older = query(collection(as('other'), 'rooms/4827/players'), where('game', '!=', 'f'.repeat(36)))
    const found = await assertSucceeds(getDocs(older))
    await assertSucceeds(deleteDoc(found.docs[0].ref))
  })
})

describe('players', () => {
  beforeEach(() => put(playing))
  it('write only their own name', async () => {
    await assertSucceeds(setDoc(doc(as('mamma'), 'rooms/4827/players/mamma'), player))
    await assertSucceeds(updateDoc(doc(as('mamma'), 'rooms/4827/players/mamma'), { press: 'reveal:1' }))
    await assertFails(setDoc(doc(as('elsa'), 'rooms/4827/players/mamma'), player))
    await assertFails(setDoc(doc(as('mamma'), 'rooms/4827/players/mamma'), { ...player, name: 'M'.repeat(13) }))
    await assertFails(setDoc(doc(as('mamma'), 'rooms/4827/players/mamma'), { ...player, name: '' }))
    await assertFails(setDoc(doc(as('mamma'), 'rooms/4827/players/mamma'), { ...player, extra: 1 }))
    await assertFails(setDoc(doc(as('mamma'), 'rooms/4827/players/mamma'), { ...player, game: 'old' }))
  })
  it('are listed only for the screen, and can leave', async () => {
    await assertSucceeds(setDoc(doc(as('mamma'), 'rooms/4827/players/mamma'), player))
    const all = (id: string) => getDocs(query(collection(as(id), 'rooms/4827/players'), where('game', '==', GAME)))
    await assertSucceeds(all('tv'))
    await assertFails(all('elsa'))
    await assertFails(deleteDoc(doc(as('elsa'), 'rooms/4827/players/mamma')))
    await assertSucceeds(deleteDoc(doc(as('mamma'), 'rooms/4827/players/mamma')))
  })
})

describe('answers', () => {
  beforeEach(() => put(playing))
  it('are secret to everyone but the screen', async () => {
    await assertSucceeds(setDoc(doc(as('mamma'), 'rooms/4827/answers/mamma'), answer))
    await assertSucceeds(getDoc(doc(as('mamma'), 'rooms/4827/answers/mamma')))
    await assertFails(getDoc(doc(as('elsa'), 'rooms/4827/answers/mamma')))
    await assertSucceeds(getDocs(query(collection(as('tv'), 'rooms/4827/answers'), where('game', '==', GAME))))
    await assertFails(getDocs(query(collection(as('elsa'), 'rooms/4827/answers'), where('game', '==', GAME))))
  })
  it('come only from the player whose turn it is', async () => {
    await assertFails(setDoc(doc(as('elsa'), 'rooms/4827/answers/elsa'), answer))
    await put({ ...playing, turn: 'elsa' })
    await assertSucceeds(setDoc(doc(as('elsa'), 'rooms/4827/answers/elsa'), answer))
    await assertSucceeds(setDoc(doc(as('elsa'), 'rooms/4827/answers/elsa'), { ...answer, slot: 1, sure: true }))
    await assertFails(setDoc(doc(as('mamma'), 'rooms/4827/answers/mamma'), answer))
  })
  it('are for yourself, for this round, and from someone in the game', async () => {
    await assertFails(setDoc(doc(as('elsa'), 'rooms/4827/answers/mamma'), answer))
    await assertFails(setDoc(doc(as('mamma'), 'rooms/4827/answers/mamma'), { ...answer, round: 2 }))
    await assertFails(setDoc(doc(as('mamma'), 'rooms/4827/answers/mamma'), { ...answer, slot: 99 }))
    await assertFails(setDoc(doc(as('stranger'), 'rooms/4827/answers/stranger'), answer))
  })
  it('can carry what was written for the artist and the title, but not much of it', async () => {
    await assertSucceeds(setDoc(doc(as('mamma'), 'rooms/4827/answers/mamma'), { ...answer, artist: 'ABBA', title: 'Dancing Queen' }))
    await assertSucceeds(setDoc(doc(as('mamma'), 'rooms/4827/answers/mamma'), { ...answer, title: 'T'.repeat(60) }))
    await assertFails(setDoc(doc(as('mamma'), 'rooms/4827/answers/mamma'), { ...answer, artist: 'A'.repeat(61) }))
    await assertFails(setDoc(doc(as('mamma'), 'rooms/4827/answers/mamma'), { ...answer, title: 5 }))
    await assertFails(setDoc(doc(as('mamma'), 'rooms/4827/answers/mamma'), { ...answer, extra: 'x' }))
  })
  it('cannot change once the year is shown', async () => {
    await put(shown)
    await assertFails(setDoc(doc(as('mamma'), 'rooms/4827/answers/mamma'), answer))
  })
})
