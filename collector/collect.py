"""Collects product, project and program management and adjacent jobs from public job feeds.

Standard library only. Writes site/data/jobs.json.
Optional, for more hybrid and on-site Tampa Bay jobs (free keys):
  ADZUNA_APP_ID, ADZUNA_APP_KEY, USAJOBS_API_KEY, USAJOBS_EMAIL
"""
import hashlib
import html
import json
import os
import re
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "site" / "data" / "jobs.json"
COMPANIES = json.loads((ROOT / "collector" / "companies.json").read_text())
NOW = datetime.now(timezone.utc)
MAX_AGE_DAYS = 30           # job boards, where dead listings linger
MAX_AGE_COMPANY_DAYS = 60   # company sites, where a listing still being up means it is open
KEEP_IF_SOURCE_DOWN_DAYS = 4
DESC_CHARS = 5000
AREA, RADIUS_MILES = "Tampa, FL", 35

# ---------- what counts as a relevant title ----------
CORE = re.compile(
    r"\b(project|program|programme)s?\s+(management\s+)?(manager|management|coordinator|lead|leader|director|"
    r"administrator|specialist|analyst|associate|planner|scheduler|controller|owner)\b"
    r"|\b(manager|director|head|lead|coordinator|specialist),?\s+(of\s+)?(\w+\s+){0,2}(project|program)s?\b(?!\w)"
    r"|\bpmo\b|\bscrum master\b|\bagile (coach|delivery|lead|project)\b|\b(service|technical|software|agile) delivery manager\b"
    r"|\bdelivery manager\b|\btpm\b", re.I)
PRODUCT = re.compile(
    r"\bproduct owner\b|\bproduct manager\b|\bmanager,? (of )?product\b(?! marketing)|\bproduct management\b|\bproduct lead\b", re.I)
ADJACENT = re.compile(
    r"\bimplementation (manager|specialist|consultant|lead|coordinator|project)\b|\bonboarding (manager|specialist|lead)\b"
    r"|\b(business|product|project|program|revenue|sales|people|marketing|clinical|strategic|strategy (and|&)) operations (manager|lead|specialist|analyst|associate)\b"
    r"|\b(business|product) ops\b|\boperations (manager|lead|coordinator|specialist)\b|\bstrategy (and|&) operations\b"
    r"|\bchief of staff\b|\bbusiness (systems )?analyst\b|\bchange (management|manager)\b|\btechnical account manager\b"
    r"|\bintegrations? (manager|specialist|analyst|lead|consultant)\b|\bproduct (analyst|specialist)\b"
    r"|\b(process|continuous) improvement\b|\bengagement manager\b|\brelease manager\b|\btransformation (manager|lead)\b"
    r"|\bclient (services|delivery|success) manager\b|\bcustomer success manager\b|\bresource manager\b|\bevents? manager\b", re.I)
# Only accepted when the work is contract, freelance or part-time.
GIG_EXTRA = re.compile(
    r"\b(virtual|executive|administrative|operations) assistant\b|\b(operations|process|business|management|implementation|agile|"
    r"jira|asana|notion|clickup|salesforce) consultant\b|\bcoordinator\b|\b(event|workshop) (planner|producer)\b|\bfractional\b|"
    r"\b(business|strategy|operations) (expert|advisor)\b", re.I)
GIG_TITLE = re.compile(r"\bfreelance|\b1099\b|\bpart[- ]time\b|\bcontract[- ]to[- ]hire\b|\(\s*contract\b|[-–|,]\s*contract\)?$|"
                       r"\bmonth contract\b|\btemporary\b|\$\s?\d+\s*/\s*h", re.I)
EXCLUDE = re.compile(r"\b(intern|internship|apprentice|working student|software engineer|accountant|attorney|counsel|nurse|physician)\b", re.I)

