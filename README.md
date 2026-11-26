# Website Opportunity Finder

**Turn a list of business websites into a ranked, evidence-backed prospect list for your agency, complete with business names, emails, phones, social profiles and paid-ad signals.**

Website Opportunity Finder audits each website you give it: the homepage plus up to 14 high-signal pages on **the same host** (Contact, Quote/Estimate, Demo, Booking, Services, About). It checks for observable technical, conversion, SEO and advertising gaps, verifies broken links, and fetches `robots.txt`, `sitemap.xml` and the site's Google Tag Manager container in parallel. Each site gets a **niche-aware Opportunity Score (0–100)**, a **priority tier**, **recommended services** and a **one-sentence pitch**, ready for Google Sheets, a CRM or a cold-email tool.

Every finding comes with **evidence**: the exact URL, the missing element, or the HTTP status. The Actor never guesses at intent or invents problems. It is **HTTP-only** (no headless browser), so it runs in 512 MB–1 GB of memory at a very low compute cost.

### What's new in V2

* **Strict host isolation.** `info.cern.ch` is never mixed up with `home.cern` or `blog.cern.ch`. Only `host` and `www.host` count as the same site, and every row reports its `hostname`, `rootDomain` and `domain`.
* **Deeper detection.** HTTP response headers are now part of detection, alongside the generator tag, scripts, iframes and inline code. It recognizes 20 platforms (including HubSpot CMS, Framer, Next.js, Ghost, Magento and Carrd), 25 chat widgets including HubSpot Conversations and WhatsApp, 30+ booking tools including Chili Piper and SavvyCal, and 25+ embedded form tools such as HubSpot Forms, Typeform, Tally, Gravity Forms and Jobber or ServiceTitan request widgets.
* **Lead data.** Business name, category and address come from JSON-LD. Up to 5 clean emails are collected from `mailto:`, JSON-LD, Cloudflare-protected links and visible text, with junk filtered out. Up to 5 validated phone numbers are formatted internationally. Official Facebook, Instagram, LinkedIn, X, YouTube and TikTok profiles are extracted, ignoring share buttons and builder placeholders.
* **Paid-ads intelligence.** Google Ads, Meta, TikTok, LinkedIn, Microsoft (Bing) UET, Pinterest, Snap, X and Reddit pixels are detected, including ones configured only inside the **GTM container**. Sites that run ads on top of conversion gaps get a dedicated **wasted ad spend** issue.
* **Technical SEO hygiene.** `robots.txt` (including `Sitemap:` directives and "block all crawlers"), `sitemap.xml`, canonical tag, `noindex`, HSTS, HTML size and images missing alt text.
* **`businessMode`.** Scoring is tailored to local service, e-commerce, B2B/SaaS or general lists, and every row gets a deterministic `recommendedServices` column.

---

## Who it's for

| You are… | Use it to… |
| --- | --- |
| **Web design / development agency** | Find businesses with no HTTPS, no mobile viewport, an outdated © footer or a site that's down, then pitch a redesign. |
| **CRO / lead-gen agency** | Find sites with no quote, contact or demo form, no online booking, no live chat or no click-to-call. |
| **SEO agency** | Spot `noindex` homepages, `robots.txt` that blocks Google, missing sitemaps, schema, titles, meta descriptions, H1s and alt text, plus broken links. |
| **PPC / paid-social agency** | Filter on `isRunningAds` to find businesses already spending on Google, Meta or TikTok. `WASTED_AD_SPEND` flags the ones sending that traffic to a weak site. |
| **Sales / SDR teams** | Get the business name, emails, phones and social profiles, plus a factual one-line `pitchSummary` per prospect. |

---

## Business modes (`businessMode`)

| Mode | For | What it values |
| --- | --- | --- |
| `local-service` *(default)* | Plumbers, HVAC, dentists, clinics, lawyers, contractors | Quote forms, online booking, click-to-call, mobile UX, LocalBusiness schema |
| `ecommerce` | Online stores & D2C brands | HTTPS, mobile, speed, analytics and ad pixels, SEO, broken links, live chat. **Never** penalizes missing appointment booking or quote forms. |
| `b2b-saas` | Software & B2B companies | Demo and contact forms, live chat or a meeting scheduler, SEO and schema, analytics, speed. **Never** penalizes a missing phone number or click-to-call. |
| `general` | Mixed lists | A balanced technical, SEO and conversion audit |

