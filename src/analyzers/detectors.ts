/**
 * Pure, side-effect-free page detectors. Each one inspects parsed HTML (plus the HTTP response headers)
 * and returns only what is directly observable — no guessing about intent.
 */
import type { Cheerio, CheerioAPI } from 'cheerio';
import type { AnyNode, Element, Text } from 'domhandler';
import type { CountryCode } from 'libphonenumber-js/max';

import type { PageKind, PageSignals } from '../types.js';
import { getRootDomain, isBookingPath, isDemoPath, isQuotePath, resolveHref } from '../utils/url.js';
import { extractEmails, extractPhones, extractSocialLinks, inferCountry } from './contacts.js';
import {
    AD_PIXELS,
    ANALYTICS_PROVIDERS,
    BOOKING_PROVIDERS,
    CHAT_PROVIDERS,
    FORM_PROVIDERS,
    headerMatches,
    type MatchContext,
    matchSignatures,
    PLATFORMS,
    QUOTE_FORM_PROVIDERS,
    TECH_STACK,
} from './signatures.js';
import { extractStructuredData } from './structuredData.js';

export type Headers = Record<string, string | string[] | undefined>;

export interface PageInput {
    url: string;
    html: string;
    $: CheerioAPI;
    headers?: Headers;
    htmlTruncated?: boolean;
    /** Raw HTML size in bytes (defaults to the UTF-8 size of `html`). */
    htmlBytes?: number;
    kind?: PageKind;
    /** Default phone region; inferred from the page when omitted. */
    country?: CountryCode;
    /** Registrable domain of the site (used to spot vendor placeholder emails / profiles). */
    siteRootDomain?: string;
}

const MAX_INLINE_SCRIPT_CHARS = 60_000;
const MAX_HAYSTACK_CHARS = 1_500_000;

// ---------------------------------------------------------------------------------------------------------------
// Text & resources
// ---------------------------------------------------------------------------------------------------------------

const SKIP_TEXT_TAGS = new Set(['script', 'style', 'noscript', 'template', 'svg', 'head', 'iframe', 'object', 'canvas', 'textarea', 'select']);
const BLOCK_TAGS = new Set([
    'p', 'div', 'br', 'li', 'ul', 'ol', 'tr', 'td', 'th', 'table', 'section', 'article', 'header', 'footer', 'nav', 'aside', 'main',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'address', 'blockquote', 'dd', 'dt', 'dl', 'figure', 'figcaption', 'form', 'label', 'button', 'hr', 'pre',
]);

/**
 * Visible text of a DOM subtree via an iterative walk (no cloning, no recursion limits). Elements are separated
 * by whitespace so adjacent links never fuse ("info@acme.com" + "Privacy" must not become "info@acme.comPrivacy").
 */
export function collectText(roots: readonly AnyNode[], maxChars = 400_000): string {
    const parts: string[] = [];
    let length = 0;
    const stack: Array<AnyNode | string> = [...roots].reverse();
    while (stack.length > 0 && length < maxChars) {
        const item = stack.pop()!;
        if (typeof item === 'string') {
            parts.push(item);
            continue;
        }
        if (item.type === 'text') {
            const data = (item as Text).data;
            if (data) {
                parts.push(data);
                length += data.length;
            }
            continue;
        }
        if (item.type !== 'tag' && item.type !== 'root') continue; // scripts, styles, comments, directives
        if (item.type === 'tag') {
            const name = (item as Element).name.toLowerCase();
            if (SKIP_TEXT_TAGS.has(name)) continue;
            stack.push(BLOCK_TAGS.has(name) ? '\n' : ' ');
        }
        const children = (item as Element).children ?? [];
        for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]!);
    }
    return parts
        .join('')
        .replace(/[ \t\f\v\u00a0\u200b]+/g, ' ')
        .replace(/ *\n[\s]*/g, '\n')
        .trim();
}

/** Visible text of the whole page body. */
export function visibleText($: CheerioAPI): string {
    const body = $('body').get();
    return collectText(body.length > 0 ? body : $.root().get());
}

