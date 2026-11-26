import { describe, expect, it } from 'vitest';

import {
    canonicalizeUrl,
    categorizeLink,
    getRootDomain,
    isBookingPath,
    isSameSite,
    normalizeAndDedupe,
    normalizeWebsite,
    resolveHref,
    selectCandidatePages,
} from '../src/utils/url.js';

describe('normalizeWebsite', () => {
    it('adds https:// to bare domains and marks the scheme as inferred', () => {
        expect(normalizeWebsite('example.com')).toEqual({
            inputUrl: 'example.com',
            startUrl: 'https://example.com/',
            domain: 'example.com',
            schemeWasInferred: true,
        });
    });

    it('keeps explicit schemes, paths and lowercases the host', () => {
        const t = normalizeWebsite('  http://WWW.MyHVACShop.com/locations/dallas#hero ');
        expect(t).toMatchObject({ startUrl: 'http://www.myhvacshop.com/locations/dallas', domain: 'myhvacshop.com', schemeWasInferred: false });
    });

    it('handles protocol-relative URLs, quotes and trailing punctuation from spreadsheets', () => {
        expect(normalizeWebsite('//shop.example.co.uk')?.domain).toBe('example.co.uk');
        expect(normalizeWebsite('"acme.com",')?.startUrl).toBe('https://acme.com/');
    });

    it('rejects invalid or non-web inputs', () => {
        for (const bad of ['', '   ', 'not a url', 'mailto:bob@example.com', 'ftp://example.com', 'localhost', 'http://', 'exa mple.com', 'javascript:alert(1)', 'https://user:pw@example.com']) {
            expect(normalizeWebsite(bad), bad).toBeNull();
        }
    });

    it('accepts IPv4 hosts', () => {
        expect(normalizeWebsite('http://93.184.216.34')?.domain).toBe('93.184.216.34');
    });
});

describe('normalizeAndDedupe', () => {
    it('dedupes by registrable root domain, keeping the first occurrence', () => {
        const { targets, duplicates, invalid } = normalizeAndDedupe(['example.com', 'https://www.example.com/contact', 'blog.example.com', 'other.org', '???']);
        expect(targets.map((t) => t.domain)).toEqual(['example.com', 'other.org']);
        expect(duplicates).toEqual(['https://www.example.com/contact', 'blog.example.com']);
        expect(invalid).toEqual(['???']);
    });
});

describe('domain helpers', () => {
    it('computes root domains for multi-part public suffixes', () => {
        expect(getRootDomain('www.shop.example.co.uk')).toBe('example.co.uk');
        expect(getRootDomain('WWW.Example.COM')).toBe('example.com');
    });

    it('detects same-site URLs across subdomains', () => {
        expect(isSameSite('https://www.acme.com/a', 'acme.com')).toBe(true);
        expect(isSameSite('https://book.acme.com/a', 'acme.com')).toBe(true);
        expect(isSameSite('https://acme.co/a', 'acme.com')).toBe(false);
    });

    it('resolves hrefs and drops non-navigational links', () => {
        expect(resolveHref('/contact#form', 'https://acme.com/about/')).toBe('https://acme.com/contact');
        expect(resolveHref('team', 'https://acme.com/about/')).toBe('https://acme.com/about/team');
        expect(resolveHref('tel:123', 'https://acme.com')).toBeNull();
        expect(resolveHref('mailto:a@b.com', 'https://acme.com')).toBeNull();
        expect(resolveHref('javascript:void(0)', 'https://acme.com')).toBeNull();
        expect(resolveHref('#top', 'https://acme.com')).toBeNull();
    });

    it('canonicalizes trailing slashes and host case', () => {
        expect(canonicalizeUrl('https://ACME.com/contact/')).toBe('https://acme.com/contact');
        expect(canonicalizeUrl('https://acme.com/')).toBe('https://acme.com/');
    });
});

describe('categorizeLink', () => {
    it('categorizes by path segments without substring false positives', () => {
        expect(categorizeLink('https://a.com/contact-us', '')).toBe('contact');
        expect(categorizeLink('https://a.com/get-a-quote', '')).toBe('quote');
        expect(categorizeLink('https://a.com/book-online', '')).toBe('booking');
        expect(categorizeLink('https://a.com/services/drain-cleaning', '')).toBe('services');
        expect(categorizeLink('https://a.com/about', '')).toBe('about');
        expect(categorizeLink('https://a.com/facebook-reviews', '')).toBeNull();
        expect(categorizeLink('https://a.com/', 'Contact')).toBeNull();
    });

    it('falls back to anchor text', () => {
        expect(categorizeLink('https://a.com/page-12', 'Request a Free Estimate')).toBe('quote');
        expect(categorizeLink('https://a.com/p?id=4', 'Schedule Service')).toBe('booking');
    });

    it('recognizes booking paths', () => {
        expect(isBookingPath('https://a.com/schedule')).toBe(true);
        expect(isBookingPath('https://a.com/facebook')).toBe(false);
    });
});

describe('selectCandidatePages', () => {
    const links = [
        { href: 'https://acme.com/about', text: 'About' },
        { href: 'https://acme.com/services/a', text: 'A' },
        { href: 'https://acme.com/services/b', text: 'B' },
        { href: 'https://acme.com/contact/', text: 'Contact' },
        { href: 'https://acme.com/contact', text: 'Contact again' },
        { href: 'https://acme.com/quote', text: 'Quote' },
        { href: 'https://acme.com/brochure.pdf', text: 'Contact brochure' },
        { href: 'https://other.com/contact', text: 'Partner contact' },
        { href: 'https://acme.com/blog/post', text: 'Blog' },
    ];

    it('round-robins across categories in priority order and dedupes', () => {
        const picked = selectCandidatePages(links, 'https://acme.com/', 'acme.com', 4);
        expect(picked.map((p) => [p.category, p.url])).toEqual([
            ['contact', 'https://acme.com/contact/'],
            ['quote', 'https://acme.com/quote'],
            ['services', 'https://acme.com/services/a'],
            ['about', 'https://acme.com/about'],
        ]);
    });

    it('respects the limit and exclusions', () => {
        expect(selectCandidatePages(links, 'https://acme.com/', 'acme.com', 0)).toEqual([]);
        const picked = selectCandidatePages(links, 'https://acme.com/', 'acme.com', 10, new Set(['https://acme.com/contact']));
        expect(picked.map((p) => p.url)).toEqual(['https://acme.com/quote', 'https://acme.com/services/a', 'https://acme.com/about', 'https://acme.com/services/b']);
    });
});

describe('dedupe for IP hosts', () => {
    it('treats different ports on the same IP as different sites', () => {
        const { targets } = normalizeAndDedupe(['http://10.0.0.1:8080', 'http://10.0.0.1:9090/', 'http://10.0.0.1:8080/contact']);
        expect(targets.map((t) => t.startUrl)).toEqual(['http://10.0.0.1:8080/', 'http://10.0.0.1:9090/']);
    });
});
