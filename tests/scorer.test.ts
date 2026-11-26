import { describe, expect, it } from 'vitest';

import { buildDatasetRow, unreachableSignals } from '../src/analyzers/siteAnalyzer.js';
import { scoreSite, tierForScore } from '../src/analyzers/scorer.js';
import type { SiteSignals } from '../src/types.js';

/** A fully optimized site: zero issues. */
function perfect(overrides: Partial<SiteSignals> = {}): SiteSignals {
    return {
        isReachable: true,
        accessBlocked: false,
        httpStatus: 200,
        finalUrl: 'https://acme.com/',
        usesHttps: true,
        responseTimeMs: 800,
        errorMessage: null,
        httpsFallbackReason: null,
        hasMobileViewport: true,
        hasOnlineBooking: true,
        bookingProviders: ['Calendly'],
        bookingEvidence: 'https://acme.com/',
        hasContactForm: true,
        contactFormEvidence: 'https://acme.com/contact',
        hasQuoteForm: true,
        quoteFormEvidence: 'https://acme.com/quote',
        hasLiveChat: false,
        chatProviders: [],
        hasClickToCall: true,
        hasEmailLink: true,
        contactPhones: ['+15125550100'],
        contactEmails: ['hi@acme.com'],
        hasTitle: true,
        hasMetaDescription: true,
        hasH1: true,
        hasOpenGraph: true,
        hasFavicon: true,
        hasAnalytics: true,
        analyticsTools: ['Google Analytics 4'],
        copyrightYear: 2026,
        outdatedCopyright: false,
        detectedPlatform: 'WordPress',
        pagesAnalyzed: 3,
        analyzedPageUrls: ['https://acme.com/', 'https://acme.com/contact', 'https://acme.com/quote'],
        brokenLinksChecked: true,
        brokenLinks: [],
        linksChecked: 12,
        analysisNotes: [],
        ...overrides,
    };
}

describe('tierForScore', () => {
    it('maps boundaries exactly', () => {
        expect(tierForScore(100)).toBe('High');
        expect(tierForScore(70)).toBe('High');
        expect(tierForScore(69)).toBe('Medium');
        expect(tierForScore(40)).toBe('Medium');
        expect(tierForScore(39)).toBe('Low');
        expect(tierForScore(0)).toBe('Low');
    });
});