---

## What it checks

| Area | Signals (all observable in HTML or HTTP headers) |
| --- | --- |
| **Reachability** | `isReachable`, `httpStatus`, `finalUrl` (after redirects), `responseTimeMs`, plus a clear `errorMessage` (DNS failure, refused connection, SSL certificate error, timeout…). |
| **Security** | `usesHttps`, `hasHsts` (`Strict-Transport-Security` on an HTTPS homepage). If HTTPS fails (e.g. an expired certificate) and plain HTTP works, the reason is kept as evidence. |
| **Business identity** | `businessName` (JSON-LD `name`, then `og:site_name`, then a cleaned `<title>`), `businessCategory` (e.g. `Plumber`, `Dentist`), `businessAddress`, `hasSchemaMarkup`, `schemaTypes`. `@graph`, arrays, nested nodes and microdata are all handled. |
| **Contact details** | `contactEmails`: up to 5, the site's own domain first, from `mailto:`, JSON-LD, Cloudflare email protection and visible text. Asset names (`logo@2x.png`), placeholders (`example.com`), vendor addresses (Sentry, Wix, W3C…) and `noreply@` are filtered out. `contactPhones`: up to 5 from `tel:` links, JSON-LD, WhatsApp links and visible text. They are validated against the site's country and formatted like `+1 512 555 0100`. IDs, timestamps, dates, fax lines and 15+ digit strings are rejected. |
| **Social profiles** | `facebookUrl`, `instagramUrl`, `linkedinUrl`, `twitterUrl` (X), `youtubeUrl`, `tiktokUrl`, `socialProfilesCount`. JSON-LD `sameAs` is preferred. Share, intent, plugin, post and video links are ignored, and so are builder placeholders like `facebook.com/wix`. |
| **Lead capture** | `hasContactForm`, `hasQuoteForm`, `hasDemoForm`, `formProviders`. Embedded tools count even without a native `<form>`: HubSpot, Typeform, Jotform, Tally, Gravity Forms, WPForms, Contact Form 7, Formspree, Paperform, Wufoo, Marketo, LeadConnector, plus Calendly, Jobber, ServiceTitan and Housecall Pro request widgets. Search, login and newsletter-only forms are ignored. |
| **Online booking** | `hasOnlineBooking`, `bookingProviders`: Calendly, Acuity, Square Appointments, ServiceTitan, Housecall Pro, Jobber, Vagaro, Fresha, Mindbody, Setmore, Booksy, OpenTable, Resy, SimplyBook, Zocdoc, Jane App, Cal.com, Chili Piper, SavvyCal, HubSpot Meetings and more. |
| **Live chat** | `hasLiveChat`, `chatProviders`: HubSpot Conversations, Intercom, Drift, Crisp, Tawk.to, LiveChat, Zendesk, Tidio, Podium, Birdeye, Olark, Freshchat, Gorgias, WhatsApp, Messenger, LeadConnector, Qualified and more. |
| **Paid ads** | `isRunningAds`, `adPixels`: Google Ads, Meta Pixel, TikTok Pixel, LinkedIn Insight Tag, Microsoft Ads (UET), Pinterest Tag, Snap, X and Reddit pixels. They are found in page scripts **and** inside the published Google Tag Manager container. |
| **Analytics** | `hasAnalytics`, `analyticsProviders`: GA4, Google Tag Manager, Universal Analytics, Microsoft Clarity, Hotjar, HubSpot, Plausible, Matomo, Fathom, Adobe, Segment, Mixpanel, Heap, Amplitude, PostHog. |
| **Technical SEO** | `hasTitle`, `hasMetaDescription`, `hasH1`, `hasOpenGraph`, `hasFavicon`, `hasCanonicalTag`, `homepageNoindex`, `hasRobotsTxt`, `hasSitemapXml` (true if `/sitemap.xml` is a real sitemap **or** `robots.txt` declares `Sitemap:`), `sitemapUrl`, `robotsBlocksAll`, `htmlSizeKb`, `imagesTotal`, `imagesMissingAlt`. |
| **Broken links** | `brokenLinksCount`, plus `brokenLinks[]` entries of `{ url, status, foundOnPage }` for 404, 410, 5xx, DNS failures and refused connections. |
| **Platform & stack** | `detectedPlatform`: WordPress, Wix, Squarespace, Shopify, Webflow, HubSpot CMS, Framer, Duda, GoDaddy, Weebly, Carrd, Ghost, BigCommerce, Magento, Joomla, Drupal, Craft CMS, Next.js, Nuxt, Gatsby or `Custom/Unknown`. The generator tag and response headers win over markup hints. `techStack` lists hosting, CDN and framework hints (Cloudflare, Vercel, Netlify, WP Engine, Nginx, PHP, jQuery, Elementor…). |
| **Freshness** | `copyrightYear`, `outdatedCopyright` (older than current year − 2). |

