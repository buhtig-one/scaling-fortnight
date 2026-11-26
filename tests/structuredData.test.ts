import { describe, expect, it } from 'vitest';

import { cleanTitle, extractStructuredData, formatAddress, isLocalBusinessType, parseJsonLdBlock } from '../src/analyzers/structuredData.js';
import { load } from './helpers.js';

const ld = (data: unknown): string => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;

describe('JSON-LD business identity', () => {
    it('picks the business node out of an @graph and formats its PostalAddress', () => {
        const $ = load(
            ld({
                '@context': 'https://schema.org',
                '@graph': [
                    { '@type': 'WebSite', name: 'Lone Star Plumbing - Home', url: 'https://lonestarplumbing.com/' },
                    { '@type': 'WebPage', name: 'Home' },
                    {
                        '@type': ['LocalBusiness', 'Plumber'],
                        name: 'Lone Star Plumbing Co.',
                        telephone: '+1-512-555-0142',
                        email: 'mailto:service@lonestarplumbing.com',
                        address: {
                            '@type': 'PostalAddress',
                            streetAddress: '1200 Congress Ave',
                            addressLocality: 'Austin',
                            addressRegion: 'TX',
                            postalCode: '78701',
                            addressCountry: { '@type': 'Country', name: 'US' },
                        },
                        sameAs: ['https://www.facebook.com/lonestarplumbing', 'https://www.instagram.com/lonestarplumbing'],
                        contactPoint: { '@type': 'ContactPoint', telephone: '+1-512-555-0143', email: 'dispatch@lonestarplumbing.com' },
                    },
                ],
            }),
        );
        const sd = extractStructuredData($);
        expect(sd).toMatchObject({
            hasSchemaMarkup: true,
            hasLocalBusinessSchema: true,
            businessName: 'Lone Star Plumbing Co.',
            websiteName: 'Lone Star Plumbing - Home',
            businessCategory: 'Plumber',
            businessAddress: '1200 Congress Ave, Austin, TX 78701, US',
            addressCountry: 'US',
        });
        expect(sd.schemaTypes).toEqual(['WebSite', 'WebPage', 'LocalBusiness', 'Plumber', 'Country']);
        expect(sd.emails).toEqual(['service@lonestarplumbing.com', 'dispatch@lonestarplumbing.com']);
        expect(sd.telephones).toEqual(['+1-512-555-0142', '+1-512-555-0143']);
        expect(sd.sameAs).toEqual(['https://www.facebook.com/lonestarplumbing', 'https://www.instagram.com/lonestarplumbing']);
    });

    it('handles top-level arrays, multiple blocks, schema.org URL types and Organization-only sites', () => {
        const $ = load(
            ld([{ '@type': 'http://schema.org/Organization', name: 'Acme Software Inc.', url: 'https://acme.io' }, { '@type': 'BreadcrumbList', itemListElement: [] }]) +
                ld({ '@type': 'SoftwareApplication', name: 'Acme App' }),
        );
        const sd = extractStructuredData($);
        expect(sd).toMatchObject({ businessName: 'Acme Software Inc.', businessCategory: 'Organization', hasLocalBusinessSchema: false, businessAddress: null });
        expect(sd.schemaTypes).toEqual(['Organization', 'BreadcrumbList', 'SoftwareApplication']);
    });

    it('prefers a LocalBusiness subtype over a parent Organization and reads microdata', () => {
        const $ = load(
            ld({ '@type': 'Organization', name: 'Smile Group', subOrganization: { '@type': 'Dentist', name: 'Smile Dental Austin', address: '500 W 5th St, Austin, TX' } }) +
                '<div itemscope itemtype="https://schema.org/LocalBusiness"><span itemprop="name">Smile</span></div>',
        );
        const sd = extractStructuredData($);
        expect(sd).toMatchObject({ businessName: 'Smile Dental Austin', businessCategory: 'Dentist', businessAddress: '500 W 5th St, Austin, TX' });
        expect(sd.schemaTypes).toEqual(['Organization', 'Dentist', 'LocalBusiness']);
    });

    it('survives malformed JSON-LD, comments and CDATA wrappers', () => {
        expect(parseJsonLdBlock('<!-- {"@type":"Plumber","name":"A"} -->')).toEqual({ '@type': 'Plumber', name: 'A' });
        expect(parseJsonLdBlock('//<![CDATA[\n{"@type":"Plumber"}\n//]]>')).toEqual({ '@type': 'Plumber' });
        expect(parseJsonLdBlock('{"@type":"Plumber","description":"line one\nline two"}')).toEqual({ '@type': 'Plumber', description: 'line one line two' });
        expect(parseJsonLdBlock('{not json')).toBeNull();
        const sd = extractStructuredData(load('<script type="application/ld+json">{broken</script><p>no schema</p>'));
        expect(sd).toMatchObject({ hasSchemaMarkup: false, schemaTypes: [], businessName: null });
    });

    it('formats string and partial addresses and recognizes local business types', () => {
        expect(formatAddress('  12 High St,   Leeds ')).toBe('12 High St, Leeds');
        expect(formatAddress({ addressLocality: 'Austin', addressRegion: 'TX' })).toBe('Austin, TX');
        expect(formatAddress({})).toBeNull();
        expect(isLocalBusinessType('HVACBusiness')).toBe(true);
        expect(isLocalBusinessType('RoofingContractor')).toBe(true);
        expect(isLocalBusinessType('Organization')).toBe(false);
        expect(isLocalBusinessType('Service')).toBe(false);
        expect(isLocalBusinessType('OnlineStore')).toBe(false);
    });
});

describe('cleanTitle', () => {
    it('strips taglines and generic words, preferring the part that matches the domain brand', () => {
        expect(cleanTitle('Acme Plumbing | 24/7 Plumbers in Austin, TX', 'acmeplumbing.com')).toBe('Acme Plumbing');
        expect(cleanTitle('Home - Bob’s Roofing', 'bobsroofing.com')).toBe('Bob’s Roofing');
        expect(cleanTitle('Emergency Plumber Austin — Lone Star Plumbing', 'lonestarplumbing.com')).toBe('Lone Star Plumbing');
        expect(cleanTitle('Welcome to Smile Dental', 'smiledental.com')).toBe('Smile Dental');
        expect(cleanTitle('Home', 'acme.com')).toBe('Home');
        expect(cleanTitle(null, 'acme.com')).toBeNull();
        expect(cleanTitle('The World Wide Web project', 'info.cern.ch')).toBe('The World Wide Web project');
    });
});
