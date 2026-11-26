# Website Opportunity Finder

**Turn a list of business websites into a ranked, evidence-backed prospect list for your agency.**

Website Opportunity Finder audits each website you give it (the homepage plus up to 14 high-signal pages such as Contact, Quote, Booking, Services and About). It checks for observable technical and conversion gaps, verifies broken links, and returns an **Opportunity Score (0–100)**, a **priority tier** and a **one-sentence pitch** for each site. The output is ready for Google Sheets, a CRM, or a cold-email tool.

Every finding comes with **evidence**: the exact URL, the missing element, or the HTTP status. The Actor never guesses at intent or invents problems.

---

## Who it's for

| You are… | Use it to… |
| --- | --- |
| **Web design / development agency** | Find local businesses with no HTTPS, no mobile viewport, an outdated © footer, or a site that's down, then pitch a redesign. |
| **CRO / lead-gen agency** | Find sites with no quote form, no contact form, no online booking or no live chat, and pitch conversion work. |
| **SEO agency** | Spot missing titles, meta descriptions, H1s, broken links and missing analytics across a whole prospect list. |
| **Marketing / PPC agency** | Qualify leads before outreach: no analytics or Meta Pixel means they can't measure the ads you'd run for them. |
| **Sales / SDR teams** | Personalize cold outreach with a factual, one-line `pitchSummary` for each prospect. |

---

## What it checks

| Area | Signals (all observable in the HTML / HTTP response) |
| --- | --- |
| **Reachability** | `isReachable`, `httpStatus`, `finalUrl` (after redirects), `responseTimeMs`, clear `errorMessage` (DNS failure, refused connection, SSL certificate error, timeout…) |
| **Security** | `usesHttps`. If HTTPS fails (for example an expired certificate) and plain HTTP works, the reason is recorded as evidence |
| **Mobile** | `hasMobileViewport` (`<meta name="viewport" content="width=device-width…">`) |
| **Online booking** | `hasOnlineBooking`, `bookingProviders`: 30+ tools, including Calendly, Acuity, Square Appointments, ServiceTitan, Housecall Pro, Jobber, Vagaro, Fresha, Mindbody, Setmore, Booksy, OpenTable, Resy, SimplyBook.me, Zocdoc, Jane App, Cal.com, HubSpot Meetings and more. Also counts first-party `/book` / `/schedule` / `/appointment` pages that have a real booking widget or date/time picker |
| **Lead capture** | `hasContactForm`, `hasQuoteForm` (forms framed as quote / estimate / free consultation / request service), embedded form tools (HubSpot, Typeform, JotForm, Google Forms, Jobber request form…). Search, login and newsletter-only forms are ignored |
| **Contact options** | `hasClickToCall`, `hasEmailLink`, plus the extracted `contactPhones` and `contactEmails` from `tel:` / `mailto:` links |
| **Live chat** | `hasLiveChat`, `chatProviders`: Intercom, Drift, Tawk.to, Crisp, HubSpot Chat, LiveChat, Zendesk, Tidio, Podium, Birdeye, Olark, Freshchat, LeadConnector and more |
| **Broken links** | `brokenLinksCount`, `brokenLinks[]` with `{ url, status, foundOnPage }`. Reports HTTP 404, 410 and 5xx, DNS failures and refused connections |
| **SEO basics** | `hasTitle`, `hasMetaDescription`, `hasH1`, `hasOpenGraph`, `hasFavicon` |
| **Analytics** | `hasAnalytics`, `analyticsTools`: GA4, Google Tag Manager, Universal Analytics, Meta Pixel, Microsoft Clarity, Hotjar, HubSpot, Plausible, Matomo, Fathom |
| **Freshness** | `copyrightYear` (latest year next to © / "copyright"), `outdatedCopyright` (older than current year − 2) |
| **Platform** | `detectedPlatform`: WordPress, Wix, Squarespace, Shopify, Webflow, GoDaddy Website Builder, Weebly, Duda, Joomla, Drupal or `Custom/Unknown` |

### How pages are chosen