### Strict host isolation (V2 fix)

The crawl is locked to the **exact host of the final homepage**: `example.com` and `www.example.com` are the same site, and every other subdomain is a different site. A link from `info.cern.ch` to `home.cern` or `blog.cern.ch` is never crawled, and its CMS, copyright, emails or forms are never mixed in. At most, such a link is broken-link checked. Inputs are deduplicated by host too, so `blog.example.com` and `example.com` are separate rows (`www.` duplicates are skipped).

### How pages are chosen

1. The homepage. A bare domain is tried as `https://` first. If DNS fails the Actor tries `www.`, and if HTTPS fails it tries `http://`.
2. Then up to `maxPagesPerSite − 1` same-host pages linked from the homepage, picked in rotation: **Contact → Quote / Demo / Pricing → Booking → Services → About**.
3. **In parallel**, once the homepage is parsed: `robots.txt`, `sitemap.xml` and the GTM container (5 s timeout each), plus the homepage broken-link checks (6 s timeout each).

### Broken-link checking that doesn't cry wolf

* Each link gets a fast `HEAD` request first. Anything that isn't a clean 2xx/3xx is **re-verified with `GET`**.
* Links are only reported on hard evidence: **404, 410, 5xx, DNS failure or connection refused**. 401, 403, 429, 999, Cloudflare challenges and timeouts are never reported as broken.
* Social and review sites that block bots (Facebook, Instagram, LinkedIn, X, TikTok, YouTube, Yelp, Google…) are skipped. Internal links go first, and the total is capped by `maxLinksToCheckPerSite`.

---

## Opportunity Score

The score is deterministic and transparent. Each point comes from an `issues[]` entry together with its evidence, and the total is capped at **100**. A dash means the finding is not an issue in that mode.

| Finding | local-service | ecommerce | b2b-saas | general |
| --- | :---: | :---: | :---: | :---: |
| Homepage unreachable / HTTP 4xx-5xx / DNS or SSL failure | +35 | +35 | +35 | +35 |
| **Running ads to a site with serious gaps** (bonus) | +10 | +10 | +10 | +10 |
| Not using HTTPS | +20 | +25 | +20 | +20 |
| No mobile viewport tag | +20 | +20 | +15 | +20 |
| No contact form (native or embedded) | +15 | +5 | +15 | +15 |
| No quote / estimate form | +15 | — | — | +5 |
| No demo / sales request form | — | — | +15 | — |
| No online booking | +15 | — | — | +5 |
| No live chat | — | +10 | — | +5 |
| No live chat **and** no meeting scheduler | — | — | +10 | — |
| No click-to-call (`tel:`) link | +10 | — | — | +5 |
| Broken links (1-2) | +10 | +10 | +10 | +10 |
| Broken links (3+) | +15 | +15 | +15 | +15 |
| Homepage slower than 3 s | +10 | +15 | +10 | +10 |
| Footer © older than current year − 2 | +10 | +5 | +5 | +10 |
| Homepage set to `noindex` | +10 | +10 | +10 | +10 |
| `robots.txt` blocks all crawlers | +10 | +10 | +10 | +10 |
| Missing `<title>` / meta description / `<h1>` (each) | +5 | +5 | +5 | +5 |
| … capped at | +10 | +15 | +10 | +10 |
| No LocalBusiness schema | +10 | — | — | — |
| No structured data at all | — | +5 | +5 | +5 |
| No XML sitemap | +5 | +5 | +5 | +5 |
| Images missing alt text (≥3 and ≥25%) | — | +5 | — | +5 |
| No analytics / tracking at all | +5 | +10 | +10 | +5 |
| No retargeting / ad pixels | — | +5 | — | — |

