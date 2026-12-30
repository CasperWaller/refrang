import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain script without types
import { issueNumbers, waitingFor } from '../scripts/check-blocked.mjs'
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
