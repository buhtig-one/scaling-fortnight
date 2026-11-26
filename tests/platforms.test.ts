import { describe, expect, it } from 'vitest';

import { analyzePage, detectPlatform, detectTechStack } from '../src/analyzers/detectors.js';
import { inline, load } from './helpers.js';

const YEAR = 2026;
const platformOf = (html: string, headers: Record<string, string> = {}): string | null => detectPlatform(load(html), html, headers);

describe('platform detection (headers + generator + markup)', () => {
    it('detects HubSpot CMS from x-hs-* headers alone (the hubspot.com case)', () => {
        expect(platformOf('<html><body><h1>Grow better</h1></body></html>', { 'x-hs-content-group-id': '123456', 'x-hs-hub-id': '53' })).toBe('HubSpot CMS');
    });

    it('detects HubSpot CMS from its generator tag or template markup', () => {
        expect(platformOf('<meta name="generator" content="HubSpot">')).toBe('HubSpot CMS');
        expect(platformOf('<div class="hs_cos_wrapper hs_cos_wrapper_widget">x</div>')).toBe('HubSpot CMS');
    });

    it('does NOT call a site HubSpot CMS just because it loads the HubSpot tracking script', () => {
        expect(platformOf('<script id="hs-script-loader" src="//js.hs-scripts.com/123.js"></script>')).toBeNull();
    });

    it('detects Shopify from headers or theme markup, but not from a buy-button embed', () => {
        expect(platformOf('<p>store</p>', { 'x-shopify-stage': 'production' })).toBe('Shopify');
        expect(platformOf('<p>store</p>', { 'powered-by': 'Shopify' })).toBe('Shopify');
        expect(platformOf('<script>Shopify.theme = {"name":"Dawn"};</script>')).toBe('Shopify');
        expect(platformOf('<script src="https://sdks.shopifycdn.com/buy-button/latest/buy-button-storefront.min.js"></script>')).toBeNull();
    });

    it('detects Wix from x-wix-* headers, the Pepyaka server header or static assets', () => {
        expect(platformOf('<p>x</p>', { 'x-wix-request-id': '1700000000.123' })).toBe('Wix');
        expect(platformOf('<p>x</p>', { server: 'Pepyaka' })).toBe('Wix');
        expect(platformOf('<img src="https://static.wixstatic.com/media/abc.jpg">')).toBe('Wix');
    });

    it('detects Webflow, Framer, Squarespace, Ghost, Magento, Duda, Carrd and Drupal', () => {
        expect(platformOf('<html data-wf-site="5f1" data-wf-page="5f2"></html>')).toBe('Webflow');
        expect(platformOf('<link href="https://cdn.prod.website-files.com/5f1/css/site.css" rel="stylesheet">')).toBe('Webflow');
        expect(platformOf('<img src="https://framerusercontent.com/images/a.png">')).toBe('Framer');
        expect(platformOf('<p>x</p>', { server: 'Squarespace' })).toBe('Squarespace');
        expect(platformOf('<meta name="generator" content="Ghost 5.82">')).toBe('Ghost');
        expect(platformOf('<script type="text/x-magento-init">{}</script>')).toBe('Magento');
        expect(platformOf('<img src="https://irp.cdn-website.com/abc/dms3rep/multi/x.jpg">')).toBe('Duda');
        expect(platformOf('<a href="https://carrd.co/build?ref=auto">Made with Carrd</a>')).toBe('Carrd');
        expect(platformOf('<p>x</p>', { 'x-drupal-cache': 'HIT' })).toBe('Drupal');
    });

    it('detects Next.js from __NEXT_DATA__, /_next/static or headers', () => {
        expect(platformOf('<script id="__NEXT_DATA__" type="application/json">{}</script>')).toBe('Next.js');
        expect(platformOf('<script src="/_next/static/chunks/main.js"></script>')).toBe('Next.js');
        expect(platformOf('<p>x</p>', { 'x-nextjs-cache': 'HIT' })).toBe('Next.js');
    });

    it('lets strong evidence win over weak markup (WordPress generator + Shopify theme snippet)', () => {
        expect(platformOf('<meta name="generator" content="WordPress 6.5"><script>Shopify.theme = {}</script>')).toBe('WordPress');
        expect(platformOf('<img src="/wp-content/uploads/a.jpg">', { 'x-powered-by': 'Next.js' })).toBe('Next.js');
    });

    it('reports hosting / CDN / framework hints in techStack', () => {
        expect(detectTechStack('<script src="/wp-includes/js/jquery/jquery.min.js"></script>', { server: 'cloudflare', 'cf-ray': '8a1-DFW', 'x-powered-by': 'PHP/8.2' })).toEqual([
            'Cloudflare',
            'PHP',
            'jQuery',
        ]);
        expect(detectTechStack('<div id="__next"></div><script id="__NEXT_DATA__"></script>', { 'x-vercel-id': 'iad1::abc', server: 'Vercel' })).toEqual([
            'Vercel',
            'Next.js',
        ]);
    });
});

