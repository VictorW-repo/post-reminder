# Post reminder

A Home Screen web app that sends five "time to post" notifications a day.

- `docs/` is the app (served by GitHub Pages): the day's five posting times with a checkbox per app.
- `send.mjs` sends the notifications; `plan.mjs` decides what is due: each reminder at its hour in `config.json` (in that
  time zone) plus a few random minutes, and a follow-up 30 minutes after it.
- What keeps it going: one run of `.github/workflows/remind.yml` waits for the next notification, day and night, and
  starts a fresh run in its place before GitHub's 6-hour limit. (GitHub's own timer was tried first and is not dependable:
  it started 2 of 16 hourly runs, then none of its 5-minute runs in 100 minutes. It stays in the workflow as a backup.)
  The repository variable `STAY` (720) is what makes a run wait that long; with 50 a run only waits when a notification is
  less than 50 minutes away, which is right once something dependable starts the runs.
- The record of what was sent today and which run is waiting is `state.json` on the `state` branch; its commit list is the
  log. A run changes it with the file's version id, so the same notification is never sent twice.
- If the sender ever stops: Actions → Remind → Run workflow. The app shows "Reminders have stopped" when that is needed.
- To change the times or the apps, edit `config.json` and `docs/config.js` together (`check.mjs`, run by `publish.sh`, stops a publish when they disagree).
- Secrets (GitHub → Settings → Secrets): `VAPID_PUBLIC`, `VAPID_PRIVATE`, `PUSH_SUBSCRIPTIONS` (the code the app shows
  after "Turn on reminders"; a JSON list when there is more than one phone). Variable: `VAPID_SUBJECT` (the site's address).
