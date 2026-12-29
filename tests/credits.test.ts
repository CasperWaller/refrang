import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain script without types
import { creditLines } from '../scripts/check-credits.mjs'

describe('credit lines', () => {
  it('are found for AI tools', () => {
    for (const line of [
      'Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>',
      'co-authored-by: Copilot <198982749+Copilot@users.noreply.github.com>',
      'Co-authored-by: Someone <noreply@openai.com>',
      '🤖 Generated with [Claude Code](https://claude.com/claude-code)',
      '> Made with Cursor',
    ]) expect(creditLines(`Fix the clock\n\n${line}`), line).toEqual([line])
  })
  it('are not found for people or ordinary text', () => {
    for (const line of [
      'Co-authored-by: Elsa Berg <elsa@example.com>',
      'Co-authored-by: Claude Monet <claude.monet@example.com>',
      'Made with songs from Apple',
      'Ban AI credit lines',
    ]) expect(creditLines(line), line).toEqual([])
  })
})