/**
 * The text searched for third-party fingerprints: resource URLs (script/iframe/link/a/form/embed/img) plus
 * inline <script> and <noscript> code. Plain body copy is deliberately excluded.
 */
export function buildResourceHaystack($: CheerioAPI): string {
    const parts: string[] = [];
    let total = 0;
    const push = (value: string | undefined): void => {
        if (!value || total > MAX_HAYSTACK_CHARS) return;
        parts.push(value);
        total += value.length + 1;
    };
    $('script[src], iframe[src], iframe[data-src], link[href], a[href], form[action], embed[src], object[data], img[src], [data-url], [data-src]').each((_, el) => {
        const $el = $(el);
        for (const attr of ['src', 'data-src', 'href', 'action', 'data', 'data-url']) push($el.attr(attr));
    });
    $('script:not([src])').each((_, el) => push($(el).text().slice(0, MAX_INLINE_SCRIPT_CHARS)));
    $('noscript').each((_, el) => push($(el).text().slice(0, 20_000)));
    return parts.join('\n');
}

// ---------------------------------------------------------------------------------------------------------------
// Technical / SEO
// ---------------------------------------------------------------------------------------------------------------

/** `<meta name="viewport" content="width=device-width, ...">` */
export function detectMobileViewport($: CheerioAPI): boolean {
    let found = false;
    $('meta[name]').each((_, el) => {
        const $el = $(el);
        if (($el.attr('name') ?? '').trim().toLowerCase() !== 'viewport') return;
        const content = ($el.attr('content') ?? '').toLowerCase().replace(/\s+/g, '');
        if (/(^|[,;])width=device-width/.test(content)) found = true;
    });
    return found;
}

export interface SeoSignals {
    hasTitle: boolean;
    title: string | null;
    ogSiteName: string | null;
    hasMetaDescription: boolean;
    hasH1: boolean;
    hasOpenGraph: boolean;
    hasFavicon: boolean;
    hasCanonicalTag: boolean;
    noindex: boolean;
    htmlLang: string | null;
}

const headerText = (headers: Headers, name: string): string => {
    const v = headers[name] ?? headers[name.toLowerCase()];
    return Array.isArray(v) ? v.join(', ') : (v ?? '');
};

const NOINDEX_RE = /(^|[\s,])(noindex|none)([\s,]|$)/i;

export function detectSeo($: CheerioAPI, headers: Headers = {}): SeoSignals {
    const title = $('title').first().text().replace(/\s+/g, ' ').trim();

    let metaDescription = '';
    let noindex = false;
    $('meta[name]').each((_, el) => {
        const $el = $(el);
        const name = ($el.attr('name') ?? '').trim().toLowerCase();
        const content = ($el.attr('content') ?? '').trim();
        if (name === 'description' && !metaDescription) metaDescription = content;
        if ((name === 'robots' || name === 'googlebot') && NOINDEX_RE.test(content)) noindex = true;
    });
    const xRobots = headerText(headers, 'x-robots-tag');
    // "otherbot: noindex" only applies to that bot; a bare directive (or googlebot's) applies to search engines.
    if (xRobots && NOINDEX_RE.test(xRobots) && !/^\s*(?!googlebot)[a-z0-9_-]+\s*:/i.test(xRobots)) noindex = true;

    let hasH1 = false;
    $('h1').each((_, el) => {
        const $el = $(el);
        const text = $el.text().replace(/\s+/g, ' ').trim();
        const imgAlt = $el.find('img[alt]').attr('alt')?.trim();
        if (text || imgAlt) hasH1 = true;
    });

    let hasOpenGraph = false;
    let ogSiteName: string | null = null;
    $('meta[property], meta[name]').each((_, el) => {
        const $el = $(el);
        const key = ($el.attr('property') ?? $el.attr('name') ?? '').trim().toLowerCase();
        const content = ($el.attr('content') ?? '').trim();
        if (key.startsWith('og:') && content) hasOpenGraph = true;
        if (key === 'og:site_name' && content && !ogSiteName) ogSiteName = content.replace(/\s+/g, ' ');
    });

    let hasFavicon = false;
    let hasCanonicalTag = false;
    $('link[rel]').each((_, el) => {
        const $el = $(el);
        const rel = ($el.attr('rel') ?? '').toLowerCase().split(/\s+/);
        const href = ($el.attr('href') ?? '').trim();
        if ((rel.includes('icon') || rel.includes('apple-touch-icon') || rel.includes('mask-icon')) && href) hasFavicon = true;
        if (rel.includes('canonical') && href) hasCanonicalTag = true;
    });

    return {
        hasTitle: title.length > 0,
        title: title || null,
        ogSiteName,
        hasMetaDescription: metaDescription.length > 0,
        hasH1,
        hasOpenGraph,
        hasFavicon,
        hasCanonicalTag,
        noindex,
        htmlLang: $('html').attr('lang')?.trim() || null,
    };
}

