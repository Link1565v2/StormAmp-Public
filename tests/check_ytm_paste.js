// The YouTube Music sign-in pasted from a browser (static/tidal.js tdCookieFrom, 2026-12-23): run by check_ytm_paste.py.
//
// The function is cut out of tidal.js and given what each browser really copies (the shapes are from Chrome's and
// Firefox's own DevTools source), with made-up cookies: no browser, no network, no server. What it checks:
//  - every shape gives the same cookie line, with its first and last cookies whole;
//  - nothing else that was pasted (the authorization line above all) comes out with it;
//  - a paste with no cookie, or one that isn't signed in, says what to do instead and never repeats what was pasted.
"use strict";
const fs = require("fs");
const path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "static", "tidal.js"), "utf8");
const cut = /^function tdCookieFrom\([\s\S]*?^}\r?$/m.exec(src);
if (!cut) { console.log("FAIL  tdCookieFrom isn't in tidal.js"); process.exit(1); }
const from = new Function(`${cut[0]}; return tdCookieFrom;`)();
let fails = 0, passes = 0;
const ok = (cond, what) => { if (cond) passes++; else { fails++; console.log("FAIL  " + what); } };

const C = "VISITOR_INFO1_LIVE=fakeV-_1; SID=g.fake.sid; __Secure-3PSID=g.fake3; SAPISID=fake/Sap; __Secure-3PAPISID=fake/Sap; LOGIN_INFO=AFmm:QUQ3==; SIDCC=fake%3Dcc";
const H = [["accept", "*/*"], ["accept-language", "en-AU,en;q=0.9"], ["authorization", "SAPISIDHASH 1_SECRETHASH"],
  ["content-type", "application/json"], ["cookie", C], ["origin", "https://music.youtube.com"], ["user-agent", "Fake/1.0 (Windows NT 10.0; Win64)"]];
const URL_ = "https://music.youtube.com/youtubei/v1/browse?prettyPrint=false";
const cap = (n) => n.replace(/(^|-)[a-z]/g, (x) => x.toUpperCase());
const colons = (h, eol) => h.map(([n, v]) => `${n}: ${v}`).join(eol);
const shapes = {
  "Chrome/Edge Copy request headers": "POST /youtubei/v1/browse?prettyPrint=false HTTP/1.1\r\n:authority: music.youtube.com\r\n:method: POST\r\n" + colons(H, "\r\n") + "\r\n",
  "the same with plain line ends (a text box's)": "POST /youtubei/v1/browse?prettyPrint=false HTTP/1.1\n" + colons(H, "\n") + "\n",
  "Firefox Copy Request Headers": "POST /youtubei/v1/browse?prettyPrint=false HTTP/2\nHost: music.youtube.com\n" + colons(H.map(([n, v]) => [cap(n), v]), "\n"),
  "headers with no first line": colons(H, "\n"),
  "cookie first": colons([H[4], ...H.slice(0, 4)], "\n"),
  "cookie last": colons([...H.slice(0, 4), H[4]], "\n"),
  "the Headers panel, name then value": H.map(([n, v]) => `${n}\n${v}`).join("\n"),
  "the same, with colons": H.map(([n, v]) => `${n}:\n${v}`).join("\n"),
  "cookie sent as several lines": colons([...H.slice(0, 4), ...C.split("; ").map((c) => ["cookie", c]), ...H.slice(5)], "\n"),
  "cURL (bash), -b": `curl '${URL_}' \\\n  -H 'accept: */*' \\\n  -H 'authorization: SAPISIDHASH 1_SECRETHASH' \\\n  -b '${C}' \\\n  --data-raw '{"a":1}'`,
  "cURL (bash), -H cookie": `curl '${URL_}' -H 'Accept: */*' -H 'Cookie: ${C}' -H 'Authorization: SAPISIDHASH 1_SECRETHASH'`,
  "cURL (cmd)": `curl ^"${URL_}^" ^\r\n  -H ^"accept: */*^" ^\r\n  -b ^"${C.replace(/%/g, "^%^")}^" ^\r\n  -H ^"authorization: SAPISIDHASH 1_SECRETHASH^"`,
  "fetch (Node.js)": `fetch("${URL_}", {\n  "headers": {\n    "accept": "*/*",\n    "authorization": "SAPISIDHASH 1_SECRETHASH",\n    "cookie": ${JSON.stringify(C)}\n  },\n  "method": "POST"\n});`,
  "the cookie line": `cookie: ${C}`,
  "the cookie line, capital C and a trailing ;": `  Cookie: ${C};\n`,
  "the value alone (Cookie-Editor's Header String)": C,
  "the value, wrapped": C.replace("SID=g.fake.sid; ", "SID=g.fake\n.sid; "),
};
for (const [name, text] of Object.entries(shapes)) {
  let got; try { got = from(text, false); } catch (e) { got = "threw: " + e.message; }
  ok(got === C, `${name}: ${got}`);
}