# ---------- where ----------
LOCAL = re.compile(
    r"\b(tampa|st\.?\s*pete(rsburg)?|saint petersburg|clearwater|riverview|brandon,?\s*fl|gibsonton|apollo beach|"
    r"ruskin,?\s*fl|plant city|lakeland|bradenton|sarasota|largo,?\s*fl|oldsmar|wesley chapel|lutz|sun city center|"
    r"valrico|seffner|temple terrace|macdill|hillsborough county|pinellas)\b", re.I)
US = re.compile(
    r"\b(us|usa|u\.s\.?a?|united states|north america|americas?|florida|fl|anywhere|worldwide|global|"
    r"nationwide|et|est|eastern)\b|amer\b", re.I)
STATES = ("Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Georgia|Hawaii|Idaho|Illinois|Indiana|"
          "Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|"
          "Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|"
          "Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|"
          "West Virginia|Wisconsin|Wyoming")
ABBR = "AL|AK|AZ|AR|CA|CO|CT|DC|DE|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|SF|NYC"
OTHER_STATE = re.compile(r"\b(%s)\b" % STATES, re.I)
OTHER_ABBR = re.compile(r"\b(%s)\b" % ABBR)
STATE_ONLY = re.compile(r"remote\W+(in\s+)?(%s)\b" % STATES, re.I)
FILLER = re.compile(r"\b(remote|hybrid|fully|100%|first|friendly|distributed|home|based|office|work|from|any|location|"
                    r"flexible|virtual|or|in|only|the|hq)\b|[^a-z]", re.I)


def place(location, remote=False, hybrid=False):
    """Returns (mode, needs_location_check), or None when the job does not suit someone near Tampa."""
    location = location or ""
    if LOCAL.search(location):
        if hybrid or re.search("hybrid", location, re.I):
            return "hybrid", False
        return ("remote" if remote or re.search("remote", location, re.I) else "onsite"), False
    best = None
    for seg in re.split(r"[;|/•\n]|\s+or\s+", location) or [""]:
        if not (remote or re.search(r"remote|virtual|anywhere|distributed", seg, re.I)):
            continue
        if STATE_ONLY.search(seg) and not re.search(r"florida|\bFL\b", seg, re.I):
            continue  # "Remote - California, US" excludes Florida
        if US.search(seg):
            if OTHER_STATE.search(seg) or OTHER_ABBR.search(seg):
                best = best or ("remote", True)
                continue
            return "remote", False
        if OTHER_STATE.search(seg) or OTHER_ABBR.search(seg):
            # An office city on a remote job is fine but worth checking; "Remote - Texas" is not.
            if remote and not re.search("remote", seg, re.I):
                best = best or ("remote", True)
            continue
        if not FILLER.sub("", seg):
            best = best or ("remote", True)
    return best


# ---------- helpers ----------
def get(url, headers=None):
    h = {"User-Agent": "Mozilla/5.0 (compatible; personal-job-board/1.0)", "Accept": "*/*"}
    h.update(headers or {})
    with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=40) as r:
        return r.read().decode("utf-8", "replace")


def get_json(url, headers=None):
    return json.loads(get(url, headers))


def text(s):
    s = html.unescape(s or "")
    s = re.sub(r"(?is)<(script|style).*?</\1>", " ", s)
    s = re.sub(r"(?i)<li[^>]*>", "\n• ", s)
    s = re.sub(r"(?i)<br\s*/?>|</(p|div|h\d|ul|ol|li|tr)>", "\n", s)
    s = html.unescape(re.sub(r"<[^>]+>", " ", s)).replace("\xa0", " ")
    s = re.sub(r"[ \t]+", " ", s)
    s = re.sub(r"•\s*\n+\s*", "• ", s)
    return re.sub(r"\s*\n\s*(\n\s*)*", "\n", s).strip()


