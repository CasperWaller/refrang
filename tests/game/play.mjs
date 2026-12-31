// Plays several games at once in a real browser, against the local emulators: npm run test:game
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
setTimeout(() => { console.log('TOO SLOW: stopped after 110 s'); void finish(1) }, 110_000)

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
/** Waits for a song, and gives it together with the player whose turn it is. */
async function playing(screen, ms) {
  await screen.until('document.querySelector("#tv").dataset.phase === "play" && document.querySelector("#waiting").textContent.includes("Gissa på mobilen")', 'a song', ms ?? 25_000)
  return screen.run('({ ...songNow(), name: turnNow() })')
}
const canAnswer = (one) => one.until('document.querySelector("#phone").dataset.view === "play" && document.querySelector("#lock").textContent.startsWith("Gissa ")', 'their turn')
const listens = (one) => one.until('document.querySelector("#phone").dataset.view === "play" && document.querySelector("#lock").textContent.endsWith(" gissar")', "someone else's turn")
/** Moves the card with the arrow keys. */
async function move(one, year, right) {
  await canAnswer(one)
  await one.run(`(() => {
    const years = [...document.querySelectorAll('.row b')].map((b) => +b.textContent)
    const at = years.filter((year) => year < ${year}).length
    const target = ${right} ? at : at === 0 ? years.length : 0
    const press = (key) => document.querySelector('#mine').dispatchEvent(new KeyboardEvent('keydown', { key }))
    years.forEach(() => press('ArrowUp'))
    for (let i = 0; i < target; i++) press('ArrowDown')
  })()`)
}
async function answer(one, year, right) {
  await move(one, year, right)
  // "Gissa" does nothing for the first half second.
  await wait(550)
  await one.click('#lock')
}
const scores = (screen) => screen.run('[...document.querySelectorAll(".player")].map((p) => p.querySelector("b").textContent + " " + p.querySelector("span").textContent).join(", ")')
const landed = (one) => one.until('["Nästa låt", "Visa vinnaren"].includes(document.querySelector("#lock").textContent)', 'the result')
/** What the timeline on the TV shows, from left to right, such as "1984 ? 1999". */
const track = (screen) => screen.run('[...document.querySelectorAll(".stop, #card")].sort((a, b) => parseFloat(a.style.transform.slice(11)) - parseFloat(b.style.transform.slice(11))).map((x) => x.textContent).join(" ")')
const line = (one) => one.run('[...document.querySelectorAll(".row, #mine")].sort((a, b) => parseFloat(a.style.transform.slice(11)) - parseFloat(b.style.transform.slice(11))).map((x) => x.id ? "?" : x.querySelector("b").textContent).join(" ")')
const leave = (one) => one.run('window.confirm = () => true; document.querySelector("#v-play [data-leave]").click()')

