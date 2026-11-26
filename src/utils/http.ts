/**
 * Small got-scraping based GET client for side fetches (robots.txt, sitemap.xml, GTM container):
 * realistic browser headers, optional proxy, hard timeout and a byte cap so a huge file never lands in memory.
 */
import { gotScraping } from 'got-scraping';

import type { TextFetcher, TextResponse } from '../analyzers/siteFiles.js';

export function createTextFetcher(getProxyUrl?: () => Promise<string | undefined>): TextFetcher {
    return async (url, { timeoutMs, maxBytes }) => {
        const proxyUrl = getProxyUrl ? await getProxyUrl() : undefined;
        return new Promise<TextResponse>((resolve, reject) => {
            const chunks: Buffer[] = [];
            let size = 0;
            let settled = false;
            let response: { statusCode: number; headers: TextResponse['headers']; url?: string } | null = null;

            const stream = gotScraping.stream({
                url,
                method: 'GET',
                proxyUrl,
                throwHttpErrors: false,
                followRedirect: true,
                maxRedirects: 5,
                timeout: { request: timeoutMs },
                retry: { limit: 0 },
                https: { rejectUnauthorized: false },
            });

            const finish = (): void => {
                if (settled) return;
                settled = true;
                clearTimeout(hardTimeout);
                if (!response) {
                    reject(new Error(`No response from ${url}`));
                    return;
                }
                resolve({
                    status: response.statusCode,
                    headers: response.headers,
                    body: Buffer.concat(chunks).subarray(0, maxBytes).toString('utf8'),
                    url: response.url ?? url,
                });
            };
            const fail = (error: unknown): void => {
                if (settled) return;
                settled = true;
                clearTimeout(hardTimeout);
                stream.destroy();
                reject(error);
            };
            const hardTimeout = setTimeout(() => {
                if (response) {
                    finish(); // keep whatever arrived before the deadline
                    stream.destroy();
                } else {
                    fail(Object.assign(new Error(`Timed out after ${timeoutMs} ms`), { code: 'ETIMEDOUT' }));
                }
            }, timeoutMs + 500);

            stream.once('response', (res: { statusCode: number; headers: TextResponse['headers']; url?: string }) => {
                response = res;
            });
            stream.on('data', (chunk: Buffer) => {
                if (settled) return;
                chunks.push(chunk);
                size += chunk.length;
                if (size >= maxBytes) {
                    finish();
                    stream.destroy();
                }
            });
            stream.once('end', finish);
            stream.once('error', (error: unknown) => (response ? finish() : fail(error)));
        });
    };
}
