/**
 * Orchestrates the per-website audit on top of ONE shared CheerioCrawler:
 *   homepage -> (fallbacks for www / plain HTTP) -> high-signal internal pages -> broken-link check -> score.
 *
 * Sites are fed into the crawler on demand (keepAlive mode), so the caller controls how many websites
 * are in flight and can stop scheduling new ones at any time (e.g. when the PPE budget runs out).
 */
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';

import * as cheerio from 'cheerio';
import { CheerioCrawler, type CheerioCrawlingContext, log, Logger, LogLevel, type ProxyConfiguration } from 'crawlee';

import type { BrokenLink, DatasetOutput, PageSignals, ScoreResult, SiteSignals, SiteTarget } from '../types.js';
import { canonicalizeUrl, getRootDomain, isSameSite, selectCandidatePages } from '../utils/url.js';
import { analyzePage, extractLinks } from './detectors.js';
import { checkLinks, createGotFetcher, type LinkFetcher, type LinkToCheck, selectLinksToCheck } from './linkChecker.js';
import { scoreSite } from './scorer.js';

/** Hard cap on HTML bytes parsed per page; protects 512 MB runs from multi-megabyte pages. */
export const MAX_HTML_BYTES = 2 * 1024 * 1024;

export interface AnalyzerOptions {
    maxPagesPerSite: number;
    checkBrokenLinks: boolean;
    maxLinksToCheckPerSite: number;
    requestTimeoutSecs: number;
    maxConcurrency: number;
    proxyConfiguration?: ProxyConfiguration;
    /** Injectable for tests. */
    linkFetcher?: LinkFetcher;
    /** Injectable for tests. */
    now?: () => Date;
}

type PageRole = 'homepage' | 'page';

interface RequestUserData {
    siteId: string;
    role: PageRole;
    [key: string]: unknown;
}

interface HomepageInfo {
    url: string;
    finalUrl: string;
    status: number;
    responseTimeMs: number;
    signals: PageSignals;
}

interface FailedPage {
    url: string;
    status: number | null;
    error: string | null;
}

interface SiteState {
    id: string;
    target: SiteTarget;
    pending: number;
    finalizing: boolean;
    triedWww: boolean;
    triedHttp: boolean;
    httpsFallbackReason: string | null;
    lastHomepageStatus: number | null;
    lastHomepageUrl: string | null;
    lastHomepageElapsed: number | null;
    homepage: HomepageInfo | null;
    siteDomain: string;
    pages: PageSignals[];
    failedPages: FailedPage[];
    unreachable: { status: number | null; error: string; blocked: boolean } | null;
    watchdog: NodeJS.Timeout | null;
    resolve: (row: DatasetOutput) => void;
}

/** Truncates a response stream after `maxBytes`, so oversized pages never balloon memory. */
function capStream(source: IncomingMessage, maxBytes: number): Readable {
    async function* limited(): AsyncGenerator<Buffer> {
        let total = 0;
        for await (const chunk of source as AsyncIterable<Buffer | string>) {
            const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
            if (total + buf.length >= maxBytes) {
                yield buf.subarray(0, Math.max(0, maxBytes - total));
                source.destroy();
                return;
            }
            total += buf.length;
            yield buf;
        }
    }
    return Readable.from(limited());
}

/**
 * Crawlee logs every expected failure (dead domain, refused connection, bad certificate) as an ERROR with a
 * stack trace. For an audit tool those are findings, not bugs, so we shorten them to one-line warnings.
 */
class ConciseCrawlerLogger extends Logger {
    private readonly inner: Logger;

    constructor(inner: Logger) {
        super({});
        this.inner = inner;
    }

    override _log(level: LogLevel, message: string, data?: unknown, exception?: unknown, opts?: Record<string, unknown>): void {
        const url = (data as { url?: string } | undefined)?.url ?? '';
        if (message.startsWith('Request failed and reached maximum retries')) {
            this.inner._log(LogLevel.WARNING, `Could not fetch ${url}: ${describeError(new Error(message.replace(/^.*?retries\.\s*/, '')))}`, undefined, undefined, opts);
            return;
        }
        if (message.startsWith('Reclaiming failed request')) {
            this.inner._log(LogLevel.DEBUG, `Retrying ${url}: ${describeError(new Error(message))}`, undefined, undefined, opts);
            return;
        }
        this.inner._log(level, message, data, exception, opts);
    }
}

