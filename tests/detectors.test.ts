import { describe, expect, it } from 'vitest';

import {
    analyzePage,
    buildResourceHaystack,
    collectText,
    countImages,
    detectForms,
    detectMobileViewport,
    detectPlatform,
    detectSeo,
    extractCopyrightYear,
    extractGtmIds,
    extractLinks,
    visibleText,
} from '../src/analyzers/detectors.js';
import { inline, load, page } from './helpers.js';

const YEAR = 2026;
const ctxOf = (html: string): { haystack: string; html: string } => ({ haystack: buildResourceHaystack(load(html)), html });

describe('analyzePage: modern, well-optimized site', () => {
    const signals = analyzePage(page('modern-site.html', 'https://acmeplumbing.com/'), YEAR);

    it('detects technical + SEO signals', () => {
        expect(signals).toMatchObject({
            kind: 'home',
            hasMobileViewport: true,
            hasTitle: true,
            title: 'Acme Plumbing | 24/7 Plumbers in Austin, TX',
            hasMetaDescription: true,
            hasH1: true,
            hasOpenGraph: true,
            hasFavicon: true,
            hasCanonicalTag: false,
            noindex: false,
        });
    });

    it('detects booking, chat, analytics, embedded forms and platform', () => {
        expect(signals.bookingProviders).toEqual(['Calendly']);
        expect(signals.chatProviders).toEqual(['Intercom']);
        expect(signals.analyticsProviders).toContain('Google Analytics 4');
        expect(signals.adPixels).toEqual([]);
        expect(signals.formProviders).toEqual(['Contact Form 7', 'Calendly Embed']);
        expect(signals.platform).toBe('WordPress');
    });

    it('detects a quote form but ignores the search form', () => {
        expect(signals.hasContactForm).toBe(true);
        expect(signals.hasQuoteForm).toBe(true);
    });

    it('extracts normalized phones and emails with their sources', () => {
        expect(signals.hasTelLink).toBe(true);
        expect(signals.hasMailtoLink).toBe(true);
        expect(signals.phones[0]).toEqual({ e164: '+15125550100', display: '+1 512 555 0100', source: 'tel', valid: true });
        expect(signals.emails).toEqual([{ email: 'hello@acmeplumbing.com', source: 'mailto' }]);
        expect(signals.country).toBe('US');
    });

    it('extracts the official Facebook page, reads the copyright year and finds links', () => {
        expect(signals.socialLinks).toEqual([{ network: 'facebook', url: 'https://www.facebook.com/acmeplumbing', source: 'link' }]);
        expect(signals.copyrightYear).toBe(2025);
        expect(signals.links).toContain('https://acmeplumbing.com/get-a-quote');
        expect(signals.links.some((l) => l.startsWith('tel:'))).toBe(false);
        expect(signals.visibleTextLength).toBeGreaterThan(150);
    });
});

describe('analyzePage: outdated site', () => {
    const signals = analyzePage(page('outdated-site.html', 'http://bobsroofing.com/'), YEAR);

    it('flags missing viewport / meta / h1 / og / favicon', () => {
        expect(signals).toMatchObject({ hasMobileViewport: false, hasTitle: true, hasMetaDescription: false, hasH1: false, hasOpenGraph: false, hasFavicon: false });
    });

    it('ignores newsletter-only forms and finds no booking, chat, analytics or pixels', () => {
        expect(signals.hasContactForm).toBe(false);
        expect(signals.hasQuoteForm).toBe(false);
        expect(signals.bookingProviders).toEqual([]);
        expect(signals.hasBookingWidgetOnBookingPath).toBe(false);
        expect(signals.chatProviders).toEqual([]);
        expect(signals.analyticsProviders).toEqual([]);
        expect(signals.adPixels).toEqual([]);
    });

    it('takes the latest year of a copyright range, detects Joomla and click-to-call', () => {
        expect(signals.copyrightYear).toBe(2017);
        expect(signals.platform).toBe('Joomla');
        expect(signals.hasTelLink).toBe(true);
        expect(signals.phones[0]?.display).toBe('+1 512 555 0199');
    });
});

