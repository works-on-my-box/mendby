#!/usr/bin/env python3
"""Dated copy of NYC HPD housing maintenance code violations (NYC Open Data, dataset wvxf-dwi5), built into
static files for a website, plus the DCWP register of Home Improvement Contractor licenses (dataset w7w3-xahh).

Scope: open violations whose correct-by date (new date if set, otherwise the original one) is no earlier than
30 days before today in New York. GET requests only.

    python3 build_copy.py RESULTS_DIR SITE_DIR [--full-copy FILE] [--from-copy FILE] [--previous META]
                          [--portal ADDRESS] [--pause SECONDS]

SITE_DIR receives:
  meta.json                     dataset date, copy time in New York, scope, counts by class, example candidates
  buildings.json                every building of the copy, for address suggestions (street list + rows)
  violations/<boro>-<zip>.json  violations by building, one file per borough and ZIP code (split if large)
  licenses/<digit>.json         license number, business name, status, expiration date; one file per last
                                digit of the license number
  _headers                      for Cloudflare Pages: any site may read the copy

Text fields of the site files have the control character U+001A replaced: it stands where the source had an
apostrophe (BUILDING<U+001A>S) or a dash (27<U+001A>2024). Between a letter and S it becomes an apostrophe,
between two digits a hyphen, anywhere else a space; meta.json counts the replacements. The full copy keeps
the rows as fetched.

--full-copy FILE writes all rows (gzip JSON) for a local rebuild; --from-copy FILE rebuilds SITE_DIR
from such a file without any request. Each run adds one line to RESULTS_DIR/series.tsv and writes the details
to RESULTS_DIR/day/<New York date>.json. A later run on the same New York day with the same dataset version
exits without a new line. Exit code 1 when the data or the files fail a check; then SITE_DIR is not written.

--previous META is the meta.json of the copy that is online now, an https address or a file. A run that finds
the same dataset version there builds nothing, and the number of rows must be within 30 % of that copy's.
Without it, or when it cannot be read, RESULTS_DIR/series.tsv says what the last copy was, if it is kept.

A request the portal does not answer, or answers with 429 or 5xx (it is often busy), is sent again after a
pause of --pause seconds (30), then twice as long each time, six times in all; any other refusal ends the run.
--portal is another address of the same API, for a check of this script without the portal. What a run prints
is counts, dates and file names.
"""
import datetime as dt
import gzip
import json
import math
import os
import re
import subprocess
import sys
import tempfile
import time
from collections import Counter, defaultdict
from zoneinfo import ZoneInfo

RESULTS, SITE = sys.argv[1], sys.argv[2]


def opt(name):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else None


FULL_COPY, FROM_COPY = opt("--full-copy"), opt("--from-copy")
PREVIOUS = opt("--previous")
BASE = opt("--portal") or "https://data.cityofnewyork.us/resource/"
PAUSE = float(opt("--pause") or 30)            # before the second try; each next pause is twice as long
TRIES = 6
VIOLATIONS, LICENSES = "wvxf-dwi5", "w7w3-xahh"
USER_AGENT = "nyc-open-violations-build-copy/0.2"
FIELDS = ("violationid,buildingid,bin,bbl,boroid,boro,housenumber,lowhousenumber,highhousenumber,streetname,"
          "zip,apartment,story,class,inspectiondate,novissueddate,originalcorrectbydate,newcorrectbydate,"
          "originalcertifybydate,newcertifybydate,novdescription,currentstatus,currentstatusdate,"
          "violationstatus,rentimpairing")