/** CheerioCrawler that caps the HTML body before parsing. */
class CappedCheerioCrawler extends CheerioCrawler {
    protected override async _parseHTML(response: IncomingMessage, isXml: boolean, crawlingContext: CheerioCrawlingContext) {
        const capped = capStream(response, MAX_HTML_BYTES) as unknown as IncomingMessage;
        return super._parseHTML(capped, isXml, crawlingContext);
    }
}

/** Turns low-level network errors into a short, human-readable reason. */
export function describeError(error: unknown): string {
    const err = error as { code?: string; message?: string; cause?: { code?: string } } | undefined;
    const code = err?.code ?? err?.cause?.code ?? '';
    const message = String(err?.message ?? error ?? 'Unknown error')
        .replace(/^(RequestError|Error):\s*/, '')
        .replace(/^[0-9A-F]{8,}:error:[0-9A-F]+:SSL routines:/i, 'SSL routines: ');
    const certCodes = /CERT_|UNABLE_TO_VERIFY|SELF_SIGNED|ERR_TLS|DEPTH_ZERO|SSL|EPROTO|altnames/i;
    if (code === 'ENOTFOUND' || /ENOTFOUND|getaddrinfo/i.test(message)) return 'DNS lookup failed: domain does not resolve';
    if (code === 'EAI_AGAIN') return 'DNS lookup timed out';
    if (code === 'ECONNREFUSED' || /ECONNREFUSED/.test(message)) return 'Connection refused';
    if (code === 'ECONNRESET' || /ECONNRESET|socket hang up/i.test(message)) return 'Connection reset by server';
    if (certCodes.test(code) || certCodes.test(message)) {
        if (/expired/i.test(message) || code === 'CERT_HAS_EXPIRED') return 'SSL certificate error: certificate has expired';
        if (/altname|hostname/i.test(message)) return 'SSL certificate error: certificate does not match hostname';
        if (/self[- ]signed/i.test(message)) return 'SSL certificate error: self-signed certificate';
        if (/wrong version number|packet length too long/i.test(message)) return 'SSL/TLS error: server does not serve HTTPS on this port';
        if (/unable to (get|verify)/i.test(message)) return 'SSL certificate error: incomplete or untrusted certificate chain';
        return `SSL/TLS error: ${message.slice(0, 120)}`;
    }
    if (/timed? ?out|ETIMEDOUT|ESOCKETTIMEDOUT/i.test(code + message)) return 'Request timed out';
    if (/Content-Type/i.test(message)) return `Homepage is not HTML (${message.match(/Content-Type ([^,\s]+)/i)?.[1] ?? 'unknown type'})`;
    if (/redirect/i.test(message)) return 'Too many redirects';
    return message.split('\n')[0]!.slice(0, 160);
}

function isDnsError(error: unknown): boolean {
    return describeError(error).startsWith('DNS lookup failed');
}

function isNonRetryableNetworkError(error: unknown): boolean {
    const reason = describeError(error);
    return reason.startsWith('DNS lookup failed') || reason.startsWith('SSL') || reason.startsWith('Connection refused') || reason.startsWith('Homepage is not HTML');
}

const uniq = (values: Iterable<string>): string[] => [...new Set(values)];

/**
 * Builds site-level signals from per-page signals. Pure; exported for unit tests.
 */
