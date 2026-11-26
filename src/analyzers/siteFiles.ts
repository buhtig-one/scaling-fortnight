/**
 * Side fetches that run in parallel with the page crawl: /robots.txt, /sitemap.xml and (when the homepage
 * loads Google Tag Manager) the published GTM container, which often holds the ad pixels.
 * Every check is bounded by a short timeout and never throws: an unknown result is `null`, never a guess.
 */
import type { SiteFilesResult } from '../types.js';
import { AD_PIXELS, GTM_AD_PIXELS, matchSignatures } from './signatures.js';

export interface TextResponse {
    status: number;
    headers: Record<string, string | string[] | undefined>;
    body: string;
    /** Final URL after redirects. */
    url: string;
}

/** GET with a byte cap. Rejects on network errors / timeouts. */
export type TextFetcher = (url: string, options: { timeoutMs: number; maxBytes: number }) => Promise<TextResponse>;

export interface RobotsInfo {
    sitemaps: string[];
    /** `User-agent: *` group has `Disallow: /` and no `Allow` rules. */
    blocksAll: boolean;
}

const headerText = (headers: TextResponse['headers'], name: string): string => {
    const v = headers[name] ?? headers[name.toLowerCase()];
    return Array.isArray(v) ? v.join(' ') : (v ?? '');
};

/** A 200 response that is really an HTML page (soft 404) instead of the requested text file. */
export function isHtmlDocument(response: Pick<TextResponse, 'body' | 'headers'>): boolean {
    return /text\/html|application\/xhtml/i.test(headerText(response.headers, 'content-type')) || /^\s*<(?:!doctype\s+html|html|head|body)\b/i.test(response.body);
}

