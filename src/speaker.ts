/** The two speakers that live on the screen: tweeters for eyes, and a woofer that pumps with the bass. */

export type Mood = 'sleep' | 'awake' | 'wide' | 'joy' | 'sad'

const eye = (x: number) => `
  <circle cx="${x}" cy="100" r="48" fill="var(--rim)"/><circle cx="${x}" cy="100" r="40" fill="var(--eye)"/>
  <g class="open"><g class="lid"><circle cx="${x}" cy="100" r="30" fill="#fff"/><circle class="pupil" cx="${x}" cy="100" r="14" fill="var(--eye)"/></g></g>
  <path class="shut" d="M${x - 22} 102q22 18 44 0" fill="none" stroke="var(--lid)" stroke-width="7" stroke-linecap="round"/>
  <path class="joy" d="M${x - 24} 110q24-36 48 0" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round"/>`

export function speaker(id: string, mood: Mood, which: 'a' | 'b' = 'a'): string {
  const [body, shade] = [`var(--${which})`, `var(--${which}d)`]
  return `<svg class="speaker" id="${id}" data-mood="${mood}" viewBox="0 0 300 450" aria-hidden="true"><g class="body">
    <rect x="48" y="420" width="46" height="30" rx="8" fill="${shade}"/><rect x="206" y="420" width="46" height="30" rx="8" fill="${shade}"/>
    <rect x="8" y="8" width="284" height="426" rx="46" fill="${shade}"/><rect x="8" y="8" width="284" height="414" rx="46" fill="${body}"/>
    ${eye(90)}${eye(210)}
    <circle cx="150" cy="288" r="122" fill="var(--rim)"/><circle cx="150" cy="288" r="110" fill="var(--eye)"/>
    <g class="cone"><circle cx="150" cy="288" r="92" fill="var(--cone)"/></g>
    <g class="cone"><circle cx="150" cy="288" r="64" fill="var(--cone2)"/></g>
    <g class="cone"><circle cx="150" cy="288" r="36" fill="var(--song)"/><path d="M130 278a22 22 0 0 1 16-12" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="6" stroke-linecap="round"/></g>
  </g></svg>`
}

export interface Pose {
  /** How hard the music hits right now, from 0 to about 1. */
  beat: number
  now: number
  side: 0 | 1
  look: [number, number]
  doing: 'rest' | 'listen' | 'dance'
  shake: boolean
}

const PUMP = [0.075, 0.17, 0.36]

export function pose(element: Element, { beat, now, side, look, doing, shake }: Pose): void {
  const mood = (element as SVGElement).dataset.mood as Mood
  const seconds = now / 1000
  const mirror = side ? -1 : 1
  const dancing = doing === 'dance'
  const breath = mood === 'sleep' ? 0.5 + 0.5 * Math.sin(seconds * 1.5 + side) : 0

  const hop = dancing ? Math.abs(Math.sin(seconds * 5.2 + side * 0.6)) * 46 : beat * 13
  let lean = Math.sin(seconds * 2.9 + side * Math.PI) * 1.5 * (doing === 'listen' ? 1 : 0.4)
  if (dancing) lean = Math.sin(seconds * 5.2 + side) * 6
  else if (mood === 'sleep') lean = mirror * (2 + breath)
  else if (mood === 'sad') lean = mirror * 2
  if (shake) lean += (Math.random() - 0.5) * 5
  const squash = dancing ? 0 : beat * 0.035 - breath * 0.012 + (mood === 'sad' ? 0.03 : 0)
  element.querySelector('.body')!.setAttribute('transform',
    `translate(150 ${(450 - hop).toFixed(1)}) rotate(${lean.toFixed(2)}) scale(${(1 + squash * 0.8).toFixed(3)} ${(1 - squash).toFixed(3)}) translate(-150 -450)`)

  element.querySelectorAll('.cone').forEach((cone, i) => {
    cone.setAttribute('transform', `translate(150 288) scale(${(1 + beat * PUMP[i]).toFixed(3)}) translate(-150 -288)`)
  })
  element.querySelectorAll('.pupil').forEach((pupil) => {
    pupil.setAttribute('transform', `translate(${(look[0] * mirror * 13).toFixed(1)} ${(look[1] * 13).toFixed(1)})`)
  })
  const wide = mood === 'wide' ? 1.25 : 1
  element.querySelectorAll('.open').forEach((open, i) => {
    const x = i ? 210 : 90
    open.setAttribute('transform', `translate(${x} 100) scale(${wide}) translate(${-x} -100)`)
  })
}
