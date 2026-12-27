// Plays two whole games at once in a real browser, against the local emulators: npm run test:game
// Given an address, it plays one short game there instead: npm run test:live
// Needs Edge or Chrome (set BROWSER to its path) and internet, because the songs come from Apple.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createServer } from 'vite'

const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const SHOTS = 'tests/game/shots'
fs.mkdirSync(SHOTS, { recursive: true })
const LIVE = process.argv[2]
const SITE = LIVE ?? 'http://127.0.0.1:5199'
const vite = LIVE ? null : await createServer({ server: { host: '127.0.0.1', port: 5199, strictPort: true }, logLevel: 'error' })
await vite?.listen()
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'refrang-'))
const browser = spawn(process.env.BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--disable-gpu', '--mute-audio', '--remote-debugging-port=9399', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' })
async function finish(code) {
  browser.kill()
  await vite?.close()
  process.exit(code)
}
setTimeout(() => { console.log('TOO SLOW: stopped after 95 s'); void finish(1) }, 95_000)

async function connect(url) {
  const socket = new WebSocket(url)
  await new Promise((done) => (socket.onopen = done))
  const waiting = new Map()
  const errors = []
  let last = 0
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    waiting.get(message.id)?.(message)
    if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') errors.push(`${message.params.entry.text} ${message.params.entry.url ?? ''}`)
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description)
  }
  return { errors, send: (method, params = {}) => new Promise((done) => { waiting.set(++last, done); socket.send(JSON.stringify({ id: last, method, params })) }) }
}
let info
for (let i = 0; i < 80 && !info; i++) info = await fetch('http://127.0.0.1:9399/json/version').then((r) => r.json()).catch(() => wait(150))
const main = await connect(info.webSocketDebuggerUrl)

const pages = []
/** Every device gets its own browser profile, so it is its own player. */
async function device(name, width, height, address = '/', sameBrowserAs = null) {
  const { browserContextId } = sameBrowserAs ?? (await main.send('Target.createBrowserContext')).result
  const { targetId } = (await main.send('Target.createTarget', { url: 'about:blank', browserContextId, newWindow: true, width, height })).result
  const page = await connect(`ws://127.0.0.1:9399/devtools/page/${targetId}`)
  await Promise.all([page.send('Runtime.enable'), page.send('Log.enable'), page.send('Page.enable'), page.send('Emulation.setFocusEmulationEnabled', { enabled: true }), page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: width < 600 ? 2 : 1, mobile: width < 600 })])
  const self = {
    name, browserContextId, errors: page.errors, send: page.send,
    async run(expression) {
      const { result, exceptionDetails } = (await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })).result
      if (exceptionDetails) throw new Error(`${name}: ${exceptionDetails.exception?.description}`)
      return result.value
    },
    async until(expression, what, ms = 15_000) {
      for (const end = Date.now() + ms; Date.now() < end; await wait(60)) if (await self.run(expression).catch(() => false)) return
      const text = await self.run('document.querySelector("#app").innerText.slice(0, 300)').catch(() => '')
      throw new Error(`${name}: waited for ${what}. Screen says: ${text.replace(/\n+/g, ' / ')}`)
    },
    click: (selector) => self.run(`document.querySelector('${selector}').click()`),
    text: (selector) => self.run(`document.querySelector('${selector}').textContent`),
    shot: async (file) => fs.writeFileSync(`${SHOTS}/${file}.png`, Buffer.from((await page.send('Page.captureScreenshot')).result.data, 'base64')),
    go: async (to) => { await page.send('Page.navigate', { url: SITE + to }); await self.until('!!document.querySelector("main")', 'the page') },
  }
  await self.go(address)
  pages.push(self)
  return self
}
const expect = (ok, what) => { if (!ok) throw new Error(`Expected ${what}`) }
const tv = (name, settings) => device(name, 1600, 900).then(async (screen) => {
  await screen.run(`localStorage.setItem('refrang.settings', '${JSON.stringify(settings)}')`)
  await screen.go('/')
  await screen.click('#open')
  await screen.until('document.querySelector("#tv").dataset.phase === "lobby"', 'the lobby')
  screen.code = await screen.text('#code')
  return screen
})
async function phone(name, code, width = 390, height = 844, sameBrowserAs = null) {
  const one = await device(name, width, height, `/${code}`, sameBrowserAs)
  await one.run(`document.querySelector('#in-name').value = '${name}'; document.querySelector('#v-join .cta').click()`)
  return one
}
const phase = (screen, name, ms) => screen.until(`document.querySelector("#tv").dataset.phase === "${name}"`, name, ms)
const playing = (screen, ms) => screen.until('document.querySelector("#tv").dataset.phase === "play" && document.querySelector("#question").textContent === "Vilket år?"', 'a song', ms ?? 25_000)
const canAnswer = (one) => one.until('document.querySelector("#phone").dataset.view === "play" && document.querySelector("#lock").textContent.startsWith("Gissa ")', 'the song on the phone')
/** Moves the card with the arrow keys and locks. */
async function answer(one, year, right) {
  await canAnswer(one)
  await one.run(`(() => {
    const years = [...document.querySelectorAll('.row b')].map((b) => +b.textContent)
    const at = years.filter((year) => year < ${year}).length
    const target = ${right} ? at : at === 0 ? years.length : 0
    const press = (key) => document.querySelector('#mine').dispatchEvent(new KeyboardEvent('keydown', { key }))
    years.forEach(() => press('ArrowUp'))
    for (let i = 0; i < target; i++) press('ArrowDown')
    document.querySelector('#lock').click()
  })()`)
}
const scores = (screen) => screen.run('[...document.querySelectorAll(".player")].map((p) => p.querySelector("b").textContent + " " + p.querySelector("span").textContent).join(", ")')
const landed = (one) => one.until('["Nästa låt", "Visa vinnaren"].includes(document.querySelector("#lock").textContent)', 'the result')

