/**
 * Shared, strictly-typed contracts for Website Opportunity Finder.
 */

/** A single source entry from the Apify `requestListSources` editor. */
export interface StartUrlSource {
    url?: string;
    requestsFromUrl?: string;
    [key: string]: unknown;
}

/** Proxy configuration object produced by the Apify `proxy` editor. */
export interface ProxyInput {
    useApifyProxy?: boolean;
    apifyProxyGroups?: string[];
    apifyProxyCountry?: string;
    proxyUrls?: string[];
}

/** Raw Actor input as received from Apify (all fields optional, validated later). */
export interface RawInput {
    websites?: unknown;
    startUrls?: unknown;
    maxPagesPerSite?: unknown;
    checkBrokenLinks?: unknown;
    maxLinksToCheckPerSite?: unknown;
    requestTimeoutSecs?: unknown;
    maxConcurrency?: unknown;
    proxyConfiguration?: unknown;
}

/** Validated, defaulted Actor input. */
export interface Input {
    websites: string[];
    startUrls: StartUrlSource[];
    maxPagesPerSite: number;
    checkBrokenLinks: boolean;
    maxLinksToCheckPerSite: number;
    requestTimeoutSecs: number;
    maxConcurrency: number;
    proxyConfiguration?: ProxyInput;
}

/** One website queued for analysis after normalization + deduplication. */
export interface SiteTarget {
    /** Exactly what the user typed / supplied. */
    inputUrl: string;
    /** Normalized absolute start URL (scheme added if missing). */
    startUrl: string;
    /** Registrable root domain (e.g. `example.co.uk`), used for dedupe and scoping. */
    domain: string;
    /** True if the user did not specify a scheme (we may fall back from https to http). */
    schemeWasInferred: boolean;
}

/** Category used to prioritise internal pages. Lower index = higher priority. */
export type PageCategory = 'contact' | 'quote' | 'booking' | 'services' | 'about';

export interface CandidatePage {
    url: string;
    category: PageCategory;
    anchorText: string;
}

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';

/** A single observable, evidence-backed finding. */
export interface Issue {
    code: IssueCode;
    severity: Severity;
    title: string;
    /** Exact URL, missing element or HTTP status that proves the issue. */
    evidence: string;
    /** Points this issue contributed to the Opportunity Score. */
    points: number;
}

export type IssueCode =
    | 'SITE_UNREACHABLE'
    | 'ACCESS_BLOCKED'
    | 'NO_HTTPS'
    | 'NO_MOBILE_VIEWPORT'
    | 'NO_QUOTE_FORM'
    | 'NO_CONTACT_FORM'
    | 'NO_ONLINE_BOOKING'
    | 'BROKEN_LINKS'
    | 'SLOW_RESPONSE'
    | 'OUTDATED_COPYRIGHT'
    | 'MISSING_TITLE'
    | 'MISSING_META_DESCRIPTION'
    | 'MISSING_H1'
    | 'NO_ANALYTICS';

export type BrokenLinkStatus = number | 'DNS_FAILURE' | 'CONNECTION_REFUSED';

export interface BrokenLink {
    url: string;
    status: BrokenLinkStatus;
    foundOnPage: string;
}

/** Signals observed on a single HTML page. Produced by pure detector functions. */
export interface PageSignals {
    url: string;
    hasMobileViewport: boolean;
    hasTitle: boolean;
    title: string | null;
    hasMetaDescription: boolean;
    hasH1: boolean;
    hasOpenGraph: boolean;
    hasFavicon: boolean;
    bookingProviders: string[];
    hasBookingWidgetOnBookingPath: boolean;
    hasContactForm: boolean;
    hasQuoteForm: boolean;
    formProviders: string[];
    chatProviders: string[];
    analyticsTools: string[];
    telLinks: string[];
    mailtoLinks: string[];
    copyrightYear: number | null;
    platform: string | null;
    links: string[];
    /** Characters of visible body text (low values suggest a JavaScript-rendered page). */
    visibleTextLength: number;
    htmlTruncated: boolean;
}

/** Aggregated, site-level signals across all crawled pages. */
export interface SiteSignals {
    isReachable: boolean;
    /** True if the homepage answered but refused automated access (401/403/429). */
    accessBlocked: boolean;
    httpStatus: number | null;
    finalUrl: string | null;
    usesHttps: boolean | null;
    responseTimeMs: number | null;
    errorMessage: string | null;
    /** Error from the initial HTTPS attempt if we had to fall back to plain HTTP. */
    httpsFallbackReason: string | null;
    hasMobileViewport: boolean;
    hasOnlineBooking: boolean;
    bookingProviders: string[];
    bookingEvidence: string | null;
    hasContactForm: boolean;
    contactFormEvidence: string | null;
    hasQuoteForm: boolean;
    quoteFormEvidence: string | null;
    hasLiveChat: boolean;
    chatProviders: string[];
    hasClickToCall: boolean;
    hasEmailLink: boolean;
    contactPhones: string[];
    contactEmails: string[];
    hasTitle: boolean;
    hasMetaDescription: boolean;
    hasH1: boolean;
    hasOpenGraph: boolean;
    hasFavicon: boolean;
    hasAnalytics: boolean;
    analyticsTools: string[];
    copyrightYear: number | null;
    outdatedCopyright: boolean;
    detectedPlatform: string;
    pagesAnalyzed: number;
    analyzedPageUrls: string[];
    brokenLinksChecked: boolean;
    brokenLinks: BrokenLink[];
    linksChecked: number;
    /** Caveats about the analysis itself (never scored). */
    analysisNotes: string[];
}

export type PriorityTier = 'High' | 'Medium' | 'Low';

export interface ScoreResult {
    opportunityScore: number;
    priorityTier: PriorityTier;
    pitchSummary: string;
    issues: Issue[];
    topIssues: string;
}

/** One flat, CSV-friendly row pushed to the dataset per website. */
export interface DatasetOutput {
    inputUrl: string;
    finalUrl: string | null;
    domain: string;
    opportunityScore: number;
    priorityTier: PriorityTier;
    pitchSummary: string;
    isReachable: boolean;
    httpStatus: number | null;
    errorMessage: string | null;
    usesHttps: boolean | null;
    responseTimeMs: number | null;
    hasMobileViewport: boolean;
    hasOnlineBooking: boolean;
    bookingProviders: string;
    hasContactForm: boolean;
    hasQuoteForm: boolean;
    hasLiveChat: boolean;
    chatProviders: string;
    hasClickToCall: boolean;
    hasEmailLink: boolean;
    contactPhones: string;
    contactEmails: string;
    brokenLinksCount: number | null;
    hasTitle: boolean;
    hasMetaDescription: boolean;
    hasH1: boolean;
    hasOpenGraph: boolean;
    hasFavicon: boolean;
    hasAnalytics: boolean;
    analyticsTools: string;
    outdatedCopyright: boolean;
    copyrightYear: number | null;
    detectedPlatform: string;
    pagesAnalyzed: number;
    topIssues: string;
    analyzedAt: string;
    issues: Issue[];
    brokenLinks: BrokenLink[];
    analyzedPages: string[];
    analysisNotes: string;
}
