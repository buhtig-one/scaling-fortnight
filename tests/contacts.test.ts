import { describe, expect, it } from 'vitest';

import {
    canonicalSocialUrl,
    decodeCloudflareEmail,
    extractEmails,
    extractPhones,
    extractSocialLinks,
    findTextPhones,
    inferCountry,
    isJunkEmail,
    normalizeEmail,
    pickSocialProfiles,
    rankEmails,
    rankPhones,
    toPhone,
} from '../src/analyzers/contacts.js';
import { visibleText } from '../src/analyzers/detectors.js';
import type { ContactEmail, ContactPhone } from '../src/types.js';
import { load } from './helpers.js';

describe('emails', () => {
    it('extracts from mailto:, Cloudflare protection, JSON-LD and visible text', () => {
        // "sales@acme.com" XOR-encoded with key 0x42, the way Cloudflare email protection renders it.
        const key = 0x42;
        const cf = key.toString(16) + [...'sales@acme.com'].map((c) => (c.charCodeAt(0) ^ key).toString(16).padStart(2, '0')).join('');
        const $ = load(`<body>
            <a href="mailto:Owner@Acme.com?subject=Hi">Email the owner</a>
            <a href="/cdn-cgi/l/email-protection#${cf}">[email protected]</a>
            <p>Questions? Write to support@acme.com or billing [at] acme [dot] com.</p>
        </body>`);
        const emails = extractEmails($, visibleText($), ['mailto:jobs@acme.com'], 'acme.com');
        expect(emails).toEqual<ContactEmail[]>([
            { email: 'owner@acme.com', source: 'mailto' },
            { email: 'sales@acme.com', source: 'cloudflare' },
            { email: 'jobs@acme.com', source: 'jsonld' },
            { email: 'support@acme.com', source: 'text' },
            { email: 'billing@acme.com', source: 'text' },
        ]);
    });

    it('filters asset filenames, placeholders, vendor and no-reply addresses', () => {
        const $ = load(`<body>
            <p>logo@2x.png sprite@3x.webp icon@2x.svg style@1x.css</p>
            <p>e.g. name@example.com, you@yourdomain.com, user@domain.com, test@test.com</p>
            <p>noreply@acme.com no-reply@acme.com donotreply@acme.com</p>
            <p>abc123def4567890abcdef12@o123.ingest.sentry.io 605a7baede844d278b89dc95ae0a9123@sentry-next.wixpress.com</p>
            <p>contact@w3.org info@schema.org cdn@cloudflare.com fonts@googleapis.com</p>
            <p>Real: hello@joesplumbing.com</p>
        </body>`);
        expect(extractEmails($, visibleText($), [], 'joesplumbing.com').map((e) => e.email)).toEqual(['hello@joesplumbing.com']);
    });

    it('keeps a vendor domain email when the site IS that vendor', () => {
        expect(isJunkEmail('press@hubspot.com', 'hubspot.com')).toBe(false);
        expect(isJunkEmail('press@hubspot.com', 'acme.com')).toBe(true);
    });

    it('normalizes and validates', () => {
        expect(normalizeEmail(' MAILTO:Info%40Acme.COM. ')).toBe('info@acme.com');
        expect(normalizeEmail('not-an-email')).toBeNull();
        expect(normalizeEmail('a..b@acme.com')).toBeNull();
        expect(decodeCloudflareEmail('zz')).toBeNull();
    });

    it('does not fuse an email with the next word or extract emails from scripts', () => {
        const $ = load('<body><a href="#">info@acme.com</a><span>Privacy</span><script>var e="hidden@acme.com"</script></body>');
        expect(extractEmails($, visibleText($), [], 'acme.com').map((e) => e.email)).toEqual(['info@acme.com']);
    });

    it('ranks own-domain emails first, then homepage/contact/about pages, and caps at 5', () => {
        const pages = [
            { kind: 'services' as const, emails: [{ email: 'a@acme.com', source: 'text' as const }] },
            { kind: 'home' as const, emails: [{ email: 'owner@gmail.com', source: 'mailto' as const }, { email: 'b@acme.com', source: 'text' as const }] },
            { kind: 'contact' as const, emails: [{ email: 'c@acme.com', source: 'mailto' as const }, { email: 'd@mail.acme.com', source: 'jsonld' as const }] },
            { kind: 'about' as const, emails: [{ email: 'e@acme.com', source: 'text' as const }, { email: 'b@acme.com', source: 'mailto' as const }] },
        ];
        expect(rankEmails(pages, 'acme.com')).toEqual(['b@acme.com', 'c@acme.com', 'd@mail.acme.com', 'e@acme.com', 'a@acme.com']);
        expect(rankEmails(pages, 'acme.com', 10)).toContain('owner@gmail.com');
    });
});

