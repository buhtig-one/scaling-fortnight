import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as cheerio from 'cheerio';

import type { PageInput } from '../src/analyzers/detectors.js';

const here = dirname(fileURLToPath(import.meta.url));

export function fixture(name: string): string {
    return readFileSync(join(here, 'fixtures', name), 'utf8');
}

export function page(name: string, url: string, headers: PageInput['headers'] = {}): PageInput {
    const html = fixture(name);
    return { url, html, $: cheerio.load(html), headers };
}

export function load(html: string): cheerio.CheerioAPI {
    return cheerio.load(html);
}
