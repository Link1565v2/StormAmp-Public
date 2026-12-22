r"""Every filter and find box spells as the Library search does (18 Dec 2026).

The rules are written once per language - static/textfold.js (every web filter), TextFold.kt (the phone's On This
Phone search) and TextFold.cs (the Windows app's On This PC search) - and this proves they agree, and agree with the
Library search itself (textsearch.key):

1. textfold.js through node (check_textfold.js): the match cases below give the answers written here ("lolo" finds
   LØLØ, "acdc" AC/DC, "pink" P!nk, curly and straight apostrophes alike, "kesha" not inside "Rattlesnake Shake"...),
   by matches() and by a matcher against a hay made beforehand (how the long lists use it); <mark> lands on the
   right letters of the text as it was, whatever folding did to the lengths.
2. For every fold case in Latin letters, textfold.js folds it exactly as textsearch.key (the Library search) does;
   the rest (Japanese, Cyrillic, Greek) keep their letters, which textsearch drops.
3. TextFold.kt gives JavaScript's folds and matches on this PC's JVM (TextFoldJvmTest, from the cases file
   android/app/src/test/resources/textfold-cases.txt, which this writes). No Android Studio Java: fails, unless
   STORMAMP_ALLOW_NO_JAVA=1.
4. TextFold.cs gives the same, built into a throwaway console program in the temp folder (never the Windows app
   itself). No .NET SDK: fails, unless STORMAMP_ALLOW_NO_DOTNET=1.
5. Each box uses the shared helper and its old lower-case-and-includes test is gone; every page that needs it loads
   textfold.js before the scripts that use it, and the offline copy (sw.js) keeps it.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
import textsearch  # noqa: E402

fails = []


def check(ok, what):
    print(("PASS  " if ok else "FAIL  ") + what)
    if not ok:
        fails.append(what)


FOLD = ["LØLØ", "lolo", "AC/DC", "acdc", "P!nk", "Pink", "Don't Stop", "Don’t Stop", "Don‘t", "Rats!Rats!Rats!",
        "Ke$ha", "A$AP Rocky", "$wingin'", "Utter$", "@lbum", "Guns N' Roses", "Guns & Roses", "Simon & Garfunkel",
        "10,000 Days", "3.1415", "1,234,567", "Beyoncé", "Mötley Crüe", "Sigur Rós", "Björk", "Œuvre", "Straße",
        "Łódź", "Þórr", "ﬁre", "ＡＢＣ", "Mr. Brightside", "What's Up?", "Who Are You?", "Hello… World", "AC⚡DC",
        "blink-182", "t.A.T.u.", "Panic! at the Disco", "Motörhead", "Ñandú", "Ærosmith", "Dvořák", "Ýmir",
        "Ça plane pour moi", "Ünïcödé", "İstanbul", "naïve café", "Love 😀 Song", "C#", "e\u0301", "  spaced   out  ",
        "", "R&B", "'Til Tuesday", "Y'all", "50¢", "Rock ’n’ Roll", "Sunn O)))", "!!!", "$", "a$", "M.I.A.", "AC-DC",
        "メギツネ (Live)", "ギミチョコ！！", "Кино", "Σigma", "Sigur Rós – Hoppípolla", "Café del Mar",
        "Ŋomu", "Ǣlfred", "Ǽsir", "Smǿrrebrød", "BJǾRN", "a\ufffeb"]   # (audit 18 Dec: the server's fold dropped the first five)

# (query, names, found?)
MATCH = [("lolo", ["LØLØ"], True), ("LØLØ", ["lolo"], True), ("acdc", ["AC/DC"], True), ("ac/dc", ["acdc"], True),
         ("ac dc", ["AC/DC"], True), ("AC/DC", ["AC-DC"], True), ("pink", ["P!nk"], True), ("p!nk", ["Pink"], True),
         ("p nk", ["P!nk"], True), ("don't", ["Don’t Stop Me Now"], True), ("don’t", ["Don't Stop"], True),
         ("dont", ["Don't"], True), ("don‘t", ["Dont"], True), ("beyonce", ["Beyoncé"], True),
         ("motley crue", ["Mötley Crüe"], True), ("kesha", ["Ke$ha"], True), ("ke$ha", ["Kesha"], True),
         ("asap", ["A$AP Rocky"], True), ("rats rats", ["Rats!Rats!Rats!"], True),
         ("guns and roses", ["Guns & Roses"], True), ("guns & roses", ["Guns and Roses"], True),
         ("10000", ["10,000 Days"], True), ("10,000", ["10000 Days"], True), ("kesha", ["Rattlesnake Shake"], False),
         ("numb linkin", ["Numb", "Linkin Park", "Meteora"], True), ("numb meteora park", ["Numb", "Linkin Park", "Meteora"], True),
         ("numb hybrid", ["Numb", "Linkin Park", "Meteora"], False), ("back black acdc", ["Back in Black", "AC/DC", "Back in Black"], True),
         ("bjork", ["Björk"], True), ("strasse", ["Straße"], True), ("lodz", ["Łódź"], True), ("sigur ros", ["Sigur Rós"], True),
         ("メギツネ", ["メギツネ (Live)"], True), ("кино", ["Кино"], True), ("", ["anything"], True), ("   ", ["x"], True),
         ("zzz", ["abc"], False), ("park linkin", ["Linkin Park"], True), ("inkin", ["Linkin Park"], True),
         ("kinpark", ["Linkin Park"], False), ("linkinpark", ["Linkin Park"], True), ("whats up", ["What's Up?"], True),
         ("blink182", ["blink-182"], True), ("tatu", ["t.A.T.u."], True), ("r&b", ["R&B"], True), ("cafe", ["Café del Mar"], True),
         ("café", ["Cafe del Mar"], True), ("naive", ["naïve"], True), ("istanbul", ["İstanbul"], True), ("abc", ["ＡＢＣ"], True),
         ("fire", ["ﬁre"], True), ("love song", ["Love 😀 Song"], True), ("rock n roll", ["Rock ’n’ Roll"], True),
         ("mia", ["M.I.A."], True), ("thorr", ["Þórr"], True), ("aerosmith", ["Ærosmith"], True), ("dvorak", ["Dvořák"], True),
         ("hoppipolla", ["Sigur Rós – Hoppípolla"], True), ("hoppipolla sigur", ["Hoppípolla", "", "Sigur Rós"], True),
         ("lolo", ["Hey There Delilah", "Plain White T's"], False), ("garfunkel simon", ["Simon & Garfunkel"], True)]

# (text, query, the text marked): <mark> on the text as it was
MARK = [("Don’t Stop Believin’", "dont", "<mark>Don’t</mark> Stop Believin’"),
        ("LØLØ - Hey There", "lolo", "<mark>LØLØ</mark> - Hey There"),
        ("AC/DC", "acdc", "<mark>AC/DC</mark>"), ("P!nk", "pink", "<mark>P!nk</mark>"),
        ("Beyoncé & Jay-Z", "beyonce and", "<mark>Beyoncé</mark> <mark>&amp;</mark> Jay-Z"),
        ("Mötley Crüe", "crue", "Mötley <mark>Crüe</mark>"), ("Straße", "strasse", "<mark>Straße</mark>"),
        ("Straße", "ss", "Stra<mark>ß</mark>e"), ("<b>", "b", "&lt;<mark>b</mark>&gt;"),
        ("Kesha - Rattlesnake Shake", "kesha", "<mark>Kesha</mark> - Rattlesnake Shake"),
        ("Love 😀 Song", "song", "Love 😀 <mark>Song</mark>"), ("10,000 Days", "10000", "<mark>10,000</mark> Days"),
        ("Sigur Rós", "ros sigur", "<mark>Sigur</mark> <mark>Rós</mark>"), ("Linkin Park", "", "Linkin Park")]

ESC = lambda s: s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;").replace("'", "&#39;")
CASES_TXT = os.path.join(ROOT, "android", "app", "src", "test", "resources", "textfold-cases.txt")


def node_run():
    node = shutil.which("node")
    if not node:
        if os.environ.get("STORMAMP_ALLOW_NO_NODE") == "1":
            print("SKIP  no node here: textfold.js not run (STORMAMP_ALLOW_NO_NODE=1)")
            return None
        check(False, "no node here: textfold.js can't be run (install Node.js, or set STORMAMP_ALLOW_NO_NODE=1)")
        return None
    data = json.dumps({"fold": FOLD, "match": [[q, n] for q, n, _ in MATCH], "mark": [[t, q] for t, q, _ in MARK]})
    r = subprocess.run([node, os.path.join(HERE, "check_textfold.js")], input=data, capture_output=True, text=True,
                       encoding="utf-8", timeout=60)
    if r.returncode:
        print(r.stderr[-2000:])
        check(False, "check_textfold.js ran")
        return None
    return json.loads(r.stdout)


def hexs(s):
    return s.encode("utf-8").hex()


def cases_text(js):
    out = [f"F\t{hexs(s)}\t{hexs(f)}\t{hexs(p)}" for s, (f, p) in zip(FOLD, js["fold"])]
    out += [f"M\t{hexs(q)}\t{hexs(chr(1).join(n))}\t{1 if ok else 0}" for (q, n, _), ok in zip(MATCH, js["match"])]
    return "\n".join(out) + "\n"


def javascript(js):
    bad = [(q, n, want, got) for (q, n, want), got in zip(MATCH, js["match"]) if got != want]
    for b in bad:
        print("      ", b)
    check(not bad, f"textfold.js: all {len(MATCH)} match cases as written (LØLØ/lolo, AC/DC/acdc, P!nk/pink, curly/straight "
                   f"apostrophes, accents, &/and, 10,000, words in any order and any field, not inside a word's middle)")
    check(js["matchHay"] == js["match"], "textfold.js: a matcher against a hay made beforehand gives the same answers")
    bad = [(t, q, want, got) for (t, q, want), got in zip(MARK, js["mark"]) if got != want]
    for b in bad:
        print("      ", b)
    check(not bad, f"textfold.js: <mark> on the right letters of the text as it was in all {len(MARK)} cases "
                   f"(Don’t, LØLØ, AC/DC, ß as ss, & as and, an emoji before it, 10,000)")
    maps_ok = all(len(m) == len(f) + 1 and m[-1] == len(s.encode("utf-16-le")) // 2 and m == sorted(m)
                  for s, (f, _), m in zip(FOLD, js["fold"], js["maps"]))
    check(maps_ok, "textfold.js: every folded character points back into its text, in order")


def library_search(js):
    latin, other, diff = 0, 0, []
    for s, (f, _) in zip(FOLD, js["fold"]):
        if f.isascii():
            latin += 1
            if f != textsearch.key(s):
                diff.append((s, f, textsearch.key(s)))
        else:
            other += 1
    for d in diff:
        print("      ", d)
    check(not diff and latin > 50, f"textfold.js folds all {latin} Latin cases exactly as the Library search does (textsearch.key)")
    kept = {s: f for s, (f, _) in zip(FOLD, js["fold"]) if not f.isascii()}
    check(kept.get("Кино") == "кино" and kept.get("ギミチョコ！！") == "キミチョコ" and "メキツネ" in kept.get("メギツネ (Live)", ""),
          f"the {other} cases in other scripts keep their letters (lower case, marks dropped as the Library search drops them)")


def java_home():
    java = os.environ.get("JAVA_HOME") or ""
    if java and os.path.exists(os.path.join(java, "bin", "java.exe" if os.name == "nt" else "java")):
        return java
    return next((d for d in [r"C:\Program Files\Android\Android Studio\jbr"] if os.path.exists(os.path.join(d, "bin", "java.exe"))), "")


def kotlin():
    java = java_home()
    android = os.path.join(ROOT, "android")
    gradlew = os.path.join(android, "gradlew.bat" if os.name == "nt" else "gradlew")
    if not java or not os.path.exists(gradlew):
        if os.environ.get("STORMAMP_ALLOW_NO_JAVA") == "1":
            print("SKIP  no Android Studio Java here: TextFold.kt not run (STORMAMP_ALLOW_NO_JAVA=1)")
            return
        check(False, "no Android Studio Java here: TextFold.kt can't be run (set STORMAMP_ALLOW_NO_JAVA=1 to skip it)")
        return
    res = os.path.join(android, "app", "build", "test-results", "testDebugUnitTest", "TEST-io.github.stormamp.TextFoldJvmTest.xml")
    if os.path.exists(res):
        os.remove(res)
    try:
        g = subprocess.run([gradlew, "--offline", "-q", ":app:testDebugUnitTest", "--tests", "io.github.stormamp.TextFoldJvmTest"],
                           cwd=android, env=dict(os.environ, JAVA_HOME=java), capture_output=True, text=True, encoding="utf-8",
                           errors="replace", timeout=480, shell=os.name == "nt")
    except subprocess.TimeoutExpired:
        check(False, "TextFoldJvmTest took more than 8 minutes")
        return
    xml = open(res, encoding="utf-8").read() if os.path.exists(res) else ""
    ok = not g.returncode and 'tests="2"' in xml and 'failures="0"' in xml and 'errors="0"' in xml
    if not ok:
        print(((g.stdout or "") + (g.stderr or ""))[-3000:])
        print(xml[-3000:])
    check(ok, "TextFold.kt (On This Phone search) folds and matches every case as textfold.js does (TextFoldJvmTest, 2 tests)")


CS_MAIN = r"""
using System.Text;
static string Hex(string s) { var b = new byte[s.Length / 2]; for (int i = 0; i < b.Length; i++) b[i] = Convert.ToByte(s.Substring(i * 2, 2), 16); return Encoding.UTF8.GetString(b); }
int bad = 0, n = 0;
foreach (var raw in File.ReadAllLines(args[0]))
{
    var l = raw.Split('\t');
    if (l[0] == "F")
    {
        n++;
        var t = Hex(l[1]);
        if (StormAmpPlayer.TextFold.Fold(t) != Hex(l[2]) || StormAmpPlayer.TextFold.Fold(t, true) != Hex(l[3])) { bad++; Console.WriteLine("fold: " + l[1]); }
    }
    else if (l[0] == "M")
    {
        n++;
        var ws = StormAmpPlayer.TextFold.Words(Hex(l[1]));
        var h = StormAmpPlayer.TextFold.Hay(Hex(l[2]).Split('\u0001'));
        bool got = ws.All(w => StormAmpPlayer.TextFold.WordIn(h, w));
        if (got != (l[3] == "1")) { bad++; Console.WriteLine("match: " + l[1]); }
    }
}
Console.WriteLine($"{n} cases, {bad} wrong");
return bad == 0 && n > 40 ? 0 : 1;
"""
CS_PROJ = r"""<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework><Nullable>enable</Nullable>
  <ImplicitUsings>enable</ImplicitUsings></PropertyGroup>
  <ItemGroup><Compile Include="TEXTFOLD" Link="TextFold.cs" /></ItemGroup>
