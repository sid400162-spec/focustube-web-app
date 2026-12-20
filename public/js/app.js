// Entry point: wires the existing modules together.
import { state, save } from './store.js';
import { initUI, initShortcuts, startTour } from './ui.js';
import { initPlayer, player } from './player.js';
import { initLibrary, importFromHash } from './library.js';
import { initTimer } from './timer.js';
import { initTasks } from './tasks.js';
import { initNotes } from './notes.js';
import { initSounds } from './sounds.js';
import { initStats } from './stats.js';

initUI();
initShortcuts({ player, closeTheme: () => { document.getElementById('themePanel').hidden = true; } });
initPlayer();
initLibrary();
initTimer();
initTasks();
initNotes();
initSounds();
initStats();
importFromHash();
if (!state.onboarded) setTimeout(startTour, 600);
save();