1. The homepage (bare domains are tried as `https://`. If DNS fails the Actor tries `www.`, and if HTTPS fails it tries `http://`).
2. Then up to `maxPagesPerSite − 1` internal pages linked from the homepage, picked in rotation by priority: **Contact → Quote/Estimate → Booking → Services → About**. Even a small budget covers the pages that matter most.

### Broken-link checking that doesn't cry wolf

* Each link gets a fast `HEAD` request first. Anything that isn't a clean 2xx/3xx is **re-verified with `GET`**, because many servers wrongly answer `HEAD` with 403, 404 or 405.
* A link is only reported on hard evidence: **404, 410, 5xx, DNS failure or connection refused**.
* **401, 403, 429, 999, Cloudflare challenges and timeouts are never reported as broken.**
* Social and review sites that block bots (Facebook, Instagram, LinkedIn, X, TikTok, YouTube, Yelp, Google…) are skipped entirely.
* Internal links are checked first, links are deduplicated, and the total is capped by `maxLinksToCheckPerSite`. Every request has a strict timeout, so one slow site can't stall the run.

---

## Opportunity Score

The score is deterministic and transparent. Each point comes from an issue in the `issues` array, together with its evidence.

| Finding | Points |
| --- | --- |
| Homepage unreachable / HTTP 4xx–5xx / DNS or SSL failure | **+35** |
| Not using HTTPS | **+20** |
| No mobile viewport tag | **+20** |
| No quote / estimate form | **+15** |
| No contact form | **+15** |
| No online booking | **+15** |
| Broken links found (1–2 / 3 or more) | **+10 / +15** |
| Homepage response slower than 3 s | **+10** |
| Outdated footer copyright (older than current year − 2) | **+10** |
| Missing `<title>`, meta description or `<h1>` | **+5 each (max +10)** |
| No analytics / tracking detected | **+5** |

The score is capped at **100**.

| Score | `priorityTier` |
| --- | --- |
| 70–100 | **High** |
| 40–69 | **Medium** |
| 0–39 | **Low** |

**Unreachable sites** score +35 for that finding only. Nothing else is scored, because nothing else can be observed. **Sites that block bots** (homepage returns 401, 403 or 429) are labeled `ACCESS_BLOCKED` and scored **0**. They are never reported as "down", since that would be a false claim. Re-run those sites with a residential proxy.

Example `pitchSummary` values:

* `High-priority redesign/CRO lead: missing HTTPS, no mobile viewport tag, no contact or quote form, no online booking, and 3 broken links found.`
* `Medium-priority CRO/conversion lead: no quote form, no online booking, and no analytics tracking.`
* `Low-priority site-recovery lead: homepage is unreachable (HTTP 503).`
* `Low-priority: no major observable gaps found across 5 analyzed pages.`

---

## Input

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `websites` | array of strings | (required) | URLs or bare domains, e.g. `https://example.com`, `myhvacshop.com`. Deduplicated by root domain. |
| `startUrls` | request list | `[]` | Optional. Extra URLs, or a remote text file with one URL per line. Merged with `websites`. |
| `maxPagesPerSite` | integer 1–15 | `5` | Pages inspected per site, including the homepage. |
| `checkBrokenLinks` | boolean | `true` | Verify links for 404/410/5xx/DNS failures. |
| `maxLinksToCheckPerSite` | integer 0–50 | `20` | Cap on links verified per site. |
| `requestTimeoutSecs` | integer 5–60 | `15` | Timeout for each HTTP request. |
| `maxConcurrency` | integer 1–30 | `10` | Websites analyzed in parallel. |
| `proxyConfiguration` | proxy | `{ "useApifyProxy": false }` | Optional Apify Proxy / custom proxies for sites that block datacenter IPs. |

```json
{
    "websites": ["https://www.example.com", "myhvacshop.com", "joesplumbing.net"],
    "maxPagesPerSite": 5,
    "checkBrokenLinks": true,
    "maxLinksToCheckPerSite": 20,
    "requestTimeoutSecs": 15,
    "maxConcurrency": 10,
    "proxyConfiguration": { "useApifyProxy": false }
}
```

## Output

