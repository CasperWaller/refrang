/** Notes that float up from the speakers, and confetti. Drawn on one canvas over the big screen. */

import { colours } from './theme'

interface Bit {
  kind: 'note' | 'confetti'
  x: number
  y: number
  dx: number
  dy: number
  turn: number
  spin: number
  age: number
  life: number
  size: number
  colour: string
}

const between = (low: number, high: number) => low + Math.random() * (high - low)

export class Effects {
  private bits: Bit[] = []
  private canvas: HTMLCanvasElement
  private pen: CanvasRenderingContext2D

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.pen = canvas.getContext('2d')!
  }

  note(side: 0 | 1): void {
    this.bits.push({
      kind: 'note', x: side ? between(1290, 1450) : between(150, 310), y: 226, dx: between(-30, 30), dy: between(-105, -78),
      turn: between(-0.3, 0.3), spin: between(-0.5, 0.5), age: 0, life: 1.5, size: between(0.85, 1.3), colour: colours.text,
    })
  }

  confetti(x: number, y: number, count: number, power: number): void {
    const mix = [colours.a, colours.b, colours.text, colours.song]
    for (let i = 0; i < count; i++) {
      const angle = between(-2.5, -0.64)
      const speed = between(0.45, 1) * power
      this.bits.push({
        kind: 'confetti', x, y, dx: Math.cos(angle) * speed, dy: Math.sin(angle) * speed,
        turn: between(0, 6), spin: between(-9, 9), age: 0, life: between(2.4, 3.6), size: between(9, 18), colour: mix[i % 4],
      })
    }
  }

  clear(): void {
    this.bits = []
  }

  draw(seconds: number): void {
    const { pen, canvas } = this
    pen.clearRect(0, 0, canvas.width, canvas.height)
    this.bits = this.bits.filter((bit) => (bit.age += seconds) < bit.life && bit.y < canvas.height + 30)
    for (const bit of this.bits) {
      if (bit.kind === 'confetti') {
        bit.dy += 900 * seconds
        bit.dx *= 1 - 0.9 * seconds
        bit.dy *= 1 - 0.55 * seconds
      }
      bit.x += bit.dx * seconds
      bit.y += bit.dy * seconds
      bit.turn += bit.spin * seconds
      pen.save()
      pen.translate(bit.x, bit.y)
      pen.rotate(bit.turn)
      pen.fillStyle = pen.strokeStyle = bit.colour
      pen.globalAlpha = Math.min(1, (bit.life - bit.age) * 2, bit.age * 8)
      if (bit.kind === 'note') this.drawNote(bit.size)
      else {
        pen.scale(1, Math.cos(bit.age * 7 + bit.size))
        pen.fillRect(-bit.size / 2, -bit.size * 0.35, bit.size, bit.size * 0.7)
      }
      pen.restore()
    }
  }

  private drawNote(size: number): void {
    const { pen } = this
    pen.scale(size, size)
    pen.beginPath()
    pen.ellipse(0, 0, 11, 8, -0.4, 0, 7)
    pen.fill()
    pen.lineWidth = 4
    pen.beginPath()
    pen.moveTo(9.5, -2)
    pen.lineTo(9.5, -36)
    pen.quadraticCurveTo(24, -30, 22, -14)
    pen.stroke()
  }
}