export function aggregateSignals(input: {
    homepage: { finalUrl: string; status: number; responseTimeMs: number; signals: PageSignals };
    pages: readonly PageSignals[];
    brokenLinks: BrokenLink[];
    brokenLinksChecked: boolean;
    linksChecked: number;
    httpsFallbackReason: string | null;
    currentYear: number;
    inputDomain?: string;
    failedPages?: number;
}): SiteSignals {
    const { homepage, pages, currentYear } = input;
    const all = [homepage.signals, ...pages.filter((p) => p !== homepage.signals)];
    const home = homepage.signals;

    const bookingProviders = uniq(all.flatMap((p) => p.bookingProviders));
    const bookingPage = all.find((p) => p.bookingProviders.length > 0) ?? all.find((p) => p.hasBookingWidgetOnBookingPath);
    const contactPage = all.find((p) => p.hasContactForm);
    const quotePage = all.find((p) => p.hasQuoteForm);
    const chatProviders = uniq(all.flatMap((p) => p.chatProviders));
    const analyticsTools = uniq(all.flatMap((p) => p.analyticsTools));
    const phones = uniq(all.flatMap((p) => p.telLinks)).slice(0, 10);
    const emails = uniq(all.flatMap((p) => p.mailtoLinks)).slice(0, 10);

    const copyrightYear = home.copyrightYear ?? all.map((p) => p.copyrightYear).find((y): y is number => y !== null) ?? null;
    const platform = home.platform ?? all.map((p) => p.platform).find((p): p is string => p !== null) ?? 'Custom/Unknown';

    const analysisNotes: string[] = [];
    if (home.visibleTextLength < 150) {
        analysisNotes.push('Homepage has very little server-rendered text (likely JavaScript-rendered); form, booking and chat detection may be incomplete.');
    }
    if (home.htmlTruncated) analysisNotes.push('Homepage HTML exceeded 2 MB and was truncated before analysis.');
    const finalDomain = getRootDomain(new URL(homepage.finalUrl).hostname);
    if (input.inputDomain && finalDomain !== input.inputDomain) analysisNotes.push(`Input domain ${input.inputDomain} redirects to ${finalDomain}.`);
    if (input.failedPages) analysisNotes.push(`${input.failedPages} internal page(s) could not be fetched.`);

    return {
        isReachable: true,
        accessBlocked: false,
        httpStatus: homepage.status,
        finalUrl: homepage.finalUrl,
        usesHttps: homepage.finalUrl.toLowerCase().startsWith('https://'),
        responseTimeMs: homepage.responseTimeMs,
        errorMessage: null,
        httpsFallbackReason: input.httpsFallbackReason,
        hasMobileViewport: home.hasMobileViewport,
        hasOnlineBooking: bookingProviders.length > 0 || all.some((p) => p.hasBookingWidgetOnBookingPath),
        bookingProviders,
        bookingEvidence: bookingPage ? bookingPage.url : null,
        hasContactForm: Boolean(contactPage),
        contactFormEvidence: contactPage ? contactPage.url : null,
        hasQuoteForm: Boolean(quotePage),
        quoteFormEvidence: quotePage ? quotePage.url : null,
        hasLiveChat: chatProviders.length > 0,
        chatProviders,
        hasClickToCall: phones.length > 0,
        hasEmailLink: emails.length > 0,
        contactPhones: phones,
        contactEmails: emails,
        hasTitle: home.hasTitle,
        hasMetaDescription: home.hasMetaDescription,
        hasH1: home.hasH1,
        hasOpenGraph: home.hasOpenGraph,
        hasFavicon: home.hasFavicon,
        hasAnalytics: analyticsTools.length > 0,
        analyticsTools,
        copyrightYear,
        outdatedCopyright: copyrightYear !== null && copyrightYear < currentYear - 2,
        detectedPlatform: platform,
        pagesAnalyzed: all.length,
        analyzedPageUrls: all.map((p) => p.url),
        brokenLinksChecked: input.brokenLinksChecked,
        brokenLinks: input.brokenLinks,
        linksChecked: input.linksChecked,
        analysisNotes,
    };
}

/** Signals for a site whose homepage could not be analyzed. */
export function unreachableSignals(input: {
    finalUrl: string | null;
    status: number | null;
    error: string;
    blocked: boolean;
    responseTimeMs: number | null;
    httpsFallbackReason: string | null;
}): SiteSignals {
    return {
        isReachable: false,
        accessBlocked: input.blocked,
        httpStatus: input.status,
        finalUrl: input.finalUrl,
        usesHttps: null,
        responseTimeMs: input.responseTimeMs,
        errorMessage: input.error,
        httpsFallbackReason: input.httpsFallbackReason,
        hasMobileViewport: false,
        hasOnlineBooking: false,
        bookingProviders: [],
        bookingEvidence: null,
        hasContactForm: false,
        contactFormEvidence: null,
        hasQuoteForm: false,
        quoteFormEvidence: null,
        hasLiveChat: false,
        chatProviders: [],
        hasClickToCall: false,
        hasEmailLink: false,
        contactPhones: [],
        contactEmails: [],
        hasTitle: false,
        hasMetaDescription: false,
        hasH1: false,
        hasOpenGraph: false,
        hasFavicon: false,
        hasAnalytics: false,
        analyticsTools: [],
        copyrightYear: null,
        outdatedCopyright: false,
        detectedPlatform: 'Unknown',
        pagesAnalyzed: 0,
        analyzedPageUrls: [],
        brokenLinksChecked: false,
        brokenLinks: [],
        linksChecked: 0,
        analysisNotes: [],
    };
}