const TRACKER_IMG = /facebook\.com\/tr|bat\.bing\.com|google-analytics\.com|googleads\.|doubleclick\.net|analytics\.twitter\.com|px\.ads\.linkedin|ct\.pinterest\.com|\/pixel(?:\.gif|\?|\/)|\/beacon|[?&]utm_/i;

/** Homepage `<img>` count and how many lack an `alt` attribute (tracking pixels and empty decorative tags ignored). */
export function countImages($: CheerioAPI): { total: number; missingAlt: number } {
    let total = 0;
    let missingAlt = 0;
    $('img').each((_, el) => {
        const $el = $(el);
        const src = ($el.attr('src') ?? '').trim();
        const lazy = ($el.attr('data-src') ?? $el.attr('data-lazy-src') ?? $el.attr('data-srcset') ?? $el.attr('srcset') ?? '').trim();
        if (!src && !lazy) return; // decorative / empty-src placeholder
        if (!lazy && /^data:image\/(gif|png);base64,/i.test(src) && src.length < 200) return; // spacer pixel
        const w = Number.parseInt($el.attr('width') ?? '', 10);
        const h = Number.parseInt($el.attr('height') ?? '', 10);
        if (Number.isFinite(w) && Number.isFinite(h) && w <= 2 && h <= 2) return;
        const style = ($el.attr('style') ?? '').toLowerCase().replace(/\s+/g, '');
        if (/(^|;)(width|height):[01]px/.test(style)) return;
        if (TRACKER_IMG.test(src)) return;
        total++;
        const decorative = $el.attr('aria-hidden') === 'true' || ['presentation', 'none'].includes(($el.attr('role') ?? '').toLowerCase());
        if (!decorative && $el.attr('alt') === undefined) missingAlt++;
    });
    return { total, missingAlt };
}

// ---------------------------------------------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------------------------------------------

export interface FormSignals {
    hasContactForm: boolean;
    hasQuoteForm: boolean;
    hasDemoForm: boolean;
    formProviders: string[];
    /** True if a lead form on a booking-path page reads like a booking request. */
    hasBookingRequestForm: boolean;
    hasDateTimePicker: boolean;
}

interface FieldInfo {
    type: string;
    descriptor: string;
}

const NON_FIELD_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image', 'checkbox', 'radio', 'file']);

const QUOTE_RE =
    /\b(quotes?|estimates?|free (consultation|assessment|inspection)|request (a )?(service|consultation|call ?back|appointment)|get (a )?pricing|pricing request|request pricing)\b/i;
const DEMO_RE =
    /\b(demo|talk to (sales|an expert|a specialist|our team)|contact sales|sales team|request (a )?(proposal|callback|consultation)|get (a )?proposal|book (a )?(call|meeting|consultation)|schedule (a )?(call|meeting|demo|consultation)|pricing|free trial)\b/i;
const BOOKING_CONTEXT_RE = /\b(book(ing)?|schedule|appointments?|reserv(e|ation))\b/i;
const NEWSLETTER_RE = /\b(subscribe|newsletter|mailing list|sign up for (our )?(updates|emails?|news))\b/i;

