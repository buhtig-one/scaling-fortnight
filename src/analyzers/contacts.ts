/**
 * Lead extraction: business emails, phone numbers and official social profiles.
 * Everything here is conservative: junk / placeholder / vendor values are dropped rather than guessed at.
 */
import type { CheerioAPI } from 'cheerio';
import { type CountryCode, findPhoneNumbersInText, isSupportedCountry, parsePhoneNumberFromString } from 'libphonenumber-js/max';
import { getDomainWithoutSuffix } from 'tldts';

import type { ContactEmail, ContactPhone, EmailSource, PageKind, PhoneSource, SocialLink, SocialNetwork } from '../types.js';

// ---------------------------------------------------------------------------------------------------------------
// Emails
// ---------------------------------------------------------------------------------------------------------------

const EMAIL_BODY = String.raw`[a-z0-9][a-z0-9._%+'-]{0,63}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}`;
const EMAIL_EXACT = new RegExp(`^${EMAIL_BODY}$`, 'i');
const EMAIL_IN_TEXT = new RegExp(`(?<![a-z0-9._%+'-])${EMAIL_BODY}(?![a-z0-9-])`, 'gi');
/** "name [at] domain [dot] com" style obfuscation (bracketed forms only; plain " at " is too ambiguous). */
const OBFUSCATED_EMAIL =
    /([a-z0-9][a-z0-9._%+-]{0,63})\s*[[({]\s*at\s*[\])}]\s*([a-z0-9-]+(?:\s*(?:[[({]\s*dot\s*[\])}]|\.)\s*[a-z0-9-]+)+)/gi;

const ASSET_SUFFIX = /\.(png|jpe?g|gif|svg|webp|avif|bmp|ico|tiff?|css|js|mjs|json|map|woff2?|ttf|eot|otf|mp4|webm|mov|mp3|wav|pdf|zip|php|html?|aspx?)$/i;

const PLACEHOLDER_DOMAINS: ReadonlySet<string> = new Set([
    'example.com', 'example.org', 'example.net', 'domain.com', 'email.com', 'yoursite.com', 'yourdomain.com', 'yourcompany.com',
    'yourbusiness.com', 'youremail.com', 'yourwebsite.com', 'test.com', 'website.com', 'mysite.com', 'mydomain.com', 'company.com',
    'sample.com', 'site.com', 'emailaddress.com', 'address.com', 'mail.com.example', 'xyz.com', 'abc.com', 'acme.test',
]);

/** Technical / vendor domains whose addresses are never the business's own contact. */
const VENDOR_DOMAINS: readonly string[] = [
    'sentry.io', 'wixpress.com', 'wix.com', 'w3.org', 'schema.org', 'cloudflare.com', 'googleapis.com', 'gstatic.com', 'gravatar.com',
    'squarespace.com', 'shopify.com', 'godaddy.com', 'wordpress.org', 'wordpress.com', 'wpengine.com', 'jquery.com', 'sentry-next.wixpress.com',
    'mailchimp.com', 'list-manage.com', 'hubspot.com', 'hubspotemail.net', 'amazonaws.com', 'cloudfront.net', 'webflow.io', 'weebly.com',
];

const PLACEHOLDER_LOCAL =
    /^(?:no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|bounces?|devnull|null|test|user|username|email|name|yourname|your\.name|your-?email|someone|john\.?doe|jane\.?doe|firstname\.?lastname|first\.?last)$/i;