def when(v):
    """Any feed's date -> aware datetime, or None."""
    if not v:
        return None
    try:
        if isinstance(v, (int, float)) or str(v).isdigit():
            n = float(v)
            return datetime.fromtimestamp(n / 1000 if n > 1e11 else n, timezone.utc)
        s = str(v).strip()
        if re.match(r"[A-Za-z]{3},", s):
            from email.utils import parsedate_to_datetime
            d = parsedate_to_datetime(s)
        else:
            s = re.sub(r"\.\d+", "", s).replace("Z", "+00:00")
            d = datetime.fromisoformat(s)
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except (ValueError, TypeError, OverflowError):
        return None


MONEY = re.compile(r"\$\s?(\d{2,3}(?:,\d{3})|\d{2,3}(?:\.\d)?\s?[kK])(?:\.\d\d)?\s*(?:USD)?\s*(?:-|–|—|to|and)+\s*\$?\s?"
                   r"(\d{2,3}(?:,\d{3})|\d{2,3}(?:\.\d)?\s?[kK])")


def pay(desc, lo=None, hi=None):
    def num(x):
        x = str(x).replace(",", "").strip().lower()
        return int(float(x[:-1]) * 1000) if x.endswith("k") else int(float(x))
    if not (lo or hi):
        m = MONEY.search(desc or "")
        if m:
            lo, hi = m.groups()
    try:
        lo, hi = num(lo or hi or 0), num(hi or lo or 0)
    except ValueError:
        return None
    return [lo, hi] if 25000 <= lo <= hi <= 600000 else None


HOURLY = re.compile(r"\$\s?(\d{2,3}(?:\.\d\d?)?)(?:\s*(?:-|–|—|to)\s*\$?\s?(\d{2,3}(?:\.\d\d?)?))?\s*(?:USD\s*)?(?:/|per|an)\s*h(?:ou)?r", re.I)


def hourly(s, lo=None, hi=None):
    if not (lo or hi):
        m = HOURLY.search(s or "")
        if m:
            lo, hi = m.groups()
    lo, hi = round(float(lo or hi or 0)), round(float(hi or lo or 0))
    return [lo, hi] if 10 <= lo <= hi <= 400 else None


def gig_type(etype, title):
    """Contract, Freelance, Part-time or Temporary; None for regular jobs."""
    t = "%s %s" % (etype or "", title if GIG_TITLE.search(title) else "")
    for label, rx in (("Freelance", r"freelance|1099"), ("Part-time", r"part[\s_-]?time"), ("Temporary", r"temporary|\btemp\b|seasonal"),
                      ("Contract", r"contract|/\s*h")):
        if re.search(rx, t, re.I):
            return label
    return None


DATE = r"((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}(?:st|nd|rd|th)?,? \d{4}|\d{1,2}/\d{1,2}/\d{4}|\d{4}-\d\d-\d\d)"
DEADLINE = re.compile(r"(?:application (?:deadline|window|period)|deadline (?:to|for) appl|closing date|apply (?:by|before)|applications? (?:will )?(?:be )?"
                      r"(?:clos|accepted|due)|posting (?:end|clos|expir)|accepting applications)[^\n]{0,60}?" + DATE, re.I)