describe('analyzePage: contact and booking pages', () => {
    it('detects a plain contact form that is not a quote form', () => {
        const s = analyzePage({ ...page('contact-page.html', 'https://example.com/contact'), kind: 'contact' }, YEAR);
        expect(s.kind).toBe('contact');
        expect(s.hasContactForm).toBe(true);
        expect(s.hasQuoteForm).toBe(false);
        expect(s.copyrightYear).toBeNull(); // JS-filled year must not be guessed
    });

    it('treats any lead form on a /quote page as a quote form and on a /request-demo page as a demo form', () => {
        expect(analyzePage(page('contact-page.html', 'https://example.com/free-estimate'), YEAR).hasQuoteForm).toBe(true);
        const demo = analyzePage(page('contact-page.html', 'https://example.io/request-demo'), YEAR);
        expect(demo.hasDemoForm).toBe(true);
    });

    it('detects an internal booking widget only on a booking path', () => {
        expect(analyzePage(page('booking-page.html', 'https://example.com/book-online'), YEAR).hasBookingWidgetOnBookingPath).toBe(true);
        expect(analyzePage(page('booking-page.html', 'https://example.com/our-work'), YEAR).hasBookingWidgetOnBookingPath).toBe(false);
    });
});

describe('analyzePage: hosted builders', () => {
    const s = analyzePage(page('hosted-builders.html', 'https://hairstudio.com/'), YEAR);

    it('detects Squarespace, its native form, Vagaro, Tawk.to and Clarity', () => {
        expect(s.platform).toBe('Squarespace');
        expect(s.formProviders).toEqual(['Squarespace Form']);
        expect(s.hasContactForm).toBe(true);
        expect(s.bookingProviders).toEqual(['Vagaro']);
        expect(s.chatProviders).toEqual(['Tawk.to']);
        expect(s.analyticsProviders).toEqual(['Microsoft Clarity']);
    });

    it('never detects providers from plain body copy, and finds "© Copyright 2019"', () => {
        expect(s.bookingProviders).not.toContain('Calendly');
        expect(s.copyrightYear).toBe(2019);
    });
});

describe('ad pixels', () => {
    const html = `<html><head>
        <script async src="https://www.googletagmanager.com/gtag/js?id=AW-123456789"></script>
        <script>gtag('config', 'AW-123456789'); gtag('event', 'conversion', {send_to: 'AW-123456789/abc'});</script>
        <script>!function(f,b,e,v,n,t,s){}(window, document,'script','https://connect.facebook.net/en_US/fbevents.js'); fbq('init', '1234567890'); fbq('track', 'PageView');</script>
        <script>!function (w, d, t) { w.TiktokAnalyticsObject=t; ttq.load('C4ABCDEF'); ttq.page(); }(window, document, 'ttq');</script>
        <script>_linkedin_partner_id = "1234567";</script><script src="https://snap.licdn.com/li.lms-analytics/insight.min.js"></script>
        <script>(function(w,d,t,r,u){ u="https://bat.bing.com/bat.js"; window.uetq = window.uetq || []; })(window,document,"script");</script>
        <script>!function(e){ e.pintrk = function(){}; }(window); pintrk('load', '2612345678901');</script>
        </head><body><noscript><img height="1" width="1" src="https://www.facebook.com/tr?id=1234567890&ev=PageView&noscript=1"/></noscript>
        <p>We run Google Ads and TikTok campaigns for clients.</p></body></html>`;

    it('detects Google Ads, Meta, TikTok, LinkedIn, Microsoft Ads and Pinterest pixels in canonical order', () => {
        expect(analyzePage(inline(html), YEAR).adPixels).toEqual(['Google Ads', 'Meta Pixel', 'TikTok Pixel', 'LinkedIn Insight Tag', 'Microsoft Ads (UET)', 'Pinterest Tag']);
    });

    it('does not treat body copy that mentions ad platforms as pixels', () => {
        expect(analyzePage(inline('<html><body><h1>We manage Google Ads, Meta and TikTok ads</h1><p>fbq is a function name.</p></body></html>'), YEAR).adPixels).toEqual([]);
    });

    it('finds Google Tag Manager container IDs', () => {
        const haystack = buildResourceHaystack(load(`<script>(function(w,d,s,l,i){})(window,document,'script','dataLayer','GTM-ABC1234');</script>
            <noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-ABC1234"></iframe></noscript>`));
        expect(extractGtmIds(haystack)).toEqual(['GTM-ABC1234']);
    });
});