const games = {
  async 'a whole game with four phones'() {
    const log = []
    const screen = await tv('TV', { goal: 3 })
    const people = Object.fromEntries((await Promise.all(['Mamma', 'Pappa', 'Elsa', 'Casper'].map((name) => phone(name, screen.code)))).map((one) => [one.name, one]))
    const all = Object.values(people)
    await people.Casper.until('document.querySelector("#others").textContent.includes("och")', 'the others in the lobby')
    await screen.until('document.querySelectorAll(".player").length === 4', 'four players')
    const order = await screen.run('[...document.querySelectorAll(".player b")].map((b) => b.textContent)')
    await wait(900)
    await Promise.all([screen.shot('tv-1-lobby'), people.Casper.shot('phone-1-lobby')])
    await people.Casper.click('#start')
    const seen = new Set()
    let first = ''
    for (let round = 1; round <= 5; round++) {
      const song = await playing(screen)
      const guesser = people[song.name]
      const others = all.filter((one) => one !== guesser)
      first ||= song.name
      expect(song.name === order[(order.indexOf(first) + round - 1) % 4], `the turns to go round, got ${song.name} in round ${round}`)
      expect(!seen.has(song.title), 'a new song every time')
      seen.add(song.title)
      await Promise.all([canAnswer(guesser), ...others.map(listens)])
      for (const one of all) expect(!(await one.run('document.querySelector("#app").innerText')).includes(song.title), 'the title to stay secret')
      expect((await Promise.all(others.map((one) => one.run('!document.querySelector("#mine") && document.querySelector("#lock").disabled')))).every(Boolean), 'the others to have nothing to press')
      if (round === 1) {
        await guesser.shot('phone-14-your-turn')
        await wait(1500)
        // A real drag with a finger-sized move. The TV must follow before anything is sent for good.
        const box = await guesser.run('(() => { const r = document.querySelector("#mine").getBoundingClientRect(); return { x: r.x + 90, y: r.y + r.height / 2, row: parseFloat(document.querySelector("#line").style.getPropertyValue("--row")), top: document.querySelector("#mine").style.transform } })()')
        const before = await track(screen)
        expect(before === (await line(guesser)), `the same timeline on the TV and the phone, got ${before}`)
        const mouse = (type, y) => guesser.send('Input.dispatchMouseEvent', { type, x: box.x, y, button: 'left', buttons: 1, clickCount: 1 })
        const way = box.top.includes('(4px)') ? 1 : -1
        await mouse('mousePressed', box.y)
        for (let i = 1; i <= 5; i++) await mouse('mouseMoved', box.y + (way * box.row * i) / 5)
        await mouse('mouseReleased', box.y + way * box.row)
        const moved = await line(guesser)
        expect(moved !== before, 'the card to move when dragged')
        await screen.until(`(() => { const x = [...document.querySelectorAll(".stop, #card")].sort((a, b) => parseFloat(a.style.transform.slice(11)) - parseFloat(b.style.transform.slice(11))).map((x) => x.textContent).join(" "); return x === "${moved}" })()`, 'the TV to follow the card', 3000)
        const [card, button] = [await guesser.text('#mine b'), await guesser.text('#lock')]
        expect(button === `Gissa ${card.toLowerCase()}` && /\d{4}/.test(button), `the button to say the guess, got "${card}" and "${button}"`)
        const heard = await screen.run('new Promise((done) => { let loud = 0; const end = performance.now() + 900; const look = () => { loud = Math.max(loud, listen().bass); performance.now() < end ? setTimeout(look, 30) : done(loud) }; look() })')
        expect(heard > 0.02, `sound from the song, got ${heard}`)
        await Promise.all([screen.shot('tv-2-play'), guesser.shot('phone-2-play'), others[0].shot('phone-15-listening')])
        log.push(`the TV follows the card while it moves: ${before} became ${moved}`)
      }
      if (round === 3) {
        // Reload the phone after it has guessed. The guess must still be there and still be locked.
        await move(guesser, song.year, true)
        await wait(500)
        await guesser.go(`/${screen.code}`)
        await canAnswer(guesser)
        await wait(700)
        expect((await line(guesser)) === (await track(screen)), 'the card to be where it was after a reload')
      }
      // Round two is wrong, the others are right.
      const right = round !== 2
      await answer(guesser, song.year, right)
      await phase(screen, 'reveal', 3000)
      if (round === 2) {
        await wait(1900)
        await Promise.all([screen.shot('tv-3-reveal'), guesser.shot('phone-4-wrong')])
      }
      if (round === 3) {
        await wait(2300)
        await Promise.all([screen.shot('tv-13-right'), guesser.shot('phone-3-flash')])
      }
      if (round === 2) {
        await wait(900)
        const shown = await track(screen)
        expect(shown.split(' ').every((year, i, years) => !i || +years[i - 1] <= +year), `the song to move to its right place, got ${shown}`)
      }
      await Promise.all(all.map(landed))
      if (round === 2) await Promise.all([guesser.shot('phone-6-placed'), others[0].shot('phone-16-result')])
      await wait(900)
      if (round === 3) await screen.shot('tv-4-scores')
      const points = await scores(screen)
      log.push(`round ${round}, ${song.name} ${right ? 'right' : 'wrong'}: ${song.year} ${song.title}, ${song.artist}: ${points}`)
      expect(points.includes(`${song.name} ${right ? (round === 5 ? 3 : 2) : 1}`), `the right score for ${song.name}, got ${points}`)
      const done = (await guesser.text('#lock')) === 'Visa vinnaren'
      expect(done === (round === 5), 'the game to end at three songs')
      // Once, nobody presses anything, and the next song has to come by itself.
      if (round === 2) await phase(screen, 'play', 7000)
      else await others[round % 3].click('#lock')
    }
    await phase(screen, 'win')
    await Promise.all(all.map((one) => one.until('document.querySelector("#phone").dataset.view === "win"', 'the winner on the phone')))
    await wait(700)
    const lost = people[order[(order.indexOf(first) + 1) % 4]]
    await Promise.all([screen.shot('tv-5-win'), people[first].shot('phone-7-win'), lost.shot('phone-8-last')])
    const winner = (await screen.text('#winner')).replace(/\u00a0/g, ' ')
    expect(winner === first, `${first} to win, got ${winner}`)
    log.push(`won: ${winner} ${await screen.text('#won')}; ${lost.name}: ${await lost.text('#placed')}`)
    await lost.click('#again')
    await phase(screen, 'lobby')
    await people.Elsa.until('document.querySelector("#phone").dataset.view === "wait"', 'the lobby again')
    await people.Elsa.click('#start')
    await playing(screen)
    expect((await scores(screen)).match(/ 1/g).length === 4, 'everyone to start over with one song')
    log.push('a second game starts with one song each')
    return log
  },

  async 'pause between songs'() {
    const log = []
    const screen = await tv('TV Pause', { goal: 5 })
    const [anna, bo] = await Promise.all([phone('Anna', screen.code), phone('Bo', screen.code)])
    await screen.until('document.querySelectorAll(".player").length === 2', 'two players')
    await anna.click('#start')

    // Pausing at the reveal stops the automatic next song.
    let song = await playing(screen)
    const guesser = song.name === 'Anna' ? anna : bo
    const other = guesser === anna ? bo : anna
    await answer(guesser, song.year, true)
    await phase(screen, 'reveal', 3000)
    await screen.click('#pause')
    expect((await screen.text('#pause')) === 'Fortsätt', 'the pause button to offer continuing')
    expect((await screen.text('#notice')).includes('Pausat'), 'the TV to explain that the game is paused')
    await screen.shot('tv-14-paused')
    await wait(10_500)
    expect((await screen.run('document.querySelector("#tv").dataset.phase')) === 'reveal', 'no next song while paused')
    await other.click('#lock')
    song = await playing(screen)

    // Pausing during a song takes effect only after the reveal.
    await screen.click('#pause')
    expect((await screen.text('#notice')).includes('Paus efter'), 'the TV to say the pause is pending')
    await screen.click('#pause')
    await screen.click('#pause')
    const guesserTwo = song.name === 'Anna' ? anna : bo
    await answer(guesserTwo, song.year, true)
    await phase(screen, 'reveal', 3000)
    expect((await screen.text('#pause')) === 'Fortsätt', 'the pending pause to become active at the reveal')
    await wait(10_500)
    expect((await screen.run('document.querySelector("#tv").dataset.phase')) === 'reveal', 'the reveal to stay paused')
    await screen.run('document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "p", bubbles: true }))')
    expect((await screen.text('#pause')) === 'Paus', 'P to take the pause back')
    await phase(screen, 'play', 12_000)
    log.push('Paus waits at the reveal when pressed there or during a song, and P or the phone can continue')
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
    await screen.until('document.querySelectorAll(".player").length === 1', 'Farmor')
    const morfar = await phone('Morfar', screen.code)
    await screen.until('document.querySelectorAll(".player").length === 2', 'Morfar')
    const sen = await phone('Sen', screen.code, 390, 667)
    await screen.until('document.querySelectorAll(".player").length === 3', 'three players')
    const people = { Farmor: farmor, Morfar: morfar, Sen: sen }
    // Two phones press the button at the same moment. Only one song may start.
    await Promise.all([farmor.click('#start'), morfar.click('#start')])
    const song = await playing(screen)
    const started = Date.now()

    // Nobody new gets in.
    const late = await phone('Ny', screen.code)
    await late.until('document.querySelector("#problem").textContent.includes("redan börjat")', 'to be told that the game has started')
    await late.shot('phone-10-started')
    expect((await late.run('document.querySelector("#phone").dataset.view')) === 'join', 'the latecomer to stay outside')

    // The card is moved but the button never pressed: what the TV shows counts when the time is up.
    await move(people[song.name], song.year, true)
    await phase(screen, 'reveal', 36_000)
    const took = (Date.now() - started) / 1000
    expect(took > 25 && took < 35, `time to run out after about 30 s, got ${took}`)
    await wait(4900)
    expect((await scores(screen)).includes(`${song.name} 2`), 'the moved card to count as a guess')
    expect((await scores(screen)).split(', ').length === 3, 'the latecomer not to be in the game')
    log.push(`wrong code explained, a latecomer turned away, and a moved card counted after ${took.toFixed(0)} s`)
    return log
  },

  async 'phones that close, and people who leave'() {
    const log = []
    const screen = await tv('TV 7', { goal: 10 })
    const people = {}
    const line = ['Farmor', 'Morfar', 'Sen']
    for (const [i, name] of line.entries()) {
      people[name] = name === 'Farmor' ? await phone(name, screen.code, 320, 568) : await phone(name, screen.code)
      await screen.until(`document.querySelectorAll(".player").length === ${i + 1}`, name)
    }
    const { Farmor: farmor } = people
    const after = { Farmor: 'Morfar', Morfar: 'Sen', Sen: 'Farmor' }
    await farmor.click('#start')
    let song = await playing(screen)

    // One phone closes between two songs. Its next turn is skipped, until the phone is back.
    const second = after[song.name]
    const closed = after[second]
    await answer(people[song.name], song.year, true)
    await phase(screen, 'reveal', 3000)
    await landed(people[second])
    await people[closed].send('Page.navigate', { url: 'about:blank' })
    // The browser keeps a page alive for a moment after you leave it, long enough to say it's there.
    await wait(1200)
    await people[second].click('#lock')
    song = await playing(screen)
    expect(song.name === second, `${second}'s turn, got ${song.name}`)
    await wait(600)
    await answer(people[second], song.year, false)
    await phase(screen, 'reveal', 3000)
    await landed(people[second])
    await people[second].click('#lock')
    song = await playing(screen)
    expect(song.name === after[closed], `${closed}'s closed phone to be skipped and ${after[closed]} to be next, got ${song.name}`)
    await people[closed].go(`/${screen.code}`)
    await listens(people[closed])
    await answer(people[song.name], song.year, true)
    await phase(screen, 'reveal', 3000)
    await landed(people[closed])
    log.push(`${closed} closed the phone and was skipped, and is back in the game`)

    // The big screen is reloaded in the middle of a song. The same player gets a new one.
    await people[closed].click('#lock')
    song = await playing(screen)
    const before = await scores(screen)
    await screen.go('/')
    expect((await screen.text('#open')) === 'Fortsätt spelet', 'an offer to carry on')
    expect(!(await screen.run('document.querySelector("#open-new").hidden')), 'an offer to start over')
    await wait(400)
    await screen.shot('tv-8-carry-on')
    await screen.click('#open')
    const again = await playing(screen)
    expect((await scores(screen)) === before, `the same scores after reloading the TV: ${before}`)
    expect(again.name === song.name && again.title !== song.title, 'the same player to get another song')
    await farmor.run(`(() => { const line = document.querySelector('#line'); return line.getBoundingClientRect().bottom <= document.querySelector('#lock').getBoundingClientRect().top })()`).then((fits) => expect(fits, 'the timeline to fit'))
    await farmor.shot('small-2-play')
    log.push(`TV reloaded, scores kept: ${before}`)

    // The player whose turn it is leaves. The next one gets a song at once.
    await canAnswer(people[song.name])
    await leave(people[song.name])
    await screen.until(`turnNow() === "${after[song.name]}"`, 'the turn to go to the next player', 6000)
    await playing(screen)
    expect(!(await scores(screen)).includes(song.name), 'the one who left to be gone')
    const left = Object.keys(people).filter((name) => name !== song.name)
    await screen.run(`window.confirm = () => true; [...document.querySelectorAll(".player")].find((p) => p.textContent.includes("${left[0]}")).click()`)
    await people[left[0]].until('document.querySelector("#problem").textContent.includes("inte med")', 'the removed player to be told')
    await leave(people[left[1]])
    await phase(screen, 'lobby', 5000)
    log.push('the game goes on when someone leaves, and goes back to the start when everyone has left')
    return log
  },

  async 'a song that never loads, and the buttons on the TV'() {
    const screen = await tv('TV 4', { goal: 5 })
    const anna = await phone('Anna', screen.code)
    const bo = await phone('Bo', screen.code)
    await screen.until('document.querySelectorAll(".player").length === 2', 'two players')
    const seen = () => screen.run('Number(getComputedStyle(document.querySelector("#controls")).opacity)')

    // A real click on a button must not leave them all on screen.
    const mouse = (type, x, y) => screen.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 })
    await mouse('mouseMoved', 800, 600)
    await screen.until('getComputedStyle(document.querySelector("#controls")).opacity === "1"', 'the buttons when the mouse moves', 2400)
    const spot = await screen.run('(() => { const r = document.querySelector("#full").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()')
    await mouse('mousePressed', ...spot)
    await mouse('mouseReleased', ...spot)
    await screen.send('Fetch.enable', { patterns: [{ urlPattern: '*itunes.apple.com*' }] })
    await anna.click('#start')
    await wait(3500)
    expect((await seen()) === 0, 'the buttons to hide again after a click')
    await screen.send('Emulation.setTouchEmulationEnabled', { enabled: true })
    await screen.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 800, y: 820 }] })
    await screen.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await screen.until('getComputedStyle(document.querySelector("#controls")).opacity === "1"', 'the buttons after a tap on a touch screen', 2400)

    // The song hangs. The screen says so, the phones aren't asked to guess, and another song can be picked.
    await screen.until('document.querySelector("#notice").textContent.includes("laddar långsamt")', 'to be told that the song is slow', 9000)
    await screen.shot('tv-9-slow')
    expect((await Promise.all([anna, bo].map((one) => one.run('document.querySelector("#lock").disabled && !document.querySelector("#mine")')))).every(Boolean), 'the phones not to ask for a guess without music')
    await screen.send('Fetch.disable')
    await screen.click('#skip')
    await playing(screen, 12_000)
    expect((await screen.text('#notice')) === '', 'the message to go away')

    // Ending the game takes the names out of the database, and the old code off the phones.
    const rest = { headers: { Authorization: 'Bearer owner' } }
    const names = async () => ((await (await fetch(`http://127.0.0.1:8080/v1/projects/demo-refrang/databases/(default)/documents/rooms/${screen.code}/players`, rest)).json()).documents ?? []).length
    expect((await names()) === 2, 'two names while playing')
    await screen.run('window.confirm = () => true; document.querySelector("#end").click()')
    await anna.until('document.querySelector("#problem").textContent.includes("avslutat")', 'the end')
    expect((await names()) === 0, 'no names left in the database')
    expect((await anna.run('document.querySelector("#in-code").value')) === '', 'the old code to be gone')
    await bo.go('/')
    await wait(900)
    expect((await bo.run('document.querySelector("#in-code").value')) === '', 'the old code to be gone after a reload')
    await screen.until('document.querySelector("#open")?.textContent === "Öppna ett spel"', 'a fresh start')
    return ['the buttons hide after a click and show after a tap', 'a slow song is explained and can be changed', 'no names or old codes are left when the game ends']
  },

  async 'a next song that loads slowly'() {
    const log = []
    const screen = await tv('TV 8', { goal: 10 })
    const people = {}
    const order = ['Anna', 'Bo', 'Cia', 'Dan']
    for (const [i, name] of order.entries()) {
      people[name] = await phone(name, screen.code)
      await screen.until(`document.querySelectorAll(".player").length === ${i + 1}`, name)
    }
    // Holds back every answer from Apple, for as long as the test wants.
    const hold = (on) => (on ? screen.send('Fetch.enable', { patterns: [{ urlPattern: '*itunes.apple.com*' }] }) : screen.send('Fetch.disable'))
    const saved = async () => (await (await fetch(`http://127.0.0.1:8080/v1/projects/demo-refrang/databases/(default)/documents/rooms/${screen.code}`, { headers: { Authorization: 'Bearer owner' } })).json()).fields
    const loads = (one, ms) => one.until('document.querySelector("#phone").dataset.view === "play" && document.querySelector("#lock").textContent === "Låten laddar …"', 'the song to be loading', ms)
    const isReady = (one) => one.run('document.querySelector("#head").textContent === "Din tur!" && document.querySelector("#lock").disabled && !document.querySelector("#mine")')

    await people.Anna.click('#start')
    let song = await playing(screen)
    const at = order.indexOf(song.name)
    const [first, second, third, fourth] = order.map((_, i) => people[order[(at + i) % 4]])
    const all = [first, second, third, fourth]
    await hold(true)
    await answer(first, song.year, true)
    await phase(screen, 'reveal', 3000)
    await Promise.all(all.map(landed))

    // Two press at once, and neither is the next player. Everyone must hear about it, and only one round may start.
    const pressed = Date.now()
    await Promise.all([first.click('#lock'), third.click('#lock')])
    await Promise.all(all.map((one) => loads(one, 1000)))
    const took = Date.now() - pressed
    expect(took < 1000, `every phone to leave the reveal within a second, got ${took} ms`)
    expect((await second.text('#flash b')) === 'Din tur!' && (await second.run('document.querySelector("#flash").className')) === 'on', 'the next player to be told at once')
    expect(await isReady(second), 'nothing to guess yet')
    await wait(1600)
    let room = await saved()
    expect(room.phase.stringValue === 'loading' && room.round.integerValue === '2' && 'nullValue' in room.song, 'one new round, loading and without a song')
    expect((await second.run('document.querySelector("#flash").className')) === '', 'the timeline to show while the song loads')
    await Promise.all([screen.shot('tv-15-loading'), second.shot('phone-17-loading'), third.shot('phone-18-others-loading')])
    await screen.run('document.body.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }))')
    await screen.click('#pause')
    expect((await screen.run('document.querySelector("#tv").dataset.phase')) === 'loading', 'the space bar to do nothing while the song loads')
    log.push(`every phone left the reveal after ${took} ms, without a song`)

    // The next player reloads, and then presses in the very moment the song arrives.
    await second.go(`/${screen.code}`)
    await loads(second)
    expect(await isReady(second), 'the same screen after a reload')
    await second.run(`new MutationObserver((_, all) => {
      const button = document.querySelector('#lock')
      if (!button.textContent.startsWith('Gissa ') || button.disabled) return
      all.disconnect()
      button.click()
      window.pressedEarly = true
    }).observe(document.querySelector('#lock'), { childList: true, attributes: true })`)
    await hold(false)
    song = await playing(screen)
    expect(song.name === second.name, `${second.name}'s turn, got ${song.name}`)
    await canAnswer(second)
    const [left, bar] = await Promise.all([
      second.run('document.querySelector("#left i").getAnimations()[0].currentTime / 1000'),
      screen.run('30 * (1 - parseFloat(document.querySelector("#bar i").style.transform.slice(7)))'),
    ])
    expect(left < 4 && Math.abs(left - bar) < 1, `both clocks to start with the song, got ${left} s on the phone and ${bar} s on the TV`)
    await wait(800)
    expect(await second.run('window.pressedEarly === true && !document.querySelector("#lock").disabled && document.querySelector("#head").textContent === "När kom låten?"'), 'a press as the song arrives not to be a guess')
    room = await saved()
    expect(room.phase.stringValue === 'play' && 'nullValue' in room.song, 'the song to stay secret while it plays')
    expect((await screen.text('#pause')) === 'Ångra paus', 'a pause asked for while loading to be remembered')
    await screen.click('#pause')
    log.push(`a press as the song arrived was no guess, and the clocks were ${Math.abs(left - bar).toFixed(2)} s apart`)

    // "Byt låt" while playing, and again while the new one loads: still the same player.
    await hold(true)
    await screen.click('#skip')
    await Promise.all(all.map((one) => loads(one, 3000)))
    await screen.click('#pause')
    await screen.click('#skip')
    await wait(600)
    expect(await isReady(second), 'the same player to wait for another song')
    await hold(false)
    song = await playing(screen)
    expect(song.name === second.name, `${second.name} to keep the turn, got ${song.name}`)
    expect((await screen.text('#pause')) === 'Ångra paus', 'the pause to be remembered when the song is changed')
    await screen.click('#pause')

    // The player leaves while the song loads, and the next one hears about it at once. Another phone is closed.
    await hold(true)
    await screen.click('#skip')
    await Promise.all(all.map((one) => loads(one, 3000)))
    await fourth.send('Page.navigate', { url: 'about:blank' })
    await wait(1200)
    await leave(second)
    await third.until('document.querySelector("#head").textContent === "Din tur!"', 'the turn to move while the song loads', 3000)
    expect(await isReady(third), 'the next player to wait for the song')
    await hold(false)
    song = await playing(screen)
    expect(song.name === third.name, `${third.name}'s turn, got ${song.name}`)
    await hold(true)
    await answer(third, song.year, false)
    await phase(screen, 'reveal', 3000)
    await landed(third)
    await third.click('#lock')
    await loads(first, 1500)
    expect(await isReady(first), `${fourth.name}'s closed phone to be skipped`)
    await hold(false)
    song = await playing(screen)
    expect(song.name === first.name, `${first.name}'s turn, got ${song.name}`)
    log.push('Byt låt, a player who leaves and a closed phone all work while the song loads')
    return log
  },

  async 'without internet'() {
    const screen = await tv('TV 5', { goal: 5 })
    const [anna, bo] = await Promise.all([phone('Anna', screen.code), phone('Bo', screen.code)])
    await screen.until('document.querySelectorAll(".player").length === 2', 'two players')
    await anna.click('#start')
    const { name } = await playing(screen)
    const guesser = name === 'Bo' ? bo : anna
    await canAnswer(guesser)
    await wait(1500)
    const offline = async (one, on) => { await one.send('Network.enable'); await one.send('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }) }
    await offline(guesser, true)
    await guesser.click('#lock')
    await guesser.until('document.querySelector("#notice").textContent.includes("Ingen kontakt")', 'the phone to say that the internet is gone', 7000)
    expect((await guesser.text('#lock')) === 'Skickar …' && (await guesser.text('#head')) !== 'Du har gissat', 'no promise that the guess arrived')
    await guesser.shot('phone-11-offline')
    await offline(guesser, false)
    await phase(screen, 'reveal', 20_000)
    await landed(guesser)
    expect((await guesser.text('#flash b')) !== 'Tiden är ute!', 'the guess to arrive when the internet is back')
    expect((await guesser.text('#notice')) === '', 'the message on the phone to go away')
    await offline(screen, true)
    await screen.until('document.querySelector("#notice").textContent.includes("Ingen kontakt")', 'the TV to say that the internet is gone', 7000)
    await offline(screen, false)
    await screen.until('document.querySelector("#notice").textContent === ""', 'the message on the TV to go away', 20_000)
    for (const one of [screen, guesser]) one.errors.splice(0, one.errors.length, ...one.errors.filter((error) => !error.includes('ERR_INTERNET_DISCONNECTED')))
    return ['both the phone and the TV say so, and the guess gets through when it is back']
  },

  async 'ten players, and a phone held sideways'() {
    const screen = await tv('TV 6', { goal: 10 })
    const wide = await phone('Liggande', screen.code, 844, 390)
    const others = []
    for (let i = 0; i < 9; i += 3) others.push(...await Promise.all([0, 1, 2].map((n) => phone(`Wilhelmina ${i + n}`, screen.code, 320, 568))))
    await screen.until('document.querySelectorAll(".player").length === 10', 'ten players', 20_000)
    await wait(700)
    await screen.shot('tv-10-lobby-ten')
    // Nine songs on every timeline, by changing the saved game and letting the TV carry on from it.
    const address = `http://127.0.0.1:8080/v1/projects/demo-refrang/databases/(default)/documents/rooms/${screen.code}`
    const headers = { Authorization: 'Bearer owner' }
    await screen.go('/')
    const { fields } = await (await fetch(address, { headers })).json()
    const values = [1955, 1963, 1971, 1978, 1984, 1991, 1999, 2008, 2016].map((year, i) => ({ mapValue: { fields: { year: { integerValue: year }, title: { stringValue: i % 3 ? 'Dancing Queen' : "I Can't Help Myself (Sugar Pie, Honey Bunch)" } } } }))
    for (const one of Object.values(fields.players.mapValue.fields)) one.mapValue.fields.cards = { arrayValue: { values } }
    Object.assign(fields, { phase: { stringValue: 'play' }, round: { integerValue: 1 }, turn: fields.order.arrayValue.values[0] })
    await fetch(address, { method: 'PATCH', headers, body: JSON.stringify({ fields }) })
    await screen.click('#open')
    await playing(screen)
    await canAnswer(wide)
    await wait(1200)
    await wide.shot('phone-12-sideways')
    const row = await wide.run('document.querySelector(".row").getBoundingClientRect().height')
    expect(row >= 30, `rows you can read and touch on a phone held sideways, got ${row}`)
    // Turned upright in the middle of the song.
    await wide.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
    await wait(700)
    await wide.shot('phone-13-upright')
    expect((await wide.run('document.querySelector(".row").getBoundingClientRect().height')) > 50, 'higher rows when the phone is upright')
    const { year } = await screen.run('songNow()')
    await wide.click('.row')
    await wait(900)
    await screen.shot('tv-11-track-ten')
    await answer(wide, year, true)
    await phase(screen, 'reveal', 5000)
    await landed(wide)
    await wait(1300)
    await screen.shot('tv-12-reveal-ten')
    const points = await scores(screen)
    expect(points.match(/ 10(,|$)/g)?.length === 1 && points.includes('Liggande 10'), `one winner with ten songs, got ${points}`)
    // Nobody presses, so the winner has to come by itself.
    await phase(screen, 'win', 8000)
    const size = await screen.run('parseFloat(getComputedStyle(document.querySelector(".player b")).fontSize)')
    return [`names are ${size.toFixed(0)} px high with ten long names, rows ${row} px on a phone held sideways`]
  },
}

games['one person with everything on the same computer'] = async () => {
  const screen = await tv('TV 3', { goal: 5 })
  const me = await phone('Ensam', screen.code, 390, 700, screen)
  await screen.until('document.querySelectorAll(".player").length === 1', 'the player')
  await me.click('#start')
  await playing(screen)
  await canAnswer(me)
  await wait(2200)
  await me.shot('phone-9-solo')
  const { year } = await screen.run('songNow()')
  const began = Date.now()
  await answer(me, year, true)
  await phase(screen, 'reveal', 3000)
  await landed(me)
  await wait(1000)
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
      // The published game doesn't tell the song or whose turn it is, so read it like a person would.
      await screen.until('document.querySelector("#tv").dataset.phase === "play" && document.querySelector("#waiting").textContent.includes("Gissa på mobilen")', 'a song', 25_000)
      const guesser = (await screen.text('#question')).startsWith('Mamma') ? mamma : pappa
      await canAnswer(guesser)
      await wait(1500)
      const before = await track(screen)
      await guesser.click('.row')
      await wait(1200)
      expect((await track(screen)) !== before, 'the TV to follow the card')
      if (round === 1) await Promise.all([screen.shot('live-2-play'), guesser.shot('live-3-phone')])
      await guesser.click('#lock')
      await phase(screen, 'reveal', 6000)
      await Promise.all([mamma, pappa].map(landed))
      await wait(900)
      log.push(`${guesser.name}: ${await screen.text('#year')} ${await screen.text('#song')}: ${await scores(screen)}`)
      await mamma.click('#lock')
    }
    await phase(screen, 'play')
    await screen.run('window.confirm = () => true; document.querySelector("#end").click()')
    await mamma.until('document.querySelector("#problem").textContent.includes("avslutat")', 'the phones to hear that the game ended')
    log.push('ended for everyone, room removed')
    return log
  },
}

// ONLY=internet plays just the games with that word in their name.
const playNow = LIVE ? live : Object.fromEntries(Object.entries(games).filter(([name]) => name.includes(process.env.ONLY ?? '')))
const results = await Promise.allSettled(Object.entries(playNow).map(async ([name, play]) => [name, await play()]))
let failed = false
Object.keys(playNow).forEach((name, i) => {
  const result = results[i]
  if (result.status === 'rejected') failed = true
  console.log(`\n${result.status === 'rejected' ? 'FAILED' : 'passed'}: ${name}\n  ${result.status === 'rejected' ? result.reason.message : result.value[1].join('\n  ')}`)
})
for (const page of pages) if (page.errors.length) { failed = true; console.log(`errors on ${page.name}:`, page.errors) }
void finish(failed ? 1 : 0)