// a cookie with what each shell has to escape in it, as each browser's own code writes it (Chrome's and Firefox's
// escapeStringWin and escapeStringPosix)
const O = C + '; ODD=a"b\\c!d&e|f%41g^h(i)';
const winChrome = (v) => '^"' + v.replace(/\\/g, "\\\\").replace(/"/g, '""').replace(/[^a-zA-Z0-9\s_\-:=+~'\/.',?;*]/g, "^$&").replace(/%(?=[a-zA-Z0-9_])/g, "%^") + '^"';
const winFox = (v) => '^"' + v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[^-a-zA-Z0-9\s_:=+~\/.',?;()*`]/g, "^$&").replace(/%(?=[a-zA-Z0-9_])/g, "%^") + '^"';
const posix = (v) => "$'" + v.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/!/g, "\\u0021") + "'";
for (const [name, text] of Object.entries({
  "Chrome cmd": `curl ${winChrome(URL_)} ^\r\n  -H ${winChrome("accept: */*")} ^\r\n  -b ${winChrome(O)} ^\r\n  -H ${winChrome('sec-ch-ua: "Brave";v="159"')}`,
  "Firefox cmd": `curl ${winFox(URL_)} ^\r\n  -H ${winFox("Accept: */*")} ^\r\n  -H ${winFox("Cookie: " + O)}`,
  "bash $'...'": `curl '${URL_}' \\\n  -H 'accept: */*' \\\n  -b ${posix(O)}`,
})) {
  let got; try { got = from(text, false); } catch (e) { got = "threw: " + e.message; }
  ok(got === O, `odd characters, ${name}: ${got}`);
}
// (the body of the request can't pass for a cookie)
try { from(`curl '${URL_}' -H 'accept: */*' --data-raw '{"x":"cookie: ${C}"}'`, false); ok(false, "a cookie in the body was taken"); } catch { ok(true); }

const refuses = (what, text, want, phone = false) => {
  try { ok(false, `${what}: taken as ${from(text, phone)}`); }
  catch (e) { ok(want.test(e.message) && !/SECRET|fake/i.test(e.message), `${what}: "${e.message}"`); }
};
const bare = H.filter(([n]) => n !== "cookie");
refuses("nothing pasted", "  ", /^Paste what Copy as cURL/);
refuses("headers with no cookie", colons(bare, "\n"), /no sign-in in what was pasted.*browse\?/);
refuses("cURL with no cookie", `curl '${URL_}' -H 'accept: */*'`, /no sign-in/);
refuses("just the address (Copy URL)", URL_.split("?")[0], /no sign-in/);
refuses("just the address, with its ?", URL_, /isn't from a signed-in|no sign-in/);
refuses("only the authorization line", "authorization: SAPISIDHASH 1_SECRETHASH", /no sign-in/);
refuses("signed out", colons([...bare, ["cookie", "VISITOR_INFO1_LIVE=fakeV; YSC=fake"]], "\n"), /signed-in YouTube Music page/);
refuses("SAPISID empty", "cookie: SAPISID=; __Secure-3PAPISID=fake", /signed-in/);
refuses("on a phone", colons(bare, "\n"), /Cookie-Editor/, true);

// which account it was for: read from every shape that says, never guessed, never out of the cookie
const cutA = /^function tdAccountFrom\([\s\S]*?^}\r?$/m.exec(src);
const acc = new Function(`${cutA[0]}; return tdAccountFrom;`)();
const A = [["accept", "*/*"], ["cookie", C], ["x-goog-authuser", "1"], ["x-goog-pageid", "123456789012345678901"], ["x-goog-visitor-id", "fake99"]];
for (const [name, text] of Object.entries({
  "cmd": A.map(([n, v]) => `-H ^"${n}: ${v}^"`).join(" ^\r\n"), "bash": A.map(([n, v]) => `-H '${n}: ${v}'`).join(" \\\n"),
  "headers": colons(A, "\n"), "panel": A.map(([n, v]) => `${n}\n${v}`).join("\n"), "Firefox": colons(A.map(([n, v]) => [cap(n), v]), "\n"),
  "fetch": JSON.stringify(Object.fromEntries(A), null, 2),
})) ok(JSON.stringify(acc(text)) === '{"authuser":"1","pageid":"123456789012345678901"}', `the account, ${name}: ${JSON.stringify(acc(text))}`);
ok(JSON.stringify(acc(C)) === "{}" && JSON.stringify(acc("")) === "{}", "a cookie line alone doesn't say which account");

// the steps say which row, and the box and handler use it
ok(/type <code>browse<\/code>/.test(src) && /<b>Copy as cURL<\/b>/.test(src), "the steps name the row and the menu item");
ok(/const cookie = tdCookieFrom\(box\?\.value, tdPhone\(\)\);\s*await api\(tdApi\("\/session"\), \{ cookie, \.\.\.tdAccountFrom\(box\?\.value\) \}\)/.test(src), "Use This Sign-In sends only what was found");
console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
