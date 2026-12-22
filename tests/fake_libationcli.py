"""A stand-in for LibationCli (Libation 13.x's command line), for testing libation-helper/helper.py
and StormAmp's Audible links without Audible. Only what the helper uses, answering as the real
one does (from Libation's source: LibationCli/Options/*.cs, ApplicationServices/ExportDto.cs).

Its "Audible" is a file in the Libation files folder: fake_audible.json
  {"<account email>": [{"asin", "title", "author", "series"?}], "_fail": [asins that won't download],
   "_slow": seconds each download takes}
Sign-ins: login-external prints a pretend Amazon page; pasting back an address that has
openid.oa2.authorization_code= in it signs in. Downloads are written to Settings.json's "Books"
folder as "<title> [<asin>].m4b".
"""
import json
import os
import sys
import time
import uuid


def arg(args, *names, default=None):
    for n in names:
        if n in args:
            i = args.index(n)
            return args[i + 1] if i + 1 < len(args) else default
    return default


def load(p, d):
    try:
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return d


def save(p, d):
    with open(p, "w", encoding="utf-8") as f:
        json.dump(d, f, indent=2)


def main():
    a = sys.argv[1:]
    verb = a[0] if a else ""
    files = arg(a, "--libationFiles", default=os.environ.get("LIBATION_FILES", "."))
    acc_p, db_p = os.path.join(files, "AccountsSettings.json"), os.path.join(files, "fake_db.json")
    audible = load(os.path.join(files, "fake_audible.json"), {})
    accs = load(acc_p, {"Accounts": []})
    db = load(db_p, {})
    authed = lambda x: bool((x.get("IdentityTokens") or {}).get("AccessToken"))
    find = lambda i: next((x for x in accs["Accounts"] if x["AccountId"].lower() == i.lower() or x.get("AccountName", "").lower() == i.lower()), None)

    if verb == "version":
        print("Libation 13.7.0 (fake)")
        return 0

    if verb == "list-accounts":
        if not accs["Accounts"]:
            print("No accounts configured.")
        for x in accs["Accounts"]:
            print("\t".join([x["AccountId"], x.get("AccountName", ""), (x.get("Locale") or {}).get("Name", ""),
                             "yes" if x.get("LibraryScan", True) else "no", "yes" if authed(x) else "no", ""]))
        return 0

    if verb == "scan":
        names = [x for x in a[1:] if not x.startswith("--") and x != files]
        todo = [find(n) for n in names] if names else accs["Accounts"]
        if any(t is None for t in todo):
            print("None of the accounts matched", file=sys.stderr)
            return 1
        for x in todo:
            if not authed(x):
                print(f"ERROR: Login required for {x['AccountId']}", file=sys.stderr)
                return 1
            mine = {b["asin"]: b for b in audible.get(x["AccountId"], [])}
            for asin, b in mine.items():
                r = db.setdefault(asin, {"account": x["AccountId"], "status": "NotLiberated", "added": time.strftime("%Y-%m-%dT%H:%M:%S")})
                r.update(title=b["title"], author=b.get("author", ""), series=b.get("series", ""), absent=False)
            for asin, r in db.items():
                if r["account"] == x["AccountId"] and asin not in mine:
                    r["absent"] = True
        save(db_p, db)
        print(f"Scan complete. {len(db)} books")
        return 0

    if verb == "export":
        p = arg(a, "-p", "--path")
        if not db:
            return 0                # (the real one writes nothing for an empty library, for CSV at least)
        rows = [{"Account": r["account"], "DateAdded": r["added"], "IsAudiblePlus": False, "AbsentFromLastScan": r.get("absent", False),
                 "AudibleProductId": asin, "Locale": "australia", "Title": r["title"], "Subtitle": "", "AuthorNames": r["author"],
                 "NarratorNames": "", "LengthInMinutes": 600, "SeriesNames": r.get("series", ""), "SeriesOrder": "",
                 "BookStatus": r["status"], "PdfStatus": None, "ContentType": "Product",
                 "LastDownloaded": r.get("downloaded")} for asin, r in db.items()]
        save(p, rows)
        return 0

    if verb == "liberate":
        asins = [x for x in a[1:] if not x.startswith("-") and x != files]
        settings = load(os.path.join(files, "Settings.json"), {})
        for asin in asins:
            r = db.get(asin)
            if not r:
                print(f"Book with ASIN '{asin}' not found in library. Skipping.", file=sys.stderr)
                continue
            print(f"DownloadDecryptBook Begin: [{asin}] {r['title']}", flush=True)
            time.sleep(float(audible.get("_slow", 0)))
            if asin in audible.get("_fail", []):
                print("Error processing book. Skipping. For options of skipping or marking as error, retry with main Libation app.. See log for more details.", file=sys.stderr)
                print("This book will be tried again on next attempt.", file=sys.stderr)
                r["status"] = "Error"
                save(db_p, db)
                continue
            out = settings.get("Books")
            if out:
                os.makedirs(out, exist_ok=True)
                with open(os.path.join(out, f"{r['title']} [{asin}].m4b"), "wb") as f:
                    f.write(b"fake audio")
            r.update(status="Liberated", downloaded=time.strftime("%Y-%m-%dT%H:%M:%S"))
            save(db_p, db)
            print(f"DownloadDecryptBook Completed: [{asin}] {r['title']}", flush=True)
        print("Done. All books have been processed")
        return 0

    if verb == "login-external":
        acct, loc = (arg(a, "-a", "--account") or "").strip(), (arg(a, "-l", "--locale") or "").strip()
        if not acct or not loc:
            print("ERROR: --account and --locale are both required", file=sys.stderr)
            return 1
        x = find(acct)
        if x is None:
            x = {"AccountId": acct, "AccountName": acct, "LibraryScan": True, "Locale": {"Name": "australia" if loc in ("au", "australia") else loc}}
            accs["Accounts"].append(x)
            save(acc_p, accs)
        if authed(x):
            print(f"Account '{acct}' is already authenticated. No browser login is needed.")
            return 0
        resp = arg(a, "--response-url")
        if not resp:
            if os.name == "posix" and not os.isatty(0):
                print("Standard input is redirected. Provide the post-login URL with --response-url \"<url>\"", file=sys.stderr)
                return 1
            print("Open this URL in your web browser and sign in:")
            print(f"https://www.amazon.com.au/ap/signin?openid.return_to=https%3A%2F%2Fwww.amazon.com.au%2Fap%2Fmaplanding&fake={uuid.uuid4().hex}")
            print("After you finish signing in, copy the full URL from your browser's address bar and paste it below.")
            print("(It is normal if the page says it does not exist.)")
            sys.stdout.write("Paste URL: ")
            sys.stdout.flush()
            line = sys.stdin.buffer.readline().decode("utf-8", "replace").strip()
            resp = line
        if not resp:
            print("No response URL was entered.")
            return 1
        if not resp.startswith("https://"):
            print("The response URL must be a valid absolute URL.")
            return 1
        if "openid.oa2.authorization_code=" not in resp:
            print("ERROR\nLogin failed: the response had no authorization code")
            return 1
        accs = load(acc_p, {"Accounts": []})
        x = find(acct)
        x["IdentityTokens"] = {"AccessToken": "fake-" + uuid.uuid4().hex, "len": len(resp)}
        save(acc_p, accs)
        print(f"Successfully authenticated account '{acct}' ({x['Locale']['Name']}).")
        return 0

    print(f"Unknown verb {verb}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
