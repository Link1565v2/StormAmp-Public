"use strict";
// A share link's page (app.py _link_page): straight on to it in StormAmp. (Chat apps don't run this: they show the page's preview.)
(() => {
  const m = location.pathname.match(/^\/link\/(song|album|artist)\/(\d{1,15})$/);
  location.replace(m ? `/?${m[1]}=${m[2]}` : "/");
})();