LICENSE_FIELDS = "license_nbr,business_name,license_status,lic_expir_dd"
LICENSE_WHERE = "business_category='Home Improvement Contractor'"
PAGE = 50000
ROWS_MIN, ROWS_MAX = 100000, 250000          # expected size of the scope
MAX_FILES, MAX_FILE_BYTES = 2000, 1000000      # site files: count, bytes each (uncompressed)
SPLIT_TARGET = 900000                          # a ZIP file larger than this is split into parts
EXAMPLES, EXAMPLES_PER_BORO = 20, 4
# A status that says the owner has told the city the violation is corrected: CERTIFIED, but not
# INVALID or FALSE (NOV CERTIFIED ON TIME, NOV CERTIFIED LATE). Such violations do not make a building
# an example: there is nothing to plan for them.
CLAIMED_FIXED, NOT_CLAIMED_FIXED = re.compile(r"\bCERTIFIED\b"), re.compile(r"\b(INVALID|FALSE)\b")
# U+001A, left by the source where an apostrophe or a dash was: (kind, pattern, replacement), in this order.
SUB_RULES = (("apostrophe", re.compile("(?<=[A-Za-z])\x1a(?=[Ss])"), "'"),
             ("hyphen", re.compile("(?<=[0-9])\x1a(?=[0-9])"), "-"),
             ("space", re.compile("\x1a"), " "))
BUILDING_FIELDS = ["housenumber", "lowhousenumber", "highhousenumber", "streetname", "boroid", "zip", "bin", "bbl"]
VIOLATION_FIELDS = ["violationid", "class", "apartment", "story", "novdescription", "novissueddate",
                    "originalcorrectbydate", "newcorrectbydate", "originalcertifybydate", "newcertifybydate",
                    "currentstatus", "currentstatusdate", "rentimpairing"]
DATE_FIELDS = {"novissueddate", "originalcorrectbydate", "newcorrectbydate", "originalcertifybydate",
               "newcertifybydate", "currentstatusdate", "lic_expir_dd"}
HEADERS = """# Response headers, in the format of Cloudflare Pages: any site may read the dated copy.
/*
  Access-Control-Allow-Origin: *
"""
SERIES_HEAD = "ny_date\trun_utc\tdataset_modified\trows\tbuildings\tresult\tminutes\n"
TMP = tempfile.mkdtemp(prefix="nyc-build-")
t_start = time.time()
ny_now = dt.datetime.now(ZoneInfo("America/New_York"))
ny_date = ny_now.date().isoformat()
cutoff = (ny_now.date() - dt.timedelta(days=30)).isoformat() + "T00:00:00"
WHERE = ("violationstatus='Open' AND ("
         f"(newcorrectbydate IS NOT NULL AND newcorrectbydate >= '{cutoff}') OR "
         f"(newcorrectbydate IS NULL AND originalcorrectbydate >= '{cutoff}'))")
day = {"ny_date": ny_date, "run_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
       "cutoff": cutoff, "where": WHERE, "fields": FIELDS, "first_request": [], "pages": [],
       "license_pages": [], "counts": [], "checks": {}}


def out(name, value):
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as f:
            f.write(f"{name}={value}\n")


def get(address, params, max_time):
    """One GET via curl: (HTTP code, headers dict, raw header text, body path, seconds)."""
    fd, body = tempfile.mkstemp(dir=TMP)
    os.close(fd)
    hdr = body + ".h"
    cmd = ["curl", "-sS", "-L", "-G", "-A", USER_AGENT, "-H", "Accept: application/json", "--compressed",
           "--max-time", str(max_time), "-D", hdr, "-o", body, "-w", "%{http_code} %{time_total}"]
    for k, v in params:
        cmd += ["--data-urlencode", f"{k}={v}"]
    p = subprocess.run(cmd + [address], capture_output=True, text=True)
    parts = (p.stdout or "0 0").split()
    raw, headers = "", {}
    if os.path.exists(hdr):
        raw = open(hdr, encoding="utf-8", errors="replace").read()
        for line in raw.splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                headers[k.strip().lower()] = v.strip()
    return int(parts[0]), headers, raw, body, float(parts[1])