def written(raw):
    """A date as written in a posting -> aware datetime, or None."""
    raw = re.sub(r"(\d)(st|nd|rd|th)\b", r"\1", raw)
    raw = re.sub(r"[.,]", "", raw)
    for fmt in ("%B %d %Y", "%b %d %Y", "%m/%d/%Y", "%Y-%m-%d", "%B %Y", "%b %Y"):
        try:
            return datetime.strptime(raw, fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            pass
    return None


def closing(desc):
    """A closing date written in the posting text."""
    m = DEADLINE.search(desc or "")
    return written(m.group(1)) if m else None


MONTH_YEAR = DATE[:-1] + r"|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,? \d{4})"
PERIOD = re.compile(r"(?:contract|assignment|duration|term|project|engagement|position)[^\n]{0,40}?" + MONTH_YEAR
                    + r"\s*(?:-|–|—|to|through|until)+\s*" + MONTH_YEAR, re.I)
START = re.compile(r"(?:start(?:ing)? date|anticipated start|expected start|target start|start(?:s|ing)? (?:on|in)|hire date)[^\n]{0,25}?" + MONTH_YEAR, re.I)


def reposted(desc):
    """True when the text shows an old job behind a fresh posting date: the contract is over or it should have started long ago."""
    desc = re.sub("[\u200b-\u200f\ufeff]", "", desc or "")
    for m in PERIOD.finditer(desc):
        end = written(m.group(2))
        if end and end < NOW - timedelta(days=31):
            return True
    starts = [d for d in (written(m.group(1)) for m in START.finditer(desc)) if d]
    return bool(starts) and max(starts) < NOW - timedelta(days=75)


def job(source, title, company, url, location, desc, date, remote=False, hybrid=False, lo=None, hi=None, ats=None,
        etype=None, closes=None, rate=None):
    title = re.sub(r"\s+", " ", html.unescape(title or "")).strip()
    kind = None if EXCLUDE.search(title) else "product" if PRODUCT.search(title) else "core" if CORE.search(title) else "adjacent" if ADJACENT.search(title) else None
    gig = gig_type(etype, title)
    if not kind and gig and GIG_EXTRA.search(title) and not EXCLUDE.search(title):
        kind = "adjacent"
    if not kind or not str(url or "").startswith("https://"):
        return None
    where = place(location, remote, hybrid)
    if not where:
        return None
    d = when(date)
    if d and NOW - d > timedelta(days=MAX_AGE_COMPANY_DAYS if source == "Company site" else MAX_AGE_DAYS):
        return None
    desc = text(desc)
    ends = min((x for x in (when(closes), closing(desc)) if x), default=None)
    if (ends and ends.date() < NOW.date()) or reposted(desc):
        return None
    mode, check = where
    if mode == "onsite" and re.search(r"\bhybrid\b", desc, re.I):
        mode = "hybrid"
    company = html.unescape(company or "").strip() or "Company not listed"
    if mode == "remote" and not re.search(r"florida|\bFL\b", title) and (
            re.search(r"(?:,\s*|\(|[-–]\s*)(%s)\b" % ABBR, title) or re.search(r"[-–(,]\s*(%s)\b" % STATES, title)):
        check = True
    # Gig posts are often repeated once per city ("Virtual Assistant - Omaha"), so ignore the suffix.
    same = re.split(r"\s[-–]\s", title)[0] if gig else title
    firm = re.sub(r"\b(inc|llc|ltd|corp|corporation|company|co|systems)\b\.?", "", company, flags=re.I).strip(" ,.") or company
    key = re.sub(r"\W+", "", (firm + same).lower())
    return {"id": hashlib.sha1(key.encode()).hexdigest()[:12], "title": title, "company": company, "kind": kind,
            "mode": mode, "checkLocation": check, "location": re.sub(r"\s+", " ", location or "Remote")[:160],
            "url": url, "source": source, "ats": ats, "pay": pay(desc, lo, hi),
            "gig": gig, "rate": hourly(title + "\n" + desc, *(rate or ())), "closes": ends.date().isoformat() if ends else None,
            "posted": d.date().isoformat() if d else None, "desc": desc[:DESC_CHARS]}


# ---------- sources ----------
def greenhouse(slug):
    base = "https://boards-api.greenhouse.io/v1/boards/%s/jobs" % slug
    found = []
    for j in get_json(base).get("jobs", []):
        loc = (j.get("location") or {}).get("name", "")
        args = ("Company site", j["title"], j.get("company_name") or slug.title(), j["absolute_url"], loc)
        date = j.get("first_published") or j.get("updated_at")
        if job(*args, "", date):
            full = get_json("%s/%s" % (base, j["id"]))
            found.append(job(*args, full.get("content", ""), date, ats="greenhouse",
                             closes=full.get("application_deadline")))
    return found


def ashby(slug):
    out = []
    for j in get_json("https://api.ashbyhq.com/posting-api/job-board/%s" % slug).get("jobs", []):
        if j.get("isListed") is False:
            continue
        loc = "; ".join([j.get("location") or ""] + [s.get("location", "") for s in j.get("secondaryLocations") or []])
        wt = (j.get("workplaceType") or "").lower()
        # isRemote is also set on hybrid jobs that merely have a remote option, so prefer workplaceType.
        country = ((j.get("address") or {}).get("postalAddress") or {}).get("addressCountry") or ""
        if wt == "remote" and re.search(r"^(us|usa|united states)", country, re.I) and not US.search(loc):
            loc += " (US)"
        name = re.sub(r"[-.](com)?", " ", slug).strip().title()
        out.append(job("Company site", j["title"], name, j["jobUrl"], loc, j.get("descriptionHtml"),
                       j.get("publishedAt"), remote=wt == "remote" or (not wt and bool(j.get("isRemote"))),
                       hybrid=wt == "hybrid", ats="ashby",
                       etype=re.sub("([a-z])([A-Z])", r"\1 \2", j.get("employmentType") or "")))
    return out


def lever(slug):
    out = []
    for j in get_json("https://api.lever.co/v0/postings/%s?mode=json" % slug):
        c = j.get("categories") or {}
        loc = "; ".join(c.get("allLocations") or [c.get("location") or ""])
        if j.get("country") not in (None, "US") and not US.search(loc):
            continue
        desc = (j.get("description") or "") + "".join(
            "<h3>%s</h3>%s" % (x.get("text", ""), x.get("content", "")) for x in j.get("lists") or []) + (j.get("additional") or "")
        sal = j.get("salaryRange") or {}
        out.append(job("Company site", j["text"], slug.replace("-", " ").title(), j["hostedUrl"], loc, desc, j.get("createdAt"),
                       remote=j.get("workplaceType") == "remote", hybrid=j.get("workplaceType") == "hybrid",
                       lo=sal.get("min"), hi=sal.get("max"), ats="lever",
                       etype=c.get("commitment")))
    return out


def himalayas():
    out = []
    for q in ("product owner", "product manager", "technical product manager", "project manager", "program manager",
              "project coordinator", "implementation manager", "scrum master", "technical account manager",
              "operations manager", "business analyst", "chief of staff", "freelance project manager", "contract project manager",
              "virtual assistant", "operations consultant", "part time coordinator"):
        for page in (1, 2, 3):
            d = get_json("https://himalayas.app/jobs/api/search?" + urllib.parse.urlencode({"q": q, "country": "US", "page": page}))
            for j in d.get("jobs", []):
                limits = j.get("locationRestrictions") or ["Worldwide"]
                usd = j.get("currency") == "USD" and j.get("salaryPeriod") in ("annual", "yearly", None)
                out.append(job("Himalayas", j["title"], j["companyName"], j.get("guid") or j["applicationLink"], "; ".join(limits),
                               j.get("description"), j.get("pubDate"), remote=True,
                               lo=j.get("minSalary") if usd else None, hi=j.get("maxSalary") if usd else None,
                               etype=j.get("employmentType"), closes=j.get("expiryDate"),
                               rate=(j.get("minSalary"), j.get("maxSalary")) if j.get("salaryPeriod") == "hourly" and j.get("currency") == "USD" else None))
    return out


def jobicy():
    out, seen = [], set()
    for tag in ("product owner", "product manager", "project manager", "program manager", "operations", "implementation", "business analyst", "scrum"):
        d = get_json("https://jobicy.com/api/v2/remote-jobs?" + urllib.parse.urlencode({"count": 50, "geo": "usa", "tag": tag}))
        for j in d.get("jobs") or []:
            if j["id"] in seen:
                continue
            seen.add(j["id"])
            usd = j.get("salaryCurrency") == "USD" and j.get("salaryPeriod") == "yearly"
            out.append(job("Jobicy", j["jobTitle"], j["companyName"], j["url"], j.get("jobGeo"), j.get("jobDescription"), j.get("pubDate"),
                           remote=True, lo=j.get("salaryMin") if usd else None, hi=j.get("salaryMax") if usd else None,
                           etype=" ".join(j.get("jobType") or []), closes=j.get("expiryDate"),
                           rate=(j.get("salaryMin"), j.get("salaryMax")) if j.get("salaryPeriod") == "hourly" and j.get("salaryCurrency") == "USD" else None))
    return out


def remotive():
    return [job("Remotive", j["title"], j["company_name"], j["url"], j.get("candidate_required_location"), j.get("description"),
                j.get("publication_date"), remote=True, etype=j.get("job_type")) for j in get_json("https://remotive.com/api/remote-jobs")["jobs"]]


def remoteok():
    return [job("Remote OK", j.get("position"), j.get("company"), j.get("url"), j.get("location") or "Worldwide", j.get("description"),
                j.get("date"), remote=True, lo=j.get("salary_min"), hi=j.get("salary_max"))
            for j in get_json("https://remoteok.com/api") if j.get("position")]


def weworkremotely():
    out = []
    for cat in ("remote-management-and-finance-jobs", "remote-product-jobs", "all-other-remote-jobs", "remote-customer-support-jobs"):
        for i in ET.fromstring(get("https://weworkremotely.com/categories/%s.rss" % cat)).iter("item"):
            company, _, title = (i.findtext("title") or "").partition(": ")
            out.append(job("We Work Remotely", title, company, i.findtext("link"), i.findtext("region") or "", i.findtext("description"),
                           i.findtext("pubDate"), remote=True, etype=i.findtext("type"), closes=i.findtext("expires_at")))
    return out


def workingnomads():
    return [job("Working Nomads", j["title"], j["company_name"], j["url"], j.get("location"), j.get("description"), j.get("pub_date"),
                remote=True) for j in get_json("https://www.workingnomads.com/api/exposed_jobs/")]


def adzuna():
    out = []
    for q in ("product owner", "product manager", "project manager", "program manager", "project coordinator", "implementation manager"):
        for page in (1, 2):
            d = get_json("https://api.adzuna.com/v1/api/jobs/us/search/%d?" % page + urllib.parse.urlencode({
                "app_id": os.environ["ADZUNA_APP_ID"], "app_key": os.environ["ADZUNA_APP_KEY"], "what_phrase": q, "where": AREA,
                "distance": int(RADIUS_MILES * 1.6), "max_days_old": 30, "results_per_page": 50, "content-type": "application/json"}))
            for j in d.get("results", []):
                real = str(j.get("salary_is_predicted")) != "1"
                # The search is already limited to the radius, so label it as local.
                loc = (j.get("location") or {}).get("display_name", "")
                out.append(job("Adzuna", re.sub("<[^>]+>", "", j["title"]), (j.get("company") or {}).get("display_name"),
                               j["redirect_url"], loc if LOCAL.search(loc) else loc + " (Tampa area)", j.get("description"), j.get("created"),
                               lo=j.get("salary_min") if real else None, hi=j.get("salary_max") if real else None,
                               etype=" ".join(filter(None, [j.get("contract_type"), j.get("contract_time")]))))
    return out


def usajobs():
    out = []
    h = {"User-Agent": os.environ["USAJOBS_EMAIL"], "Authorization-Key": os.environ["USAJOBS_API_KEY"]}
    for extra in ({"LocationName": "Tampa, Florida", "Radius": RADIUS_MILES}, {"RemoteIndicator": "True"}):
        for q in ("project manager", "program manager", "management analyst"):
            d = get_json("https://data.usajobs.gov/api/search?" + urllib.parse.urlencode(
                dict(Keyword=q, ResultsPerPage=100, WhoMayApply="public", **extra)), h)
            for it in d["SearchResult"]["SearchResultItems"]:
                j = it["MatchedObjectDescriptor"]
                p = (j.get("PositionRemuneration") or [{}])[0]
                annual = p.get("RateIntervalCode") == "PA"
                remote = "RemoteIndicator" in extra
                out.append(job("USAJOBS", j["PositionTitle"], j.get("OrganizationName"), j["PositionURI"],
                               "Remote, US" if remote else j.get("PositionLocationDisplay", "") + " (Tampa area)",
                               j.get("QualificationSummary"), j.get("PublicationStartDate"), remote=remote,
                               lo=p.get("MinimumRange") if annual else None, hi=p.get("MaximumRange") if annual else None, closes=j.get("ApplicationCloseDate")))
    return out


def main():
    tasks = {"Himalayas": himalayas, "Jobicy": jobicy, "Remotive": remotive, "Remote OK": remoteok,
             "We Work Remotely": weworkremotely, "Working Nomads": workingnomads}
    if os.environ.get("ADZUNA_APP_ID") and os.environ.get("ADZUNA_APP_KEY"):
        tasks["Adzuna"] = adzuna
    if os.environ.get("USAJOBS_API_KEY") and os.environ.get("USAJOBS_EMAIL"):
        tasks["USAJOBS"] = usajobs
    for fn, slugs in ((greenhouse, COMPANIES["greenhouse"]), (ashby, COMPANIES["ashby"]), (lever, COMPANIES["lever"])):
        for s in slugs:
            tasks["%s:%s" % (fn.__name__, s)] = (lambda fn=fn, s=s: fn(s))

    previous = {}
    if OUT.exists():
        previous = {j["id"]: j for j in json.loads(OUT.read_text()).get("jobs", [])}

    def run(item):
        name, fn = item
        try:
            return name, [j for j in fn() if j], None
        except Exception as e:  # one broken feed must not stop the others
            return name, [], "%s: %s" % (type(e).__name__, str(e)[:120])

    with ThreadPoolExecutor(10) as pool:
        results = list(pool.map(run, tasks.items()))

    stamp = NOW.isoformat(timespec="seconds")
    jobs, failed = {}, []
    for name, found, err in sorted(results, key=lambda r: ":" not in r[0]):  # company sites win over aggregators
        print("%-32s %4d  %s" % (name, len(found), err or ""))
        if err:
            failed.append(name)
        for j in found:
            j["feed"] = name
            if j["id"] in jobs:
                have = jobs[j["id"]]
                if j["feed"] == have["feed"] and j["location"] not in have["location"] and len(have["location"]) < 120:
                    have["location"] += "; " + j["location"]
                continue
            j["firstSeen"] = previous.get(j["id"], {}).get("firstSeen", stamp)
            j["lastSeen"] = stamp
            jobs[j["id"]] = j
    for i, j in previous.items():  # keep recent jobs from a feed that is briefly down
        if i not in jobs and j.get("feed") in failed and NOW - when(j["lastSeen"]) < timedelta(days=KEEP_IF_SOURCE_DOWN_DAYS) \
                and not (j.get("closes") and j["closes"] < NOW.date().isoformat()):
            jobs[i] = j
    if not jobs:
        sys.exit("No jobs collected; keeping the previous file.")
    ordered = sorted(jobs.values(), key=lambda j: j["posted"] or j["firstSeen"][:10], reverse=True)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"updated": stamp, "failedFeeds": failed, "jobs": ordered}, ensure_ascii=False, separators=(",", ":")))
    print("\n%d jobs, %d feeds failed, %.1f MB" % (len(jobs), len(failed), OUT.stat().st_size / 1e6))


if __name__ == "__main__":
    main()
