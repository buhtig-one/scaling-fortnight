/**
 * Deterministic, transparent Opportunity Score (0-100).
 * Every point awarded is tied to an Issue carrying the exact evidence behind it.
 */
import type { Issue, IssueCode, PriorityTier, ScoreResult, Severity, SiteSignals } from '../types.js';

export const WEIGHTS = {
    SITE_UNREACHABLE: 35,
    NO_HTTPS: 20,
    NO_MOBILE_VIEWPORT: 20,
    NO_QUOTE_FORM: 15,
    NO_CONTACT_FORM: 15,
    NO_ONLINE_BOOKING: 15,
    BROKEN_LINKS: 10,
    BROKEN_LINKS_MANY: 15,
    SLOW_RESPONSE: 10,
    OUTDATED_COPYRIGHT: 10,
    SEO_TAG: 5,
    SEO_TAG_MAX: 10,
    NO_ANALYTICS: 5,
} as const;

export const SLOW_RESPONSE_MS = 3_000;
export const MANY_BROKEN_LINKS = 3;

export function tierForScore(score: number): PriorityTier {
    if (score >= 70) return 'High';
    if (score >= 40) return 'Medium';
    return 'Low';
}

interface IssueDraft {
    code: IssueCode;
    severity: Severity;
    title: string;
    evidence: string;
    points: number;
    /** Short phrase used in the pitch sentence. */
    phrase: string;
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

function pagesList(signals: SiteSignals): string {
    const urls = signals.analyzedPageUrls.slice(0, 5);
    const more = signals.analyzedPageUrls.length - urls.length;
    return `${urls.join(', ')}${more > 0 ? ` (+${more} more)` : ''}`;
}

function collectIssues(signals: SiteSignals): IssueDraft[] {
    const issues: IssueDraft[] = [];

    if (signals.accessBlocked) {
        issues.push({
            code: 'ACCESS_BLOCKED',
            severity: 'info',
            title: 'Homepage blocked automated access',
            evidence: `Homepage returned HTTP ${signals.httpStatus ?? 'error'}${signals.finalUrl ? ` at ${signals.finalUrl}` : ''}. Not scored as down; retry with a residential proxy or review manually.`,
            points: 0,
            phrase: `homepage blocked automated access (HTTP ${signals.httpStatus ?? 'error'})`,
        });
        return issues;
    }

    if (!signals.isReachable) {
        const reason = signals.httpStatus ? `HTTP ${signals.httpStatus}` : (signals.errorMessage ?? 'no response');
        issues.push({
            code: 'SITE_UNREACHABLE',
            severity: 'critical',
            title: 'Website unreachable / down',
            evidence: `Homepage ${signals.finalUrl ?? ''} failed: ${reason}${signals.httpStatus && signals.errorMessage ? ` (${signals.errorMessage})` : ''}`.replace(/\s+/g, ' '),
            points: WEIGHTS.SITE_UNREACHABLE,
            phrase: `homepage is unreachable (${reason})`,
        });
        return issues;
    }

    if (signals.usesHttps === false) {
        issues.push({
            code: 'NO_HTTPS',
            severity: 'high',
            title: 'Not using HTTPS',
            evidence: `Final URL is ${signals.finalUrl}${signals.httpsFallbackReason ? `; HTTPS attempt failed: ${signals.httpsFallbackReason}` : ''}`,
            points: WEIGHTS.NO_HTTPS,
            phrase: 'missing HTTPS',
        });
    }

    if (!signals.hasMobileViewport) {
        issues.push({
            code: 'NO_MOBILE_VIEWPORT',
            severity: 'high',
            title: 'No mobile viewport tag',
            evidence: `No <meta name="viewport" content="width=device-width"> on ${signals.finalUrl}`,
            points: WEIGHTS.NO_MOBILE_VIEWPORT,
            phrase: 'no mobile viewport tag',
        });
    }

    if (!signals.hasQuoteForm) {
        issues.push({
            code: 'NO_QUOTE_FORM',
            severity: 'medium',
            title: 'No quote / estimate form',
            evidence: `No form mentioning quote/estimate/consultation found on ${plural(signals.pagesAnalyzed, 'analyzed page')}: ${pagesList(signals)}`,
            points: WEIGHTS.NO_QUOTE_FORM,
            phrase: 'no quote form',
        });
    }

    if (!signals.hasContactForm) {
        issues.push({
            code: 'NO_CONTACT_FORM',
            severity: 'high',
            title: 'No contact form',
            evidence: `No lead-capture <form> (email/phone + message) or embedded form tool found on ${plural(signals.pagesAnalyzed, 'analyzed page')}: ${pagesList(signals)}`,
            points: WEIGHTS.NO_CONTACT_FORM,
            phrase: 'no contact form',
        });
    }

    if (!signals.hasOnlineBooking) {
        issues.push({
            code: 'NO_ONLINE_BOOKING',
            severity: 'medium',
            title: 'No online booking',
            evidence: `No scheduling tool (Calendly, Acuity, ServiceTitan, Housecall Pro, Jobber, etc.) or booking widget found on ${plural(signals.pagesAnalyzed, 'analyzed page')}`,
            points: WEIGHTS.NO_ONLINE_BOOKING,
            phrase: 'no online booking',
        });
    }

    const brokenCount = signals.brokenLinks.length;
    if (signals.brokenLinksChecked && brokenCount > 0) {
        const sample = signals.brokenLinks
            .slice(0, 3)
            .map((b) => `${b.url} (${b.status})`)
            .join(', ');
        issues.push({
            code: 'BROKEN_LINKS',
            severity: brokenCount >= MANY_BROKEN_LINKS ? 'high' : 'medium',
            title: `${plural(brokenCount, 'broken link')} found`,
            evidence: `${sample}${brokenCount > 3 ? ` (+${brokenCount - 3} more)` : ''}`,
            points: brokenCount >= MANY_BROKEN_LINKS ? WEIGHTS.BROKEN_LINKS_MANY : WEIGHTS.BROKEN_LINKS,
            phrase: `${plural(brokenCount, 'broken link')} found`,
        });
    }

    if (signals.responseTimeMs !== null && signals.responseTimeMs > SLOW_RESPONSE_MS) {
        const secs = (signals.responseTimeMs / 1000).toFixed(1);
        issues.push({
            code: 'SLOW_RESPONSE',
            severity: 'medium',
            title: 'Slow homepage response',
            evidence: `Homepage HTML took ${signals.responseTimeMs} ms to load (threshold ${SLOW_RESPONSE_MS} ms)`,
            points: WEIGHTS.SLOW_RESPONSE,
            phrase: `slow homepage (${secs}s)`,
        });
    }

    if (signals.outdatedCopyright && signals.copyrightYear !== null) {
        issues.push({
            code: 'OUTDATED_COPYRIGHT',
            severity: 'low',
            title: 'Outdated footer copyright',
            evidence: `Footer shows © ${signals.copyrightYear}`,
            points: WEIGHTS.OUTDATED_COPYRIGHT,
            phrase: `outdated © ${signals.copyrightYear} footer`,
        });
    }

    let seoPoints = 0;
    const seoIssue = (code: IssueCode, title: string, evidence: string, phrase: string): void => {
        const points = Math.min(WEIGHTS.SEO_TAG, WEIGHTS.SEO_TAG_MAX - seoPoints);
        seoPoints += points;
        issues.push({ code, severity: 'low', title, evidence, points, phrase });
    };
    if (!signals.hasTitle) seoIssue('MISSING_TITLE', 'Missing page title', `Empty or missing <title> on ${signals.finalUrl}`, 'missing page title');
    if (!signals.hasMetaDescription) {
        seoIssue('MISSING_META_DESCRIPTION', 'Missing meta description', `No <meta name="description"> on ${signals.finalUrl}`, 'missing meta description');
    }
    if (!signals.hasH1) seoIssue('MISSING_H1', 'Missing H1 heading', `No non-empty <h1> on ${signals.finalUrl}`, 'missing H1');

    if (!signals.hasAnalytics) {
        issues.push({
            code: 'NO_ANALYTICS',
            severity: 'low',
            title: 'No analytics / tracking detected',
            evidence: `No GA4, Google Tag Manager, Meta Pixel, Clarity or similar tag found on ${plural(signals.pagesAnalyzed, 'analyzed page')}`,
            points: WEIGHTS.NO_ANALYTICS,
            phrase: 'no analytics tracking',
        });
    }

    return issues;
}

function joinPhrases(phrases: string[]): string {
    if (phrases.length <= 1) return phrases.join('');
    if (phrases.length === 2) return `${phrases[0]} and ${phrases[1]}`;
    return `${phrases.slice(0, -1).join(', ')}, and ${phrases[phrases.length - 1]}`;
}

function leadAngle(codes: ReadonlySet<IssueCode>): string {
    if (codes.has('NO_HTTPS') || codes.has('NO_MOBILE_VIEWPORT') || codes.has('OUTDATED_COPYRIGHT')) return 'redesign/CRO';
    if (codes.has('NO_CONTACT_FORM') || codes.has('NO_QUOTE_FORM') || codes.has('NO_ONLINE_BOOKING')) return 'CRO/conversion';
    if (codes.has('BROKEN_LINKS') || codes.has('SLOW_RESPONSE')) return 'technical-fix';
    return 'SEO/analytics';
}

/** Builds the one-sentence, fact-only pitch summary from the scored issues. */
export function buildPitchSummary(issues: readonly IssueDraft[], tier: PriorityTier, pagesAnalyzed: number): string {
    const blocked = issues.find((i) => i.code === 'ACCESS_BLOCKED');
    if (blocked) return `Could not audit: ${blocked.phrase}; review manually or retry with a residential proxy.`;

    const down = issues.find((i) => i.code === 'SITE_UNREACHABLE');
    if (down) return `${tier}-priority site-recovery lead: ${down.phrase}.`;

    const ranked = issues.filter((i) => i.points > 0);
    if (ranked.length === 0) {
        return `${tier}-priority: no major observable gaps found across ${plural(pagesAnalyzed, 'analyzed page')}.`;
    }

    const sorted = [...ranked].sort((a, b) => b.points - a.points);
    const phrases: string[] = [];
    const codes = new Set(sorted.map((i) => i.code));
    for (const issue of sorted) {
        if (issue.code === 'NO_QUOTE_FORM' && codes.has('NO_CONTACT_FORM')) continue; // merged below
        if (issue.code === 'NO_CONTACT_FORM' && codes.has('NO_QUOTE_FORM')) {
            phrases.push('no contact or quote form');
            continue;
        }
        phrases.push(issue.phrase);
    }
    return `${tier}-priority ${leadAngle(codes)} lead: ${joinPhrases(phrases.slice(0, 5))}.`;
}

/** Scores aggregated site signals. Pure and deterministic. */
export function scoreSite(signals: SiteSignals): ScoreResult {
    const drafts = collectIssues(signals);
    const raw = drafts.reduce((sum, i) => sum + i.points, 0);
    const opportunityScore = Math.max(0, Math.min(100, raw));
    const priorityTier = tierForScore(opportunityScore);
    const pitchSummary = buildPitchSummary(drafts, priorityTier, signals.pagesAnalyzed);

    const issues: Issue[] = drafts.map(({ code, severity, title, evidence, points }) => ({ code, severity, title, evidence, points }));
    const topIssues = [...drafts]
        .sort((a, b) => b.points - a.points)
        .map((i) => i.title)
        .join('; ');

    return { opportunityScore, priorityTier, pitchSummary, issues, topIssues };
}
