# Post reminder

A Home Screen web app that sends five "time to post" notifications a day.

- `docs/` is the app (served by GitHub Pages): the day's five posting times with a checkbox per app.
- `send.mjs` sends the notifications. The workflow in `.github/workflows/remind.yml` starts it every 5 minutes. GitHub's
  timer skips many of those starts, so a run keeps a record of what was sent today (`state.json` on the `state` branch),
  sends whatever is due and not sent yet, and waits for the next one when it is less than 50 minutes away. `plan.mjs`
  decides what is due: each reminder at its hour in `config.json` (in that time zone) plus a few random minutes, and a
  follow-up 30 minutes after it. The commit list of the `state` branch shows when each one went out.
- To change the times or the apps, edit `config.json` and `docs/config.js` together.
- Secrets (GitHub → Settings → Secrets): `VAPID_PUBLIC`, `VAPID_PRIVATE`, `PUSH_SUBSCRIPTIONS` (the code the app shows
  after "Turn on reminders"; a JSON list when there is more than one phone). Variable: `VAPID_SUBJECT` (the site's address).