/** Flattens signals + score into the CSV-friendly dataset row. */
export function buildDatasetRow(target: SiteTarget, signals: SiteSignals, score: ScoreResult, analyzedAt: Date): DatasetOutput {
    return {
        inputUrl: target.inputUrl,
        finalUrl: signals.finalUrl,
        domain: signals.finalUrl ? getRootDomain(new URL(signals.finalUrl).hostname) : target.domain,
        opportunityScore: score.opportunityScore,
        priorityTier: score.priorityTier,
        pitchSummary: score.pitchSummary,
        isReachable: signals.isReachable,
        httpStatus: signals.httpStatus,
        errorMessage: signals.errorMessage,
        usesHttps: signals.usesHttps,
        responseTimeMs: signals.responseTimeMs,
        hasMobileViewport: signals.hasMobileViewport,
        hasOnlineBooking: signals.hasOnlineBooking,
        bookingProviders: signals.bookingProviders.join(', '),
        hasContactForm: signals.hasContactForm,
        hasQuoteForm: signals.hasQuoteForm,
        hasLiveChat: signals.hasLiveChat,
        chatProviders: signals.chatProviders.join(', '),
        hasClickToCall: signals.hasClickToCall,
        hasEmailLink: signals.hasEmailLink,
        contactPhones: signals.contactPhones.join(', '),
        contactEmails: signals.contactEmails.join(', '),
        brokenLinksCount: signals.brokenLinksChecked ? signals.brokenLinks.length : null,
        hasTitle: signals.hasTitle,
        hasMetaDescription: signals.hasMetaDescription,
        hasH1: signals.hasH1,
        hasOpenGraph: signals.hasOpenGraph,
        hasFavicon: signals.hasFavicon,
        hasAnalytics: signals.hasAnalytics,
        analyticsTools: signals.analyticsTools.join(', '),
        outdatedCopyright: signals.outdatedCopyright,
        copyrightYear: signals.copyrightYear,
        detectedPlatform: signals.detectedPlatform,
        pagesAnalyzed: signals.pagesAnalyzed,
        topIssues: score.topIssues,
        analyzedAt: analyzedAt.toISOString(),
        issues: score.issues,
        brokenLinks: signals.brokenLinks,
        analyzedPages: signals.analyzedPageUrls,
        analysisNotes: signals.analysisNotes.join(' '),
    };
}

export class SiteAnalyzer {
    private readonly options: AnalyzerOptions;
    private readonly sites = new Map<string, SiteState>();
    private readonly startTimes = new Map<string, number>();
    private readonly runNonce = randomUUID().slice(0, 8);
    private readonly crawler: CappedCheerioCrawler;
    private readonly linkFetcher: LinkFetcher;
    private readonly now: () => Date;
    private runPromise: Promise<unknown> | null = null;
    private siteCounter = 0;

    constructor(options: AnalyzerOptions) {
        this.options = options;
        this.now = options.now ?? (() => new Date());
        const proxy = options.proxyConfiguration;
        this.linkFetcher = options.linkFetcher ?? createGotFetcher(proxy ? async () => proxy.newUrl() : undefined);

        const requestConcurrency = Math.min(Math.max(options.maxConcurrency * 3, 3), 60);
        this.crawler = new CappedCheerioCrawler({
            proxyConfiguration: proxy,
            log: log.child({ prefix: 'Crawler', logger: new ConciseCrawlerLogger(log.getOptions().logger) }),
            keepAlive: true,
            // main.ts owns the run's status message ("Analyzed X/Y websites"); keep crawlee from overwriting it.
            statusMessageCallback: async () => undefined,
            maxConcurrency: requestConcurrency,
            minConcurrency: Math.min(options.maxConcurrency, 10),
            maxRequestRetries: 1,
            navigationTimeoutSecs: options.requestTimeoutSecs,
            requestHandlerTimeoutSecs: 30,
            useSessionPool: false,
            persistCookiesPerSession: false,
            retryOnBlocked: false,
            ignoreSslErrors: false,
            // We want to see 5xx responses ourselves (to report the exact status), not have them thrown.
            ignoreHttpErrorStatusCodes: Array.from({ length: 100 }, (_, i) => 500 + i),
            preNavigationHooks: [
                ({ request }) => {
                    this.startTimes.set(request.uniqueKey, Date.now());
                },
            ],
            requestHandler: async (ctx) => this.handlePage(ctx),
            errorHandler: async ({ request }, error) => {
                if (isNonRetryableNetworkError(error)) request.noRetry = true;
            },
            failedRequestHandler: async ({ request }, error) => this.handleFailed(request, error),
        });
    }

