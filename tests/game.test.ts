import { describe, expect, it } from 'vitest'
import { addPlayer, fits, guess, insert, MAX_PLAYERS, MAX_STARS, named, namedWords, names, newRoom, nextTurn, place, removePlayer, reveal, rightSlot, score, settle, stars, startRound, whose, winner, type Room, type Said } from '../src/game'

const card = (year: number) => ({ year, title: String(year) })
const line = [card(1970), card(1985), card(1985), card(2001)]
const song = (year: number) => ({ year, title: 'Låt', artist: 'Någon' })
const table = (goal = 10): Room => {
  const room = ['a', 'b', 'c'].reduce((all, id) => addPlayer(all, id, id.toUpperCase()), newRoom(goal))
  return startRound({ ...room, players: Object.fromEntries(room.order.map((id) => [id, { ...room.players[id], cards: line }])) }, 'a')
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

const everyone = () => true

describe('a turn', () => {
  it('gives the song to the player whose turn it is if they were right, once', () => {
    const shown = reveal(table(), song(1980), 1)
    expect(shown.result).toEqual({ slot: 1, ok: true, artist: null, title: null })
    expect(['a', 'b', 'c'].map((id) => score(shown, id))).toEqual([5, 4, 4])
    const after = settle(shown)
    expect(['a', 'b', 'c'].map((id) => score(after, id))).toEqual([5, 4, 4])
    expect(settle(after)).toBe(after)
  })
  it('gives the song to nobody if they were wrong or too late', () => {
    for (const slot of [0, null]) expect(['a', 'b', 'c'].map((id) => score(settle(reveal(table(), song(1980), slot)), id))).toEqual([4, 4, 4])
  })
  it('never shares the song before the year is shown', () => {
    const next = startRound(settle(reveal(table(), song(1980), 1)), 'b')
    expect(next.song).toBeNull()
    expect(JSON.stringify(next)).not.toContain('Någon')
  })
  it('goes round in the order people joined', () => {
    let room = table()
    const turns = Array.from({ length: 7 }, () => (room = startRound(room, nextTurn(room, everyone))).turn)
    expect(turns.join('')).toBe('bcabcab')
  })
  it('skips phones that are gone, unless they all are', () => {
    expect(nextTurn(table(), (id) => id !== 'b')).toBe('c')
    expect(nextTurn(table(), (id) => id === 'a')).toBe('a')
    expect(nextTurn(table(), () => false)).toBe('b')
  })
  it('goes on to the right player when someone leaves', () => {
    const leaves = (turn: string, id: string) => nextTurn(removePlayer({ ...table(), turn }, id), everyone)
    expect(['a', 'b', 'c'].map((id) => leaves(id, id)).join('')).toBe('bca')
    expect(leaves('a', 'b')).toBe('c')
    expect(leaves('b', 'a')).toBe('c')
  })
  it('ends the game when someone reaches the goal, and only one can win', () => {
    const shown = reveal(table(5), song(1980), 1)
    expect(winner(shown)).toBe('a')
    expect(winner(settle(shown))).toBe('a')
    expect(['a', 'b', 'c'].map((id) => place(shown, id))).toEqual([1, 2, 2])
    expect(winner(reveal(table(5), song(1980), 0))).toBeUndefined()
  })
})

describe('people', () => {
  it('get a number when the name is taken, and never more than the limit', () => {
    let room = newRoom(10)
    for (let i = 0; i < MAX_PLAYERS + 3; i++) room = addPlayer(room, `id${i}`, 'Alexandrina')
    expect(room.order).toHaveLength(MAX_PLAYERS)
    const all = room.order.map((id) => room.players[id].name)
    expect(new Set(all).size).toBe(MAX_PLAYERS)
    expect(all.every((name) => name.length <= 13)).toBe(true)
  })
  it('cannot join once the game has started', () => {
    for (const room of [table(), reveal(table(), song(1980), 1), settle(reveal(table(5), song(1980), 1))]) expect(addPlayer(room, 'd', 'Sen')).toBe(room)
  })
  it('can leave, also when it is their turn', () => {
    const room = removePlayer(reveal(table(), song(1980), 1), 'a')
    expect(room.order).toEqual(['b', 'c'])
    expect(room.result).toBeNull()
    expect(settle(room).players.c.cards).toHaveLength(4)
    expect(removePlayer(removePlayer(room, 'b'), 'c').turn).toBe('')
  })
  it('are listed the way you say it', () => {
    expect([names([]), names(['Mamma']), names(['Mamma', 'Pappa']), names(['Mamma', 'Pappa', 'Elsa'])]).toEqual(['', 'Mamma', 'Mamma och Pappa', 'Mamma, Pappa och Elsa'])
    expect(['Elsa', 'Mats', 'Alex'].map(whose)).toEqual(['Elsas', 'Mats', 'Alex'])
  })
})

describe('guessing the artist and the title', () => {
  const abba = { year: 1976, title: 'Dancing Queen', artist: 'ABBA' }
  const check = (said: Partial<Said>, played = abba) => reveal(table(), played, 1, { artist: '', title: '', ...said }).result!
  it('ignores capitals, accents, brackets, "The" and "feat."', () => {
    expect(check({ artist: 'abba', title: 'DANCING QUEEN' })).toMatchObject({ artist: true, title: true })
    expect(check({ artist: 'Beatles', title: 'Café' }, { year: 1970, title: 'Cafe (Remastered)', artist: 'The Beatles' })).toMatchObject({ artist: true, title: true })
    expect(check({ artist: 'Mark Ronson', title: 'Uptown Funk' }, { year: 2014, title: 'Uptown Funk (feat. Bruno Mars)', artist: 'Mark Ronson feat. Bruno Mars' })).toMatchObject({ artist: true, title: true })
    expect(check({ title: 'Uptown Funk' }, { year: 2014, title: 'Uptown Funk feat. Bruno Mars', artist: 'Mark Ronson' }).title).toBe(true)
  })
  it('takes one of several artists, or all of them', () => {
    const duo = { year: 1986, title: 'Take My Breath Away', artist: 'Giorgio Moroder & Berlin' }
    expect(check({ artist: 'Berlin' }, duo).artist).toBe(true)
    expect(check({ artist: 'Giorgio Moroder and Berlin' }, duo).artist).toBe(true)
    expect(check({ artist: 'Madonna' }, duo).artist).toBe(false)
  })
  it('allows a small spelling mistake in a long name, and none in a short one', () => {
    expect(check({ title: 'Dancin Queen' }).title).toBe(true)
    expect(check({ title: 'Dancing Queene' }).title).toBe(true)
    expect(check({ title: 'Dancing Quin' }).title).toBe(true)
    expect(check({ title: 'Dancing Duck' }).title).toBe(false)
    expect(check({ artist: 'ABBO' }).artist).toBe(false)
    expect(check({ artist: 'Abbe', title: 'Dancing Queen' }).artist).toBe(false)
  })
  it('is wrong for something else, and nothing if nothing is written', () => {
    expect(check({ artist: 'Queen', title: 'Dancing' })).toMatchObject({ artist: false, title: false })
    expect(check({})).toMatchObject({ artist: null, title: null })
    expect(check({ artist: '   ' }).artist).toBeNull()
    expect(check({ artist: '???' }).artist).toBe(false)
  })
  it('gives one star for both right, whether or not the year was', () => {
    for (const slot of [1, 0]) {
      const shown = reveal(table(), abba, slot, { artist: 'ABBA', title: 'Dancing Queen' })
      expect(named(shown.result)).toBe(true)
      expect(stars(shown, 'a')).toBe(1)
      expect(stars(shown, 'b')).toBe(0)
      expect(settle(shown).players.a.stars).toBe(1)
    }
  })
  it('gives no star for only one of them, or for none', () => {
    for (const said of [{ artist: 'ABBA' }, { title: 'Dancing Queen' }, {}, { artist: 'ABBA', title: 'Waterloo' }]) {
      const shown = reveal(table(), abba, 1, { artist: '', title: '', ...said })
      expect(stars(shown, 'a')).toBe(0)
      expect(settle(shown).players.a.stars).toBe(0)
    }
  })
  it('never gives more than the most a player can hold', () => {
    let room = table()
    for (let i = 0; i < MAX_STARS + 2; i++) room = startRound(settle(reveal(room, abba, 0, { artist: 'ABBA', title: 'Dancing Queen' })), 'a')
    expect(room.players.a.stars).toBe(MAX_STARS)
  })
  it('counts stars from before they were saved as none', () => {
    const { stars: _gone, ...old } = table().players.a
    const room = { ...table(), players: { ...table().players, a: old } }
    expect(stars(room, 'a')).toBe(0)
    expect(settle(reveal(room, abba, 1, { artist: 'ABBA', title: 'Dancing Queen' })).players.a.stars).toBe(1)
  })
  it('says how it went', () => {
    const words = (said: Partial<Said>) => namedWords(check(said))
    expect(words({ artist: 'ABBA', title: 'Dancing Queen' })).toBe('Rätt artist och låt')
    expect(words({ artist: 'ABBA' })).toBe('Bara artisten var rätt')
    expect(words({ title: 'Dancing Queen' })).toBe('Bara låten var rätt')
    expect(words({ artist: 'Queen' })).toBe('Fel artist och låt')
    expect(words({})).toBe('')
  })
  it('keeps the answer out of the room until the reveal', () => {
    const next = startRound(settle(reveal(table(), abba, 0, { artist: 'ABBA', title: 'Dancing Queen' })), 'b')
    expect(next.result).toBeNull()
    expect(JSON.stringify(next)).not.toContain('Dancing')
  })
})