def ask(dataset, params, max_time, log, **about):
    """The portal's JSON answer and its headers, or (None, {}) when it is refused or stays busy.

    No answer, 429, 5xx and an answer cut short are asked again after a pause (--pause); any other
    refusal is final. Every try goes to the log, a refusal with the portal's own words."""
    for attempt in range(1, TRIES + 1):
        code, headers, raw, body, sec = get(BASE + dataset + ".json", params, max_time)
        entry = {**about, "attempt": attempt, "code": code, "seconds": sec}
        log.append(entry)
        if code == 200:
            try:
                return json.load(open(body, encoding="utf-8")), headers
            except ValueError as e:
                entry["error"] = str(e)[:200]
        else:
            entry.update(headers=raw, body=open(body, encoding="utf-8", errors="replace").read(2000))
            if 0 < code < 500 and code != 429:
                break
        if attempt < TRIES:
            time.sleep(PAUSE * 2 ** (attempt - 1))
    return None, {}


def copy_online(address):
    """What the meta.json at --previous says, as a row of the series; None when it cannot be read."""
    path, why = address, "no such file"
    if re.match(r"https?://", address):
        for attempt in range(3):
            code, _, _, path, _ = get(address, [], 60)
            why = f"HTTP {code}"
            if 0 < code < 500:
                break
            time.sleep(PAUSE)
    try:
        saved = json.load(open(path, encoding="utf-8"))
        row = {"ny_date": saved["copied_at_new_york"][:10], "dataset_modified": saved["dataset_modified"],
               "rows": str(saved["rows"]), "buildings": str(saved["buildings"]), "result": "ok"}
    except (OSError, ValueError, KeyError, TypeError):
        print(f"previous copy: not read ({why})")
        return None
    print(f"previous copy: {row['ny_date']}, rows {row['rows']}, dataset {row['dataset_modified']}")
    return row


def series_rows():
    path = os.path.join(RESULTS, "series.tsv")
    if not os.path.exists(path):
        return []
    lines = open(path, encoding="utf-8").read().splitlines()[1:]
    return [dict(zip(SERIES_HEAD.strip().split("\t"), ln.split("\t"))) for ln in lines if ln.strip()]


def finish(result, rows="", buildings="", modified=""):
    os.makedirs(os.path.join(RESULTS, "day"), exist_ok=True)
    path = os.path.join(RESULTS, "series.tsv")
    if not os.path.exists(path):
        with open(path, "w", encoding="utf-8") as f:
            f.write(SERIES_HEAD)
    minutes = round((time.time() - t_start) / 60, 1)
    with open(path, "a", encoding="utf-8") as f:
        f.write(f"{ny_date}\t{day['run_utc']}\t{modified}\t{rows}\t{buildings}\t{result}\t{minutes}\n")
    day.update({"result": result, "minutes": minutes})
    with open(os.path.join(RESULTS, "day", ny_date + ".json"), "w", encoding="utf-8") as f:
        json.dump(day, f, ensure_ascii=False, indent=1)
    print(f"{ny_date} {result}: rows {rows}, buildings {buildings}, dataset {modified}, {minutes} min")
    if "site" in day:
        s = day["site"]
        print(f"site: {s['violation_files']} violation files, largest {s['largest_violation_file_bytes']} B; "
              f"{s['license_files']} license files, largest {s['largest_license_file_bytes']} B; "
              f"{s['files']} files, {s['bytes']} B in all, largest {s['largest_file']} {s['largest_file_bytes']} B")
        print(f"U+001A replaced in {s['replaced']['rows']} rows: {s['replaced']['apostrophe']} apostrophes, "
              f"{s['replaced']['hyphen']} hyphens, {s['replaced']['space']} spaces; "
              f"{s['claimed_fixed_rows']} violations reported as corrected left out of the examples")
    out("ny_date", ny_date)
    out("built", "yes" if result == "ok" else "no")
    sys.exit(1 if result.startswith("fail") else 0)