function collectFields($: CheerioAPI, form: Cheerio<AnyNode>): FieldInfo[] {
    const fields: FieldInfo[] = [];
    form.find('input, textarea, select').each((_, el) => {
        const $el = $(el);
        const tag = ((el as { name?: string }).name ?? 'input').toLowerCase();
        const type = tag === 'input' ? ($el.attr('type') ?? 'text').trim().toLowerCase() : tag;
        if (NON_FIELD_TYPES.has(type)) return;
        const id = $el.attr('id');
        let label = '';
        if (id) {
            try {
                label = $(`label[for="${id.replace(/["\\]/g, '')}"]`).first().text();
            } catch {
                label = '';
            }
        }
        const wrappingLabel = $el.closest('label').text();
        const descriptor = [type, $el.attr('name'), id, $el.attr('placeholder'), $el.attr('aria-label'), $el.attr('autocomplete'), label, wrappingLabel]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
        fields.push({ type, descriptor });
    });
    return fields;
}

function formContextText($: CheerioAPI, form: Cheerio<AnyNode>): string {
    const parts: string[] = [form.text()];
    form.find('input[type="submit"], button, input[type="button"]').each((_, el) => {
        const $el = $(el);
        parts.push($el.attr('value') ?? '', $el.text(), $el.attr('aria-label') ?? '');
    });
    parts.push(form.attr('id') ?? '', form.attr('name') ?? '', form.attr('class') ?? '', form.attr('action') ?? '');
    // Nearest headings in up to three ancestor levels (covers "<section><h2>Get a Free Quote</h2><form>").
    let ancestor = form.parent();
    for (let depth = 0; depth < 3 && ancestor.length; depth++) {
        ancestor.children('h1, h2, h3, h4, header, legend, .title, .heading').each((_, el) => {
            parts.push($(el).text());
        });
        ancestor = ancestor.parent();
    }
    return parts.join(' ').replace(/\s+/g, ' ').slice(0, 5_000);
}

/**
 * Inspects every `<form>` plus embedded form tools. Search, login and newsletter-only forms are ignored.
 * A native contact form needs a way to reply (email or phone) plus either a message box or 3+ fields.
 */
export function detectForms($: CheerioAPI, pageUrl: string, ctx: MatchContext): FormSignals {
    let hasContactForm = false;
    let hasQuoteForm = false;
    let hasDemoForm = false;
    let hasBookingRequestForm = false;
    let hasDateTimePicker = false;
    const quotePage = isQuotePath(pageUrl);
    const demoPage = isDemoPath(pageUrl);
    const bookingPage = isBookingPath(pageUrl);

    $('form').each((_, el) => {
        const form = $(el);
        const fields = collectFields($, form);
        if (fields.length === 0) return;

        const action = (form.attr('action') ?? '').toLowerCase();
        const isSearch =
            (form.attr('role') ?? '').toLowerCase() === 'search' ||
            fields.some((f) => f.type === 'search') ||
            /(^|\/|\?|&)(search|s=)/.test(action) ||
            (fields.length === 1 && /^(text|search) (q|s|query|search|keywords?)\b/.test(fields[0]!.descriptor));
        if (isSearch) return;
        if (fields.some((f) => f.type === 'password')) return; // login / signup

        const hasEmail = fields.some((f) => f.type === 'email' || /e-?mail/.test(f.descriptor));
        const hasPhone = fields.some((f) => f.type === 'tel' || /phone|\btel\b|mobile|cell/.test(f.descriptor));
        const hasMessage = fields.some(
            (f) => f.type === 'textarea' || /message|comment|details|inquiry|enquiry|question|describe|project|how can we help/.test(f.descriptor),
        );
        if (fields.some((f) => ['date', 'time', 'datetime-local'].includes(f.type) || /\b(date|time|appointment)\b/.test(f.descriptor))) {
            hasDateTimePicker = true;
        }

        const context = formContextText($, form);
        const isNewsletter = !hasMessage && !hasPhone && (fields.length <= 2 || NEWSLETTER_RE.test(context));
        if (isNewsletter) return;

        const isLeadForm = (hasEmail || hasPhone) && (hasMessage || fields.length >= 3);
        if (!isLeadForm) return;

        hasContactForm = true;
        if (QUOTE_RE.test(context) || quotePage) hasQuoteForm = true;
        if (DEMO_RE.test(context) || demoPage) hasDemoForm = true;
        if (bookingPage && BOOKING_CONTEXT_RE.test(context)) hasBookingRequestForm = true;
    });

    const formProviders = matchSignatures(ctx, FORM_PROVIDERS);
    if (formProviders.length > 0) {
        hasContactForm = true;
        const headings = $('h1, h2, h3').text();
        if (!hasQuoteForm && (quotePage || QUOTE_RE.test(headings) || formProviders.some((p) => QUOTE_FORM_PROVIDERS.has(p)))) hasQuoteForm = true;
        if (!hasDemoForm && (demoPage || DEMO_RE.test(headings))) hasDemoForm = true;
    }
    // Chili Piper's form router turns a lead form into a demo-booking flow.
    if (hasContactForm && /ChiliPiper\.(?:submit|deploy|concierge)/.test(ctx.haystack)) hasDemoForm = true;

    return { hasContactForm, hasQuoteForm, hasDemoForm, formProviders, hasBookingRequestForm, hasDateTimePicker };
}