    /** Starts the shared crawler. Call once before `analyze()`. */
    start(): void {
        if (this.runPromise) return;
        this.runPromise = this.crawler.run().catch((error: unknown) => {
            log.exception(error as Error, 'Crawler stopped unexpectedly');
        });
    }

    /** Gracefully stops the crawler once all sites are finished. */
    async close(): Promise<void> {
        for (const site of this.sites.values()) this.finalize(site, 'Run is shutting down');
        this.crawler.stop('All websites processed.');
        if (this.runPromise) {
            const timeout = new Promise((resolve) => setTimeout(resolve, 15_000));
            await Promise.race([this.runPromise, timeout]);
            this.crawler.autoscaledPool?.abort().catch(() => undefined);
        }
        await this.crawler.teardown().catch(() => undefined);
    }

    /** Analyzes one website. Never rejects: unreachable sites resolve with an "unreachable" row. */
    analyze(target: SiteTarget): Promise<DatasetOutput> {
        return new Promise<DatasetOutput>((resolve) => {
            const id = `s${++this.siteCounter}`;
            const site: SiteState = {
                id,
                target,
                pending: 0,
                finalizing: false,
                // Only retry on www. for an apex host that failed DNS (never for subdomains, www hosts or IPs).
                triedWww: (() => {
                    const hostname = new URL(target.startUrl).hostname;
                    return hostname.startsWith('www.') || hostname !== target.domain || /^[\d.]+$/.test(hostname);
                })(),
                triedHttp: target.startUrl.startsWith('http:'),
                httpsFallbackReason: null,
                lastHomepageStatus: null,
                lastHomepageUrl: null,
                lastHomepageElapsed: null,
                homepage: null,
                siteDomain: target.domain,
                pages: [],
                failedPages: [],
                unreachable: null,
                watchdog: null,
                resolve,
            };
            this.sites.set(id, site);

            // Safety net: a single site can never hold the run hostage.
            const budgetMs =
                (this.options.requestTimeoutSecs * 1000 + 5_000) * (3 + this.options.maxPagesPerSite) +
                (this.options.checkBrokenLinks ? (this.options.requestTimeoutSecs * 1000 + 2_000) * 2 * Math.ceil(this.options.maxLinksToCheckPerSite / 5) : 0) +
                30_000;
            site.watchdog = setTimeout(() => this.finalize(site, `Analysis exceeded ${Math.round(budgetMs / 1000)} s safety limit`), budgetMs);
            site.watchdog.unref?.();

            void this.enqueue(site, target.startUrl, 'homepage');
        });
    }

    private async enqueue(site: SiteState, url: string, role: PageRole): Promise<void> {
        site.pending++;
        const userData: RequestUserData = { siteId: site.id, role };
        try {
            await this.crawler.addRequests([{ url, uniqueKey: `${this.runNonce}|${site.id}|${role}|${url}`, userData }]);
        } catch (error) {
            site.pending--;
            if (role === 'homepage') {
                site.unreachable = { status: null, error: `Could not schedule request: ${describeError(error)}`, blocked: false };
            }
            this.maybeFinalize(site);
        }
    }

    private getSite(userData: unknown): { site: SiteState; role: PageRole } | null {
        const data = userData as Partial<RequestUserData> | undefined;
        if (!data?.siteId) return null;
        const site = this.sites.get(data.siteId);
        if (!site || site.finalizing) return null;
        return { site, role: data.role === 'homepage' ? 'homepage' : 'page' };
    }

