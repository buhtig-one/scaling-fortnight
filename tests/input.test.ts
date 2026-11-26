import { describe, expect, it } from 'vitest';

import { DEFAULTS, parseInput, wantsProxy } from '../src/input.js';

describe('parseInput', () => {
    it('applies defaults for empty input', () => {
        expect(parseInput(null)).toEqual({ websites: [], startUrls: [], ...DEFAULTS, proxyConfiguration: undefined });
    });

    it('clamps numeric ranges and coerces numeric strings', () => {
        const input = parseInput({ maxPagesPerSite: 99, maxLinksToCheckPerSite: -4, requestTimeoutSecs: '30', maxConcurrency: 0 });
        expect(input).toMatchObject({ maxPagesPerSite: 15, maxLinksToCheckPerSite: 0, requestTimeoutSecs: 30, maxConcurrency: 1 });
    });

    it('accepts websites as strings, newline lists and {url} objects', () => {
        const input = parseInput({ websites: ['a.com', 'b.com\nc.com', { url: 'd.com' }, 42, ''] });
        expect(input.websites).toEqual(['a.com', 'b.com', 'c.com', 'd.com']);
    });

    it('keeps valid startUrls sources only', () => {
        const input = parseInput({ startUrls: [{ url: 'https://x.com' }, { requestsFromUrl: 'https://list.txt' }, { foo: 1 }, 'y.com'] });
        expect(input.startUrls).toEqual([{ url: 'https://x.com' }, { requestsFromUrl: 'https://list.txt' }, { url: 'y.com' }]);
    });

    it('detects whether a proxy is requested', () => {
        expect(wantsProxy({ useApifyProxy: false })).toBe(false);
        expect(wantsProxy({ useApifyProxy: true })).toBe(true);
        expect(wantsProxy({ proxyUrls: ['http://p:1'] })).toBe(true);
        expect(wantsProxy(undefined)).toBe(false);
    });
});