describe('chat, booking and embedded forms', () => {
    it('detects HubSpot Conversations chat and a HubSpot form on a HubSpot CMS page', () => {
        const html = `<html><head><meta name="generator" content="HubSpot"></head><body>
            <script>window.hsConversationsSettings = { loadImmediately: true };</script>
            <script src="https://js.usemessages.com/conversations-embed.js" async></script>
            <h2>Talk to sales</h2>
            <script src="//js.hsforms.net/forms/embed/v2.js"></script>
            <script>hbspt.forms.create({ region: "na1", portalId: "53", formId: "abc" });</script>
            </body></html>`;
        const s = analyzePage(inline(html, 'https://www.hubspot.com/', { 'x-hs-hub-id': '53' }), YEAR);
        expect(s.platform).toBe('HubSpot CMS');
        expect(s.chatProviders).toEqual(['HubSpot Conversations']);
        expect(s.formProviders).toEqual(['HubSpot Form']);
        expect(s.hasContactForm).toBe(true);
        expect(s.hasDemoForm).toBe(true); // "Talk to sales" heading + embedded form
    });

    it('counts embedded Typeform, Tally, Jotform and WordPress form plugins as contact forms without a native <form>', () => {
        const cases: Array<[string, string]> = [
            ['<div data-tf-widget="abc123" style="width:100%"></div><script src="//embed.typeform.com/next/embed.js"></script>', 'Typeform'],
            ['<iframe data-tally-src="https://tally.so/embed/w4z" loading="lazy"></iframe>', 'Tally'],
            ['<script src="https://form.jotform.com/jsform/231234567890123"></script>', 'Jotform'],
            ['<div class="gform_wrapper gravity-theme" id="gform_wrapper_1"></div>', 'Gravity Forms'],
            ['<div class="wpforms-container"><div>loading</div></div>', 'WPForms'],
            ['<div class="wpcf7 js" id="wpcf7-f12-p34-o1"></div>', 'Contact Form 7'],
            ['<script src="https://link.msgsndr.com/js/form_embed.js"></script>', 'LeadConnector Form'],
            ['<script src="https://formspree.io/js/formbutton-v1.min.js"></script>', 'Formspree'],
        ];
        for (const [html, provider] of cases) {
            const s = analyzePage(inline(`<html><body>${html}</body></html>`), YEAR);
            expect(s.formProviders, provider).toEqual([provider]);
            expect(s.hasContactForm, provider).toBe(true);
        }
    });

    it('treats field-service request widgets (Jobber, ServiceTitan, Housecall Pro) as quote forms', () => {
        const jobber = analyzePage(
            inline('<div id="jobber-form"></div><script src="https://d3ey4dbjkt2f6s.cloudfront.net/assets/static_link/work_request_embed_snippet.js" clienthub_id="abc"></script>'),
            YEAR,
        );
        expect(jobber.formProviders).toEqual(['Jobber Request Form']);
        expect(jobber.bookingProviders).toEqual(['Jobber']);
        expect(jobber.hasQuoteForm).toBe(true);

        const st = analyzePage(inline('<script src="https://static.servicetitan.com/webscheduler/shim.js"></script>'), YEAR);
        expect(st.formProviders).toEqual(['ServiceTitan Scheduler']);
        expect(st.hasQuoteForm).toBe(true);
    });

    it('does not count a Jobber client-login link as online booking', () => {
        const s = analyzePage(inline('<a href="https://clienthub.getjobber.com/client_hubs/abc/login/new">Client login</a>'), YEAR);
        expect(s.bookingProviders).toEqual([]);
    });

    it('detects WhatsApp chat, Gorgias, Podium and Drift', () => {
        const s = analyzePage(
            inline(`<a class="float-wa" href="https://wa.me/15125550100">Chat on WhatsApp</a>
                <script src="https://config.gorgias.chat/bundle-loader/01H"></script>
                <script src="https://connect.podium.com/widget.js#ORG_TOKEN=abc" id="podium-widget"></script>
                <script>!function(){ drift.load('abc123'); }();</script>`),
            YEAR,
        );
        expect(s.chatProviders).toEqual(['Drift', 'Podium', 'Gorgias', 'WhatsApp']);
    });

    it('detects Chili Piper, SavvyCal, Cal.com and HubSpot Meetings schedulers', () => {
        const s = analyzePage(
            inline(`<script src="https://js.chilipiper.com/marketing.js"></script><a href="https://savvycal.com/acme/demo">Book</a>
                <a href="https://cal.com/acme/30min">Cal</a><div class="meetings-iframe-container" data-src="https://meetings.hubspot.com/acme?embed=true"></div>`),
            YEAR,
        );
        expect(s.bookingProviders).toEqual(['Cal.com', 'Chili Piper', 'SavvyCal', 'HubSpot Meetings']);
    });
});
