---
name: ship
description: Finish an Inkwell build and put it live - backup, pull request, checks, merge, confirm GitHub Pages and Cloudflare, walkthrough guide, tell Michael. Use when a feature or fix is done and ready to go out.
---

# Ship a finished Inkwell build

Done means: the change is merged, the publish run for that merge is green on
both GitHub Pages and Cloudflare (for a change only in `supabase/`, the
`server.yml` run instead), a copy of the code sits outside GitHub, and
Michael has been told it is live and what to try. The GitHub limits in
`CLAUDE.md` apply throughout (one builder at a time, one PR per feature, stop on
any rate-limit error).

The order below matters: the backup comes before anything goes to GitHub, and
"live" is only said after the publish run for the final merge is green.

1. **Backup.** Commit the batch, then save a bundle outside GitHub:
   `git bundle create /mnt/project-files/code-backup/<topic>-<YYYY-MM-DD>/inkwell.bundle HEAD main`
   (in a session without the project's shared files, put it wherever Michael
   keeps code copies and say where).
2. **Pull request.** One PR for the feature, or add to the open one. Say in
   plain words what changes for Michael, on desktop and on the phone.
3. **Checks.** `deploy.yml` runs the tests in three shares; `server.yml` runs
   if `supabase/` changed. Fix real failures and push the fix to the same PR.
   A job that fails with no code reason may be re-run once; if it fails again,
   stop and tell Michael.
4. **Merge** (squash) once every check is green. Michael's standing rule is to
   merge and publish without waiting for him.
5. **Confirm it is live.** Read the "Publish Inkwell" run on main for the merge
   commit. A merge that only touches `supabase/` or `server.yml` doesn't start
   one; check its `server.yml` run instead. A newer app merge cancels an older
   run, so check the run for the last merge that changed the app. Both
   "Publish" (Pages) and "Publish to Cloudflare" must succeed, and
   the Cloudflare job must not have skipped its deploy with the
   "CLOUDFLARE_API_TOKEN not set" warning. If Cloudflare failed or skipped,
   tell Michael; the fallback is `npx wrangler deploy` from his desktop PC,
   which needs his go. If `supabase/` changed, the `server.yml` run on main
   must be green too, without a warning that the Supabase secrets are not set:
   with that warning the run is green but nothing was published. A cloud sandbox
   can't open github.io, so the run is the proof.
6. **Walkthrough guide.** A short Claude artifact page: dark-mode screenshots
   of the new feature with a caption each, desktop and phone, shortcuts spelled
   the Windows way. Seeded screenshots can be taken the way
   `docs/screenshots/capture.mjs` does (fake sync backend, Pacific dates).
7. **Tell Michael** it is live, with the time in Pacific, the PR, the guide,
   and what to try on Android. If something waits on him and he hasn't answered
   within about 12 hours, raise one Needs you call with the Inkwell connector
   and the thread's link. Don't add an Inkwell task unless he asks.