// ---------------------------------------------------------------------------------------------------------------
// Freshness, platform, tech
// ---------------------------------------------------------------------------------------------------------------

/**
 * Finds the most recent 4-digit year written next to "©" / "(c)" / "copyright" in the footer
 * (or the end of the page's visible text if there is no identifiable footer).
 */
export function extractCopyrightYear($: CheerioAPI, currentYear: number, pageText?: string): number | null {
    const footers = $('footer, [id*="footer" i], [class*="footer" i], [class*="copyright" i], [id*="copyright" i]').get();
    let text = footers.length > 0 ? collectText(footers, 50_000) : '';
    if (!/©|\(c\)|copyright/i.test(text)) {
        const all = pageText ?? visibleText($);
        text = all.slice(Math.max(0, all.length - 4_000));
    }
    text = text.replace(/\s+/g, ' ');

    let best: number | null = null;
    const markerRe = /©|&copy;|\(c\)|copyright/gi;
    let marker: RegExpExecArray | null;
    while ((marker = markerRe.exec(text)) !== null) {
        const windowText = text.slice(marker.index, marker.index + 90);
        for (const y of windowText.match(/\b(19[89]\d|20\d{2})\b/g) ?? []) {
            const year = Number(y);
            if (year >= 1990 && year <= currentYear + 1 && (best === null || year > best)) best = year;
        }
    }
    return best;
}

/**
 * Best-effort CMS / website-builder detection. Strong evidence (generator tag, response headers) wins over
 * weaker markup hints, so e.g. a WordPress site with a Shopify buy button is still WordPress.
 */
export function detectPlatform($: CheerioAPI, html: string, headers: Headers = {}): string | null {
    const generator = $('meta[name]')
        .filter((_, el) => ($(el).attr('name') ?? '').trim().toLowerCase() === 'generator')
        .map((_, el) => $(el).attr('content') ?? '')
        .get()
        .join(' ');
    for (const p of PLATFORMS) {
        if ((p.generator && generator && p.generator.test(generator)) || (p.headers && headerMatches(headers, p.headers))) return p.name;
    }
    for (const p of PLATFORMS) {
        if (p.html?.some((re) => re.test(html))) return p.name;
    }
    return null;
}

/** Hosting / CDN / server / front-end hints from headers and markup. */
export function detectTechStack(html: string, headers: Headers = {}): string[] {
    return TECH_STACK.filter((t) => (t.headers && headerMatches(headers, t.headers)) || t.html?.some((re) => re.test(html))).map((t) => t.name);
}

