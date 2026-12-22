// static/textfold.js through node, for check_textfold.py: reads {fold: [text…], match: [[query, [names…]]…],
// mark: [[text, query]…]} on stdin, prints {fold: [[folded, plain]…], match: [true/false…], mark: [html…], words: […]}.
const TF = require("../static/textfold.js");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", () => {
  const c = JSON.parse(input);
  const out = {
    fold: c.fold.map((s) => [TF.fold(s), TF.foldMap(s, true).s]),
    maps: c.fold.map((s) => TF.foldMap(s).at),
    match: c.match.map(([q, names]) => TF.matches(q, ...names)),
    // (the same through a matcher against a hay made beforehand: how the long lists use it)
    matchHay: c.match.map(([q, names]) => { const m = TF.matcher(q); return !m || m.hay(TF.hayOf({}, names)); }),
    mark: c.mark.map(([t, q]) => TF.mark(t, q, esc)),
  };
  process.stdout.write(JSON.stringify(out));
});