**`WASTED_AD_SPEND`** ("Running paid ads to a site with conversion/technical gaps") is added when `isRunningAds` is true **and** at least one of these gaps is present:

* no mobile viewport tag
* no HTTPS
* a homepage slower than 3 s
* 3+ broken links
* no contact or quote form (local-service)
* no contact or demo form (b2b-saas)
* no contact form (general)

The issue's evidence names the pixels and the gaps.

| Score | `priorityTier` |
| --- | --- |
| 70–100 | **High** |
| 40–69 | **Medium** |
| 0–39 | **Low** |

**Unknowns are never scored.** A `robots.txt` or `sitemap.xml` that timed out or was blocked is reported as `null`, not `false`. Unreachable sites score +35 for that finding only. Sites that block bots (homepage returns 401, 403 or 429) are labeled `ACCESS_BLOCKED` and scored **0**; they are never reported as down.

### Recommended services

`recommendedServices` maps the detected issues to agency offers, strongest first:

| Offer | Issues it addresses |
| --- | --- |
| Website Recovery & Hosting | Site unreachable |
| Ad Landing Page CRO | Wasted ad spend |
| Website Redesign | No mobile viewport, outdated footer |
| HTTPS & Security Setup | No HTTPS |
| Conversion Rate Optimization | No contact, quote or demo form; no click-to-call |
| Booking & Lead Automation | No online booking, no live chat, no chat or scheduler |
| Local SEO | No LocalBusiness schema; missing title, meta or H1 (local-service) |
| Technical SEO | Broken links, no sitemap, `noindex`, `robots.txt` blocking, no schema |
| On-Page SEO | Missing title, meta or H1 (other modes); images missing alt text |
| Speed Optimization | Slow homepage |
| Analytics & Tracking Setup | No analytics |
| Paid Ads & Retargeting | No ad pixels (ecommerce) |

Example `pitchSummary` values:

* `Medium-priority local business ad landing-page CRO lead: running paid ads (Google Ads, Meta Pixel) to a site with no mobile viewport tag and a slow homepage (4.2s).`
* `High-priority local business redesign/CRO lead: missing HTTPS, no mobile viewport tag, no contact or quote form, no online booking, and 3 broken links found.`
* `Low-priority e-commerce CRO/conversion lead: no live chat.`
* `Low-priority B2B SEO lead: missing meta description and no XML sitemap.`
* `Low-priority site-recovery lead: homepage is unreachable (HTTP 503).`

---

## Input

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `websites` | array of strings | (required) | URLs or bare domains, e.g. `https://example.com`, `myhvacshop.com`. Deduplicated by host. |
| `startUrls` | request list | `[]` | Optional. Extra URLs, or a remote text file with one URL per line. Merged with `websites`. |
| `businessMode` | `local-service` \| `ecommerce` \| `b2b-saas` \| `general` | `local-service` | Business type used for scoring, recommended services and the pitch. |
| `maxPagesPerSite` | integer 1–15 | `5` | Pages inspected per site, including the homepage. |
| `checkBrokenLinks` | boolean | `true` | Verify links for 404/410/5xx/DNS failures. |
| `maxLinksToCheckPerSite` | integer 0–50 | `20` | Cap on links verified per site. |
| `requestTimeoutSecs` | integer 5–60 | `15` | Page request timeout. Side checks use at most 5 s and link checks at most 6 s. |
| `maxConcurrency` | integer 1–30 | `10` | Websites analyzed in parallel. |
| `proxyConfiguration` | proxy | `{ "useApifyProxy": false }` | Optional Apify Proxy or custom proxies for sites that block datacenter IPs. Applies to every request, including side checks. |