/** Minimal robots.txt parser: Sitemap directives and whether all crawlers are blocked. */
export function parseRobotsTxt(body: string, baseUrl: string): RobotsInfo {
    const sitemaps: string[] = [];
    const groups: Array<{ agents: string[]; disallow: string[]; allow: string[] }> = [];
    let current: { agents: string[]; disallow: string[]; allow: string[] } | null = null;
    let lastWasAgent = false;

    for (const rawLine of body.split(/\r?\n/)) {
        const line = rawLine.replace(/#.*$/, '').trim();
        const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
        if (!m) continue;
        const key = m[1]!.toLowerCase();
        const value = m[2]!.trim();
        if (key === 'sitemap') {
            try {
                const url = new URL(value, baseUrl);
                if ((url.protocol === 'http:' || url.protocol === 'https:') && value) sitemaps.push(url.toString());
            } catch {
                // invalid sitemap URL: ignore
            }
            continue;
        }
        if (key === 'user-agent') {
            if (!current || !lastWasAgent) {
                current = { agents: [], disallow: [], allow: [] };
                groups.push(current);
            }
            current.agents.push(value.toLowerCase());
            lastWasAgent = true;
            continue;
        }
        lastWasAgent = false;
        if (!current) continue;
        if (key === 'disallow') current.disallow.push(value);
        else if (key === 'allow') current.allow.push(value);
    }

    const star = groups.filter((g) => g.agents.includes('*'));
    const blocksAll = star.length > 0 && star.some((g) => g.disallow.includes('/')) && star.every((g) => g.allow.filter(Boolean).length === 0);
    return { sitemaps: [...new Set(sitemaps)], blocksAll };
}

/** True if a body is an XML sitemap or sitemap index. */
export function isSitemapXml(body: string): boolean {
    const head = body.slice(0, 65_536);
    return /<(?:[a-z0-9]+:)?(?:urlset|sitemapindex)[\s>]/i.test(head);
}

/** Unescapes the JSON-in-JS encoding used inside gtm.js so vendor URLs and snippets become matchable. */
export function unescapeGtm(text: string): string {
    return text
        .replace(/\\\//g, '/')
        .replace(/\\"/g, '"')
        .replace(/\\'/g, "'")
        .replace(/\\u003c/gi, '<')
        .replace(/\\u003e/gi, '>')
        .replace(/\\u0026/gi, '&')
        .replace(/\\x3c/gi, '<')
        .replace(/\\x3e/gi, '>');
}

/** Ad pixels configured inside a GTM container script. */
export function adPixelsInGtmContainer(script: string): string[] {
    const text = unescapeGtm(script);
    const found = new Set([...matchSignatures({ haystack: text, html: '' }, AD_PIXELS), ...matchSignatures({ haystack: text, html: '' }, GTM_AD_PIXELS)]);
    // Keep the canonical order of AD_PIXELS.
    return AD_PIXELS.map((p) => p.name).filter((name) => found.has(name));
}

async function attempt(fetcher: TextFetcher, url: string, timeoutMs: number, maxBytes: number): Promise<TextResponse | null> {
    try {
        return await fetcher(url, { timeoutMs, maxBytes });
    } catch {
        return null;
    }
}

/**
 * Fetches robots.txt, sitemap.xml and (optionally) the GTM container in parallel.
 * @param origin e.g. `https://www.example.com`
 */
export async function fetchSiteFiles(origin: string, fetcher: TextFetcher, options: { timeoutMs: number; gtmId?: string | null }): Promise<SiteFilesResult> {
    const base = origin.replace(/\/+$/, '');
    const [robotsRes, sitemapRes, gtmRes] = await Promise.all([
        attempt(fetcher, `${base}/robots.txt`, options.timeoutMs, 512 * 1024),
        attempt(fetcher, `${base}/sitemap.xml`, options.timeoutMs, 128 * 1024),
        options.gtmId
            ? attempt(fetcher, `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(options.gtmId)}`, options.timeoutMs, 2 * 1024 * 1024)
            : Promise.resolve(null),
    ]);

    // robots.txt: 200 + not an HTML soft-404 = present. 404/410 = absent. Anything else (403, 5xx, timeout) = unknown.
    let hasRobotsTxt: boolean | null = null;
    let robots: RobotsInfo = { sitemaps: [], blocksAll: false };
    if (robotsRes) {
        if (robotsRes.status === 200 && !isHtmlDocument(robotsRes)) {
            hasRobotsTxt = true;
            robots = parseRobotsTxt(robotsRes.body, robotsRes.url || `${base}/robots.txt`);
        } else if (robotsRes.status === 200 || robotsRes.status === 404 || robotsRes.status === 410) {
            hasRobotsTxt = false;
        }
    }

    let sitemapAtDefault: boolean | null = null;
    if (sitemapRes) {
        if (sitemapRes.status === 200) sitemapAtDefault = isSitemapXml(sitemapRes.body);
        else if (sitemapRes.status === 404 || sitemapRes.status === 410) sitemapAtDefault = false;
    }

    let hasSitemapXml: boolean | null;
    if (sitemapAtDefault === true || robots.sitemaps.length > 0) hasSitemapXml = true;
    else if (sitemapAtDefault === false && hasRobotsTxt !== null) hasSitemapXml = false;
    else hasSitemapXml = null;

    const sitemapUrl = sitemapAtDefault === true ? sitemapRes!.url || `${base}/sitemap.xml` : (robots.sitemaps[0] ?? null);

    const gtmInspected = Boolean(gtmRes && gtmRes.status === 200 && gtmRes.body.length > 0);
    return {
        hasRobotsTxt,
        hasSitemapXml,
        sitemapUrl,
        robotsBlocksAll: hasRobotsTxt === true ? robots.blocksAll : hasRobotsTxt === false ? false : null,
        robotsSitemaps: robots.sitemaps,
        gtmContainerId: options.gtmId ?? null,
        gtmInspected,
        gtmAdPixels: gtmInspected ? adPixelsInGtmContainer(gtmRes!.body) : [],
    };
}

/** Result used when the side checks were skipped or never ran. */
export function unknownSiteFiles(gtmId: string | null = null): SiteFilesResult {
    return {
        hasRobotsTxt: null,
        hasSitemapXml: null,
        sitemapUrl: null,
        robotsBlocksAll: null,
        robotsSitemaps: [],
        gtmContainerId: gtmId,
        gtmInspected: false,
        gtmAdPixels: [],
    };
}
