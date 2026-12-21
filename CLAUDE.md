# Working on Inkwell with Claude

Inkwell is Michael's writing app and second brain: plain JavaScript, Vite and
Tiptap, local-first (IndexedDB) with sync through Supabase. He uses it on a
Windows desktop and an Android phone (Samsung S25 Ultra), so every feature has
to work with a mouse and keyboard and with touch, and shortcuts are written the
Windows way (Ctrl + K). He reads results in Pacific time.

## GitHub limits

Michael's GitHub account was suspended for a few days in Nov 2026 because about
ten agents were pushing at once. These limits keep it from happening again.
They apply to every Claude thread, agent and session that touches this
repository.

- One builder at a time in this repository: never run several agents or threads
  that push to it at once. Different repositories may push at the same time
  (Michael, Nov 11). Build a big feature one part after another.
- Commit in batches, not after every small edit. One pull request per finished
  feature or fix; add follow-up fixes to the open PR instead of opening new ones.
- Fixing a failing check and re-running it is fine. Re-run a flaky job at most
  once; if it fails again, stop and tell Michael.
- Never loop GitHub's API (bulk issues, comments, labels or branches).
- If GitHub returns any rate-limit error, stop all GitHub activity and tell
  Michael.
- If the account is ever suspended again: don't commit, push or open PRs until
  Michael says GitHub is restored. Work can go on in a local copy.

## Publishing

Michael's rule (Nov 14, 2026): when a build is finished and its checks pass,
merge it and let it publish without waiting for him, then tell him it is live.
Merging to main is what publishes: `deploy.yml` tests, publishes to GitHub
Pages and then to the Cloudflare Worker `inkwell`
(https://inkwell.laserbunny.workers.dev), the copy that keeps the app up if
GitHub is unavailable. Every GitHub publish must reach Cloudflare too. If the
"Publish to Cloudflare" job is skipped or fails, it falls back to
`npx wrangler deploy` from Michael's desktop PC, which needs his go.

A newer merge cancels a publish that is still running, so only the last run
reaches Cloudflare: check the run for the final merge. When a run is red, see
which job failed: if a test share or "Publish" failed, nothing went live; if
only "Publish to Cloudflare" failed, GitHub Pages is updated and Cloudflare is
not. The `ship` skill (`.claude/skills/ship/`) has the whole finish-a-build
routine.

## Copies of the code away from GitHub

The code must never live only on GitHub. After each batch of work, save a git
bundle (or a tar of the folder with its .git) to the project's shared files
under `code-backup/<what>-<date>/`.

## The server lives here

The server half of Inkwell, Scribe and Acro HQ (Supabase migrations and
functions) is in `supabase/`. `server.yml` runs its checks on a pull request and
publishes from main. A pull request that only touches `supabase/` does not
republish the app.

## Building and testing

- `npm test` builds and runs every file in `tests/` (about 45 minutes in one go).
  `npm test -- now desk` builds and runs only `tests/now.mjs` and
  `tests/desk.mjs`. While fixing, run only the files that failed; leave the
  full suite to the pull request's checks, which split it over three machines.
- Tests serve the built `dist/` (or `$DIST`), not the source: rebuild with
  `npx vite build` before running a test file directly, or you test a stale
  build.
- The checks run Playwright 1.56 on a slower machine than a cloud sandbox.
  Wait for state (`html[data-started="1"]`, a focused element, `.palette[data-loaded]`)
  rather than fixed delays. `THROTTLE=8` in some tests (aiprod, lookwall) slows
  the CPU to copy the runner; on 1.56 a touch's click has `detail` 0, so tell
  keys from touches by `e.pointerType`.
- Tests that don't stand in for the cloud wrap the browser with `withoutSync`
  (`tests/nosync.mjs`), because the checks' build has the Supabase settings.
  Shared helpers: `tests/kit.mjs` (`serve`), `tests/outliner-kit.mjs`,
  `tests/pagefirst.mjs`.
- The app reads the real clock, so a test that needs a coming date (a shoot
  day, a deadline) works it out from today; a fixed date breaks once it passes.
- Don't give a row the class `now`: `src/now.css` gives `.now` a full-screen
  min-height on a phone.
- Esc pressed outside text zooms out on the ruler, so close a panel with its
  own button in a test.

## Artifact pages that keep data

Claude artifact pages (review pages, trackers, guides with picks) that use the
artifact database: the data `onSnapshot` hands back is read-only (frozen).
Writing to it fails silently, so every button on an already-saved item looks
dead while it still re-saves. Deep-copy it first (`structuredClone(d.data())`)
before keeping or changing it.