```json
{
    "websites": ["https://www.example.com", "myhvacshop.com", "joesplumbing.net"],
    "businessMode": "local-service",
    "maxPagesPerSite": 5,
    "checkBrokenLinks": true,
    "maxLinksToCheckPerSite": 20,
    "requestTimeoutSecs": 15,
    "maxConcurrency": 10,
    "proxyConfiguration": { "useApifyProxy": false }
}
```

## Output

The Actor pushes one flat, CSV-friendly row per website. Lists such as `adPixels` or `contactEmails` are comma-joined strings, and `topIssues` is semicolon-separated. The detailed `issues`, `brokenLinks` and `analyzedPages` arrays are included for JSON users.

The Apify Console has five views:

| View | Columns |
| --- | --- |
| **Opportunities overview** | domain, businessName, opportunityScore, priorityTier, isRunningAds, recommendedServices, pitchSummary, contactEmails, contactPhones, detectedPlatform, topIssues |
| **Lead & contact details** | businessName, domain, businessCategory, businessAddress, contactEmails, contactPhones, the six social URLs, bookingProviders, chatProviders, adPixels, analyticsProviders |
| **Technical & SEO audit** | domain, isReachable, httpStatus, usesHttps, hasHsts, hasMobileViewport, responseTimeMs, htmlSizeKb, hasRobotsTxt, hasSitemapXml, hasSchemaMarkup, hasCanonicalTag, imagesMissingAlt, brokenLinksCount, outdatedCopyright, copyrightYear, detectedPlatform |
| **Issues & evidence** | One line per scored finding, with its evidence |
| **Broken links** | One line per broken link, with its status and the page it was found on |