The Actor pushes one flat, CSV-friendly row per website. Lists such as `bookingProviders` are comma-joined strings, and `topIssues` is a semicolon-separated list. The detailed `issues`, `brokenLinks` and `analyzedPages` arrays are included for JSON users. The Console has three views: **Opportunities overview**, **Issues & evidence** and **Broken links**.

```json
{
    "inputUrl": "bobsroofing.com",
    "finalUrl": "http://bobsroofing.com/",
    "domain": "bobsroofing.com",
    "opportunityScore": 100,
    "priorityTier": "High",
    "pitchSummary": "High-priority redesign/CRO lead: missing HTTPS, no mobile viewport tag, no quote form, no online booking, and 2 broken links found.",
    "isReachable": true,
    "httpStatus": 200,
    "errorMessage": null,
    "usesHttps": false,
    "responseTimeMs": 1840,
    "hasMobileViewport": false,
    "hasOnlineBooking": false,
    "bookingProviders": "",
    "hasContactForm": true,
    "hasQuoteForm": false,
    "hasLiveChat": false,
    "chatProviders": "",
    "hasClickToCall": true,
    "hasEmailLink": false,
    "contactPhones": "5125550199",
    "contactEmails": "",
    "brokenLinksCount": 2,
    "hasTitle": true,
    "hasMetaDescription": false,
    "hasH1": false,
    "hasOpenGraph": false,
    "hasFavicon": false,
    "hasAnalytics": false,
    "analyticsTools": "",
    "outdatedCopyright": true,
    "copyrightYear": 2017,
    "detectedPlatform": "Joomla",
    "pagesAnalyzed": 2,
    "topIssues": "Not using HTTPS; No mobile viewport tag; No quote / estimate form; No online booking; 2 broken links found; Outdated footer copyright; Missing meta description; Missing H1 heading; No analytics / tracking detected",
    "analyzedAt": "2026-11-26T12:00:00.000Z",
    "issues": [
        {
            "code": "NO_HTTPS",
            "severity": "high",
            "title": "Not using HTTPS",
            "evidence": "Final URL is http://bobsroofing.com/",
            "points": 20
        },
        {
            "code": "NO_MOBILE_VIEWPORT",
            "severity": "high",
            "title": "No mobile viewport tag",
            "evidence": "No <meta name=\"viewport\" content=\"width=device-width\"> on http://bobsroofing.com/",
            "points": 20
        },
        {
            "code": "NO_QUOTE_FORM",
            "severity": "medium",
            "title": "No quote / estimate form",
            "evidence": "No form mentioning quote/estimate/consultation found on 2 analyzed pages: http://bobsroofing.com/, http://bobsroofing.com/contact-us.html",
            "points": 15
        },
        {
            "code": "NO_ONLINE_BOOKING",
            "severity": "medium",
            "title": "No online booking",
            "evidence": "No scheduling tool (Calendly, Acuity, ServiceTitan, Housecall Pro, Jobber, etc.) or booking widget found on 2 analyzed pages",
            "points": 15
        },
        {
            "code": "BROKEN_LINKS",
            "severity": "medium",
            "title": "2 broken links found",
            "evidence": "http://bobsroofing.com/index.php?option=com_content&view=article&id=2 (404), http://bobsroofing.com/old-page-that-moved.html (404)",
            "points": 10
        },
        {
            "code": "OUTDATED_COPYRIGHT",
            "severity": "low",
            "title": "Outdated footer copyright",
            "evidence": "Footer shows © 2017",
            "points": 10
        },
        {
            "code": "MISSING_META_DESCRIPTION",
            "severity": "low",
            "title": "Missing meta description",
            "evidence": "No <meta name=\"description\"> on http://bobsroofing.com/",
            "points": 5
        },
        {
            "code": "MISSING_H1",
            "severity": "low",
            "title": "Missing H1 heading",
            "evidence": "No non-empty <h1> on http://bobsroofing.com/",
            "points": 5
        },
        {
            "code": "NO_ANALYTICS",
            "severity": "low",
            "title": "No analytics / tracking detected",
            "evidence": "No GA4, Google Tag Manager, Meta Pixel, Clarity or similar tag found on 2 analyzed pages",
            "points": 5
        }
    ],
    "brokenLinks": [
        {
            "url": "http://bobsroofing.com/index.php?option=com_content&view=article&id=2",
            "status": 404,
            "foundOnPage": "http://bobsroofing.com/"
        },
        {
            "url": "http://bobsroofing.com/old-page-that-moved.html",
            "status": 404,
            "foundOnPage": "http://bobsroofing.com/"
        }
    ],
    "analyzedPages": [
        "http://bobsroofing.com/",
        "http://bobsroofing.com/contact-us.html"
    ],
    "analysisNotes": "1 internal page(s) could not be fetched."
}
```