const games = {
  async 'a whole game with four phones'() {
    const log = []
    const screen = await tv('TV', { goal: 5 })
    const [mamma, pappa, elsa, casper] = await Promise.all(['Mamma', 'Pappa', 'Elsa', 'Casper'].map((name) => phone(name, screen.code)))
    await casper.until('document.querySelector("#others").textContent.includes("och")', 'the others in the lobby')
    await screen.until('document.querySelectorAll(".player").length === 4', 'four players')
    await wait(900)
    await Promise.all([screen.shot('tv-1-lobby'), casper.shot('phone-1-lobby')])
    await casper.click('#start')
    const seen = new Set()
    for (let round = 1; round <= 8; round++) {
      await playing(screen)
      const song = await screen.run('songNow()')
      expect(!seen.has(song.title), 'a new song every time')
      seen.add(song.title)
      await canAnswer(mamma)
      expect(!(await mamma.run('document.querySelector("#app").innerText')).includes(song.title), 'the title to stay secret')
      if (round === 1) {
        await canAnswer(casper)
        // Tapping a song puts the card on the other side of it.
        const tap = 'document.querySelector(".row").click(); document.querySelector("#mine").style.transform'
        expect((await casper.run(tap)) !== (await casper.run(tap)), 'the card to move when a song is tapped')
        // A real drag with a finger-sized move.
        const box = await casper.run('(() => { const r = document.querySelector("#mine").getBoundingClientRect(); return { x: r.x + 90, y: r.y + r.height / 2, row: parseFloat(document.querySelector("#line").style.getPropertyValue("--row")), top: document.querySelector("#mine").style.transform } })()')
        const mouse = (type, y) => casper.send('Input.dispatchMouseEvent', { type, x: box.x, y, button: 'left', buttons: 1, clickCount: 1 })
        const way = box.top.includes('(4px)') ? 1 : -1
        await mouse('mousePressed', box.y)
        for (let i = 1; i <= 5; i++) await mouse('mouseMoved', box.y + (way * box.row * i) / 5)
        await mouse('mouseReleased', box.y + way * box.row)
        expect((await casper.run('document.querySelector("#mine").style.transform')) !== box.top, 'the card to move when dragged')
        const [card, button] = [await casper.text('#mine b'), await casper.text('#lock')]
        expect(button === `Gissa ${card.toLowerCase()}` && /\d{4}/.test(button), `the button to say the guess, got "${card}" and "${button}"`)
        expect(await casper.run('document.querySelector("#left").classList.contains("on")'), 'the time left on the phone')
        expect((await screen.text('#waiting')) === 'Gissa på mobilen', 'the TV to say where to guess')
        await wait(1200)
        const heard = await screen.run('new Promise((done) => { let loud = 0; const end = performance.now() + 900; const look = () => { loud = Math.max(loud, listen().bass); performance.now() < end ? setTimeout(look, 30) : done(loud) }; look() })')
        expect(heard > 0.02, `sound from the song, got ${heard}`)
        await Promise.all([screen.shot('tv-2-play'), casper.shot('phone-2-play')])
      }
      if (round === 2) {
        // Reload one phone after it has answered. The answer must still be there and still be locked.
        await answer(pappa, song.year, true)
        await pappa.until('document.querySelector("#head").textContent === "Du har gissat"', 'locked')
        await screen.until('[...document.querySelectorAll(".player.in")].some((p) => p.textContent.includes("Pappa"))', 'the guess to reach the TV')
        await pappa.go(`/${screen.code}`)
        await pappa.until('document.querySelector("#head").textContent === "Du har gissat"', 'still locked after a reload')
      }
      if (round === 4) {
        await answer(mamma, song.year, true)
        await screen.until('document.querySelector("#waiting").textContent === "1 av 4 har gissat"', 'the TV to count the guesses')
        await wait(1000)
        await screen.shot('tv-6-waiting')
      }
      await Promise.all([answer(casper, song.year, true), ...(round === 4 ? [] : [answer(mamma, song.year, true)]), answer(elsa, song.year, round % 2 === 0), ...(round === 2 ? [] : [answer(pappa, song.year, round < 3)])])
      // Everyone has guessed, so the year comes right away and not when the time is up.
      await phase(screen, 'reveal', 3000)
      if (round === 3) {
        await wait(2300)
        await Promise.all([screen.shot('tv-3-reveal'), casper.shot('phone-3-flash'), pappa.shot('phone-4-wrong')])
      }
      await Promise.all([casper, mamma, elsa, pappa].map(landed))
      if (round === 3) await Promise.all([casper.shot('phone-5-right'), pappa.shot('phone-6-placed'), screen.shot('tv-4-scores')])
      const line = await scores(screen)
      log.push(`round ${round}: ${song.year} ${song.title}, ${song.artist}: ${line}`)
      expect(line.includes(`Casper ${round + 1}`) && line.includes(`Mamma ${round + 1}`), `the right scores after round ${round}, got ${line}`)
      const done = (await casper.text('#lock')) === 'Visa vinnaren'
      expect(done === (round === 4), 'the game to end at five songs')
      await (round % 2 ? casper : elsa).click('#lock')
      if (done) break
    }
    await phase(screen, 'win')
    await Promise.all([casper, pappa].map((one) => one.until('document.querySelector("#phone").dataset.view === "win"', 'the winner on the phone')))
    await wait(700)
    await Promise.all([screen.shot('tv-5-win'), casper.shot('phone-7-win'), pappa.shot('phone-8-third')])
    const winner = (await screen.text('#winner')).replace(/\u00a0/g, ' ')
    expect(/^(Casper och Mamma|Mamma och Casper)$/.test(winner), `both winners, got ${winner}`)
    log.push(`won: ${winner} ${await screen.text('#won')}; Casper: ${await casper.text('#placed')}, Pappa: ${await pappa.text('#placed')}`)
    await casper.click('#again')
    await phase(screen, 'lobby')
    await elsa.until('document.querySelector("#phone").dataset.view === "wait"', 'the lobby again')
    await elsa.click('#start')
    await playing(screen)
    await Promise.all([casper, mamma, elsa, pappa].map(canAnswer))
    expect((await scores(screen)).match(/ 1/g).length === 4, 'everyone to start over with one song')
    log.push('a second game starts with one song each')
    return log
  },

  async 'the awkward cases'() {
    const log = []
    const screen = await tv('TV 2', { goal: 10 })
    const farmor = await device('Farmor', 320, 568, '/')
    await farmor.run('document.querySelector("#in-code").value = "0000"; document.querySelector("#in-name").value = "Farmor"; document.querySelector("#v-join .cta").click()')
    await farmor.until('document.querySelector("#problem").textContent.includes("0000")', 'a message about the wrong code')
    await farmor.shot('small-1-wrong-code')
    await farmor.run(`document.querySelector("#in-code").value = "${screen.code}"; document.querySelector("#v-join .cta").click()`)
    const morfar = await phone('Morfar', screen.code)
    await screen.until('document.querySelectorAll(".player").length === 2', 'two players')
    await farmor.click('#start')
    await playing(screen)
    log.push('wrong code explained, then joined')

    // Nobody locks: time runs out and the phones send what they have. A late player joins meanwhile.
    const started = Date.now()
    const sen = await phone('Sen', screen.code, 390, 667)
    await canAnswer(sen)
    // One phone joins and is then closed for good.
    const borta = await phone('Borta', screen.code)
    await canAnswer(borta)
    await borta.send('Page.navigate', { url: 'about:blank' })
    await screen.until('document.querySelectorAll(".player").length === 4', 'the late players')
    await phase(screen, 'reveal', 36_000)
    const took = (Date.now() - started) / 1000
    expect(took > 25 && took < 35, `time to run out after about 30 s, got ${took}`)
    expect(!(await farmor.text('#lock')).startsWith('Gissa'), 'the phones to lock by themselves')
    await Promise.all([farmor, morfar, sen].map(landed))
    expect(!(await farmor.run('document.querySelector("#flash b").textContent')).includes('sent'), 'the answers to arrive in time')
    log.push(`late player joined, time ran out after ${took.toFixed(0)} s and the answers still came in`)

    // From now on nobody waits for the closed phone, until it's back.
    await farmor.click('#lock')
    await playing(screen)
    const second = await screen.run('songNow()')
    await Promise.all([farmor, morfar, sen].map((one) => answer(one, second.year, true)))
    await phase(screen, 'reveal', 3000)
    await borta.go(`/${screen.code}`)
    await Promise.all([farmor, morfar, sen, borta].map(landed))
    await farmor.click('#lock')
    await playing(screen)
    const third = await screen.run('songNow()')
    await canAnswer(borta)
    await Promise.all([farmor, morfar, sen].map((one) => answer(one, third.year, true)))
    await screen.until('document.querySelector("#waiting").textContent === "Väntar på Borta"', 'the TV to wait for the one who came back')
    await screen.shot('tv-7-last')
    await wait(1500)
    expect((await screen.run('document.querySelector("#tv").dataset.phase')) === 'play', 'the game to wait for the one who came back')
    await answer(borta, third.year, true)
    await phase(screen, 'reveal', 3000)
    await Promise.all([farmor, morfar, sen, borta].map(landed))
    log.push('nobody waits for a closed phone, and everyone waits again when it is back')
    await screen.run('window.confirm = () => true; [...document.querySelectorAll(".player")].find((p) => p.textContent.includes("Borta")).click()')
    await borta.until('document.querySelector("#problem").textContent.includes("inte med")', 'the removed player to be told')
    await screen.until('document.querySelectorAll(".player").length === 3', 'the removed player to be gone')
    log.push('a player can be removed from the TV')

    // The big screen is reloaded in the middle of the game.
    await farmor.click('#lock')
    await playing(screen)
    const before = await scores(screen)
    await screen.go('/')
    expect((await screen.text('#open')) === 'Fortsätt spelet', 'an offer to carry on')
    await screen.click('#open')
    await playing(screen)
    const after = await scores(screen)
    expect(after === before, `the same scores after reloading the TV: ${before} / ${after}`)
    await Promise.all([farmor, morfar, sen].map(canAnswer))
    log.push(`TV reloaded, scores kept: ${after}`)

    // Many cards on the smallest phone: everything must fit.
    await farmor.run(`(() => { const line = document.querySelector('#line'); return line.getBoundingClientRect().bottom <= document.querySelector('#lock').getBoundingClientRect().top })()`).then((fits) => expect(fits, 'the timeline to fit'))
    await farmor.shot('small-2-play')

    // Someone leaves: the game must not wait for them.
    const song = await screen.run('songNow()')
    await answer(farmor, song.year, true)
    await answer(sen, song.year, false)
    await morfar.click('#leave')
    await phase(screen, 'reveal', 6000)
    expect(!(await scores(screen)).includes('Morfar'), 'the one who left to be gone')
    log.push('the game goes on when someone leaves')
    return log
  },
}