    private async handlePage(ctx: CheerioCrawlingContext): Promise<void> {
        const { request, response, body } = ctx;
        const found = this.getSite(request.userData);
        if (!found) return; // stale request (e.g. left in the queue from before a migration)
        const { site, role } = found;

        const started = this.startTimes.get(request.uniqueKey);
        this.startTimes.delete(request.uniqueKey);
        const elapsed = started ? Date.now() - started : null;
        const status = response.statusCode ?? 0;
        const finalUrl = request.loadedUrl ?? request.url;

        try {
            if (role === 'homepage') {
                site.lastHomepageStatus = status;
                site.lastHomepageUrl = finalUrl;
                site.lastHomepageElapsed = elapsed;
                if (status >= 500 && request.retryCount < 1) {
                    throw new Error(`Homepage returned HTTP ${status}; retrying once`);
                }
                if (status === 401 || status === 403 || status === 429) {
                    site.unreachable = { status, error: `HTTP ${status} (access denied to automated requests)`, blocked: true };
                    return;
                }
                if (status >= 400) {
                    site.unreachable = { status, error: `HTTP ${status}`, blocked: false };
                    return;
                }

                const html = typeof body === 'string' ? body : body.toString('utf8');
                const $ = cheerio.load(html);
                const signals = analyzePage({ url: finalUrl, html, $, headers: response.headers, htmlTruncated: Buffer.byteLength(html) >= MAX_HTML_BYTES - 4 }, this.now().getFullYear());
                site.homepage = { url: request.url, finalUrl, status, responseTimeMs: elapsed ?? 0, signals };
                site.siteDomain = getRootDomain(new URL(finalUrl).hostname);
                site.pages.push(signals);

                const extra = Math.max(0, this.options.maxPagesPerSite - 1);
                const candidates = selectCandidatePages(extractLinks($, finalUrl), finalUrl, site.siteDomain, extra, new Set([finalUrl, request.url]));
                for (const candidate of candidates) await this.enqueue(site, candidate.url, 'page');
                return;
            }

            // Internal page.
            if (status >= 400) {
                site.failedPages.push({ url: request.url, status, error: null });
                return;
            }
            if (!isSameSite(finalUrl, site.siteDomain)) return; // redirected off-site; not this business's page
            if (site.pages.some((p) => canonicalizeUrl(p.url) === canonicalizeUrl(finalUrl))) return; // redirected to an already-analyzed page
            const html = typeof body === 'string' ? body : body.toString('utf8');
            const $ = cheerio.load(html);
            site.pages.push(analyzePage({ url: finalUrl, html, $, headers: response.headers, htmlTruncated: Buffer.byteLength(html) >= MAX_HTML_BYTES - 4 }, this.now().getFullYear()));
        } catch (error) {
            // Let crawlee retry / route to failedRequestHandler; pending is decremented there.
            if (role === 'homepage' && status >= 500 && request.retryCount < 1) throw error;
            log.warning(`Failed to analyze ${request.url}: ${describeError(error)}`);
            if (role === 'homepage' && !site.homepage) site.unreachable = { status, error: `Could not parse homepage: ${describeError(error)}`, blocked: false };
        } finally {
            // Only decrement if this request is not going to be retried.
            const willRetry = role === 'homepage' && status >= 500 && request.retryCount < 1 && !site.unreachable && !site.homepage;
            if (!willRetry) {
                site.pending--;
                this.maybeFinalize(site);
            }
        }
    }

    private async handleFailed(request: { url: string; userData: unknown; uniqueKey: string }, error: Error): Promise<void> {
        this.startTimes.delete(request.uniqueKey);
        const found = this.getSite(request.userData);
        if (!found) return;
        const { site, role } = found;

        if (role === 'homepage') {
            const reason = describeError(error);
            const url = new URL(request.url);
            const lastStatus = site.lastHomepageStatus;

            if (lastStatus !== null && lastStatus >= 500) {
                site.unreachable = { status: lastStatus, error: `HTTP ${lastStatus}`, blocked: false };
            } else if (isDnsError(error) && !site.triedWww) {
                // Apex domain does not resolve; many small-business sites only exist on www.
                site.triedWww = true;
                url.hostname = `www.${url.hostname}`;
                await this.enqueue(site, url.toString(), 'homepage');
            } else if (!isDnsError(error) && url.protocol === 'https:' && !site.triedHttp) {
                // HTTPS failed (bad certificate, port 443 closed...): try plain HTTP, and record why.
                site.triedHttp = true;
                site.httpsFallbackReason = reason;
                url.protocol = 'http:';
                await this.enqueue(site, url.toString(), 'homepage');
            } else {
                const error2 = site.httpsFallbackReason && site.httpsFallbackReason !== reason ? `${reason} (HTTPS: ${site.httpsFallbackReason})` : reason;
                site.unreachable = { status: null, error: error2, blocked: false };
            }
        } else {
            site.failedPages.push({ url: request.url, status: null, error: describeError(error) });
        }
        site.pending--;
        this.maybeFinalize(site);
    }

