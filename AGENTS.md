# How we work

Refräng is a music timeline game for the TV and everyone's phones. `README.md` has the rules of the game, what
each file does and how to start it. This file has the rules for changing it, for people and for coding agents.

## Skills: read the matching one first

They're in `.agents/skills/<name>/SKILL.md`. Read and follow them even if your tool didn't load them.

| Skill | When |
| --- | --- |
| `solve-issue` | "Solve #12", "take the next issue", or any change to the code |
| `write-issue` | Something should be built or fixed and has no issue yet |
| `test-game` | Checking that a change works, before a pull request or when reviewing one |

## The workflow

Every task goes **issue → branch → pull request**. Nothing is pushed straight to `main`.

1. **Issue.** Reuse the task's issue, or open one from `.github/ISSUE_TEMPLATE/task.md` and fill in every
   section. Set a milestone and the area labels. Ask before assigning it to someone.
2. **Start** with `npm run start-issue <issue>`. It creates the branch from the latest `main`, such as `feature/12-pause`.
   It says no if the issue is blocked, closed, someone else's or already in a pull request. Then say so and wait.
   Never create the branch by hand to get around it.
3. **Blocked issues** can't be merged. The check "Blocked" is red while anything in the issue's "Blocked by" is open.
   It looks again when an issue is closed and about every 15 minutes, so a new blocker can take a while to show.
4. **Commit** in small steps that each build and pass the tests. Messages are short and imperative: `Add a loading phase`.
5. **Pull request** into `main` with `Closes #<issue>` and the template filled in. Without an issue it can't be
   merged. Only tick a criterion you have verified.
6. **Merge** when the checks pass and the review has no open P0 or P1 findings. P2 and P3 can stay open.
   An agent leaves the merge to the developer, unless they ask for it.

Never force-push, use `--no-verify` or merge past a failing check. One issue, one branch, one pull request.
If the work grows, open a new issue.

What a merge needs is in `.github/rulesets/protect-main.json`. GitHub doesn't read that file by itself, so when it changes,
the developer has to update the rules under Settings → Rules too. Until then a new check is only a warning.

## No AI credit lines, ever

- Commit with the developer's own git identity. Never change `user.name` or `user.email`.
- No co-author lines for AI tools, and no "Generated with", "Made with" or "Assisted by" lines in commits,
  pull requests, issues, comments, code or docs.
- Never add an AI tool as a collaborator or assignee.

`scripts/check-credits.mjs` checks every pull request for this.

## Code

- The simplest solution that works. No new libraries unless the task needs one, and then say why.
- `README.md` says what each file does. Rules go in `src/game.ts`, without any screen or network, and get tests.
- Every colour is in `src/theme.ts`.
- The phones must never get the song before the year is shown. `firestore.rules` makes sure of it, so run
  `npm run test:rules` when it changes.
- What players see is in Swedish. Code, issues and docs are in English.
- Run `npm run check` before every pull request, and `npm run test:game` when the game itself changes.
