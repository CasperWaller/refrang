import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain script without types
import { issueNumbers, markOn, marks, verdict, waitingFor } from '../scripts/check-blocked.mjs'
// @ts-expect-error a plain script without types
import { branchName, whyNot } from '../scripts/start-issue.mjs'

const issue = { number: 6, title: 'Spend stars on bonus abilities', state: 'open', assignees: [] as { login: string }[], labels: [{ name: 'enhancement' }] }
const open = { number: 4, title: 'Lock in', state: 'open' }
const closed = { number: 5, title: 'Stars', state: 'closed' }

describe('the issue of a pull request', () => {
  it('is found in the description', () => {
    expect(issueNumbers('Closes #12', 'thing')).toEqual([12])
    expect(issueNumbers('fixes: #3 and resolves #4', 'thing')).toEqual([3, 4])
  })
  it('is found in the name of the branch', () => {
    expect(issueNumbers('', 'fix/2-phones-hang')).toEqual([2])
    expect(issueNumbers('Closes #12', 'feature/6-stars')).toEqual([12, 6])
    expect(issueNumbers('Closes #6', 'feature/6-stars')).toEqual([6])
  })
  it('is not found in the empty template, or where an issue is only mentioned', () => {
    expect(issueNumbers('Closes #<!-- issue number -->', 'thing')).toEqual([])
    expect(issueNumbers('<!-- Closes #12 -->', 'thing')).toEqual([])
    expect(issueNumbers('Goes well with #12', 'release-2')).toEqual([])
  })
})

describe('the mark on a pull request', () => {
  const pull = (body: string | null) => ({ body, head: { ref: 'thing' } })
  const found = () => ({})
  it('is green when nothing blocks the issue', () => {
    expect(verdict(pull('Closes #6'), found, () => [closed])).toEqual({ state: 'success', description: 'Nothing blocks #6' })
  })
  it('is red and names what the issue is waiting for', () => {
    expect(verdict(pull('Closes #6'), found, () => [open, closed, { ...open, number: 8 }])).toEqual({ state: 'failure', description: '#6 is waiting for #4, #8' })
    expect(verdict(pull('Closes #6, closes #7'), found, (number: number) => (number === 7 ? [open] : []))).toEqual({ state: 'failure', description: '#7 is waiting for #4' })
  })
  it('is red without an issue', () => {
    expect(verdict(pull(null)).state).toBe('failure')
    expect(verdict(pull('Closes #11'), () => ({ pull_request: {} }), () => []).state).toBe('failure')
  })
  it('is never green when GitHub does not answer', () => {
    const silent = () => { throw new Error('No answer') }
    expect(verdict(pull('Closes #6'), silent, () => []).state).toBe('error')
    expect(verdict(pull('Closes #6'), found, silent).state).toBe('error')
  })
  it('fits in what GitHub allows', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ ...open, number: 100 + i }))
    const all = many.map((one) => `Closes #${one.number}`).join(', ')
    for (const text of [verdict(pull('Closes #6'), found, () => many), verdict(pull(all), found, () => []), verdict(pull(''))]) expect(text.description.length).toBeLessThanOrEqual(140)
  })
})

describe('pull requests with the same commit', () => {
  const pull = (number: number, sha: string) => ({ number, head: { sha } })
  const states = (red: number[]) => ({ number }: { number: number }) => ({ state: red.includes(number) ? 'failure' : 'success', description: '' })
  it('are only green when all of them are, in any order', () => {
    const pulls = [pull(1, 'a'), pull(2, 'a'), pull(3, 'b')]
    for (const red of [1, 2]) {
      const found = marks(pulls, states([red]))
      expect(found.get('a')).toMatchObject({ state: 'failure', number: red })
      expect(found.get('b').state).toBe('success')
    }
    expect(marks(pulls, states([])).get('a').state).toBe('success')
  })
})

describe('the mark that is there now', () => {
  it('is found among the others', () => {
    const mark = { context: 'Blocked', state: 'success' }
    expect(markOn('abc', () => ({ statuses: [{ context: 'Other' }, mark] }))).toEqual(mark)
    expect(markOn('abc', () => ({ statuses: [] }))).toBeUndefined()
  })
  it('counts as missing when GitHub does not answer, so a new one is set', () => {
    expect(markOn('abc', () => { throw new Error('No answer') })).toBeUndefined()
  })
})

describe('starting on an issue', () => {
  it('works when nothing is in the way', () => {
    expect(whyNot(issue, [], 'elsa', [])).toEqual([])
    expect(whyNot({ ...issue, assignees: [{ login: 'elsa' }] }, [closed], 'elsa', [])).toEqual([])
  })
  it('waits for open blockers, and only those', () => {
    expect(waitingFor([open, closed])).toEqual(['#4 Lock in'])
    expect(whyNot(issue, [open, closed], 'elsa', [])).toEqual(['It is waiting for #4 Lock in'])
  })
  it('is stopped if it is closed, taken or already being solved', () => {
    expect(whyNot({ ...issue, state: 'closed' }, [], 'elsa', [])).toEqual(['It is closed.'])
    expect(whyNot({ ...issue, assignees: [{ login: 'mats' }] }, [], 'elsa', [])).toEqual(['It is assigned to mats.'])
    expect(whyNot(issue, [], 'elsa', [{ number: 40, body: null, head: { ref: 'feature/6-stars' } }])).toEqual(['It is already in pull request #40.'])
    expect(whyNot({ ...issue, pull_request: {} }, [], 'elsa', [])).toEqual(['It is a pull request, not an issue.'])
  })
  it('gives the branch a name that the check understands', () => {
    expect(branchName(issue)).toBe('feature/6-spend-stars-on-bonus-abilities')
    expect(branchName({ ...issue, title: "Phones hang: \"Nästa låt\" doesn't work", labels: [{ name: 'bug' }] })).toBe('fix/6-phones-hang-nasta-lat-doesnt')
    expect(issueNumbers('', branchName(issue))).toEqual([6])
  })
})