/** All `<a href>` links with their anchor text, honouring `<base href>`. */
export function extractLinks($: CheerioAPI, pageUrl: string): Array<{ href: string; text: string }> {
    const baseHref = $('base[href]').attr('href');
    const base = (baseHref && resolveHref(baseHref, pageUrl)) || pageUrl;
    const links: Array<{ href: string; text: string }> = [];
    $('a[href]').each((_, el) => {
        const $el = $(el);
        const resolved = resolveHref($el.attr('href'), base);
        if (!resolved) return;
        const text = ($el.text() || $el.attr('title') || $el.attr('aria-label') || '').replace(/\s+/g, ' ').trim();
        links.push({ href: resolved, text });
    });
    return links;
}

/** Google Tag Manager container IDs referenced by the page. */
export function extractGtmIds(haystack: string): string[] {
    return [...new Set(haystack.match(/\bGTM-[A-Z0-9]{4,10}\b/g) ?? [])];
}

// ---------------------------------------------------------------------------------------------------------------
// Page analysis
// ---------------------------------------------------------------------------------------------------------------

/** Runs every detector against one page. */
export function analyzePage(input: PageInput, currentYear: number): PageSignals {
    const { $, html, url } = input;
    const headers = input.headers ?? {};
    const hostname = new URL(url).hostname;
    const siteRootDomain = input.siteRootDomain ?? getRootDomain(hostname);

    const haystack = buildResourceHaystack($);
    const ctx: MatchContext = { haystack, html };
    const text = visibleText($);
    const seo = detectSeo($, headers);
    const structured = extractStructuredData($);
    const country = input.country ?? inferCountry({ hostname, addressCountry: structured.addressCountry, htmlLang: seo.htmlLang });

    const bookingProviders = matchSignatures(ctx, BOOKING_PROVIDERS);
    const forms = detectForms($, url, ctx);
    const { phones, hasTelLink } = extractPhones($, text, structured.telephones, country);
    const images = countImages($);

    // Internal booking page: needs a real booking cue on a booking-path URL (provider embed, date/time picker,
    // an embedded iframe, or a lead form explicitly framed as booking / scheduling).
    const hasBookingWidgetOnBookingPath =
        isBookingPath(url) &&
        (bookingProviders.length > 0 || forms.hasDateTimePicker || forms.hasBookingRequestForm || $('iframe[src], iframe[data-src]').length > 0);

    return {
        url,
        kind: input.kind ?? 'home',
        hasMobileViewport: detectMobileViewport($),
        hasTitle: seo.hasTitle,
        title: seo.title,
        ogSiteName: seo.ogSiteName,
        hasMetaDescription: seo.hasMetaDescription,
        hasH1: seo.hasH1,
        hasOpenGraph: seo.hasOpenGraph,
        hasFavicon: seo.hasFavicon,
        hasCanonicalTag: seo.hasCanonicalTag,
        noindex: seo.noindex,
        bookingProviders,
        hasBookingWidgetOnBookingPath,
        hasContactForm: forms.hasContactForm,
        hasQuoteForm: forms.hasQuoteForm,
        hasDemoForm: forms.hasDemoForm,
        formProviders: forms.formProviders,
        chatProviders: matchSignatures(ctx, CHAT_PROVIDERS),
        analyticsProviders: matchSignatures(ctx, ANALYTICS_PROVIDERS),
        adPixels: matchSignatures(ctx, AD_PIXELS),
        gtmIds: extractGtmIds(haystack),
        hasTelLink,
        hasMailtoLink: $('a[href]').filter((_, el) => /^mailto:/i.test(($(el).attr('href') ?? '').trim())).length > 0,
        emails: extractEmails($, text, structured.emails, siteRootDomain),
        phones,
        socialLinks: extractSocialLinks($, structured.sameAs, siteRootDomain),
        structured,
        copyrightYear: extractCopyrightYear($, currentYear, text),
        platform: detectPlatform($, html, headers),
        techStack: detectTechStack(html, headers),
        links: extractLinks($, url).map((l) => l.href),
        imagesTotal: images.total,
        imagesMissingAlt: images.missingAlt,
        htmlBytes: input.htmlBytes ?? Buffer.byteLength(html),
        htmlTruncated: input.htmlTruncated ?? false,
        visibleTextLength: text.length,
        country,
    };
}
