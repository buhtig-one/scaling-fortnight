import { describe, expect, it } from 'vitest';

import {
    analyzePage,
    buildResourceHaystack,
    detectForms,
    detectMobileViewport,
    detectPlatform,
    detectSeo,
    extractContactLinks,
    extractCopyrightYear,
    extractLinks,
} from '../src/analyzers/detectors.js';
import { load, page } from './helpers.js';

const YEAR = 2026;

describe('analyzePage: modern, well-optimized site', () => {
    const signals = analyzePage(page('modern-site.html', 'https://acmeplumbing.com/'), YEAR);

    it('detects technical + SEO signals', () => {
        expect(signals.hasMobileViewport).toBe(true);
        expect(signals.hasTitle).toBe(true);
        expect(signals.title).toBe('Acme Plumbing | 24/7 Plumbers in Austin, TX');
        expect(signals.hasMetaDescription).toBe(true);
        expect(signals.hasH1).toBe(true);
        expect(signals.hasOpenGraph).toBe(true);
        expect(signals.hasFavicon).toBe(true);
    });

    it('detects booking, chat, analytics and platform from embeds', () => {
        expect(signals.bookingProviders).toEqual(['Calendly']);
        expect(signals.chatProviders).toEqual(['Intercom']);
        expect(signals.analyticsTools).toContain('Google Analytics 4');
        expect(signals.platform).toBe('WordPress');
    });

    it('detects a quote form but ignores the search form', () => {
        expect(signals.hasContactForm).toBe(true);
        expect(signals.hasQuoteForm).toBe(true);
    });

    it('extracts normalized tel: and mailto: targets', () => {
        expect(signals.telLinks).toEqual(['+15125550100']);
        expect(signals.mailtoLinks).toEqual(['hello@acmeplumbing.com']);
    });

    it('reads the current copyright year', () => {
        expect(signals.copyrightYear).toBe(2025);
    });

    it('returns absolute navigational links only', () => {
        expect(signals.links).toContain('https://acmeplumbing.com/get-a-quote');
        expect(signals.links).toContain('https://www.facebook.com/acmeplumbing');
        expect(signals.links.some((l) => l.startsWith('tel:'))).toBe(false);
    });

    it('reports a substantial amount of server-rendered text', () => {
        expect(signals.visibleTextLength).toBeGreaterThan(150);
    });
});

describe('analyzePage: outdated site', () => {
    const signals = analyzePage(page('outdated-site.html', 'http://bobsroofing.com/'), YEAR);

    it('flags missing viewport / meta / h1 / og / favicon', () => {
        expect(signals.hasMobileViewport).toBe(false);
        expect(signals.hasTitle).toBe(true);
        expect(signals.hasMetaDescription).toBe(false);
        expect(signals.hasH1).toBe(false);
        expect(signals.hasOpenGraph).toBe(false);
        expect(signals.hasFavicon).toBe(false);
    });

    it('ignores newsletter-only forms', () => {
        expect(signals.hasContactForm).toBe(false);
        expect(signals.hasQuoteForm).toBe(false);
    });

    it('finds no booking, chat or analytics', () => {
        expect(signals.bookingProviders).toEqual([]);
        expect(signals.hasBookingWidgetOnBookingPath).toBe(false);
        expect(signals.chatProviders).toEqual([]);
        expect(signals.analyticsTools).toEqual([]);
    });

    it('takes the latest year of a copyright range and detects Joomla', () => {
        expect(signals.copyrightYear).toBe(2017);
        expect(signals.platform).toBe('Joomla');
    });

    it('still finds click-to-call', () => {
        expect(signals.telLinks).toEqual(['5125550199']);
    });
});

describe('analyzePage: contact and booking pages', () => {
    it('detects a plain contact form that is not a quote form', () => {
        const s = analyzePage(page('contact-page.html', 'https://example.com/contact'), YEAR);
        expect(s.hasContactForm).toBe(true);
        expect(s.hasQuoteForm).toBe(false);
        // JS-filled year must not be guessed.
        expect(s.copyrightYear).toBeNull();
    });

    it('treats any lead form on a /quote page as a quote form', () => {
        const s = analyzePage(page('contact-page.html', 'https://example.com/free-estimate'), YEAR);
        expect(s.hasQuoteForm).toBe(true);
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
        expect(s.analyticsTools).toEqual(['Microsoft Clarity']);
    });

    it('never detects providers from plain body copy', () => {
        expect(s.bookingProviders).not.toContain('Calendly');
    });

    it('finds "© Copyright 2019"', () => {
        expect(s.copyrightYear).toBe(2019);
    });
});

describe('individual detectors', () => {
    it('requires width=device-width in the viewport', () => {
        expect(detectMobileViewport(load('<meta name="viewport" content="width=1024">'))).toBe(false);
        expect(detectMobileViewport(load('<meta name="Viewport" content="initial-scale=1, width = device-width">'))).toBe(true);
    });

    it('treats empty title / description / h1 as missing', () => {
        const seo = detectSeo(load('<title> </title><meta name="description" content=""><h1>  </h1>'));
        expect(seo).toMatchObject({ hasTitle: false, hasMetaDescription: false, hasH1: false });
        expect(detectSeo(load('<h1><img src="logo.png" alt="Acme"></h1>')).hasH1).toBe(true);
    });

    it('ignores login and search forms', () => {
        const $ = load(`
            <form><input type="email" name="email"><input type="password" name="pw"><input name="x"></form>
            <form action="/search"><input name="q"><input name="email"><textarea></textarea></form>`);
        expect(detectForms($, 'https://a.com/', '').hasContactForm).toBe(false);
    });

    it('detects quote keywords from the nearest heading', () => {
        const $ = load(`<section><h2>Get Your Free Estimate</h2><div><form>
            <input name="name"><input type="tel" name="phone"><input name="zip"></form></div></section>`);
        const forms = detectForms($, 'https://a.com/', '');
        expect(forms.hasContactForm).toBe(true);
        expect(forms.hasQuoteForm).toBe(true);
    });

    it('detects embedded form tools (HubSpot) as a contact form', () => {
        const html = '<script src="//js.hsforms.net/forms/embed/v2.js"></script><script>hbspt.forms.create({portalId:"1"})</script>';
        const $ = load(html);
        const forms = detectForms($, 'https://a.com/', buildResourceHaystack($, html));
        expect(forms.formProviders).toEqual(['HubSpot Form']);
        expect(forms.hasContactForm).toBe(true);
    });

    it('drops malformed tel/mailto values', () => {
        const c = extractContactLinks(load('<a href="tel:123">x</a><a href="mailto:not-an-email">y</a><a href="mailto:a@b.co,c@d.com">z</a>'));
        expect(c.phones).toEqual([]);
        expect(c.emails).toEqual(['a@b.co', 'c@d.com']);
    });

    it('ignores future and implausible years', () => {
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