</Project>
"""


def csharp():
    dotnet = shutil.which("dotnet")
    if not dotnet:
        if os.environ.get("STORMAMP_ALLOW_NO_DOTNET") == "1":
            print("SKIP  no .NET SDK here: TextFold.cs not run (STORMAMP_ALLOW_NO_DOTNET=1)")
            return
        check(False, "no .NET SDK here: TextFold.cs can't be run (set STORMAMP_ALLOW_NO_DOTNET=1 to skip it)")
        return
    src = os.path.join(ROOT, "windows", "StormAmpPlayer", "TextFold.cs")
    with tempfile.TemporaryDirectory(prefix="stormamp-textfold-") as d:
        open(os.path.join(d, "tf.csproj"), "w", encoding="utf-8").write(CS_PROJ.replace("TEXTFOLD", src))
        open(os.path.join(d, "Program.cs"), "w", encoding="utf-8").write(CS_MAIN)
        try:
            r = subprocess.run([dotnet, "run", "--", CASES_TXT], cwd=d, capture_output=True, text=True, encoding="utf-8",
                               errors="replace", timeout=300, env=dict(os.environ, DOTNET_CLI_TELEMETRY_OPTOUT="1",
                                                                       DOTNET_NOLOGO="1"))
        except subprocess.TimeoutExpired:
            check(False, "TextFold.cs's throwaway program took more than 5 minutes")
            return
    if r.returncode:
        print(((r.stdout or "") + (r.stderr or ""))[-3000:])
    check(not r.returncode, "TextFold.cs (On This PC search) folds and matches every case as textfold.js does "
                            f"(a throwaway console program: {(r.stdout or '').strip().splitlines()[-1:] or '?'})")


def wiring():
    def read(*p):
        return open(os.path.join(ROOT, *p), encoding="utf-8").read()
    gone = {
        ("static", "app.js"): ['$("#plFilter").value.trim().toLowerCase()', '$("#pvFilter").value.trim().toLowerCase()',
                               '$("#rowFilter").value.trim().toLowerCase()', "li.textContent.toLowerCase().includes(w)",
                               "p.title.toLowerCase().includes(lq)", "title.toLowerCase().includes(f)"],
        ("static", "player.js"): ["qFold", "fold_", 'normalize("NFKD").replace(/[̀-ͯ]/g, "")'],
        ("static", "books.js"): ['toLowerCase().includes(qq)'],
        ("static", "dupes.js"): ["toLowerCase().includes(DUP.q)"],
        ("static", "genres.js"): ["g.title.toLowerCase().includes(GEN.q)"],
        ("static", "tidal.js"): ["`${s.title} ${s.artist} ${s.album}`.toLowerCase().includes(q)", "li.dataset.title.includes(f)"],
        ("android", "app", "src", "main", "java", "io", "github", "stormamp", "LocalMusic.kt"): ["Normalizer"],
        ("windows", "StormAmpPlayer", "PcMusic.cs"): ["NonSpacingMark"],
    }
    uses = {("static", "app.js"): 6, ("static", "player.js"): 4, ("static", "books.js"): 1, ("static", "dupes.js"): 1,
            ("static", "genres.js"): 1, ("static", "tidal.js"): 2,
            ("android", "app", "src", "main", "java", "io", "github", "stormamp", "LocalMusic.kt"): 3,
            ("windows", "StormAmpPlayer", "PcMusic.cs"): 3}
    left = [(p[-1], g) for p, gs in gone.items() for g in gs if g in read(*p)]
    check(not left, "each box's old lower-case-and-includes test is gone: " + (", ".join(f"{f}: {g}" for f, g in left) or "none left"))
    few = [(p[-1], n) for p, n in uses.items()
           if read(*p).count("TF." if p[-1].endswith(".js") else "TextFold.") < n]
    check(not few, "each file's boxes use the shared helper (TF. / TextFold.): " + (", ".join(f"{f}" for f, _ in few) or "all"))
    html = read("static", "index.html")
    a, b = html.find('src="textfold.js'), html.find('src="app.js')
    check(0 <= a < b, "index.html loads textfold.js before app.js and the scripts after it")
    check('"/textfold.js"' in read("static", "sw.js"), "the offline copy (sw.js) keeps textfold.js")
    want = cases_text(JS) if JS else None
    if want is not None:
        have = open(CASES_TXT, encoding="utf-8").read() if os.path.exists(CASES_TXT) else ""
        if have != want and "--write" in sys.argv:
            open(CASES_TXT, "w", encoding="utf-8", newline="\n").write(want)
            have = want
            print("      (textfold-cases.txt written)")
        check(have == want, "textfold-cases.txt is what textfold.js gives now (python tests\\check_textfold.py --write)")


JS = node_run()
if JS:
    javascript(JS)
    library_search(JS)
wiring()
if JS and "--no-apps" not in sys.argv:
    kotlin()
    csharp()
print()
print(f"{len(fails)} failed" if fails else "all ok")
sys.exit(1 if fails else 0)
