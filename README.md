# Post reminder

A Home Screen web app that sends five "time to post" notifications a day.

- `docs/` is the app (served by GitHub Pages): the day's five posting times with a checkbox per app.
- `send.mjs` sends the notification. The workflow in `.github/workflows/remind.yml` runs it every hour; it sends only
  in the hours listed in `config.json` (in that time zone), a random few minutes late.
- To change the times or the apps, edit `config.json` and `docs/config.js` together.
- Secrets (GitHub → Settings → Secrets): `VAPID_PUBLIC`, `VAPID_PRIVATE`, `PUSH_SUBSCRIPTIONS` (the code the app shows
  after "Turn on reminders"; a JSON list when there is more than one phone). Variable: `VAPID_SUBJECT` (the site's address).
