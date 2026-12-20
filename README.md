# FocusTube

FocusTube is a YouTube playlist player with a built-in Pomodoro timer, timestamped notes, tasks, ambient sounds and focus stats. It's a static site written in plain HTML, CSS and ES modules, with no build step and one optional Netlify Function.

## Run locally
```
netlify dev --port 8889      # or any static server pointed at public/
```

## Deploy on Netlify
1. Push the repo. `netlify.toml` publishes `public/` and needs no build command.
2. Optional: set `YOUTUBE_API_KEY` so full playlist imports run through `/api/yt/playlist`. Without the key, imports fall back to the YouTube IFrame API.

## Roadmap
See PLAN.md. Still to build: the Theme panel UI, the PWA manifest and service worker, and a QA pass.