games['one person with everything on the same computer'] = async () => {
  const screen = await tv('TV 3', { goal: 5 })
  const me = await phone('Ensam', screen.code, 390, 700, screen)
  await screen.until('document.querySelectorAll(".player").length === 1', 'the player')
  await me.click('#start')
  await playing(screen)
  await canAnswer(me)
  await wait(900)
  await me.shot('phone-9-solo')
  const { year } = await screen.run('songNow()')
  const began = Date.now()
  await answer(me, year, true)
  await phase(screen, 'reveal', 3000)
  await landed(me)
  expect((await scores(screen)) === 'Ensam 2', 'the right score')
  return [`the year came ${((Date.now() - began) / 1000).toFixed(1)} s after the guess, animation included`]
}

const live = {
  async 'a short game on the live site'() {
    const screen = await tv('TV', { goal: 5 })
    const [mamma, pappa] = await Promise.all(['Mamma', 'Pappa'].map((name) => phone(name, screen.code)))
    await screen.until('document.querySelectorAll(".player").length === 2', 'two players')
    await wait(800)
    await screen.shot('live-1-lobby')
    await mamma.click('#start')
    const log = [`joined with code ${screen.code}`]
    for (let round = 1; round <= 2; round++) {
      await playing(screen)
      await Promise.all([mamma, pappa].map(canAnswer))
      await pappa.click('.row')
      await wait(1500)
      await Promise.all([mamma, pappa].map((one) => one.click('#lock')))
      await phase(screen, 'reveal', 6000)
      await Promise.all([mamma, pappa].map(landed))
      if (round === 1) await Promise.all([screen.shot('live-2-reveal'), mamma.shot('live-3-phone')])
      log.push(`${(await screen.text('#year'))} ${await screen.text('#song')}: ${await scores(screen)}`)
      await mamma.click('#lock')
    }
    await playing(screen)
    await screen.run('window.confirm = () => true; document.querySelector("#end").click()')
    await mamma.until('document.querySelector("#problem").textContent.includes("avslutat")', 'the phones to hear that the game ended')
    log.push('ended for everyone, room removed')
    return log
  },
}

const playNow = LIVE ? live : games
const results = await Promise.allSettled(Object.entries(playNow).map(async ([name, play]) => [name, await play()]))
let failed = false
Object.keys(playNow).forEach((name, i) => {
  const result = results[i]
  if (result.status === 'rejected') failed = true
  console.log(`\n${result.status === 'rejected' ? 'FAILED' : 'passed'}: ${name}\n  ${result.status === 'rejected' ? result.reason.message : result.value[1].join('\n  ')}`)
})
for (const page of pages) if (page.errors.length) { failed = true; console.log(`errors on ${page.name}:`, page.errors) }
void finish(failed ? 1 : 0)
