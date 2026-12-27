// Compares our release years with Wikidata, then asks MusicBrainz about songs that differ or are missing there.
import fs from 'node:fs'
import { read, norm, wait, load, key } from './lib.mjs'
const OUT = 'data/.years.json', done = load(OUT), songs = read(), save = () => fs.writeFileSync(OUT, JSON.stringify(done))
const UA = { 'User-Agent': 'song-year-check/1.0' }, lit = (s, l) => `"${s.replace(/["\\]/g, '')}"@${l}`
const names = (t) => [...new Set([t, t.replace(/\s*\(.*?\)\s*/g, ' ').trim(), t.replace(/'/g, '’')])]

async function wikidata(batch) {
  const query = `SELECT ?t ?pl (MIN(YEAR(?d)) AS ?y) WHERE { VALUES ?t { ${batch.flatMap((s) => names(s.title).flatMap((t) => ['en', 'sv', 'mul'].map((l) => lit(t, l)))).join(' ')} } ?s rdfs:label ?t; wdt:P175 ?p; wdt:P577 ?d. ?p rdfs:label ?pl. FILTER(LANG(?pl) IN ("en","mul","sv")) } GROUP BY ?t ?pl`
  for (let i = 0; i < 4; i++) {
    const res = await fetch('https://query.wikidata.org/sparql?format=json', { method: 'POST', headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' }, body: new URLSearchParams({ query }) }).catch(() => null)
    if (res?.ok) return (await res.json()).results.bindings.filter((b) => b.y && b.t && b.pl).map((b) => ({ t: norm(b.t.value.replace('’', "'")), p: norm(b.pl.value), y: +b.y.value }))
    await wait(5000)
  }
  return null
}
const same = (a, b) => a && b && (a === b || a.includes(b) || b.includes(a))
const todo = songs.filter((s) => !done[key(s)] || !('wiki' in done[key(s)]))
const batches = []; for (let i = 0; i < todo.length; i += 40) batches.push(todo.slice(i, i + 40))
for (const b of batches) {
  const rows = await wikidata(b); if (!rows) { console.log('wikidata: ingen svarade'); continue }
  for (const s of b) { const y = rows.filter((r) => r.t === norm(s.title) && same(r.p, norm(s.artist))).map((r) => r.y); done[key(s)] = { ...done[key(s)], wiki: y.length ? Math.min(...y) : null } }
  save(); await wait(800)
}
const differ = songs.filter((s) => done[key(s)]?.wiki !== s.year)
console.log(`wikidata: ${songs.length - differ.length} stämmer, ${differ.filter((s) => done[key(s)]?.wiki).length} skiljer, ${differ.filter((s) => !done[key(s)]?.wiki).length} saknas`)

// Their server is often busy and then answers 503 with "try again in one second", so keep to that pace.
for (const s of differ) {
  if (done[key(s)]?.mb) continue
  const esc = (x) => x.replace(/["\\]/g, ' '), q = `recording:"${esc(s.title)}" AND artist:"${esc(s.artist)}"`
  for (let i = 0; i < 40; i++) {
    await wait(1300)
    const res = await fetch(`https://musicbrainz.org/ws/2/recording?fmt=json&limit=100&query=${encodeURIComponent(q)}`, { headers: UA }).catch(() => null)
    if (!res?.ok) continue
    const n = norm(s.title), years = (await res.json()).recordings.filter((r) => norm(r.title) === n && r['first-release-date']).map((r) => +r['first-release-date'].slice(0, 4)).sort()
    done[key(s)] = { ...done[key(s)], mb: years.slice(0, 5) }; save(); break
  }
}
console.log('klart, frågade MusicBrainz om', differ.length)