`analysisNotes` lists caveats about the analysis itself (never scored), for example "Homepage has very little server-rendered text (likely JavaScript-rendered)…" or "Input domain a.com redirects to b.com."

---

## Pricing (Pay-Per-Event)

| Event | Price | When it's charged |
| --- | --- | --- |
| `website-analyzed` | **$0.02** | Once for each website that is analyzed and returned as a row. This includes sites reported as unreachable or blocked, because a dead or blocking site is itself a finding. |

* Duplicate root domains are analyzed and **charged only once**.
* Invalid inputs (not a URL or domain) are skipped and **never charged**.
* The Actor respects your **maximum cost per run**. It never starts more websites than your remaining budget can pay for. When the limit is reached it stops scheduling new sites, keeps every result you've already paid for, and says so in the run's status message.
* Each row is pushed and charged together in one step (`Actor.pushData(row, 'website-analyzed')`), so you never pay for a row you didn't get.
* If the run migrates, websites that were already charged are remembered and skipped, so they're never charged twice.

Example: 1,000 websites cost **$20**, plus a small platform start fee.

The Actor runs on a lightweight HTTP crawler (no headless browser), so it works in **512 MB–1 GB** of memory and uses very few compute units.

---

## Limitations (please read)

* **No JavaScript execution.** The Actor reads server-rendered HTML for speed and low cost. Forms, booking widgets or chat bubbles that a site injects only with client-side JavaScript (for example in a single-page app or through some tag managers) may be missed. Rows where this is likely carry a note in `analysisNotes`.
* **Copyright years written by JavaScript** (`new Date().getFullYear()`) can't be seen. In that case `copyrightYear` is `null` and the site is *not* flagged as outdated.
* **Response time** is the time the server took to return the homepage HTML from Apify's data center. It is not a full browser page-load (Core Web Vitals) measurement.
* **Bot protection.** Some sites (Cloudflare, Akamai…) block datacenter IPs. They are reported as `ACCESS_BLOCKED`, not as down. Use a residential proxy to audit them.
* **Platform detection** is best-effort and based on public markers (generator tags, asset hosts, response headers).
* Only pages linked from the homepage are considered for the extra page budget.

---

## Local development

```bash
npm install
npm run typecheck     # tsc --noEmit (strict)
npm test              # Vitest unit + end-to-end tests (local HTTP servers, no internet needed)
npm run build         # compile to dist/
npm run start:prod    # run dist/main.js (reads storage/key_value_stores/default/INPUT.json)
```

To test PPE behavior locally:

```bash
ACTOR_TEST_PAY_PER_EVENT=true ACTOR_USE_CHARGING_LOG_DATASET=true ACTOR_MAX_TOTAL_CHARGE_USD=2 npm run start:prod
```

Locally the SDK charges $1 per event, so this run stops after two websites.

### Project layout

```
.actor/            actor.json, input_schema.json, dataset_schema.json, pay_per_event.json
src/main.ts        entrypoint: input, dedupe, concurrency, PPE charging, budget stop, resumable state
src/input.ts       input validation & defaults
src/types.ts       strict interfaces (Input, PageSignals, SiteSignals, Issue, DatasetOutput)
src/utils/url.ts   normalization, root-domain dedupe, priority page selection
src/analyzers/detectors.ts    pure HTML detectors
src/analyzers/linkChecker.ts  HEAD→GET broken-link checker
src/analyzers/scorer.ts       deterministic score, tier, pitch
src/analyzers/siteAnalyzer.ts shared CheerioCrawler orchestration + aggregation
tests/             Vitest suites + realistic HTML fixtures
```