describe('phones', () => {
    it('formats tel: links, JSON-LD and WhatsApp numbers', () => {
        const $ = load(`<body><a href="tel:+1 (512) 555-0100;ext=2">Call</a><a href="tel:5125550111">Office</a>
            <a href="https://wa.me/15125550122">WhatsApp</a></body>`);
        const { phones, hasTelLink } = extractPhones($, '', ['+1-512-555-0133'], 'US');
        expect(hasTelLink).toBe(true);
        expect(phones.map((p) => [p.display, p.source])).toEqual([
            ['+1 512 555 0100', 'tel'],
            ['+1 512 555 0111', 'tel'],
            ['+1 512 555 0122', 'whatsapp'],
            ['+1 512 555 0133', 'jsonld'],
        ]);
    });

    it('accepts well-formatted visible numbers and rejects IDs, timestamps, dates, CSS values, long strings and fax lines', () => {
        const text = [
            'Call us: (512) 555-0199 any time.',
            'Order ID 20231015120000 shipped.',
            'Reference 5125550123 is not a phone.',
            'Timestamp 1700000000000.',
            'Founded 2012-2024. Hours 9:00-17:00.',
            'Width 1024px 768px.',
            'Account 1234 5678 9012 3456 78.',
            'Fax: (512) 555-0177',
            'UK office +44 20 7946 0958.',
        ].join('\n');
        expect(findTextPhones(text, 'US').map((p) => p.display)).toEqual(['+1 512 555 0199', '+44 20 7946 0958']);
    });

    it('accepts a bare digit run only next to a phone keyword', () => {
        expect(findTextPhones('Phone 5125550123', 'US').map((p) => p.display)).toEqual(['+1 512 555 0123']);
        expect(findTextPhones('Invoice 5125550123', 'US')).toEqual([]);
    });

    it('rejects placeholder and too short/long tel: values but keeps unusual real ones as digits', () => {
        expect(toPhone('123-456-7890', 'US', 'tel')).toBeNull();
        expect(toPhone('555-5555', 'US', 'tel')).toBeNull();
        expect(toPhone('12345', 'US', 'tel')).toBeNull();
        expect(toPhone('+1234567890123456', 'US', 'tel')).toBeNull();
        expect(toPhone('8000 123', 'US', 'tel')).toEqual<ContactPhone>({ e164: '8000123', display: '8000123', source: 'tel', valid: false });
    });

    it('parses national numbers in the inferred country', () => {
        expect(inferCountry({ hostname: 'plumber.co.uk' })).toBe('GB');
        expect(inferCountry({ hostname: 'acme.io' })).toBe('US');
        expect(inferCountry({ hostname: 'acme.com', addressCountry: 'Australia' })).toBe('AU');
        expect(inferCountry({ hostname: 'acme.com', htmlLang: 'en-CA' })).toBe('CA');
        expect(toPhone('020 7946 0958', 'GB', 'tel')?.display).toBe('+44 20 7946 0958');
    });

    it('dedupes across pages, prefers validated numbers and tel: links, and caps at 5', () => {
        const p = (display: string, source: ContactPhone['source'], valid = true): ContactPhone => ({ e164: display.replace(/[^\d+]/g, ''), display, source, valid });
        const pages = [
            { kind: 'contact' as const, phones: [p('+1 512 555 0101', 'text'), p('+1 512 555 0100', 'tel')] },
            { kind: 'home' as const, phones: [p('+1 512 555 0100', 'text'), p('8000123', 'tel', false), p('+1 512 555 0102', 'jsonld')] },
            { kind: 'about' as const, phones: [p('+1 512 555 0103', 'text'), p('+1 512 555 0104', 'text'), p('+1 512 555 0105', 'text')] },
        ];
        expect(rankPhones(pages)).toEqual(['+1 512 555 0100', '+1 512 555 0102', '+1 512 555 0101', '+1 512 555 0103', '+1 512 555 0104']);
    });
});