describe('scoreSite', () => {
    it('scores a perfect site 0 / Low with a factual summary', () => {
        const r = scoreSite(perfect());
        expect(r.opportunityScore).toBe(0);
        expect(r.priorityTier).toBe('Low');
        expect(r.issues).toEqual([]);
        expect(r.pitchSummary).toBe('Low-priority: no major observable gaps found across 3 analyzed pages.');
    });

    it('applies each weight exactly', () => {
        const cases: Array<[Partial<SiteSignals>, number, string]> = [
            [{ usesHttps: false, finalUrl: 'http://acme.com/' }, 20, 'NO_HTTPS'],
            [{ hasMobileViewport: false }, 20, 'NO_MOBILE_VIEWPORT'],
            [{ hasQuoteForm: false }, 15, 'NO_QUOTE_FORM'],
            [{ hasOnlineBooking: false, bookingProviders: [] }, 15, 'NO_ONLINE_BOOKING'],
            [{ brokenLinks: [{ url: 'https://acme.com/x', status: 404, foundOnPage: 'https://acme.com/' }] }, 10, 'BROKEN_LINKS'],
            [{ responseTimeMs: 3001 }, 10, 'SLOW_RESPONSE'],
            [{ outdatedCopyright: true, copyrightYear: 2019 }, 10, 'OUTDATED_COPYRIGHT'],
            [{ hasTitle: false }, 5, 'MISSING_TITLE'],
            [{ hasAnalytics: false, analyticsTools: [] }, 5, 'NO_ANALYTICS'],
        ];
        for (const [overrides, points, code] of cases) {
            const r = scoreSite(perfect(overrides));
            expect(r.opportunityScore, code).toBe(points);
            expect(r.issues.map((i) => i.code), code).toEqual([code]);
            expect(r.issues[0]!.evidence.length, code).toBeGreaterThan(0);
        }
    });

    it('does not flag exactly 3000 ms as slow', () => {
        expect(scoreSite(perfect({ responseTimeMs: 3000 })).opportunityScore).toBe(0);
    });

    it('awards +15 for 3+ broken links', () => {
        const brokenLinks = [404, 410, 500].map((status, i) => ({ url: `https://acme.com/${i}`, status, foundOnPage: 'https://acme.com/' }));
        const r = scoreSite(perfect({ brokenLinks }));
        expect(r.opportunityScore).toBe(15);
        expect(r.issues[0]!.evidence).toContain('https://acme.com/0 (404)');
    });

    it('ignores broken links when link checking was disabled', () => {
        const brokenLinks = [{ url: 'https://acme.com/x', status: 404, foundOnPage: 'https://acme.com/' }];
        expect(scoreSite(perfect({ brokenLinksChecked: false, brokenLinks })).opportunityScore).toBe(0);
    });

    it('caps SEO tag points at +10', () => {
        const r = scoreSite(perfect({ hasTitle: false, hasMetaDescription: false, hasH1: false }));
        expect(r.opportunityScore).toBe(10);
        expect(r.issues.map((i) => i.points)).toEqual([5, 5, 0]);
    });

    it('counts missing contact + quote form separately and merges them in the pitch', () => {
        const r = scoreSite(perfect({ hasContactForm: false, hasQuoteForm: false }));
        expect(r.opportunityScore).toBe(30);
        expect(r.priorityTier).toBe('Low');
        expect(r.pitchSummary).toBe('Low-priority CRO/conversion lead: no contact or quote form.');
    });

    it('caps at 100 and produces a High-priority redesign pitch from the worst issues', () => {
        const r = scoreSite(
            perfect({
                usesHttps: false,
                finalUrl: 'http://bobsroofing.com/',
                hasMobileViewport: false,
                hasQuoteForm: false,
                hasContactForm: false,
                hasOnlineBooking: false,
                brokenLinks: [1, 2, 3].map((i) => ({ url: `http://bobsroofing.com/${i}`, status: 404, foundOnPage: 'http://bobsroofing.com/' })),
                outdatedCopyright: true,
                copyrightYear: 2017,
                hasAnalytics: false,
            }),
        );
        expect(r.opportunityScore).toBe(100);
        expect(r.priorityTier).toBe('High');
        expect(r.pitchSummary).toBe(
            'High-priority redesign/CRO lead: missing HTTPS, no mobile viewport tag, no contact or quote form, no online booking, and 3 broken links found.',
        );
        expect(r.topIssues.split('; ')[0]).toBe('Not using HTTPS');
    });

    it('scores unreachable sites +35 only, with the reason as evidence', () => {
        const s = unreachableSignals({ finalUrl: 'https://dead.com/', status: null, error: 'DNS lookup failed: domain does not resolve', blocked: false, responseTimeMs: null, httpsFallbackReason: null });
        const r = scoreSite(s);
        expect(r.opportunityScore).toBe(35);
        expect(r.issues).toHaveLength(1);
        expect(r.issues[0]).toMatchObject({ code: 'SITE_UNREACHABLE', severity: 'critical' });
        expect(r.issues[0]!.evidence).toContain('DNS lookup failed');
        expect(r.pitchSummary).toBe('Low-priority site-recovery lead: homepage is unreachable (DNS lookup failed: domain does not resolve).');
    });

    it('scores HTTP 5xx homepages as down', () => {
        const s = unreachableSignals({ finalUrl: 'https://down.com/', status: 503, error: 'HTTP 503', blocked: false, responseTimeMs: 120, httpsFallbackReason: null });
        const r = scoreSite(s);
        expect(r.opportunityScore).toBe(35);
        expect(r.pitchSummary).toContain('HTTP 503');
    });

    it('does not score bot-blocked homepages (403) as down', () => {
        const s = unreachableSignals({ finalUrl: 'https://guarded.com/', status: 403, error: 'HTTP 403', blocked: true, responseTimeMs: 90, httpsFallbackReason: null });
        const r = scoreSite(s);
        expect(r.opportunityScore).toBe(0);
        expect(r.issues[0]!.code).toBe('ACCESS_BLOCKED');
        expect(r.pitchSummary).toMatch(/^Could not audit/);
    });

    it('includes the HTTPS fallback reason as evidence', () => {
        const r = scoreSite(perfect({ usesHttps: false, finalUrl: 'http://acme.com/', httpsFallbackReason: 'SSL certificate error: certificate has expired' }));
        expect(r.issues[0]!.evidence).toBe('Final URL is http://acme.com/; HTTPS attempt failed: SSL certificate error: certificate has expired');
    });

    it('is deterministic', () => {
        const s = perfect({ hasMobileViewport: false, hasAnalytics: false, responseTimeMs: 5000 });
        expect(scoreSite(s)).toEqual(scoreSite(s));
    });
});

describe('buildDatasetRow', () => {
    it('produces flat CSV-friendly columns', () => {
        const signals = perfect({ chatProviders: ['Intercom', 'Drift'], hasLiveChat: true });
        const row = buildDatasetRow(
            { inputUrl: 'acme.com', startUrl: 'https://acme.com/', domain: 'acme.com', schemeWasInferred: true },
            signals,
            scoreSite(signals),
            new Date('2026-11-26T00:00:00Z'),
        );
        expect(row).toMatchObject({
            inputUrl: 'acme.com',
            domain: 'acme.com',
            bookingProviders: 'Calendly',
            chatProviders: 'Intercom, Drift',
            brokenLinksCount: 0,
            analyzedAt: '2026-11-26T00:00:00.000Z',
            analysisNotes: '',
        });
        for (const [key, value] of Object.entries(row)) {
            if (['issues', 'brokenLinks', 'analyzedPages'].includes(key)) continue;
            expect(value === null || ['string', 'number', 'boolean'].includes(typeof value), key).toBe(true);
        }
    });

    it('reports brokenLinksCount as null when link checking was disabled', () => {
        const signals = perfect({ brokenLinksChecked: false });
        const row = buildDatasetRow({ inputUrl: 'acme.com', startUrl: 'https://acme.com/', domain: 'acme.com', schemeWasInferred: true }, signals, scoreSite(signals), new Date());
        expect(row.brokenLinksCount).toBeNull();
    });
});
