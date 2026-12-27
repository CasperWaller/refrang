import { describe, expect, it } from 'vitest'
import { pick, simple } from '../src/apple'
import { allowed, DEFAULTS, draw, songKey, toSongs, unplayed, type SongRow } from '../src/deck'
import rows from '../src/songs.json'

const songs = toSongs(rows as SongRow[])

describe('the song list', () => {
  it('is large, and every song has a year, a title and an artist', () => {
    expect(songs.length).toBeGreaterThan(2000)
    for (const song of songs) {
      expect(song.year).toBeGreaterThanOrEqual(1950)
      expect(song.year).toBeLessThanOrEqual(2026)
      expect(song.title && song.artist).toBeTruthy()
    }
  })
  it('has no doubles', () => {
    const seen = songs.map((song) => `${simple(song.artist)}|${simple(song.title) || song.title}`)
    expect(seen.filter((key, i) => seen.indexOf(key) !== i)).toEqual([])
  })
  it('has enough songs for every setting', () => {
    for (const swedish of ['mix', 'without', 'only'] as const)
      for (const from of [1950, 1960, 1970, 1980, 1990, 2000]) expect(allowed(songs, { ...DEFAULTS, swedish, from }).length).toBeGreaterThan(100)
  })
})

describe('drawing songs', () => {
  it('gives different songs from all over the years', () => {
    const drawn = draw(songs, 200)
    expect(new Set(drawn.map(songKey)).size).toBe(200)
    expect(new Set(drawn.map((song) => Math.floor(song.year / 10))).size).toBeGreaterThanOrEqual(7)
  })
  it('stops when there are no more', () => {
    expect(draw(songs.slice(0, 5), 40)).toHaveLength(5)
  })
  it('skips songs already played, until too few are left', () => {
    const few = songs.slice(0, 50)
    expect(unplayed(few, new Set(few.slice(0, 5).map(songKey)), 40)).toHaveLength(45)
    expect(unplayed(few, new Set(few.slice(0, 20).map(songKey)), 40)).toHaveLength(50)
  })
})

describe('choosing a recording', () => {
  const track = (trackName: string, artistName: string, collectionName = 'Album') => ({ trackName, artistName, collectionName, previewUrl: `${trackName}/${artistName}` })
  it('takes the original, not a cover, a live or a remixed one', () => {
    const wanted = { title: 'Believe', artist: 'Cher' }
    const found = pick(wanted, [track('Believe', 'Karaoke Stars'), track('Believe (Live)', 'Cher'), track('Believe (Club Remix)', 'Cher'), track('Believe', 'Cher', 'Live in Las Vegas'), track('Believe', 'Cher')])
    expect(found?.collectionName).toBe('Album')
    expect(found?.trackName).toBe('Believe')
  })
  it('accepts featured artists, accents and remasters', () => {
    expect(pick({ title: 'Crazy in Love', artist: 'Beyoncé' }, [track('Crazy In Love (feat. JAY-Z)', 'Beyonce')])).toBeTruthy()
    expect(pick({ title: 'Waterloo', artist: 'ABBA' }, [track('Waterloo - Remastered', 'ABBA')])).toBeTruthy()
  })
  it('finds nothing rather than the wrong song', () => {
    expect(pick({ title: 'Hello', artist: 'Adele' }, [track('Hello', 'Lionel Richie'), track('Someone Like You', 'Adele')])).toBeUndefined()
  })
})