Example row (`local-service` mode, from the project's end-to-end test of a fictional plumber; arrays shortened):

```json
{
    "inputUrl": "http://lonestarplumbing.com",
    "finalUrl": "http://lonestarplumbing.com/",
    "domain": "lonestarplumbing.com",
    "hostname": "lonestarplumbing.com",
    "rootDomain": "lonestarplumbing.com",
    "businessName": "Lone Star Plumbing Co.",
    "businessCategory": "Plumber",
    "businessAddress": "1200 Congress Ave, Austin, TX 78701, US",
    "businessMode": "local-service",
    "opportunityScore": 60,
    "priorityTier": "Medium",
    "pitchSummary": "Medium-priority local business ad landing-page CRO lead: running paid ads (Google Ads, Meta Pixel, TikTok Pixel, LinkedIn Insight Tag, Microsoft Ads (UET)) to a site with no mobile viewport tag and no HTTPS.",
    "recommendedServices": "Website Redesign, HTTPS & Security Setup, Ad Landing Page CRO, Technical SEO",
    "isRunningAds": true,
    "adPixels": "Google Ads, Meta Pixel, TikTok Pixel, LinkedIn Insight Tag, Microsoft Ads (UET)",
    "topIssues": "Not using HTTPS; No mobile viewport tag; Running paid ads to a site with conversion/technical gaps; 1 broken link found",
    "contactEmails": "service@lonestarplumbing.com, info@lonestarplumbing.com, dispatch@lonestarplumbing.com, office@lonestarplumbing.com, jimbob.lonestar@gmail.com",
    "contactPhones": "+1 512 555 0142, +1 512 555 0199",
    "facebookUrl": "https://www.facebook.com/lonestarplumbingatx",
    "instagramUrl": "https://www.instagram.com/lonestarplumbing",
    "linkedinUrl": "https://www.linkedin.com/company/lone-star-plumbing-co",
    "twitterUrl": null,
    "youtubeUrl": "https://www.youtube.com/@lonestarplumbing",
    "tiktokUrl": "https://www.tiktok.com/@lonestarplumbing",
    "socialProfilesCount": 5,
    "isReachable": true,
    "httpStatus": 200,
    "errorMessage": null,
    "usesHttps": false,
    "hasHsts": false,
    "responseTimeMs": 1320,
    "htmlSizeKb": 4.1,
    "hasMobileViewport": false,
    "hasOnlineBooking": true,
    "bookingProviders": "Jobber",
    "hasContactForm": true,
    "hasQuoteForm": true,
    "hasDemoForm": false,
    "formProviders": "Jobber Request Form",
    "hasLiveChat": true,
    "chatProviders": "Podium",
    "hasClickToCall": true,
    "hasEmailLink": true,
    "brokenLinksCount": 1,
    "hasTitle": true,
    "hasMetaDescription": true,
    "hasH1": true,
    "hasOpenGraph": true,
    "hasFavicon": true,
    "hasCanonicalTag": true,
    "homepageNoindex": false,
    "hasSchemaMarkup": true,
    "schemaTypes": "WebSite, Plumber",
    "hasRobotsTxt": true,
    "hasSitemapXml": true,
    "sitemapUrl": "http://lonestarplumbing.com/sitemap_index.xml",
    "robotsBlocksAll": false,
    "imagesTotal": 5,
    "imagesMissingAlt": 4,
    "hasAnalytics": true,
    "analyticsProviders": "Google Analytics 4, Google Tag Manager",
    "outdatedCopyright": false,
    "copyrightYear": 2026,
    "detectedPlatform": "Custom/Unknown",
    "techStack": "Nginx, PHP",
    "pagesAnalyzed": 4,
    "analyzedAt": "2026-11-26T12:00:00.000Z",
    "analysisNotes": "",
    "issues": [
        {
            "code": "WASTED_AD_SPEND",
            "severity": "high",
            "title": "Running paid ads to a site with conversion/technical gaps",
            "evidence": "Ad pixels: Google Ads, Meta Pixel, TikTok Pixel on http://lonestarplumbing.com/; LinkedIn Insight Tag, Microsoft Ads (UET) in GTM container GTM-LSP1234. Gaps: no mobile viewport tag, no HTTPS",
            "points": 10
        },
        { "code": "NO_HTTPS", "severity": "high", "title": "Not using HTTPS", "evidence": "Final URL is http://lonestarplumbing.com/", "points": 20 },
        { "code": "NO_MOBILE_VIEWPORT", "severity": "high", "title": "No mobile viewport tag", "evidence": "No <meta name=\"viewport\" content=\"width=device-width\"> on http://lonestarplumbing.com/", "points": 20 },
        { "code": "BROKEN_LINKS", "severity": "medium", "title": "1 broken link found", "evidence": "http://lonestarplumbing.com/old-specials/ (404)", "points": 10 }
    ],
    "brokenLinks": [{ "url": "http://lonestarplumbing.com/old-specials/", "status": 404, "foundOnPage": "http://lonestarplumbing.com/" }],
    "analyzedPages": ["http://lonestarplumbing.com/", "http://lonestarplumbing.com/contact-us/", "http://lonestarplumbing.com/get-a-quote/", "http://lonestarplumbing.com/about/"]
}
```

`analysisNotes` lists caveats about the analysis itself; they are never scored. Examples: the page looks JavaScript-rendered, the input redirects to another host, `robots.txt` could not be checked, or the GTM container could not be inspected.

---

## Pricing (Pay-Per-Event)

| Event | Price | When it's charged |
| --- | --- | --- |
| `website-analyzed` | **$0.02** | Once for each website that is analyzed and returned as a row, including sites reported as unreachable or blocked. A dead or blocking site is itself a finding. |

* Duplicate hosts are analyzed and **charged only once**. Invalid inputs are skipped and **never charged**. The side checks (`robots.txt`, `sitemap.xml`, GTM) are included in the price.
* The Actor respects your **maximum cost per run**. It never starts more websites than your remaining budget can pay for. When the limit is reached it stops scheduling new sites, keeps every result you've already paid for, and says so in the run's status message.
* Each row is pushed and charged together in one step (`Actor.pushData(row, 'website-analyzed')`), so you never pay for a row you didn't get. If the run migrates, websites that were already charged are skipped, so they're never charged twice.

Example: 1,000 websites cost **$20**, plus a small platform start fee.

---

## Limitations (please read)

* **No JavaScript execution.** Everything is read from server-rendered HTML and HTTP headers. Forms, chat bubbles, booking widgets and pixels that a site injects only with client-side JavaScript may be missed. Rows where this is likely carry a note in `analysisNotes`.
* **Ad pixels.** Pixels written in the page and those configured in the published **Google Tag Manager** container are detected. Pixels loaded through other tag managers, server-side tagging, or a GTM container that can't be downloaded are invisible; the latter gets an `analysisNotes` entry. Because of this, `isRunningAds = false` means "no pixel observed", not "proven not advertising". The `NO_AD_PIXELS` issue is never raised while GTM could be hiding pixels.
* **HubSpot CMS vs. HubSpot tracking.** A site is only labeled `HubSpot CMS` on CMS evidence (`X-HS-*` headers, a HubSpot generator tag or HubSpot template markup). The HubSpot tracking script alone, which many WordPress sites embed, is reported under `analyticsProviders` instead.
* **Emails and phones** come only from the pages that are crawled. Phone numbers in visible text are only accepted if they validate for the site's country (inferred from JSON-LD, the domain's ccTLD or `<html lang>`, defaulting to US) and look like a phone number. Numbers from `tel:` links that fail validation are kept as plain digits.
* **Copyright years written by JavaScript** can't be seen. In that case `copyrightYear` is `null` and the site is not flagged as outdated.
* **Response time** is the time the server took to return the homepage HTML from Apify's data center. It is not a browser page-load or Core Web Vitals measurement.
* **Bot protection.** Some sites block datacenter IPs. They are reported as `ACCESS_BLOCKED`, not as down. Use a residential proxy to audit them.
* **Platform detection** is best-effort and based on public markers.