def fetch_all(dataset, select, where, log, tag):
    """All rows of a query, page by page, in a stable order; None if a page fails."""
    rows = []
    for page_no in range(40):
        data, _ = ask(dataset, [("$select", select), ("$where", where), ("$order", ":id"),
                                ("$limit", str(PAGE)), ("$offset", str(page_no * PAGE))], 300, log, page=page_no)
        if data is None:
            day["failed"] = f"{tag} page {page_no}: HTTP {log[-1]['code']}"
            return None
        log[-1]["rows"] = len(data)
        rows.extend(data)
        if len(data) < PAGE:
            return rows
    day["failed"] = f"{tag}: more than 40 pages"
    return None


def portal_count(dataset, where):
    data, _ = ask(dataset, [("$select", "count(*) AS n"), ("$where", where)], 120, day["counts"])
    try:
        return int(data[0]["n"])
    except (ValueError, KeyError, IndexError, TypeError):
        return None


def short_date(value):
    return value[:10] if value else ""


def due(row):
    """Correct-by date: the new date if set, otherwise the original one."""
    return short_date(row.get("newcorrectbydate") or row.get("originalcorrectbydate"))


def dump(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


def cleaned(row, counts):
    """The row with U+001A replaced in its text fields (see SUB_RULES); counts what was replaced."""
    if not any(isinstance(v, str) and "\x1a" in v for v in row.values()):
        return row
    out = dict(row)
    for k, v in row.items():
        if isinstance(v, str) and "\x1a" in v:
            for kind, pattern, repl in SUB_RULES:
                v, n = pattern.subn(repl, v)
                counts[kind] += n
            out[k] = v
    counts["rows"] += 1
    return out


def claimed_fixed(row):
    status = row.get("currentstatus") or ""
    return bool(CLAIMED_FIXED.search(status)) and not NOT_CLAIMED_FIXED.search(status)


def license_file(number):
    """licenses/<last digit of the license number>, or None for a number without digits."""
    digits = re.findall(r"[0-9]", number or "")
    return f"licenses/{digits[-1]}.json" if digits else None


online = copy_online(PREVIOUS) if PREVIOUS else None
prev = [online] if online else series_rows()
last_ok = next((r for r in reversed(prev) if r.get("result") == "ok"), None)

if FROM_COPY:
    # Rebuild from a saved full copy: no request at all.
    saved = json.load(gzip.open(FROM_COPY, "rt", encoding="utf-8"))
    rows, licenses = saved["violations"], saved["licenses"]
    modified, lic_modified = saved["dataset_modified"], saved.get("licenses_modified", "")
    cutoff, copied_at = saved["scope_cutoff"], saved["copied_at_new_york"]
    ny_date = copied_at[:10]
    day.update({"ny_date": ny_date, "cutoff": cutoff, "from_copy": os.path.basename(FROM_COPY)})
    ny_today = dt.date.fromisoformat(ny_date)
else:
    copied_at = ny_now.isoformat(timespec="minutes")
    ny_today = ny_now.date()
    # 1. One row: is the portal answering, and which dataset version is it serving.
    first, headers = ask(VIOLATIONS, [("$limit", "1")], 120, day["first_request"])
    if first is None:
        finish("fail: HTTP " + ",".join(str(r["code"]) for r in day["first_request"]))
    modified = headers.get("x-soda2-truth-last-modified") or headers.get("last-modified", "")
    if any(r.get("ny_date") == ny_date and r.get("dataset_modified") == modified
           and r.get("result") in ("ok", "same") for r in prev):
        print(f"{ny_date}: a copy of dataset version {modified} is already there today")
        out("ny_date", ny_date)
        out("built", "no")
        sys.exit(0)
    if last_ok and last_ok.get("dataset_modified") == modified:
        day["same_as"] = last_ok["ny_date"]
        finish("same", last_ok["rows"], last_ok["buildings"], modified)

    # 2. All rows of the scope and the license register.
    rows = fetch_all(VIOLATIONS, FIELDS, WHERE, day["pages"], "violations")
    if rows is None:
        finish("fail: " + day["failed"], modified=modified)
    _, headers = ask(LICENSES, [("$limit", "1")], 120, day["license_pages"])
    lic_modified = headers.get("x-soda2-truth-last-modified") or headers.get("last-modified", "")
    licenses = fetch_all(LICENSES, LICENSE_FIELDS, LICENSE_WHERE, day["license_pages"], "licenses")
    if licenses is None:
        finish("fail: " + day["failed"], len(rows), "", modified)

# 3. Checks before any file is written.
ids = [r.get("violationid") for r in rows]
classes = Counter(r.get("class") for r in rows)
buildings_n = len({r.get("buildingid") for r in rows})
allowed = set(FIELDS.split(","))
checks = day["checks"]
checks.update({"rows": len(rows), "distinct_ids": len(set(ids)), "by_class": dict(classes),
               "licenses": len(licenses)})
problems = []
if not FROM_COPY:
    checks["portal_count"] = portal_count(VIOLATIONS, WHERE)
    checks["portal_license_count"] = portal_count(LICENSES, LICENSE_WHERE)
    if checks["portal_count"] != len(rows):
        problems.append(f"portal count {checks['portal_count']} != rows {len(rows)}")
    if checks["portal_license_count"] != len(licenses):
        problems.append(f"portal license count {checks['portal_license_count']} != rows {len(licenses)}")
if checks["distinct_ids"] != len(rows):
    problems.append("duplicate violation ids")
if set(classes) - {"A", "B", "C"}:
    problems.append("classes " + ",".join(sorted(str(c) for c in set(classes) - {"A", "B", "C"})))
low, high = ROWS_MIN, ROWS_MAX
if last_ok and last_ok.get("rows", "").isdigit():
    low, high = max(low, int(int(last_ok["rows"]) * 0.7)), min(high, int(int(last_ok["rows"]) * 1.3))
checks["rows_range"] = [low, high]
if not (low <= len(rows) <= high):
    problems.append(f"rows {len(rows)} outside {low}-{high}")
extra = {k for r in rows for k in r} - allowed
if extra:
    problems.append("unexpected fields " + ",".join(sorted(extra)))
if any(r.get("violationstatus") != "Open" for r in rows):
    problems.append("rows that are not open")
if any(due(r) < cutoff[:10] for r in rows):
    problems.append("rows with a correct-by date before the cutoff")
if {k for r in licenses for k in r} - set(LICENSE_FIELDS.split(",")):
    problems.append("unexpected license fields")
if any(license_file(r.get("license_nbr")) is None for r in licenses):
    problems.append("license numbers without digits")
if problems:
    checks["problems"] = problems
    finish("fail: " + "; ".join(problems), len(rows), buildings_n, modified)

# 4. Site files, built in memory and checked before writing.
replaced = Counter()
site_rows = [cleaned(r, replaced) for r in rows]
site_licenses = [cleaned(r, replaced) for r in licenses]
by_building = defaultdict(list)
address = {}
for r in site_rows:
    bid = r.get("buildingid", "")
    by_building[bid].append(r)
    address.setdefault(bid, [r.get(f, "") for f in BUILDING_FIELDS])
for vs in by_building.values():
    vs.sort(key=lambda r: (due(r), r.get("violationid", "")))


def building_entry(bid):
    return {"address": address[bid],
            "violations": [[short_date(r.get(f, "")) if f in DATE_FIELDS else r.get(f, "")
                            for f in VIOLATION_FIELDS] for r in by_building[bid]]}


def sort_key(bid):
    a = address[bid]
    return (a[3], a[1], bid)


groups = defaultdict(list)                     # "<boroid>-<zip>" -> building ids
for bid in by_building:
    a = address[bid]
    groups[f"{a[4] or 0}-{a[5] or 'nozip'}"].append(bid)

files = {}                                     # file key -> {building id: entry}
for key in sorted(groups):
    bids = sorted(groups[key], key=sort_key)
    sizes = {b: len(dump(building_entry(b))) + len(b) + 4 for b in bids}
    parts = max(1, math.ceil(sum(sizes.values()) / SPLIT_TARGET))
    if parts == 1:
        files[key] = bids
        continue
    limit = math.ceil(sum(sizes.values()) / parts)
    chunk, chunks, size = [], [], 0
    for b in bids:
        if chunk and size + sizes[b] > limit:
            chunks.append(chunk)
            chunk, size = [], 0
        chunk.append(b)
        size += sizes[b]
    chunks.append(chunk)
    for i, c in enumerate(chunks, 1):
        files[f"{key}-{i}"] = c

file_keys = sorted(files)
file_index = {k: i for i, k in enumerate(file_keys)}
file_of = {b: k for k in file_keys for b in files[k]}
texts = {}
for key in file_keys:
    texts[f"violations/{key}.json"] = dump({"building_fields": BUILDING_FIELDS, "violation_fields": VIOLATION_FIELDS,
                                            "buildings": {b: building_entry(b) for b in files[key]}})

streets = sorted({address[b][3] for b in by_building})
street_index = {s: i for i, s in enumerate(streets)}
building_rows = []
for key in file_keys:
    for b in files[key]:
        hn, lo, hi = address[b][0], address[b][1], address[b][2]
        row = [int(b) if b.isdigit() else b, street_index[address[b][3]], file_index[key], len(by_building[b]), hn]
        if not (lo == hn and hi == hn):
            row += [lo, hi]
        building_rows.append(row)
texts["buildings.json"] = dump({
    "files": file_keys, "streets": streets,
    "fields": ["buildingid", "street", "file", "violations", "housenumber", "lowhousenumber", "highhousenumber"],
    "note": "street and file are indexes into the lists above; the file is violations/<file>.json; "
            "low and high house numbers are present only when they differ from the house number",
    "rows": building_rows})

lic_rows = sorted(([short_date(x.get(f, "")) if f in DATE_FIELDS else x.get(f, "")
                    for f in LICENSE_FIELDS.split(",")] for x in site_licenses), key=lambda x: x[0])
lic_files = defaultdict(list)
for x in lic_rows:
    lic_files[license_file(x[0])].append(x)
for name in sorted(lic_files):
    texts[name] = dump({"source": "NYC Open Data, DCWP License Applications and Licenses (w7w3-xahh), "
                                  "business category Home Improvement Contractor",
                        "dataset_modified": lic_modified, "fields": LICENSE_FIELDS.split(","),
                        "file": "licenses/<last digit of the license number>.json", "rows": lic_files[name]})

# Example candidates: per borough, the buildings with the most correct-by dates still ahead on the copy date;
# each comes with [date, violations] pairs so that a page can pick the best ones on the day it is shown.
# Violations the owner has already reported as corrected (CLAIMED_FIXED) are not counted.
today = ny_today.isoformat()
ahead = {b: sorted(due(r) for r in vs if due(r) >= today and not claimed_fixed(r)) for b, vs in by_building.items()}
ranked = sorted(by_building, key=lambda b: (-len(ahead[b]), b))
examples = []
for boro in sorted({address[b][4] for b in by_building}):
    examples += [b for b in ranked if address[b][4] == boro and ahead[b]][:EXAMPLES_PER_BORO]
examples += [b for b in ranked if b not in examples and ahead[b]][:max(0, EXAMPLES - len(examples))]
examples = examples[:EXAMPLES]
boro_names = {r.get("boroid"): r.get("boro") for r in rows}
meta = {
    "source": "NYC Open Data, HPD Housing Maintenance Code Violations (wvxf-dwi5)",
    "dataset_modified": modified,
    "copied_at_new_york": copied_at,
    "scope": "open violations whose correct-by date (new date if set, otherwise the original one) "
             "is on or after the cutoff, 30 days before the copy date",
    "scope_cutoff": cutoff[:10],
    "rows": len(rows), "buildings": buildings_n, "by_class": dict(sorted(classes.items())),
    "boroughs": dict(sorted(Counter(r.get("boro") for r in rows).items())),
    "violation_files": len(file_keys),
    "licenses": {"rows": len(lic_rows), "dataset_modified": lic_modified, "files": sorted(lic_files),
                 "file": "licenses/<last digit of the license number>.json"},
    "claimed_fixed": {"rows": sum(1 for r in rows if claimed_fixed(r)),
                      "rule": "currentstatus contains CERTIFIED and contains neither INVALID nor FALSE"},
    "replaced": {"character": "U+001A", "rows": replaced["rows"], "apostrophe": replaced["apostrophe"],
                 "hyphen": replaced["hyphen"], "space": replaced["space"],
                 "rule": "between a letter and S an apostrophe, between two digits a hyphen, otherwise a space"},
    "examples_rule": "per borough, the buildings with the most correct-by dates on or after the copy date, "
                     "not counting violations reported as corrected; correct_by_ahead lists [date, violations]",
    "examples": [{"buildingid": b, "file": file_of[b],
                  "housenumber": address[b][0], "streetname": address[b][3], "boro": boro_names.get(address[b][4]),
                  "zip": address[b][5], "violations": len(by_building[b]),
                  "correct_by_ahead": sorted(Counter(ahead[b]).items())}
                 for b in examples],
}
texts["meta.json"] = dump(meta)
texts["_headers"] = HEADERS

sizes = {k: len(v.encode()) for k, v in texts.items()}
vio = {k: n for k, n in sizes.items() if k.startswith("violations/")}
lic = {k: n for k, n in sizes.items() if k.startswith("licenses/")}
site = {"files": len(texts), "bytes": sum(sizes.values()),
        "violation_files": len(vio), "violation_bytes": sum(vio.values()),
        "largest_violation_file_bytes": max(vio.values()), "largest_violation_file": max(vio, key=vio.get),
        "buildings_bytes": sizes["buildings.json"], "license_files": len(lic), "licenses_bytes": sum(lic.values()),
        "largest_license_file_bytes": max(lic.values()), "meta_bytes": sizes["meta.json"],
        "largest_file": max(sizes, key=sizes.get), "largest_file_bytes": max(sizes.values()),
        "streets": len(streets), "examples": len(examples), "claimed_fixed_rows": meta["claimed_fixed"]["rows"],
        "replaced": {k: v for k, v in meta["replaced"].items() if k not in ("character", "rule")}}
day["site"] = site
if len(texts) > MAX_FILES:
    problems.append(f"{len(texts)} files > {MAX_FILES}")
if site["largest_file_bytes"] > MAX_FILE_BYTES:
    problems.append(f"{site['largest_file']} is {site['largest_file_bytes']} B > {MAX_FILE_BYTES}")
if "\x1a" in "".join(texts.values()):
    problems.append("U+001A left in the site files")
if problems:
    checks["problems"] = problems
    finish("fail: " + "; ".join(problems), len(rows), buildings_n, modified)

for name, text in texts.items():
    path = os.path.join(SITE, name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
if FULL_COPY and not FROM_COPY:
    os.makedirs(os.path.dirname(FULL_COPY) or ".", exist_ok=True)
    with gzip.open(FULL_COPY, "wt", encoding="utf-8") as f:
        json.dump({"dataset_modified": modified, "licenses_modified": lic_modified, "copied_at_new_york": copied_at,
                   "scope_cutoff": cutoff, "violations": rows, "licenses": licenses}, f,
                  ensure_ascii=False, separators=(",", ":"))
    day["full_copy_bytes"] = os.path.getsize(FULL_COPY)
finish("ok", len(rows), buildings_n, modified)
