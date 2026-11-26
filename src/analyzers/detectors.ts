/**
 * Pure, side-effect-free detector functions. Each one inspects parsed HTML and returns only
 * what is directly observable in the markup — no guessing about intent.
 */
import type { Cheerio, CheerioAPI } from 'cheerio';
import type { AnyNode } from 'domhandler';

import type { PageSignals } from '../types.js';
import { isBookingPath, isQuotePath, resolveHref } from '../utils/url.js';

export interface PageInput {
    url: string;
    html: string;
    $: CheerioAPI;
    headers?: Record<string, string | string[] | undefined>;
    htmlTruncated?: boolean;
}

interface Signature {
    name: string;
    patterns: RegExp[];
}

// Host-anchored: the char before the domain must not be a letter/digit/hyphen, so "local.com" never matches "cal.com".
const host = (domain: string): RegExp => new RegExp(`(?:^|[^a-z0-9-])${domain.replace(/\./g, '\\.')}`, 'i');

export const BOOKING_PROVIDERS: readonly Signature[] = [
    { name: 'Calendly', patterns: [host('calendly.com')] },
    { name: 'Acuity Scheduling', patterns: [host('acuityscheduling.com'), /(?:^|[^a-z0-9-])as\.me\//i] },
    { name: 'Square Appointments', patterns: [/squareup\.com\/(appointments|book)/i, /square\.site\/book/i, host('book.squareup.com')] },
    { name: 'ServiceTitan', patterns: [host('servicetitan.com'), /st-scheduler|servicetitan[-_]?scheduler/i] },
    { name: 'Housecall Pro', patterns: [host('housecallpro.com')] },
    { name: 'Jobber', patterns: [host('getjobber.com')] },
    { name: 'Vagaro', patterns: [host('vagaro.com')] },
    { name: 'Fresha', patterns: [host('fresha.com')] },
    { name: 'Mindbody', patterns: [host('mindbodyonline.com'), host('healcode.com'), host('mindbody.io')] },
    { name: 'Setmore', patterns: [host('setmore.com')] },
    { name: 'Booksy', patterns: [host('booksy.com')] },
    { name: 'OpenTable', patterns: [host('opentable.com')] },
    { name: 'Resy', patterns: [host('resy.com')] },
    { name: 'SimplyBook.me', patterns: [host('simplybook.me'), host('simplybook.it'), host('simplybook.asia')] },
    { name: 'Zocdoc', patterns: [host('zocdoc.com')] },
    { name: 'Jane App', patterns: [host('janeapp.com')] },
    { name: 'Schedulicity', patterns: [host('schedulicity.com')] },
    { name: 'Booker', patterns: [host('booker.com')] },
    { name: 'Boulevard', patterns: [host('joinblvd.com'), host('blvd.co')] },
    { name: 'GlossGenius', patterns: [host('glossgenius.com')] },
    { name: 'Appointy', patterns: [host('appointy.com')] },
    { name: 'YouCanBookMe', patterns: [host('youcanbook.me')] },
    { name: 'Cal.com', patterns: [/(?:^|[^a-z0-9.-])(?:app\.)?cal\.com\//i] },
    { name: 'HubSpot Meetings', patterns: [host('meetings.hubspot.com'), /meetings-iframe-container/i] },
    { name: 'Google Calendar Appointments', patterns: [host('calendar.app.google'), /calendar\.google\.com\/calendar\/(u\/\d+\/)?appointments/i] },
    { name: 'Microsoft Bookings', patterns: [/outlook\.office365\.com\/(owa\/calendar|book)\//i, host('bookings.cloud.microsoft')] },
    { name: 'Tock', patterns: [host('exploretock.com')] },
    { name: 'SevenRooms', patterns: [host('sevenrooms.com')] },
    { name: 'NexHealth', patterns: [host('nexhealth.com')] },
    { name: 'LocalMed', patterns: [host('localmed.com')] },
];

export const CHAT_PROVIDERS: readonly Signature[] = [
    { name: 'Intercom', patterns: [host('widget.intercom.io'), host('js.intercomcdn.com'), /intercomSettings/] },
    { name: 'Drift', patterns: [host('js.driftt.com'), /\bdrift\.load\(/] },
    { name: 'Tawk.to', patterns: [host('embed.tawk.to'), /Tawk_API/] },
    { name: 'Crisp', patterns: [host('client.crisp.chat'), /\$crisp\s*=/] },
    { name: 'HubSpot Chat', patterns: [host('js.usemessages.com'), /HubSpotConversations/] },
    { name: 'LiveChat', patterns: [host('cdn.livechatinc.com'), /__lc\.license/] },
    { name: 'Zendesk Chat', patterns: [/static\.zdassets\.com\/ekr\//i, host('v2.zopim.com'), /\bzE\(\s*['"]messenger/] },
    { name: 'Tidio', patterns: [host('code.tidio.co')] },
    { name: 'Podium', patterns: [host('connect.podium.com'), /podium-webchat/i] },
    { name: 'Birdeye', patterns: [host('birdeye.com/embed'), host('widgets.birdeye.com')] },
    { name: 'Olark', patterns: [host('static.olark.com')] },
    { name: 'Freshchat', patterns: [host('wchat.freshchat.com'), /fcWidget\.init/] },
    { name: 'Facebook Messenger', patterns: [/xfbml\.customerchat\.js/i, /class=["'][^"']*fb-customerchat/i] },
    { name: 'Smartsupp', patterns: [host('smartsuppchat.com')] },
    { name: 'Gorgias', patterns: [host('gorgias.chat')] },
    { name: 'Zoho SalesIQ', patterns: [host('salesiq.zoho.com'), host('salesiq.zohopublic.com')] },
    { name: 'LeadConnector Chat', patterns: [host('widgets.leadconnectorhq.com'), /chat-widget[^"']*leadconnector/i] },
];

export const ANALYTICS_TOOLS: readonly Signature[] = [
    { name: 'Google Analytics 4', patterns: [/gtag\/js\?id=G-[A-Z0-9]+/i, /gtag\(\s*['"]config['"]\s*,\s*['"]G-[A-Z0-9]+/i] },
    { name: 'Google Tag Manager', patterns: [/googletagmanager\.com\/gtm\.js/i, /\bGTM-[A-Z0-9]{4,10}\b/] },
    { name: 'Universal Analytics (legacy)', patterns: [/google-analytics\.com\/(analytics|ga)\.js/i, /\bUA-\d{4,10}-\d{1,4}\b/] },
    { name: 'Meta Pixel', patterns: [/connect\.facebook\.net\/[^"'\s]*\/fbevents\.js/i, /\bfbq\(\s*['"](init|track)['"]/] },
    { name: 'Microsoft Clarity', patterns: [host('clarity.ms')] },
    { name: 'Hotjar', patterns: [host('static.hotjar.com'), /\bhjSettings\b/] },
    { name: 'HubSpot Analytics', patterns: [host('js.hs-scripts.com'), host('js.hs-analytics.net')] },
    { name: 'Plausible', patterns: [host('plausible.io/js')] },
    { name: 'Matomo', patterns: [/matomo\.js|piwik\.js/i, /_paq\.push\(/] },
    { name: 'Fathom', patterns: [host('cdn.usefathom.com')] },
];

export const FORM_PROVIDERS: readonly Signature[] = [
    { name: 'HubSpot Form', patterns: [host('js.hsforms.net'), /hbspt\.forms\.create/, host('share.hsforms.com')] },
    { name: 'Typeform', patterns: [host('embed.typeform.com'), host('form.typeform.com'), /data-tf-widget/i] },
    { name: 'JotForm', patterns: [host('form.jotform.com'), host('jotform.com/jsform'), /jotform\.com\/\d{6,}/i] },
    { name: 'Wufoo', patterns: [/wufoo\.com\/(forms|embed|scripts\/embed)/i] },
    { name: 'Formstack', patterns: [host('formstack.com/forms')] },
    { name: 'Google Forms', patterns: [/docs\.google\.com\/forms\//i, host('forms.gle')] },
    { name: 'Cognito Forms', patterns: [host('cognitoforms.com')] },
    { name: '123FormBuilder', patterns: [host('123formbuilder.com')] },
    { name: 'Jobber Request Form', patterns: [/clienthub\.getjobber\.com\/client_hubs\/[^"'\s]*\/(public\/)?work_request/i] },
    { name: 'Housecall Pro Lead Form', patterns: [/housecallpro\.com\/[^"'\s]*lead[-_]?form/i] },
    { name: 'Squarespace Form', patterns: [/class=["'][^"']*sqs-block-form/i] },
];

const QUOTE_RE =
    /\b(quotes?|estimates?|free (consultation|assessment|inspection)|request (a )?(service|consultation|call ?back|appointment)|get (a )?pricing|pricing request|request pricing)\b/i;
const BOOKING_CONTEXT_RE = /\b(book(ing)?|schedule|appointments?|reserv(e|ation))\b/i;
const NEWSLETTER_RE = /\b(subscribe|newsletter|mailing list|sign up for (our )?(updates|emails?|news))\b/i;

const MAX_INLINE_SCRIPT_CHARS = 60_000;
const MAX_HAYSTACK_CHARS = 1_500_000;

/**
 * Builds the text we search for third-party signatures: resource URLs (script/iframe/link/a/form/embed)
 * plus inline script bodies. Plain body copy is deliberately excluded so a sentence like
 * "we're not on Calendly" cannot trigger a detection.
 */
export function buildResourceHaystack($: CheerioAPI, html: string): string {
    const parts: string[] = [];
    $('script[src], iframe[src], iframe[data-src], link[href], a[href], form[action], embed[src], object[data], [data-url], [data-src]').each(
        (_, el) => {
            const $el = $(el);
            for (const attr of ['src', 'data-src', 'href', 'action', 'data', 'data-url']) {
                const value = $el.attr(attr);
                if (value) parts.push(value);
            }
        },
    );
    $('script:not([src])').each((_, el) => {
        const text = $(el).text();
        if (text) parts.push(text.slice(0, MAX_INLINE_SCRIPT_CHARS));
    });
    // A few widgets are identified only by class names / data attributes on container elements.
    const markerMatches = html.match(/(?:class|id)=["'][^"']*(?:fb-customerchat|sqs-block-form|podium-webchat|meetings-iframe-container)[^"']*["']/gi);
    if (markerMatches) parts.push(...markerMatches.slice(0, 50));
    const tfWidget = html.match(/data-tf-widget=["'][^"']*["']/gi);
    if (tfWidget) parts.push(...tfWidget.slice(0, 10));
    return parts.join('\n').slice(0, MAX_HAYSTACK_CHARS);
}

export function matchSignatures(haystack: string, signatures: readonly Signature[]): string[] {
    const found: string[] = [];
    for (const sig of signatures) {
        if (sig.patterns.some((p) => p.test(haystack))) found.push(sig.name);
    }
    return found;
}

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
    hasMetaDescription: boolean;
    hasH1: boolean;
    hasOpenGraph: boolean;
    hasFavicon: boolean;
}

export function detectSeo($: CheerioAPI): SeoSignals {
    const title = $('title').first().text().replace(/\s+/g, ' ').trim();

    let metaDescription = '';
    $('meta[name]').each((_, el) => {
        const $el = $(el);
        if (($el.attr('name') ?? '').trim().toLowerCase() === 'description' && !metaDescription) {
            metaDescription = ($el.attr('content') ?? '').trim();
        }
    });

    let hasH1 = false;
    $('h1').each((_, el) => {
        const $el = $(el);
        const text = $el.text().replace(/\s+/g, ' ').trim();
        const imgAlt = $el.find('img[alt]').attr('alt')?.trim();
        if (text || imgAlt) hasH1 = true;
    });

    let hasOpenGraph = false;
    $('meta[property], meta[name]').each((_, el) => {
        const $el = $(el);
        const key = ($el.attr('property') ?? $el.attr('name') ?? '').trim().toLowerCase();
        if (key.startsWith('og:') && ($el.attr('content') ?? '').trim()) hasOpenGraph = true;
    });

    let hasFavicon = false;
    $('link[rel]').each((_, el) => {
        const $el = $(el);
        const rel = ($el.attr('rel') ?? '').toLowerCase().split(/\s+/);
        if ((rel.includes('icon') || rel.includes('apple-touch-icon') || rel.includes('mask-icon')) && $el.attr('href')) hasFavicon = true;
    });

    return {
        hasTitle: title.length > 0,
        title: title || null,
        hasMetaDescription: metaDescription.length > 0,
        hasH1,
        hasOpenGraph,
        hasFavicon,
    };
}

export interface FormSignals {
    hasContactForm: boolean;
    hasQuoteForm: boolean;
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
 * Inspects every `<form>` on the page. Search, login and newsletter-only forms are ignored.
 * A contact form needs a way to reply (email or phone) plus either a message box or 3+ fields.
 */
export function detectForms($: CheerioAPI, pageUrl: string, haystack: string): FormSignals {
    let hasContactForm = false;
    let hasQuoteForm = false;
    let hasBookingRequestForm = false;
    let hasDateTimePicker = false;
    const quotePage = isQuotePath(pageUrl);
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
        if (bookingPage && BOOKING_CONTEXT_RE.test(context)) hasBookingRequestForm = true;
    });

    const formProviders = matchSignatures(haystack, FORM_PROVIDERS);
    if (formProviders.length > 0) {
        hasContactForm = true;
        if (!hasQuoteForm) {
            const headings = $('h1, h2, h3').text();
            if (quotePage || QUOTE_RE.test(headings) || formProviders.includes('Jobber Request Form')) hasQuoteForm = true;
        }
    }

    return { hasContactForm, hasQuoteForm, formProviders, hasBookingRequestForm, hasDateTimePicker };
}

export interface ContactLinks {
    phones: string[];
    emails: string[];
}

const EMAIL_RE = /^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

/** Extracts `tel:` and `mailto:` link targets. */
export function extractContactLinks($: CheerioAPI): ContactLinks {
    const phones = new Set<string>();
    const emails = new Set<string>();
    $('a[href]').each((_, el) => {
        const href = ($(el).attr('href') ?? '').trim();
        if (/^(tel|callto):/i.test(href)) {
            let raw = href.replace(/^(tel|callto):/i, '');
            try {
                raw = decodeURIComponent(raw);
            } catch {
                // keep raw
            }
            const cleaned = raw.split(/[;,?]/)[0]!.replace(/[^\d+]/g, '');
            if (cleaned.replace(/\D/g, '').length >= 7) phones.add(cleaned);
        } else if (/^mailto:/i.test(href)) {
            let raw = href.replace(/^mailto:/i, '').split('?')[0]!;
            try {
                raw = decodeURIComponent(raw);
            } catch {
                // keep raw
            }
            for (const addr of raw.split(/[,;]/)) {
                const email = addr.trim().toLowerCase();
                if (EMAIL_RE.test(email)) emails.add(email);
            }
        }
    });
    return { phones: [...phones], emails: [...emails] };
}

/**
 * Finds the most recent 4-digit year written next to "©" / "(c)" / "copyright" in the footer
 * (or the end of the page if there is no identifiable footer).
 */
export function extractCopyrightYear($: CheerioAPI, currentYear: number): number | null {
    const footerTexts: string[] = [];
    $('footer, [id*="footer" i], [class*="footer" i], [class*="copyright" i], [id*="copyright" i]').each((_, el) => {
        const clone = $(el).clone();
        clone.find('script, style, noscript').remove();
        footerTexts.push(clone.text());
    });
    let text = footerTexts.join(' ');
    if (!/©|\(c\)|copyright/i.test(text)) {
        const body = $('body').clone();
        body.find('script, style, noscript').remove();
        const bodyText = body.text();
        text = bodyText.slice(Math.max(0, bodyText.length - 4_000));
    }
    text = text.replace(/\s+/g, ' ');

    let best: number | null = null;
    const markerRe = /©|&copy;|\(c\)|copyright/gi;
    let marker: RegExpExecArray | null;
    while ((marker = markerRe.exec(text)) !== null) {
        const windowText = text.slice(marker.index, marker.index + 90);
        const years = windowText.match(/\b(19[89]\d|20\d{2})\b/g) ?? [];
        for (const y of years) {
            const year = Number(y);
            if (year >= 1990 && year <= currentYear + 1 && (best === null || year > best)) best = year;
        }
    }
    return best;
}

const PLATFORM_SIGNATURES: ReadonlyArray<{ name: string; html: RegExp[]; generator?: RegExp; headers?: Array<[string, RegExp]> }> = [
    {
        name: 'Wix',
        html: [/static\.wixstatic\.com/i, /static\.parastorage\.com/i],
        generator: /wix\.com/i,
        headers: [['x-wix-request-id', /./]],
    },
    { name: 'Squarespace', html: [/static1\.squarespace\.com/i, /assets\.squarespace\.com/i, /SQUARESPACE_CONTEXT/], generator: /squarespace/i },
    { name: 'Shopify', html: [/cdn\.shopify\.com/i, /Shopify\.theme/], headers: [['x-shopify-stage', /./], ['x-shopid', /./]] },
    {
        name: 'Webflow',
        html: [/data-wf-site=/i, /data-wf-page=/i, /assets\.website-files\.com/i, /cdn\.prod\.website-files\.com/i],
        generator: /webflow/i,
    },
    { name: 'GoDaddy Website Builder', html: [/img1\.wsimg\.com/i], generator: /starfield|go ?daddy/i },
    { name: 'Weebly', html: [/editmysite\.com/i, /weebly\.com\/weebly/i], generator: /weebly/i },
    { name: 'Duda', html: [/multiscreensite\.com/i, /dudamobile\.com/i, /irp\.cdn-website\.com/i] },
    {
        name: 'WordPress',
        html: [/\/wp-content\//i, /\/wp-includes\//i, /api\.w\.org/i],
        generator: /wordpress/i,
        headers: [['link', /api\.w\.org/i], ['x-powered-by', /wp engine|wordpress/i]],
    },
    { name: 'Joomla', html: [/\/media\/jui\//i, /\/components\/com_[a-z]/i, /option=com_[a-z]/i], generator: /joomla/i },
    {
        name: 'Drupal',
        html: [/\/sites\/default\/files\//i, /drupal-settings-json/i, /Drupal\.settings/],
        generator: /drupal/i,
        headers: [['x-drupal-cache', /./], ['x-generator', /drupal/i], ['x-drupal-dynamic-cache', /./]],
    },
];

/** Best-effort CMS / website-builder detection from markup, generator tag and response headers. */
export function detectPlatform($: CheerioAPI, html: string, headers: PageInput['headers'] = {}): string | null {
    const generator = $('meta[name="generator" i]')
        .map((_, el) => $(el).attr('content') ?? '')
        .get()
        .join(' ');
    const headerValue = (name: string): string => {
        const value = headers[name] ?? headers[name.toLowerCase()];
        return Array.isArray(value) ? value.join(' ') : (value ?? '');
    };
    for (const sig of PLATFORM_SIGNATURES) {
        if (sig.generator && generator && sig.generator.test(generator)) return sig.name;
        if (sig.headers?.some(([h, re]) => headerValue(h) !== '' && re.test(headerValue(h)))) return sig.name;
        if (sig.html.some((re) => re.test(html))) return sig.name;
    }
    return null;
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

/** Length of visible body text, excluding scripts/styles/noscript. */
export function visibleTextLength($: CheerioAPI): number {
    const body = $('body').clone();
    body.find('script, style, noscript, template, svg').remove();
    return body.text().replace(/\s+/g, ' ').trim().length;
}

/**
 * Runs every detector against one page.
 */
export function analyzePage(input: PageInput, currentYear: number): PageSignals {
    const { $, html, url, headers } = input;
    const haystack = buildResourceHaystack($, html);
    const seo = detectSeo($);
    const bookingProviders = matchSignatures(haystack, BOOKING_PROVIDERS);
    const forms = detectForms($, url, haystack);
    const contacts = extractContactLinks($);
    const links = extractLinks($, url);

    // Internal booking page: needs a real booking cue on a booking-path URL (provider embed, date/time picker,
    // an embedded iframe, or a lead form explicitly framed as booking / scheduling).
    const hasBookingWidgetOnBookingPath =
        isBookingPath(url) &&
        (bookingProviders.length > 0 || forms.hasDateTimePicker || forms.hasBookingRequestForm || $('iframe[src], iframe[data-src]').length > 0);

    return {
        url,
        hasMobileViewport: detectMobileViewport($),
        ...seo,
        bookingProviders,
        hasBookingWidgetOnBookingPath,
        hasContactForm: forms.hasContactForm,
        hasQuoteForm: forms.hasQuoteForm,
        formProviders: forms.formProviders,
        chatProviders: matchSignatures(haystack, CHAT_PROVIDERS),
        analyticsTools: matchSignatures(haystack, ANALYTICS_TOOLS),
        telLinks: contacts.phones,
        mailtoLinks: contacts.emails,
        copyrightYear: extractCopyrightYear($, currentYear),
        platform: detectPlatform($, html, headers),
        links: links.map((l) => l.href),
        visibleTextLength: visibleTextLength($),
        htmlTruncated: input.htmlTruncated ?? false,
    };
}