---

## Local development

```bash
npm install
npm run typecheck     # tsc --noEmit (strict), src + tests
npm test              # Vitest: unit tests + end-to-end tests on local servers and a virtual-host proxy (no internet needed)
npm run build         # compile to dist/
npm run dry-run       # run the COMPILED Actor offline against realistic mock sites and validate every row
node scripts/dry-run.mjs --ppe-budget 2          # simulate a $2 Pay-Per-Event limit (local price: $1/event)
node scripts/dry-run.mjs --mode ecommerce        # score the same sites in another businessMode
npm run start:prod    # run dist/main.js with storage/key_value_stores/default/INPUT.json
```

### Project layout

```
.actor/                        actor.json, input_schema.json, dataset_schema.json (5 views), pay_per_event.json
src/main.ts                    entrypoint: input, host dedupe, concurrency, PPE charging, budget stop, resumable state
src/input.ts                   input validation & defaults (incl. businessMode)
src/types.ts                   strict interfaces (Input, PageSignals, SiteSignals, Issue, DatasetOutput)
src/utils/url.ts               normalization, exact-host scope, priority page selection
src/utils/http.ts              capped, proxy-aware GET for side fetches
src/analyzers/signatures.ts    platform / tech / chat / booking / form / analytics / ad-pixel fingerprints
src/analyzers/detectors.ts     pure page detectors (SEO, forms, images, copyright, platform, links)
src/analyzers/contacts.ts      emails, phones (libphonenumber), social profiles
src/analyzers/structuredData.ts JSON-LD + microdata business identity
src/analyzers/siteFiles.ts     robots.txt, sitemap.xml, GTM container
src/analyzers/linkChecker.ts   HEAD→GET broken-link checker
src/analyzers/aggregate.ts     page → site aggregation and the flat dataset row
src/analyzers/scorer.ts        per-mode weights, WASTED_AD_SPEND, recommended services, pitch
src/analyzers/siteAnalyzer.ts  shared CheerioCrawler orchestration with parallel side checks
scripts/dry-run.mjs            offline end-to-end dry run of the compiled Actor
tests/                         Vitest suites, realistic HTML fixtures, virtual-host mock proxy
```
