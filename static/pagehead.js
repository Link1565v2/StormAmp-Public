"use strict";
// The top of every page (30 Dec 2026, the user: one layout everywhere, and "consolidate ... so there isn't a bunch of
// different modules doing essentially the same thing"): the picture beside the name, the Play row, the other buttons,
// and the page's search bar. An artist's, an album's, a mix's, a book's, a service's playlist and the rest are drawn by
// arHead; a playlist's page and the editor have the same parts in index.html, as they're there from the start.
//
//   .ph                        the whole top
//     .ar-head                 picture, name, buttons (style.css .ar-*)
//     .ph-bar                  the page's search bar, with the Keep Top button on its right
//
// On a phone the page scrolls as one (its .view), whichever page it is. Keep Top (like Excel's Freeze Panes, the user's
// ask) says what the top does then: off, it scrolls away and only .ph-bar stays; on, all of it stays. One choice for
// every page, kept on this device. style.css does the rest with position: sticky, so nothing here follows the scroll.
// On a computer .ph is no box at all, and there's no button.
const PH_KEY = "ppe.keepTop";
let phKept = false;
try { phKept = localStorage.getItem(PH_KEY) === "1"; } catch {}
const phTitle = () => phKept ? "The top stays on screen: tap to let it scroll away, leaving the search bar" : "The top scrolls away: tap to keep it on screen";
const phBtn = () => `<button type="button" class="ghost icon ph-tog" aria-pressed="${phKept}" aria-label="Keep Top On Screen" title="${phTitle()}">` +
  `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4" width="17" height="16" rx="2"/><path class="ph-band" d="M3.5 6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v4h-17z"/><path d="M8 15h8"/></svg></button>`;
const PH_FIND = `<input type="search" class="ph-find" placeholder="Find on this page" aria-label="Find on this page" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">`;

// sub: the lines under the name. play: the Play row. acts: the other buttons, in one order: Open In Plex, Add To
// Playlist, what's done to it, then where else it is. find: the page's own search box, if it has one (none: one that
// looks through the rows on the page; false: a page with nothing to look through, so no bar). under: more of the top,
// below the buttons. more: something among the buttons that isn't one.
const arHead = (pic, name, sub, acts, play = "", { find = PH_FIND, under = "", more = "" } = {}) => {
  const head = `<div class="br-head ar-head${pic ? "" : " ar-nopic"}"><div class="ar-in">${pic}<div class="meta"><strong>${esc(name)}</strong>${sub}</div>` +
    (play || acts || more ? `<div class="ar-btns">${play}${acts ? `<div class="ar-acts">${acts}</div>` : ""}${more}</div>` : "") + `</div></div>${under}`;
  return find ? `<div class="ph">${head}<div class="ph-bar">${find}${phBtn()}</div></div>` : head;
};

function phSet(on) {
  phKept = on;
  try { localStorage.setItem(PH_KEY, on ? "1" : "0"); } catch {}
  phShow();
}
function phShow() {
  document.body.classList.toggle("ph-keep", phKept);
  for (const b of document.querySelectorAll(".ph-tog")) { b.setAttribute("aria-pressed", phKept); b.title = phTitle(); }
}
for (const x of document.querySelectorAll(".ph-tog-here")) x.outerHTML = phBtn();     // (index.html's own)
phShow();
document.addEventListener("click", (ev) => { if (ev.target.closest?.(".ph-tog")) { ev.stopPropagation(); phSet(!phKept); } }, true);

