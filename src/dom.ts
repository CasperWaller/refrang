/** Small helpers for both screens. */

export const find = <T extends Element = HTMLElement>(selector: string): T => document.querySelector<T>(selector)!
export const findAll = <T extends Element = HTMLElement>(selector: string): T[] => [...document.querySelectorAll<T>(selector)]

/** Names and song titles are text, never HTML. */
export const safe = (text: string): string =>
  text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`)

export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches

/** Things that happen a moment later. Cleared together when the screen changes. */
export class Later {
  private timers: number[] = []
  do(action: () => void, ms: number): void {
    this.timers.push(window.setTimeout(action, ms))
  }
  clear(): void {
    this.timers.forEach((timer) => clearTimeout(timer))
    this.timers = []
  }
}

/** Keeps the screen on. Phones release it when you switch app, so it's taken again when you're back. */
export function stayAwake(): void {
  const take = () => {
    if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').catch(() => {})
  }
  take()
  document.addEventListener('visibilitychange', take)
}

export const LOGO = '<svg viewBox="4 0 30 40" aria-hidden="true"><path d="M6 0h7v40H6zM17 0h3v40h-3z" fill="var(--text)"/><g fill="var(--song)"><circle cx="28" cy="13" r="4.4"/><circle cx="28" cy="27" r="4.4"/></g></svg>'
