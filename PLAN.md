# FocusTube plan

1. ✅ Project shell: netlify.toml, icons, HTML layout, glass CSS, theme engine (applied before first paint)
2. ✅ Store, player (IFrame API, seek, A-B loop, speed, resume, mini player), library (parsing, playlists, tags, search, import/export, share links)
3. ✅ Pomodoro timer, tasks, notes/bookmarks, Web Audio ambient sounds, stats page, badges, tour, toasts, focus/theater modes
4. ✅ Netlify Function `/api/yt/*` for playlist import (YOUTUBE_API_KEY) and oEmbed
5. ⬜ Theme panel UI (`public/js/theme.js`): presets, accent swatches, custom colours, glass controls, contrast warnings, reset. The engine (`window.FTTheme`) is already there; the palette button needs wiring.
6. ⬜ PWA: `public/manifest.webmanifest`, `public/sw.js` offline shell, registration in app.js, keep the manifest theme_color in sync
7. ⬜ QA pass: run in a browser at 360px / 1000px+, check keyboard and a11y, check contrast on every preset