describe('technical SEO detectors', () => {
    it('reads canonical, meta-robots noindex and X-Robots-Tag', () => {
        const $ = load('<link rel="canonical" href="https://acme.com/"><meta name="robots" content="noindex, follow">');
        expect(detectSeo($)).toMatchObject({ hasCanonicalTag: true, noindex: true });
        expect(detectSeo(load('<p>x</p>'), { 'x-robots-tag': 'noindex' }).noindex).toBe(true);
        expect(detectSeo(load('<p>x</p>'), { 'x-robots-tag': 'otherbot: noindex' }).noindex).toBe(false);
        expect(detectSeo(load('<link rel="canonical" href="">')).hasCanonicalTag).toBe(false);
    });

    it('counts images missing alt text, ignoring tracking pixels and empty decorative tags', () => {
        const $ = load(`
            <img src="/hero.jpg" alt="Hero"><img src="/team.jpg"><img data-src="/lazy.jpg"><img src="/deco.png" alt="">
            <img src="/icon.svg" aria-hidden="true"><img src=""><img>
            <img src="https://www.facebook.com/tr?id=1&ev=PageView" width="1" height="1"><img src="/spacer.gif" width="1" height="1">
            <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">`);
        expect(countImages($)).toEqual({ total: 5, missingAlt: 2 });
    });

    it('requires width=device-width in the viewport', () => {
        expect(detectMobileViewport(load('<meta name="viewport" content="width=1024">'))).toBe(false);
        expect(detectMobileViewport(load('<meta name="Viewport" content="initial-scale=1, width = device-width">'))).toBe(true);
    });

    it('treats empty title / description / h1 as missing', () => {
        expect(detectSeo(load('<title> </title><meta name="description" content=""><h1>  </h1>'))).toMatchObject({ hasTitle: false, hasMetaDescription: false, hasH1: false });
        expect(detectSeo(load('<h1><img src="logo.png" alt="Acme"></h1>')).hasH1).toBe(true);
    });

    it('reads og:site_name and the html lang region', () => {
        expect(detectSeo(load('<html lang="en-GB"><head><meta property="og:site_name" content="Acme Ltd"></head></html>'))).toMatchObject({ ogSiteName: 'Acme Ltd', htmlLang: 'en-GB' });
    });
});

describe('forms', () => {
    it('ignores login and search forms', () => {
        const html = `<form><input type="email" name="email"><input type="password" name="pw"><input name="x"></form>
            <form action="/search"><input name="q"><input name="email"><textarea></textarea></form>`;
        expect(detectForms(load(html), 'https://a.com/', ctxOf(html)).hasContactForm).toBe(false);
    });

    it('detects quote keywords from the nearest heading', () => {
        const html = `<section><h2>Get Your Free Estimate</h2><div><form><input name="name"><input type="tel" name="phone"><input name="zip"></form></div></section>`;
        const forms = detectForms(load(html), 'https://a.com/', ctxOf(html));
        expect(forms).toMatchObject({ hasContactForm: true, hasQuoteForm: true });
    });

    it('detects demo forms for B2B sites', () => {
        const html = `<section><h2>Request a demo</h2><form><input name="name"><input type="email" name="work_email"><input name="company"></form></section>`;
        expect(detectForms(load(html), 'https://saas.io/', ctxOf(html))).toMatchObject({ hasContactForm: true, hasDemoForm: true, hasQuoteForm: false });
    });
});

describe('text and freshness helpers', () => {
    it('separates adjacent elements so emails and words never fuse', () => {
        const text = visibleText(load('<body><a href="mailto:info@acme.com">info@acme.com</a><a href="/p">Privacy</a><script>var x="hidden@acme.com"</script></body>'));
        expect(text).toContain('info@acme.com Privacy');
        expect(text).not.toContain('hidden@acme.com');
        expect(collectText([], 10)).toBe('');
    });

    it('ignores future and implausible copyright years', () => {
        expect(extractCopyrightYear(load('<footer>© 2099 Foo. Est. 1850</footer>'), YEAR)).toBeNull();
        expect(extractCopyrightYear(load('<body><p>Founded 2001</p><footer>All rights reserved</footer></body>'), YEAR)).toBeNull();
    });

    it('detects platforms from headers and generator tags', () => {
        expect(detectPlatform(load('<p>hi</p>'), '<p>hi</p>', { 'x-shopify-stage': 'production' })).toBe('Shopify');
        const wix = '<meta name="generator" content="Wix.com Website Builder">';
        expect(detectPlatform(load(wix), wix)).toBe('Wix');
        expect(detectPlatform(load('<p>plain</p>'), '<p>plain</p>')).toBeNull();
    });

    it('honours <base href> when resolving links', () => {
        const links = extractLinks(load('<base href="https://cdn.acme.com/en/"><a href="contact">Contact</a>'), 'https://acme.com/');
        expect(links).toEqual([{ href: 'https://cdn.acme.com/en/contact', text: 'Contact' }]);
    });
});
