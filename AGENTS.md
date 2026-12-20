# AGENTS

- Static site in `public/`, no build step. Netlify Function: `netlify/functions/yt.mts` (playlist import + oEmbed).
- `public/js/theme-core.js` is a classic script loaded in `<head>`. It computes every CSS variable (colours, glass, contrast) and exposes `window.FTTheme`.
- ES modules: `app.js` (entry), `store.js` (versioned localStorage key `focustube:data:v1` + event bus `on/emit`), `dom.js` (`h()` helper), `player.js`, `library.js`, `timer.js`, `tasks.js`, `notes.js`, `sounds.js`, `stats.js`, `ui.js`.
- Conventions: never use innerHTML with user text (use `h()`/textContent). Take all colours from CSS variables. Modules talk to each other through store events.
- The timer stores `endsAt` timestamps so it stays correct in background tabs.
- Remaining work is in PLAN.md.
