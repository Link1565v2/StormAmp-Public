"use strict";
// Playback controls over the full-screen visualiser (viz.js) and a music video shown big (mv.js), 2026-12-01, the
// user's: the song's time and seek bar, and Previous, Play / Pause and Next. They show with a tap (or the mouse
// moving), as the visualiser's own buttons do, and go with them. They're the player's own kinds (.js-prev, .js-play,
// .js-next, and a .js-seek in a .p-seek: player.js works and draws them, ppeControlsAdded), so they do what the player
// bar's do: the video's time and seeking while a video plays the song, and "Back to…" after a long jump.
// touched: called on any touch or press on them (the caller keeps them showing meanwhile).
function fullControls(touched) {
  const el = document.createElement("div");
  el.className = "full-ctl";
  el.innerHTML = `<div class="p-seek fc-seek"><span class="small js-cur">0:00</span>` +
    `<input type="range" class="slider js-seek" min="0" max="1000" value="0" aria-label="Position"><span class="small js-dur">0:00</span></div>` +
    `<div class="fc-btns"><button type="button" class="ghost icon js-prev" aria-label="Previous track" title="Previous"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6h2v12H6zM9.5 12 18 6v12z"/></svg></button>` +
    `<button type="button" class="p-play js-play" aria-label="Play or pause" title="Play / Pause (Space)"></button>` +
    `<button type="button" class="ghost icon js-next" aria-label="Next track" title="Next"><svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M16 6h2v12h-2zM6 6l8.5 6L6 18z"/></svg></button></div>`;
  // (theirs alone: dragging the seek bar isn't a swipe to the next song, a press isn't a tap for the song's name; the
  // click still goes on to player.js's buttons)
  for (const t of ["pointerdown", "pointermove", "pointerup", "touchstart", "touchmove", "touchend"])
    el.addEventListener(t, (ev) => { ev.stopPropagation(); if (touched) touched(); }, { passive: true });
  el.addEventListener("click", (ev) => { if (touched) touched(); if (!ev.target.closest("button, input")) ev.stopPropagation(); });
  return el;
}
// once it's on the page (and again each time it's put back)
function fullControlsAdded(el) { if (window.ppeControlsAdded) window.ppeControlsAdded(el); }
