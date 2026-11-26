import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { SiteAnalyzer } from '../src/analyzers/siteAnalyzer.js';
import type { SiteTarget } from '../src/types.js';
import { fixture } from './helpers.js';

type Route = { status: number; body?: string; headers?: Record<string, string>; delayMs?: number };

const servers: Server[] = [];

async function serve(routes: Record<string, Route>): Promise<string> {
    const server = createServer((req, res) => {
        const route = routes[req.url ?? '/'] ?? { status: 404, body: '<html><body>Not found</body></html>' };
        const send = (): void => {
            res.writeHead(route.status, { 'content-type': 'text/html; charset=utf-8', ...route.headers });
            res.end(req.method === 'HEAD' ? undefined : (route.body ?? ''));
        };
        if (route.delayMs) setTimeout(send, route.delayMs);
        else send();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);
    return `127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const target = (hostPort: string, scheme = 'http', inferred = false): SiteTarget => ({
    inputUrl: hostPort,
    startUrl: `${scheme}://${hostPort}/`,
    domain: '127.0.0.1',
    schemeWasInferred: inferred,
});

const html = (body: string, head = '<meta name="viewport" content="width=device-width"><title>T</title>'): string => `<!DOCTYPE html><html><head>${head}</head><body>${body}</body></html>`;

let analyzer: SiteAnalyzer;
let fullSite: string;
let notFoundSite: string;
let downSite: string;
let blockedSite: string;
let redirectSite: string;

beforeAll(async () => {
    fullSite = await serve({
        '/': { status: 200, body: fixture('modern-site.html').replace(/<a href="\/about-us\/">About<\/a>/, '<a href="/about-us/">About</a><a href="/missing-page">Old gallery</a>') },
        '/contact/': { status: 200, body: fixture('contact-page.html') },
        '/services/': { status: 500, body: 'oops' },
        '/about-us/': { status: 200, body: html('<h1>About</h1><a href="/team-gone">Team</a>') },
        // /get-a-quote and /missing-page and /team-gone -> default 404
    });
    notFoundSite = await serve({});
    downSite = await serve({ '/': { status: 503, body: 'Service Unavailable' } });
    blockedSite = await serve({ '/': { status: 403, body: 'Forbidden' } });
    redirectSite = await serve({
        '/': { status: 301, headers: { location: '/home' } },
        '/home': { status: 200, body: fixture('outdated-site.html') },
    });

    analyzer = new SiteAnalyzer({
        maxPagesPerSite: 5,
        checkBrokenLinks: true,
        maxLinksToCheckPerSite: 20,
        requestTimeoutSecs: 5,
        maxConcurrency: 5,
        now: () => new Date('2026-11-26T12:00:00Z'),
    });
    analyzer.start();
});

afterAll(async () => {
    await analyzer.close();
    await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
});

describe('SiteAnalyzer (end-to-end on local servers)', () => {
    it('crawls homepage + priority pages, aggregates signals and finds broken links', async () => {
        const row = await analyzer.analyze(target(fullSite));
        expect(row.isReachable).toBe(true);
        expect(row.httpStatus).toBe(200);
        expect(row.usesHttps).toBe(false);
        expect(row.hasMobileViewport).toBe(true);
        expect(row.bookingProviders).toBe('Calendly');
        expect(row.hasQuoteForm).toBe(true);
        expect(row.hasContactForm).toBe(true);
        expect(row.chatProviders).toBe('Intercom');
        expect(row.contactPhones).toBe('+15125550100');
        expect(row.detectedPlatform).toBe('WordPress');
        // homepage + /contact/ + /about-us/ analyzed; /get-a-quote (404) and /services/ (500) failed
        expect(row.pagesAnalyzed).toBe(3);
        const broken = Object.fromEntries(row.brokenLinks.map((b) => [new URL(b.url).pathname, b.status]));
        expect(broken).toMatchObject({ '/get-a-quote': 404, '/services/': 500, '/missing-page': 404, '/team-gone': 404 });
        expect(row.brokenLinks.find((b) => b.url.endsWith('/team-gone'))?.foundOnPage).toMatch(/\/about-us\/$/);
        expect(row.brokenLinksCount).toBe(4);
        // No facebook link was checked (bot-blocking domain).
        expect(row.brokenLinks.some((b) => b.url.includes('facebook'))).toBe(false);
        // Score: no HTTPS (20) + 4 broken links (15) = 35
        expect(row.opportunityScore).toBe(35);
        expect(row.issues.map((i) => i.code)).toEqual(['NO_HTTPS', 'BROKEN_LINKS']);
        expect(row.pitchSummary).toBe('Low-priority redesign/CRO lead: missing HTTPS and 4 broken links found.');
    });

    it('falls back from HTTPS to HTTP and records why', async () => {
        const row = await analyzer.analyze(target(fullSite, 'https', true));
        expect(row.isReachable).toBe(true);
        expect(row.finalUrl).toBe(`http://${fullSite}/`);
        const https = row.issues.find((i) => i.code === 'NO_HTTPS');
        expect(https?.evidence).toMatch(/HTTPS attempt failed: SSL\/TLS error|SSL certificate error/);
    });

    it('follows redirects and scores an outdated site highly', async () => {
        const row = await analyzer.analyze(target(redirectSite));
        expect(row.finalUrl).toBe(`http://${redirectSite}/home`);
        expect(row.hasMobileViewport).toBe(false);
        expect(row.copyrightYear).toBe(2017);
        expect(row.outdatedCopyright).toBe(true);
        expect(row.detectedPlatform).toBe('Joomla');
        expect(row.priorityTier).toBe('High');
        expect(row.opportunityScore).toBe(100);
    });

    it('reports a 404 homepage as unreachable', async () => {
        const row = await analyzer.analyze(target(notFoundSite));
        expect(row).toMatchObject({ isReachable: false, httpStatus: 404, opportunityScore: 35, pagesAnalyzed: 0 });
        expect(row.issues[0]?.code).toBe('SITE_UNREACHABLE');
    });

    it('reports a 5xx homepage (after one retry) with the exact status', async () => {
        const row = await analyzer.analyze(target(downSite));
        expect(row).toMatchObject({ isReachable: false, httpStatus: 503, opportunityScore: 35 });
        expect(row.pitchSummary).toContain('HTTP 503');
    });

    it('does not score a bot-blocked homepage as down', async () => {
        const row = await analyzer.analyze(target(blockedSite));
        expect(row).toMatchObject({ isReachable: false, httpStatus: 403, opportunityScore: 0, priorityTier: 'Low' });
        expect(row.issues[0]?.code).toBe('ACCESS_BLOCKED');
    });

    it('reports refused connections with a clear reason', async () => {
        const row = await analyzer.analyze(target('127.0.0.1:1', 'https', true));
        expect(row.isReachable).toBe(false);
        expect(row.errorMessage).toBe('Connection refused');
        expect(row.opportunityScore).toBe(35);
    });

    it('analyzes several sites concurrently', async () => {
        const rows = await Promise.all([analyzer.analyze(target(redirectSite)), analyzer.analyze(target(notFoundSite)), analyzer.analyze(target(blockedSite))]);
        expect(rows.map((r) => r.httpStatus)).toEqual([200, 404, 403]);
    });
});