// On a phone the buttons under a name are small squares with a picture (style.css "icons on a phone"): holding one says
// what it is, as a mouse would by pointing at it, and does nothing else.
let phHold = 0, phHeld = false;
const phIcon = (ev) => { const b = isPhone() && ev.target.closest?.(".ar-btns :is(button, a)"); return b && getComputedStyle(b).fontSize === "0px" ? b : null; };
const phName = (b) => (b.getAttribute("aria-label") || b.innerText).replace(/[↗⬇↓☆★✓]|^\+/g, "").trim();
document.addEventListener("touchstart", (ev) => {
  clearTimeout(phHold); phHeld = false;
  const b = ev.touches.length === 1 && phIcon(ev);
  if (b) phHold = setTimeout(() => { phHeld = true; toast(phName(b), 2500); }, 450);
}, { capture: true, passive: true });
for (const e of ["touchmove", "touchend", "touchcancel"]) document.addEventListener(e, () => clearTimeout(phHold), { capture: true, passive: true });
document.addEventListener("contextmenu", (ev) => { if (phIcon(ev)) ev.preventDefault(); }, true);     // (a link's own menu)
document.addEventListener("click", (ev) => { if (phHeld) { phHeld = false; ev.preventDefault(); ev.stopImmediatePropagation(); } }, true);

// what scrolls: on a phone the whole page, on a computer the list itself (or the list in the Add Tracks drawer)
const scrollerOf = (el) => (isPhone() && el?.closest(".view")) || el;

// the editor's selection bar: beside its search box on a computer, along the bottom of a phone's screen
{ const m = matchMedia("(max-width: 820px)"), bar = document.querySelector("#selBar"), row = bar.parentNode;
  const place = () => m.matches ? document.querySelector("#viewEditor").append(bar) : row.append(bar);
  m.addEventListener("change", place); place(); }

// A library page just drawn: what's under its top goes in a box of its own, so the top can stay while that scrolls
// (the library lays its rows out as a grid, and nothing in a grid can stay put past its own row)
function phWrap(body) {
  const ph = body.querySelector(":scope > .ph");
  body.classList.toggle("br-paged", !!ph);
  if (!ph) return;
  const box = document.createElement("div");
  box.className = "br-in";
  while (ph.nextSibling) box.append(ph.nextSibling);
  ph.after(box);
}
const phIn = (body) => body.querySelector(":scope > .br-in") || body;
// a section put first under the page's top (false: the page has none)
function phUnder(body, el) {
  const head = body.querySelector(".ph") || body.querySelector(".br-head");
  if (!head) return false;
  const next = head.nextElementSibling;
  next?.classList.contains("br-in") ? next.prepend(el) : head.after(el);
  return true;
}

// Find on this page: the rows without the words hidden, and a heading with no rows left. A page that draws its rows
// again meanwhile (a sync page, a download's marks) has it done again.
const PH_ROWS = ".results > li, .br-row, .td-songs > li, .rd-list > li", PH_HEADS = ".br-sec, .br-disc";
let phWatch = null;
function phFind(inp) {
  const ph = inp.closest(".ph"), host = ph?.parentElement;
  phWatch?.disconnect(); phWatch = null;
  if (!host) return;
  const m = TF.matcher(inp.value.trim());
  let head = null, any = false;
  const done = () => { if (head) head.classList.toggle("ph-no", !!m && !any); };
  for (const el of host.querySelectorAll(`:is(${PH_ROWS}, ${PH_HEADS})`)) {
    if (ph.contains(el)) continue;
    if (el.matches(PH_HEADS)) { done(); head = el; any = false; continue; }
    const on = !m || m((el.querySelector(".meta, .td-main, .rd-meta") || el).textContent);
    el.classList.toggle("ph-no", !on);
    any = any || !!on;
  }
  done();
  if (!m) return;
  phWatch = new MutationObserver(() => { if (inp.isConnected) phFind(inp); else { phWatch?.disconnect(); phWatch = null; } });
  phWatch.observe(host, { childList: true, subtree: true });
}
document.addEventListener("input", (ev) => { if (ev.target.matches?.(".ph-find")) phFind(ev.target); });
document.addEventListener("keydown", (ev) => {
  if (!ev.target.matches?.(".ph-find")) return;
  if (ev.key === "Enter") ev.target.blur();
  else if (ev.key === "Escape" && ev.target.value) { ev.stopPropagation(); ev.target.value = ""; phFind(ev.target); }
});
