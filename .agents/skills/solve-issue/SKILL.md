---
name: solve-issue
description: Take a GitHub issue in this repo from start to pull request. Use when asked to solve, fix, build or continue an issue ("solve #12"), to pick the next issue, or to make any change to the code.
---

# Solve an issue

The issue is the spec. If there is none for the task, follow `write-issue` first.

## 1. Choose

If the developer named an issue, take that one. If they asked what to do next, recommend one and wait for a yes:

```sh
gh issue list --state open --json number,title,labels,assignees,milestone
gh pr list
gh api 'repos/{owner}/{repo}/issues/<n>/dependencies/blocked_by' --jq '.[] | select(.state == "open") | .number'   # empty: not blocked
```

Skip issues that are blocked, assigned to someone else or already in a pull request. Then go by priority (P0, P1, P2),
and prefer one that unblocks others.

## 2. Check that it can start

```sh
gh issue view <n> --comments
git status
```

- If there are uncommitted changes you didn't make, ask before doing anything with them.
- If the issue leaves a choice to a person, such as colours, show the options and wait for the answer.

## 3. Branch

```sh
npm run start-issue <n>
npm install
```

It creates the branch from the latest `main`. If you're asked to continue an issue that already has a branch or a pull
request of the developer's own, switch to that branch instead. For any other no, tell the developer why and wait. Never
create the branch by hand to get around it. The check "Blocked" also stops the pull request if the issue is waiting for
another one, but it doesn't notice if the issue is someone else's.

## 4. Build

- Read the files under "Files to touch", and `src/game.ts` if the rules are involved.
- Work in this order where it applies: rules in `src/game.ts` with tests, `firestore.rules` with tests, `src/rooms.ts`,
  big screen, phone, `README.md`.
- Think through what always goes wrong in this game: a phone or the big screen reloads, a player leaves in their turn,
  the internet is slow, two people press at once, and a game is open while a new version is released.
- A new field in the room has to be allowed in `firestore.rules` and brought along in `open()` in `src/tv.ts`.
- Stay within the issue. Open a new issue for anything else you find.
- Commit each step that works, with the developer's own git identity and no AI credit lines.

## 5. Test

Follow `test-game`. Go through every acceptance criterion, and note how you checked it.

## 6. Pull request

```sh
git push -u origin HEAD
gh pr create --title "<what>" --body-file <file>
gh pr checks --watch
```

Fill in `.github/pull_request_template.md`, with `Closes #<n>`. Leave a criterion unticked if you couldn't check it,
and say what's left. Add pictures if something on screen changed.

## 7. Review

Read the findings with `gh pr view <pr> --comments` and
`gh api 'repos/{owner}/{repo}/pulls/<pr>/comments'`. Fix P0 and P1 on the branch and push. Take P2 and P3 only if it's a
small change in files you already touch. If a finding is wrong, tell the developer why and let them decide.

Finish by telling the developer in a few plain sentences what changed, what you tested and what they should try on a
real phone. They merge.