/** Lowercases, URL-decodes and validates an email. Returns `null` for anything malformed. */
export function normalizeEmail(raw: string): string | null {
    let email = raw.trim().replace(/^mailto:/i, '');
    try {
        email = decodeURIComponent(email);
    } catch {
        // keep as is
    }
    email = email.toLowerCase().replace(/^[<("'\s]+|[>)"'.,;:!?\s]+$/g, '');
    if (!EMAIL_EXACT.test(email)) return null;
    const [local, domain] = email.split('@') as [string, string];
    if (local.includes('..') || local.endsWith('.') || domain.includes('..')) return null;
    return email;
}

/** True for asset filenames (`logo@2x.png`), placeholders, vendor/technical and no-reply addresses. */
export function isJunkEmail(email: string, siteRootDomain?: string): boolean {
    const [local, domain] = email.split('@') as [string, string];
    if (!local || !domain) return true;
    if (ASSET_SUFFIX.test(email)) return true;
    if (PLACEHOLDER_DOMAINS.has(domain)) return true;
    if (/(?:^|\.)example\.(?:com|org|net)$/.test(domain) || /\.(?:example|invalid|localhost|test|local)$/.test(domain)) return true;
    if (/^(?:your|my)-?(?:site|domain|company|business|email|website|store|shop)\.[a-z.]+$/.test(domain)) return true;
    for (const vendor of VENDOR_DOMAINS) {
        if ((domain === vendor || domain.endsWith(`.${vendor}`)) && siteRootDomain !== vendor) return true;
    }
    if (PLACEHOLDER_LOCAL.test(local)) return true;
    if (/^[a-f0-9]{16,}$/i.test(local)) return true; // Sentry DSN keys and other hashes
    return false;
}

/** Decodes a Cloudflare "email protection" hex string. */
export function decodeCloudflareEmail(hex: string): string | null {
    if (!/^[0-9a-f]{4,}$/i.test(hex) || hex.length % 2 !== 0) return null;
    const key = parseInt(hex.slice(0, 2), 16);
    let out = '';
    for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
    return out;
}

/** Emails from mailto: links, Cloudflare-protected links, JSON-LD and visible text, junk removed. */
export function extractEmails($: CheerioAPI, visibleText: string, jsonLdEmails: readonly string[], siteRootDomain?: string): ContactEmail[] {
    const out: ContactEmail[] = [];
    const seen = new Set<string>();
    const add = (raw: string | null | undefined, source: EmailSource): void => {
        if (!raw) return;
        const email = normalizeEmail(raw);
        if (!email || seen.has(email) || isJunkEmail(email, siteRootDomain)) return;
        seen.add(email);
        out.push({ email, source });
    };

    $('a[href]').each((_, el) => {
        const href = ($(el).attr('href') ?? '').trim();
        if (/^mailto:/i.test(href)) {
            for (const part of href.replace(/^mailto:/i, '').split('?')[0]!.split(/[,;]/)) add(part, 'mailto');
        } else if (/\/cdn-cgi\/l\/email-protection#/i.test(href)) {
            add(decodeCloudflareEmail(href.split('#')[1] ?? ''), 'cloudflare');
        }
    });
    $('[data-cfemail]').each((_, el) => add(decodeCloudflareEmail($(el).attr('data-cfemail') ?? ''), 'cloudflare'));
    for (const email of jsonLdEmails) add(email, 'jsonld');

    const text = visibleText.slice(0, 300_000);
    for (const match of text.matchAll(EMAIL_IN_TEXT)) add(match[0], 'text');
    for (const match of text.matchAll(OBFUSCATED_EMAIL)) {
        const domain = match[2]!.replace(/\s*(?:[[({]\s*dot\s*[\])}]|\.)\s*/gi, '.');
        add(`${match[1]}@${domain}`, 'text');
    }
    return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Phones
// ---------------------------------------------------------------------------------------------------------------

/** ccTLDs that are widely used generically (".io", ".co", ".ai"...) and say nothing about the country. */
const GENERIC_CCTLDS: ReadonlySet<string> = new Set(['io', 'co', 'ai', 'me', 'tv', 'ly', 'fm', 'gg', 'to', 'cc', 'ws', 'la', 'sh', 'ac', 'vc', 'ag', 'am', 'im', 'nu', 'tk', 'ml', 'ga', 'cf', 'gq', 'so', 'bz', 'gl', 'sx', 'mu', 'st']);

const COUNTRY_NAMES: Record<string, string> = {
    'united states': 'US', 'united states of america': 'US', usa: 'US', 'u.s.': 'US', 'u.s.a.': 'US', america: 'US',
    'united kingdom': 'GB', uk: 'GB', 'great britain': 'GB', england: 'GB', scotland: 'GB', wales: 'GB', 'northern ireland': 'GB',
    canada: 'CA', australia: 'AU', 'new zealand': 'NZ', ireland: 'IE', germany: 'DE', deutschland: 'DE', france: 'FR', spain: 'ES',
    españa: 'ES', italy: 'IT', italia: 'IT', netherlands: 'NL', nederland: 'NL', belgium: 'BE', switzerland: 'CH', austria: 'AT',
    sweden: 'SE', norway: 'NO', denmark: 'DK', finland: 'FI', poland: 'PL', portugal: 'PT', india: 'IN', 'south africa': 'ZA',
    mexico: 'MX', méxico: 'MX', brazil: 'BR', brasil: 'BR', singapore: 'SG', 'united arab emirates': 'AE', uae: 'AE', philippines: 'PH',
};

function toCountry(value: string | null | undefined): CountryCode | null {
    if (!value) return null;
    const v = value.trim();
    const code = /^[a-z]{2}$/i.test(v) ? (v.toUpperCase() === 'UK' ? 'GB' : v.toUpperCase()) : (COUNTRY_NAMES[v.toLowerCase()] ?? null);
    return code && isSupportedCountry(code) ? (code as CountryCode) : null;
}

/** Default region for national-format numbers: JSON-LD address country, then ccTLD, then `<html lang>`, then US. */
export function inferCountry(input: { hostname: string; addressCountry?: string | null; htmlLang?: string | null }): CountryCode {
    const fromSchema = toCountry(input.addressCountry);
    if (fromSchema) return fromSchema;
    const tld = input.hostname.toLowerCase().split('.').pop() ?? '';
    if (/^[a-z]{2}$/.test(tld) && !GENERIC_CCTLDS.has(tld)) {
        const fromTld = toCountry(tld);
        if (fromTld) return fromTld;
    }
    const region = input.htmlLang?.match(/^[a-z]{2,3}[-_]([a-z]{2})\b/i)?.[1];
    return toCountry(region) ?? 'US';
}

function isPlaceholderNumber(digits: string): boolean {
    const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
    return /^(\d)\1+$/.test(national) || ['1234567890', '0123456789', '123456789', '5555555555', '0987654321'].includes(national);
}

/** Parses one explicit number (tel: link, JSON-LD). Valid numbers are formatted; others kept as plain digits. */
export function toPhone(raw: string, country: CountryCode, source: PhoneSource): ContactPhone | null {
    const trimmed = raw.trim();
    const cleaned = trimmed.replace(/[^\d+]/g, '');
    const digits = cleaned.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15 || isPlaceholderNumber(digits)) return null;
    const candidate = cleaned.startsWith('00') ? `+${digits.slice(2)}` : trimmed;
    const parsed = parsePhoneNumberFromString(candidate, country);
    if (parsed?.isValid()) return { e164: parsed.number, display: parsed.formatInternational(), source, valid: true };
    const e164 = cleaned.startsWith('+') ? `+${digits}` : digits;
    return { e164, display: e164, source, valid: false };
}

const PHONE_KEYWORDS = /\b(call|phone|tel|telephone|mobile|cell|office|contact|text|sms|whatsapp|hotline|support)\b|📞|☎|✆/i;

/** Phone numbers written in visible text: must validate for the region and look like a phone number. */
export function findTextPhones(text: string, country: CountryCode): ContactPhone[] {
    const out: ContactPhone[] = [];
    const sample = text.slice(0, 120_000);
    for (const match of findPhoneNumbersInText(sample, country)) {
        const original = sample.slice(match.startsAt, match.endsAt);
        const before = sample.slice(Math.max(0, match.startsAt - 28), match.startsAt);
        const after = sample.charAt(match.endsAt);
        const digits = original.replace(/\D/g, '');
        if (/fax/i.test(before)) continue;
        if (digits.length >= 15 || /\d/.test(after) || /\d$/.test(before)) continue;
        const looksFormatted = /^\+/.test(original.trim()) || /[\s().-]/.test(original.trim());
        if (!looksFormatted && !PHONE_KEYWORDS.test(before)) continue; // bare digit runs are usually IDs
        if (!match.number.isValid() || isPlaceholderNumber(digits)) continue;
        out.push({ e164: match.number.number, display: match.number.formatInternational(), source: 'text', valid: true });
    }
    return out;
}

/** Phones from tel: links, JSON-LD, WhatsApp click-to-chat links and validated visible text. */
export function extractPhones(
    $: CheerioAPI,
    visibleText: string,
    jsonLdPhones: readonly string[],
    country: CountryCode,
): { phones: ContactPhone[]; hasTelLink: boolean } {
    const phones: ContactPhone[] = [];
    const seen = new Set<string>();
    let hasTelLink = false;
    const push = (phone: ContactPhone | null): void => {
        const key = phone ? `${phone.source}|${phone.e164}` : '';
        if (!phone || seen.has(key)) return;
        seen.add(key);
        phones.push(phone);
    };

    $('a[href]').each((_, el) => {
        const href = ($(el).attr('href') ?? '').trim();
        if (/^(tel|callto):/i.test(href)) {
            hasTelLink = true;
            let raw = href.replace(/^(tel|callto):\/*/i, '');
            try {
                raw = decodeURIComponent(raw);
            } catch {
                // keep raw
            }
            push(toPhone(raw.split(/[;,?]/)[0]!, country, 'tel'));
        } else {
            const wa = href.match(/(?:wa\.me\/|whatsapp\.com\/send\/?\?(?:[^"'#]*&)?phone=)\+?(\d{7,15})/i);
            if (wa) push(toPhone(`+${wa[1]}`, country, 'whatsapp'));
        }
    });
    for (const raw of jsonLdPhones) push(toPhone(raw, country, 'jsonld'));
    for (const phone of findTextPhones(visibleText, country)) push(phone);
    return { phones, hasTelLink };
}

// ---------------------------------------------------------------------------------------------------------------
// Social profiles
// ---------------------------------------------------------------------------------------------------------------

const FB_EXCLUDED = new Set([
    'sharer', 'share', 'dialog', 'plugins', 'tr', 'login', 'home', 'groups', 'events', 'hashtag', 'watch', 'photo', 'photos', 'permalink',
    'story', 'media', 'help', 'policies', 'privacy', 'legal', 'settings', 'marketplace', 'gaming', 'ads', 'business', 'recover', 'signup',
    'reel', 'reels', 'stories', 'search', 'friends', 'notifications', 'messages', 'bookmarks', 'about', 'terms', 'cookies', 'careers',
    'directory', 'fundraisers', 'live', 'offers', 'l', 'lm', 'sharer.php', 'share.php', 'r.php', 'campaign', 'pg',
]);
const IG_EXCLUDED = new Set(['p', 'reel', 'reels', 'explore', 'accounts', 'stories', 'tv', 'direct', 'about', 'developer', 'legal', 'web', 'embed', 'privacy', 'terms', 'help', 'press', 'api', 'challenge', 'oauth', 'share']);
const X_EXCLUDED = new Set(['intent', 'share', 'home', 'search', 'hashtag', 'i', 'login', 'signup', 'privacy', 'tos', 'explore', 'settings', 'messages', 'notifications', 'compose', 'widgets', 'account', 'about', 'download', 'logout', 'oauth', 'twitter', 'x']);
const YT_EXCLUDED = new Set([
    'watch', 'embed', 'shorts', 'playlist', 'results', 'redirect', 'feed', 't', 'about', 'premium', 'kids', 'gaming', 'live', 'account', 'signin',
    'logout', 'upload', 'hashtag', 's', 'v', 'watch_videos', 'attribution_link', 'oembed', 'iframe_api', 'player_api', 'yt', 'howyoutubeworks',
    'creators', 'ads', 'music', 'post', 'subscription_center', 'channel', 'c', 'user',
]);

/** Handles that website builders put in their templates' default social icons. */
const VENDOR_HANDLES = new Set([
    'wix', 'wixcom', 'wixstudio', 'squarespace', 'shopify', 'godaddy', 'weebly', 'wordpress', 'wordpressdotcom', 'webflow', 'hubspot',
    'elementor', 'duda', 'framer', 'strikingly', 'jimdo', 'yola', 'site123', 'carrd', 'ghost', 'wpengine', 'bluehost', 'hostgator',
    'siteground', 'facebook', 'instagram', 'twitter', 'youtube', 'tiktok', 'linkedin', 'meta', 'google',
]);

const squash = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Canonicalizes a link to an official social profile, or returns `null` for share / intent / plugin / post /
 * video URLs and builder-template placeholders (e.g. `facebook.com/wix` on a Wix site).
 */
export function canonicalSocialUrl(raw: string, siteRootDomain?: string): { network: SocialNetwork; url: string } | null {
    let u: URL;
    try {
        u = new URL(raw.trim().startsWith('//') ? `https:${raw.trim()}` : raw.trim());
    } catch {
        return null;
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const hostName = u.hostname.toLowerCase();
    const segs = u.pathname.split('/').filter(Boolean).map((s) => decodeURIComponentSafe(s));
    const siteBrand = siteRootDomain ? squash(getDomainWithoutSuffix(siteRootDomain) ?? siteRootDomain) : '';
    const vendorPlaceholder = (handle: string): boolean => VENDOR_HANDLES.has(squash(handle)) && squash(handle) !== siteBrand;

    if (/(^|\.)(facebook\.com|fb\.com|fb\.me)$/.test(hostName)) {
        if (/^(l|lm|business|developers|graph|connect|apps|m\.me)\./.test(hostName)) return null;
        const first = segs[0];
        if (!first) return null;
        const lower = first.toLowerCase();
        if (lower === 'profile.php') {
            const id = u.searchParams.get('id');
            return id && /^\d+$/.test(id) ? { network: 'facebook', url: `https://www.facebook.com/profile.php?id=${id}` } : null;
        }
        if ((lower === 'pages' || lower === 'people') && segs[1]) {
            return { network: 'facebook', url: `https://www.facebook.com/${lower}/${segs.slice(1, 3).join('/')}` };
        }
        const handle = lower === 'pg' && segs[1] ? segs[1] : first;
        if ((lower !== 'pg' && FB_EXCLUDED.has(lower)) || /\.php$/i.test(handle) || /^v\d/.test(lower)) return null;
        if (!/^[A-Za-z0-9.\-_]{2,80}$/.test(handle) || vendorPlaceholder(handle)) return null;
        return { network: 'facebook', url: `https://www.facebook.com/${handle}` };
    }

    if (/(^|\.)(instagram\.com|instagr\.am)$/.test(hostName)) {
        const handle = segs[0];
        if (!handle || IG_EXCLUDED.has(handle.toLowerCase()) || !/^[A-Za-z0-9._]{1,30}$/.test(handle) || vendorPlaceholder(handle)) return null;
        return { network: 'instagram', url: `https://www.instagram.com/${handle}` };
    }

    if (/(^|\.)linkedin\.com$/.test(hostName)) {
        const kind = segs[0]?.toLowerCase();
        const slug = segs[1];
        if (!kind || !slug || !['company', 'in', 'school', 'showcase'].includes(kind) || vendorPlaceholder(slug)) return null;
        return { network: 'linkedin', url: `https://www.linkedin.com/${kind}/${slug}` };
    }

    if (/(^|\.)(twitter\.com|x\.com)$/.test(hostName)) {
        const handle = segs[0] ?? (u.hash.startsWith('#!/') ? u.hash.slice(3).split('/')[0] : undefined);
        if (!handle || X_EXCLUDED.has(handle.toLowerCase()) || !/^[A-Za-z0-9_]{1,15}$/.test(handle) || vendorPlaceholder(handle)) return null;
        return { network: 'twitter', url: `https://x.com/${handle}` };
    }

    if (/(^|\.)youtube\.com$/.test(hostName)) {
        const first = segs[0];
        if (!first) return null;
        if (first.startsWith('@') && first.length > 1) {
            return vendorPlaceholder(first.slice(1)) ? null : { network: 'youtube', url: `https://www.youtube.com/${first}` };
        }
        const lower = first.toLowerCase();
        if (['channel', 'c', 'user'].includes(lower) && segs[1]) {
            return vendorPlaceholder(segs[1]) ? null : { network: 'youtube', url: `https://www.youtube.com/${lower}/${segs[1]}` };
        }
        if (YT_EXCLUDED.has(lower) || !/^[A-Za-z0-9_-]{3,}$/.test(first) || vendorPlaceholder(first)) return null;
        return { network: 'youtube', url: `https://www.youtube.com/${first}` };
    }

    if (/(^|\.)tiktok\.com$/.test(hostName) && !/^vm\./.test(hostName)) {
        const first = segs[0];
        if (!first || !first.startsWith('@') || first.length < 2 || vendorPlaceholder(first.slice(1))) return null;
        return { network: 'tiktok', url: `https://www.tiktok.com/${first}` };
    }

    return null;
}

function decodeURIComponentSafe(s: string): string {
    try {
        return decodeURIComponent(s);
    } catch {
        return s;
    }
}

/** Social profile links on a page: JSON-LD `sameAs` first, then `<a href>` in document order. */
export function extractSocialLinks($: CheerioAPI, sameAs: readonly string[], siteRootDomain?: string): SocialLink[] {
    const out: SocialLink[] = [];
    const seen = new Set<string>();
    const add = (raw: string | undefined, source: SocialLink['source']): void => {
        if (!raw) return;
        const found = canonicalSocialUrl(raw, siteRootDomain);
        if (!found || seen.has(found.url.toLowerCase())) return;
        seen.add(found.url.toLowerCase());
        out.push({ ...found, source });
    };
    for (const url of sameAs) add(url, 'jsonld');
    $('a[href]').each((_, el) => add($(el).attr('href'), 'link'));
    return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Site-level ranking
// ---------------------------------------------------------------------------------------------------------------

const PAGE_RANK: Record<PageKind, number> = { home: 0, contact: 1, about: 2, quote: 3, booking: 3, services: 4 };
const EMAIL_SOURCE_RANK: Record<EmailSource, number> = { mailto: 0, cloudflare: 0, jsonld: 1, text: 2 };
const PHONE_SOURCE_RANK: Record<PhoneSource, number> = { tel: 0, jsonld: 1, whatsapp: 2, text: 3 };

/** Up to `limit` emails: the site's own domain first, then homepage/contact/about pages, explicit links before text. */
export function rankEmails(pages: ReadonlyArray<{ kind: PageKind; emails: readonly ContactEmail[] }>, siteRootDomain: string, limit = 5): string[] {
    const best = new Map<string, number[]>();
    pages.forEach((page, pi) => {
        page.emails.forEach((e, ei) => {
            const domain = e.email.split('@')[1] ?? '';
            const own = domain === siteRootDomain || domain.endsWith(`.${siteRootDomain}`) ? 0 : 1;
            const key = [own, PAGE_RANK[page.kind], EMAIL_SOURCE_RANK[e.source], pi * 1_000 + ei];
            const prev = best.get(e.email);
            if (!prev || compareKeys(key, prev) < 0) best.set(e.email, key);
        });
    });
    return [...best.entries()]
        .sort((a, b) => compareKeys(a[1], b[1]))
        .slice(0, limit)
        .map(([email]) => email);
}

/** Up to `limit` phone numbers (validated first, tel: links before JSON-LD before text), deduplicated by number. */
export function rankPhones(pages: ReadonlyArray<{ kind: PageKind; phones: readonly ContactPhone[] }>, limit = 5): string[] {
    const best = new Map<string, { key: number[]; display: string }>();
    pages.forEach((page, pi) => {
        page.phones.forEach((p, i) => {
            const id = p.e164.replace(/\D/g, '');
            const key = [p.valid ? 0 : 1, PHONE_SOURCE_RANK[p.source], PAGE_RANK[page.kind], pi * 1_000 + i];
            const prev = best.get(id);
            if (!prev || compareKeys(key, prev.key) < 0) best.set(id, { key, display: p.display });
        });
    });
    return [...best.values()]
        .sort((a, b) => compareKeys(a.key, b.key))
        .slice(0, limit)
        .map((v) => v.display);
}

/** One profile per network: JSON-LD `sameAs` anywhere beats links; homepage beats other pages. */
export function pickSocialProfiles(pages: ReadonlyArray<{ kind: PageKind; socialLinks: readonly SocialLink[] }>): Partial<Record<SocialNetwork, string>> {
    const ranked = pages
        .flatMap((page, pi) => page.socialLinks.map((s, i) => ({ s, key: [s.source === 'jsonld' ? 0 : 1, PAGE_RANK[page.kind], pi * 1_000 + i] })))
        .sort((a, b) => compareKeys(a.key, b.key));
    const out: Partial<Record<SocialNetwork, string>> = {};
    for (const { s } of ranked) if (!out[s.network]) out[s.network] = s.url;
    return out;
}

function compareKeys(a: readonly number[], b: readonly number[]): number {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const d = (a[i] ?? 0) - (b[i] ?? 0);
        if (d !== 0) return d;
    }
    return 0;
}