    private maybeFinalize(site: SiteState): void {
        if (site.pending <= 0) this.finalize(site);
    }

    private finalize(site: SiteState, abortReason?: string): void {
        if (site.finalizing) return;
        site.finalizing = true;
        if (site.watchdog) clearTimeout(site.watchdog);
        this.sites.delete(site.id);

        void this.buildResult(site, abortReason)
            .catch((error: unknown) => {
                log.warning(`Result assembly failed for ${site.target.inputUrl}: ${describeError(error)}`);
                const signals = unreachableSignals({
                    finalUrl: site.lastHomepageUrl,
                    status: site.lastHomepageStatus,
                    error: `Internal analysis error: ${describeError(error)}`,
                    blocked: false,
                    responseTimeMs: site.lastHomepageElapsed,
                    httpsFallbackReason: site.httpsFallbackReason,
                });
                return buildDatasetRow(site.target, signals, scoreSite(signals), this.now());
            })
            .then((row) => site.resolve(row));
    }

    private async buildResult(site: SiteState, abortReason?: string): Promise<DatasetOutput> {
        const { target } = site;
        if (!site.homepage) {
            const failure = site.unreachable ?? { status: site.lastHomepageStatus, error: abortReason ?? 'No response from homepage', blocked: false };
            const signals = unreachableSignals({
                finalUrl: site.lastHomepageUrl ?? target.startUrl,
                status: failure.status,
                error: failure.error,
                blocked: failure.blocked,
                responseTimeMs: site.lastHomepageElapsed,
                httpsFallbackReason: site.httpsFallbackReason,
            });
            return buildDatasetRow(target, signals, scoreSite(signals), this.now());
        }

        const homepage = site.homepage;
        const brokenLinks: BrokenLink[] = [];
        let linksChecked = 0;
        const checkEnabled = this.options.checkBrokenLinks;

        if (checkEnabled) {
            // Internal pages we already fetched that came back 404/410/5xx are broken links found on the homepage.
            for (const failed of site.failedPages) {
                if (failed.status !== null && (failed.status === 404 || failed.status === 410 || failed.status >= 500)) {
                    brokenLinks.push({ url: failed.url, status: failed.status, foundOnPage: homepage.finalUrl });
                }
            }

            const crawled = new Set<string>([...site.pages.map((p) => p.url), ...site.failedPages.map((f) => f.url), homepage.url, homepage.finalUrl]);
            const candidates: LinkToCheck[] = [];
            for (const page of site.pages) {
                for (const link of page.links) {
                    candidates.push({ url: link, foundOnPage: page.url, internal: isSameSite(link, site.siteDomain) });
                }
            }
            const toCheck = selectLinksToCheck(candidates, this.options.maxLinksToCheckPerSite, crawled);
            if (toCheck.length > 0 && !abortReason) {
                const result = await checkLinks(toCheck, {
                    maxLinks: this.options.maxLinksToCheckPerSite,
                    timeoutMs: this.options.requestTimeoutSecs * 1000,
                    concurrency: 5,
                    fetcher: this.linkFetcher,
                });
                brokenLinks.push(...result.brokenLinks);
                linksChecked = result.checkedCount;
            }
        }

        const signals = aggregateSignals({
            homepage,
            pages: site.pages,
            brokenLinks,
            brokenLinksChecked: checkEnabled,
            linksChecked,
            httpsFallbackReason: site.httpsFallbackReason,
            currentYear: this.now().getFullYear(),
            inputDomain: target.domain,
            failedPages: site.failedPages.length,
        });
        return buildDatasetRow(target, signals, scoreSite(signals), this.now());
    }
}
