import { describe, expect, it } from 'vitest'
import { addPlayer, fits, guess, insert, MAX_PLAYERS, names, newRoom, place, removePlayer, reveal, rightSlot, score, settle, startRound, winners, type Room } from '../src/game'

const card = (year: number) => ({ year, title: String(year) })
const line = [card(1970), card(1985), card(1985), card(2001)]
const song = (year: number) => ({ year, title: 'Låt', artist: 'Någon' })
const table = (goal = 10): Room => {
  const room = ['a', 'b', 'c'].reduce((all, id) => addPlayer(all, id, id.toUpperCase(), line), newRoom(goal))
  return startRound(room)
}

describe('placing a song', () => {
  it('is right between the years around it, and at both ends', () => {
    expect(fits(line, 1, 1980)).toBe(true)
    expect(fits(line, 0, 1960)).toBe(true)
    expect(fits(line, 4, 2020)).toBe(true)
    expect(fits([], 0, 1999)).toBe(true)
  })
  it('is wrong anywhere else', () => {
    expect(fits(line, 0, 1980)).toBe(false)
    expect(fits(line, 4, 1980)).toBe(false)
    expect(fits(line, 5, 2020)).toBe(false)
    expect(fits(line, -1, 1960)).toBe(false)
  })
  it('counts either side of a song from the same year', () => {
    expect([1, 2, 3].every((slot) => fits(line, slot, 1985))).toBe(true)
    expect(fits(line, 0, 1985)).toBe(false)
    expect(fits(line, 4, 1985)).toBe(false)
  })
  it('always accepts the slot shown as right, and keeps the line in order', () => {
    for (let year = 1950; year <= 2025; year++) {
      expect(fits(line, rightSlot(line, year), year)).toBe(true)
      const years = insert(line, card(year)).map((one) => one.year)
      expect(years).toEqual([...years].sort((x, y) => x - y))
    }
  })
})

describe('the guess in words', () => {
  it('says which years the song is between', () => {
    expect([0, 1, 2, 3, 4].map((slot) => guess(line, slot))).toEqual(['före 1970', 'mellan 1970 och 1985', '1985', 'mellan 1985 och 2001', 'efter 2001'])
  })
})

describe('a round', () => {
  it('gives the song to everyone who was right, once', () => {
    const shown = reveal(table(), song(1980), { a: 1, b: 0 })
    expect(shown.results).toEqual({ a: { slot: 1, ok: true }, b: { slot: 0, ok: false }, c: { slot: null, ok: false } })
    expect(['a', 'b', 'c'].map((id) => score(shown, id))).toEqual([5, 4, 4])
    const after = settle(shown)
    expect(['a', 'b', 'c'].map((id) => score(after, id))).toEqual([5, 4, 4])
    expect(settle(after)).toBe(after)
  })
  it('never shares the song before the year is shown', () => {
    const next = startRound(settle(reveal(table(), song(1980), { a: 1 })))
    expect(next.song).toBeNull()
    expect(JSON.stringify(next)).not.toContain('Någon')
  })
  it('lets several people win on the same song', () => {
    const shown = reveal(table(5), song(1980), { a: 1, b: 1, c: 0 })
    expect(winners(shown)).toEqual(['a', 'b'])
    expect(winners(settle(shown))).toEqual(['a', 'b'])
    expect(place(shown, 'c')).toBe(3)
  })
})

describe('people', () => {
  it('get a number when the name is taken, and never more than the limit', () => {
    let room = newRoom(10)
    for (let i = 0; i < MAX_PLAYERS + 3; i++) room = addPlayer(room, `id${i}`, 'Alexandrina', [])
    expect(room.order).toHaveLength(MAX_PLAYERS)
    const all = room.order.map((id) => room.players[id].name)
    expect(new Set(all).size).toBe(MAX_PLAYERS)
    expect(all.every((name) => name.length <= 13)).toBe(true)
  })
  it('can leave in the middle of a round', () => {
    const room = removePlayer(table(), 'b')
    expect(room.order).toEqual(['a', 'c'])
    expect(Object.keys(reveal(room, song(1980), { b: 1 }).results)).toEqual(['a', 'c'])
  })
  it('are listed the way you say it', () => {
    expect([names([]), names(['Mamma']), names(['Mamma', 'Pappa']), names(['Mamma', 'Pappa', 'Elsa'])]).toEqual(['', 'Mamma', 'Mamma och Pappa', 'Mamma, Pappa och Elsa'])
  })
})
