// Asks Wikipedia when each song in the game came out itself, as a single, and not the album it's on.
// Saves the answers in data/.years.json. Can be stopped and started again.
import fs from 'node:fs'
import { load, norm, wait, key } from './lib.mjs'

const OUT = 'data/.years.json'
const done = load(OUT)
const songs = JSON.parse(fs.readFileSync('src/songs.json', 'utf8')).map(([year, title, artist, swedish]) => ({ year, title, artist, swedish }))
const PAGES = 'data/.pages.json'
const links = load(PAGES)
const UA = { 'User-Agent': 'song-year-check/1.0' }
const WIKIS = {
  en: { box: /\{\{\s*Infobox (song|single|musical composition)/gi, artist: ['artist', 'name_artist'], date: ['released', 'release_date'], guess: (s) => [`${s.title} (song)`, `${s.title} (${s.artist} song)`] },
  sv: { box: /\{\{\s*(Infobox singel|Infobox musiksingel|Musiksingelfakta|Singelfakta|Låtfakta|Infobox låt|Infobox sång)/gi, artist: ['artist', 'artist/grupp', 'av'], date: ['släppt', 'utgiven', 'utgivning', 'utgivningsdatum', 'released', 'datum'], guess: (s) => [s.title, `${s.title} (låt)`, `${s.title} (sång)`] },
}

/** Which Wikipedia page each song has, according to Wikidata. */
async function findPages(batch) {
  const literal = (text, language) => `"${text.replace(/["\\]/g, '')}"@${language}`
  const names = (title) => [...new Set([title, title.replace(/\s*\(.*?\)\s*/g, ' ').trim(), title.replace(/'/g, '’')])]
  const query = `SELECT DISTINCT ?t ?pl ?en ?sv WHERE { VALUES ?t { ${batch.flatMap((s) => names(s.title).flatMap((t) => ['en', 'sv', 'mul'].map((l) => literal(t, l)))).join(' ')} } ?s rdfs:label ?t; wdt:P175 ?p. ?p rdfs:label ?pl. FILTER(LANG(?pl) IN ("en","mul","sv")) OPTIONAL { ?a schema:about ?s; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?en } OPTIONAL { ?b schema:about ?s; schema:isPartOf <https://sv.wikipedia.org/>; schema:name ?sv } }`
  for (let i = 0; i < 4; i++) {
    const res = await fetch('https://query.wikidata.org/sparql?format=json', { method: 'POST', signal: AbortSignal.timeout(60000), headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' }, body: new URLSearchParams({ query }) }).catch(() => null)
    if (res?.ok) {
      const rows = (await res.json()).results.bindings
      for (const song of batch) {
        const mine = rows.filter((row) => norm(row.t.value.replace('’', "'")) === norm(song.title) && (norm(row.pl.value).includes(norm(song.artist)) || norm(song.artist).includes(norm(row.pl.value) || '-')))
        links[key(song)] = Object.fromEntries(['en', 'sv'].map((l) => [l, [...new Set(mine.map((row) => row[l]?.value).filter(Boolean))]]))
      }
      fs.writeFileSync(PAGES, JSON.stringify(links))
      return
    }
    await wait(5000)
  }
}

/** Splits a template into its parameters, without being fooled by the templates and links inside it. */
function parameters(text, start) {
  const found = {}
  let depth = 0, part = ''
  const add = () => { const at = part.indexOf('='); if (at > 0) found[part.slice(0, at).trim().toLowerCase()] ??= part.slice(at + 1).trim() }
  for (let i = start; i < text.length; i++) {
    const two = text.slice(i, i + 2)
    if (two === '{{' || two === '[[') { depth++; i++; part += two; continue }
    if (two === '}}' || two === ']]') { if (--depth === 0) break; i++; part += two; continue }
    if (text[i] === '|' && depth === 1) { add(); part = '' } else part += text[i]
  }
  add()
  return found
}

// Wikipedia allows ten questions a minute from programs that don't say who runs them.
let next = 0
async function ask(language, titles) {
  const body = new URLSearchParams({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', redirects: '1', format: 'json', formatversion: '2', titles: titles.join('|') })
  for (let i = 0; i < 8; i++) {
    await wait(Math.max(0, next - Date.now()))
    next = Date.now() + 6300
    const res = await fetch(`https://${language}.wikipedia.org/w/api.php`, { method: 'POST', body, headers: UA, signal: AbortSignal.timeout(60000) }).catch(() => null)
    if (res?.ok) return (await res.json()).query
    next = Date.now() + 1000 * (Number(res?.headers.get('retry-after')) || 10)
  }
  throw new Error('Wikipedia did not answer')
}

/** Every infobox on the page that is about this artist, with the text of its release date. */
function dates(language, page, song) {
  const text = (page.revisions?.[0].slots.main.content ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>/g, '')
  const wiki = WIKIS[language], wanted = norm(song.artist)
  return [...text.matchAll(wiki.box)].flatMap((box) => {
    const all = parameters(text, box.index), by = norm(wiki.artist.map((name) => all[name] ?? '').join(' ').replace(/[[\]{}|']/g, ' ').replace(/[()]/g, ' '))
    const released = wiki.date.map((name) => all[name]).find(Boolean)
    return released && by.includes(wanted) && /\b(19|20)\d\d\b/.test(released) ? [released.replace(/\s+/g, ' ').slice(0, 200)] : []
  })
}

const unknown = songs.filter((s) => !links[key(s)]), parts = []
for (let i = 0; i < unknown.length; i += 40) parts.push(unknown.slice(i, i + 40))
await Promise.all([1, 2].map(async () => { for (let part; (part = parts.shift()); ) { await findPages(part); await wait(500) } }))
console.log(songs.filter((s) => links[key(s)]?.en.length).length, 'have an English page,', songs.filter((s) => links[key(s)]?.sv.length).length, 'a Swedish one')

/** Reads the pages and saves the dates. A title can lead to another page, so follow that first. */
async function readPages(language, jobs) {
  for (let i = 0; i < jobs.length; i += 50) {
    const batch = jobs.slice(i, i + 50)
    const { pages, normalized = [], redirects = [] } = await ask(language, [...new Set(batch.map((job) => job.title))])
    const to = new Map([...normalized, ...redirects].map(({ from, to }) => [from, to])), by = new Map(pages.map((page) => [page.title, page]))
    for (const { song, title } of batch) {
      let name = title
      for (let n = 0; n < 4 && to.has(name); n++) name = to.get(name)
      const field = `wp_${language}`, known = done[key(song)]?.[field] ?? []
      done[key(song)] = { ...done[key(song)], [field]: [...new Set([...known, ...(by.has(name) ? dates(language, by.get(name), song) : [])])] }
    }
    fs.writeFileSync(OUT, JSON.stringify(done))
  }
}
const usable = (job) => !/[#<>[\]{}|]/.test(job.title)
const missing = (s) => !done[key(s)]?.wp_en?.length && !done[key(s)]?.wp_sv?.length
for (const language of ['en', 'sv']) {
  await readPages(language, songs.filter((s) => !(`wp_${language}` in (done[key(s)] ?? {})) && (language === 'en' || missing(s))).flatMap((song) => (links[key(song)]?.[language] ?? []).map((title) => ({ song, title }))).filter(usable))
  console.log(language, songs.filter((s) => done[key(s)]?.[`wp_${language}`]?.length).length, 'found')
}
// The rest may have a page that Wikidata doesn't connect to the artist.
for (const language of ['en', 'sv']) await readPages(language, songs.filter((s) => missing(s) && (language === 'en') === !s.swedish).flatMap((song) => WIKIS[language].guess(song).map((title) => ({ song, title }))).filter(usable))

/** The year in an infobox. "June 1970 (album), July 1972 (single)" means 1972, and years in the notes don't count. */
function yearIn(text) {
  let plain = text
  for (let i = 0; i < 3; i++) plain = plain.replace(/\{\{\s*(sfn|efn|cn|citation|refn|r\||better|dubious|cite|harv)[^{}]*(\{\{[^{}]*\}\}[^{}]*)*\}\}/gi, '')
  const found = plain.split(/<br\s*\/?>|\*|;|\{\{(?:ubl|unbulleted list|plainlist)\|?|(?<=\)|\}\})\s*\|/i).flatMap((part) =>
    [...part.matchAll(/\b(19[4-9]\d|20[0-2]\d)\b/g)].map(([year]) => ({ year: +year, single: /single/i.test(part), album: /album|promo|EP\b/.test(part) })))
  const best = [found.filter((one) => one.single), found.filter((one) => !one.album), found].find((list) => list.length)
  return best && Math.min(...best.map((one) => one.year))
}
const differ = []
for (const song of songs) {
  const years = (done[key(song)]?.wp_en?.length ? done[key(song)].wp_en : done[key(song)]?.wp_sv ?? []).map(yearIn).filter(Boolean)
  // A page can also be about later versions, so take the one closest to ours.
  years.sort((a, b) => Math.abs(a - song.year) - Math.abs(b - song.year) || a - b)
  if (!years.length) continue
  done[key(song)].single = years[0]
  if (years[0] !== song.year) differ.push(`${song.year} -> ${years[0]}  ${song.title}, ${song.artist}`)
}
fs.writeFileSync(OUT, JSON.stringify(done))
console.log(`${songs.filter((s) => !missing(s)).length} of ${songs.length} have a date. Check these by eye, and correct the lists in data/ by hand:\n${differ.join('\n')}`)