describe('social profiles', () => {
    it('canonicalizes official profiles', () => {
        expect(canonicalSocialUrl('https://m.facebook.com/AcmePlumbing/reviews')).toEqual({ network: 'facebook', url: 'https://www.facebook.com/AcmePlumbing' });
        expect(canonicalSocialUrl('https://www.facebook.com/profile.php?id=100012345678')?.url).toBe('https://www.facebook.com/profile.php?id=100012345678');
        expect(canonicalSocialUrl('https://instagram.com/acme.plumbing/')?.url).toBe('https://www.instagram.com/acme.plumbing');
        expect(canonicalSocialUrl('https://uk.linkedin.com/company/acme-ltd/about/')?.url).toBe('https://www.linkedin.com/company/acme-ltd');
        expect(canonicalSocialUrl('https://twitter.com/AcmeCo')?.url).toBe('https://x.com/AcmeCo');
        expect(canonicalSocialUrl('https://x.com/AcmeCo/status/123')?.url).toBe('https://x.com/AcmeCo');
        expect(canonicalSocialUrl('https://www.youtube.com/@acmeplumbing/videos')?.url).toBe('https://www.youtube.com/@acmeplumbing');
        expect(canonicalSocialUrl('https://www.youtube.com/channel/UC123abc')?.url).toBe('https://www.youtube.com/channel/UC123abc');
        expect(canonicalSocialUrl('https://www.tiktok.com/@acme/video/7311')?.url).toBe('https://www.tiktok.com/@acme');
    });

    it('ignores share, intent, plugin, pixel, post and video URLs', () => {
        for (const url of [
            'https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Facme.com',
            'https://www.facebook.com/share.php?u=x',
            'https://www.facebook.com/tr?id=123&ev=PageView',
            'https://www.facebook.com/plugins/page.php?href=x',
            'https://www.facebook.com/v2.12/plugins/like.php',
            'https://www.facebook.com/dialog/feed?app_id=1',
            'https://twitter.com/intent/tweet?text=hi',
            'https://twitter.com/share?url=x',
            'https://www.linkedin.com/shareArticle?mini=true&url=x',
            'https://www.linkedin.com/sharing/share-offsite/?url=x',
            'https://www.instagram.com/p/Cabc123/',
            'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            'https://www.youtube.com/embed/dQw4w9WgXcQ',
            'https://youtu.be/dQw4w9WgXcQ',
            'https://www.tiktok.com/embed/7311',
            'https://www.facebook.com/',
        ]) {
            expect(canonicalSocialUrl(url), url).toBeNull();
        }
    });

    it("drops website-builder template placeholders unless the site is that vendor", () => {
        expect(canonicalSocialUrl('https://www.facebook.com/wix', 'joesplumbing.com')).toBeNull();
        expect(canonicalSocialUrl('https://www.instagram.com/squarespace', 'joesplumbing.com')).toBeNull();
        expect(canonicalSocialUrl('https://www.facebook.com/hubspot', 'hubspot.com')?.url).toBe('https://www.facebook.com/hubspot');
    });

    it('prefers JSON-LD sameAs and the homepage, one profile per network', () => {
        const $ = load(`<a href="https://www.facebook.com/sharer/sharer.php?u=x">Share</a><a href="https://facebook.com/OtherPage">FB</a>
            <a href="https://www.instagram.com/acme">IG</a>`);
        const home = extractSocialLinks($, ['https://www.facebook.com/AcmeOfficial', 'https://www.linkedin.com/company/acme'], 'acme.com');
        expect(home.map((s) => [s.network, s.url, s.source])).toEqual([
            ['facebook', 'https://www.facebook.com/AcmeOfficial', 'jsonld'],
            ['linkedin', 'https://www.linkedin.com/company/acme', 'jsonld'],
            ['facebook', 'https://www.facebook.com/OtherPage', 'link'],
            ['instagram', 'https://www.instagram.com/acme', 'link'],
        ]);
        const about = [{ network: 'instagram' as const, url: 'https://www.instagram.com/acme_about', source: 'link' as const }];
        expect(pickSocialProfiles([{ kind: 'about', socialLinks: about }, { kind: 'home', socialLinks: home }])).toEqual({
            facebook: 'https://www.facebook.com/AcmeOfficial',
            linkedin: 'https://www.linkedin.com/company/acme',
            instagram: 'https://www.instagram.com/acme',
        });
    });
});
