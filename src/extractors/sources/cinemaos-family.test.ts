import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ExtractionRequest, ExtractionResponse, ExtractionResult, RequestServices, SourceRecord } from '../../engine/core/models';
import type { SourceProbeSnapshot } from '../../engine/health';
import { type CinemaOsHostArchitecture, CinemaOsRelayHostArchitecture, decryptCinemaOsEnvelope } from '../hosts/cinemaos-host-architecture';
import { CinemaOsFamily } from './cinemaos-family';

describe('CinemaOS source family and relay host architecture', () => {
  const source: SourceRecord = { id: 'cinemaos:cinemaos.test', canonicalDomain: 'cinemaos.test', aliases: [], fmhy: { section: 'Multi-Server', tags: ['recommended'], firstSeenAt: new Date(0), lastSeenAt: new Date(0) }, family: { id: 'cinemaos', confidence: 1, evidence: [], lastProbedAt: new Date(0) }, status: 'unknown' };

  test('recognizes the CinemaOS catalog and decrypts its player envelope', () => {
    const html = readFileSync(resolve(__dirname, '../__fixtures__/cinemaos/home.html'), 'utf8');
    const snapshot: SourceProbeSnapshot = { finalUrl: new URL('https://cinemaos.test/'), status: 200, headers: {}, htmlSample: html, assetPaths: ['/_next/static/chunks/app/page-fixture.js'], scriptSignatures: [], routeHints: ['/movie/watch/27205', '/tv/watch/1396'] };
    expect(new CinemaOsFamily().classify(source, snapshot)).toMatchObject({ familyId: 'cinemaos', confidence: 1, evidence: [{ fingerprint: 'cinemaos-brand' }, { value: '/movie|tv/watch/{tmdbId}' }, { value: 'cinemaos-next-client' }] });
    const encrypted = JSON.parse(readFileSync(resolve(__dirname, '../__fixtures__/cinemaos/encrypted-source.json'), 'utf8')) as { envelope: Parameters<typeof decryptCinemaOsEnvelope>[0]; plaintext: string };
    expect(decryptCinemaOsEnvelope(encrypted.envelope)).toBe(encrypted.plaintext);
  });

  test('decrypts relay sources and preserves exact coordinates, languages, and subtitles', async () => {
    const encrypted = JSON.parse(readFileSync(resolve(__dirname, '../__fixtures__/cinemaos/encrypted-source.json'), 'utf8')) as { envelope: object };
    const watchPage = readFileSync(resolve(__dirname, '../__fixtures__/cinemaos/series-the-boys.html'), 'utf8');
    const services: RequestServices = { request: jest.fn(async (request: ExtractionRequest) => {
      const body = JSON.stringify({ data: encrypted.envelope, encrypted: true });
      return { status: 200, headers: { 'content-type': 'application/json' }, finalUrl: request.url, redirectChain: [], body: Buffer.from(body), text: () => body, json: () => JSON.parse(body) as unknown, truncated: false, timing: { startedAt: new Date(0), elapsedMs: 1 } } satisfies ExtractionResponse;
    }) };
    const page: ExtractionResponse = { status: 200, headers: {}, finalUrl: new URL('https://cinemaos.test/watch/tv/76479?season=2&episode=1'), redirectChain: [], body: Buffer.from(watchPage), text: () => watchPage, json: () => ({}), truncated: false, timing: { startedAt: new Date(0), elapsedMs: 1 } };
    const media = { canonicalId: 'tmdb:76479:2:1', type: 'episode' as const, tmdbId: 76479, imdbId: 'tt1190634', title: 'The Boys', year: 2019, season: 2, episode: 1 };
    const subtitles = [{ url: new URL('https://subs.cinemaos.test/en.srt'), language: 'English', label: 'English' }];
    await expect(new CinemaOsRelayHostArchitecture().discover(media, page, source.id, 'cinemaos', services, new AbortController().signal)).resolves.toMatchObject({ type: 'streams', streams: [
      { url: new URL('https://media.cinemaos.test/alpha/master.mp4?sign=fixture'), protocol: 'http', label: '1080p', language: 'English', declaredResolution: { width: 1920, height: 1080 }, subtitles, sourceId: source.id, sourceExtractor: 'cinemaos', hostExtractor: 'cinemaos-relay' },
      { url: new URL('https://media.cinemaos.test/beta/master.m3u8'), protocol: 'hls', label: '480p', language: 'Hindi', declaredResolution: { width: 853, height: 480 } },
    ] });
    const requested = (services.request as jest.Mock).mock.calls[0]?.[0] as ExtractionRequest;
    expect(requested.url.pathname).toBe('/api/relay/scrape');
    expect(Object.fromEntries(requested.url.searchParams)).toEqual({ type: 'tv', tmdbId: '76479', imdbId: 'tt1190634', seasonId: '2', episodeId: '1', t: 'The Boys', ry: '2019', secret: createHmac('sha256', 'd3f8a5b2c9e6d1f7a4b8c5e2d9f3a6b1c7e4d8f2a9b5c3e7d4f1a8b6c2e9d5f3').update(createHmac('sha256', 'a7f3b9c2e8d4f1a6b5c9e2d7f4a8b3c6e1d9f7a4b2c8e5d3f9a6b4c1e7d2f8a5').update('tmdbId:76479|imdbId:tt1190634|seasonId:2|episodeId:1').digest('hex')).digest('hex'), _st: '1796985162.fixturetokentv', scraper: 'mb2' });
    expect(requested.referrer).toEqual(page.finalUrl);
  });

  test('reports a changed watch page or an unreadable envelope instead of returning no streams', async () => {
    const page: ExtractionResponse = { status: 200, headers: {}, finalUrl: new URL('https://cinemaos.test/watch/movie/27205'), redirectChain: [], body: Buffer.from(''), text: () => '<html></html>', json: () => ({}), truncated: false, timing: { startedAt: new Date(0), elapsedMs: 1 } };
    const media = { canonicalId: 'tmdb:27205', type: 'movie' as const, tmdbId: 27205, imdbId: 'tt1375666', title: 'Inception', year: 2010 };
    const host = new CinemaOsRelayHostArchitecture();
    await expect(host.discover(media, page, source.id, 'cinemaos', { request: jest.fn() }, new AbortController().signal)).resolves.toMatchObject({ type: 'failure', failure: { code: 'PAGE_STRUCTURE_CHANGED' } });
    const tokenPage = { ...page, text: () => '{\\"scrapeToken\\":\\"1796985162.token\\"}' };
    const services: RequestServices = { request: jest.fn(async (request: ExtractionRequest) => ({ status: 200, headers: {}, finalUrl: request.url, redirectChain: [], body: Buffer.from('{}'), text: () => '{}', json: () => ({}), truncated: false, timing: { startedAt: new Date(0), elapsedMs: 1 } } satisfies ExtractionResponse)) };
    await expect(host.discover(media, tokenPage, source.id, 'cinemaos', services, new AbortController().signal)).resolves.toMatchObject({ type: 'failure', failure: { code: 'RESPONSE_SCHEMA_CHANGED' } });
  });

  test('matches the exact movie, early episode, and later-season catalog coordinates', async () => {
    const streams: ExtractionResult = { type: 'streams', streams: [{ url: new URL('https://media.cinemaos.test/master.m3u8'), protocol: 'hls', sourceId: source.id, sourceExtractor: 'cinemaos', hostExtractor: 'cinemaos-relay', discoveredAt: new Date(0) }] };
    const host: CinemaOsHostArchitecture = { discover: jest.fn(async () => streams) };
    const family = new CinemaOsFamily(host);
    const services: RequestServices = { request: jest.fn(async (request: ExtractionRequest) => {
      const body = request.url.pathname.startsWith('/watch/movie/') ? readFileSync(resolve(__dirname, '../__fixtures__/cinemaos/movie-inception.html'), 'utf8') : request.url.pathname.endsWith('/76479') ? readFileSync(resolve(__dirname, '../__fixtures__/cinemaos/series-the-boys.html'), 'utf8') : readFileSync(resolve(__dirname, '../__fixtures__/cinemaos/series-breaking-bad.html'), 'utf8');
      return { status: 200, headers: { 'content-type': 'text/html' }, finalUrl: request.url, redirectChain: [], body: Buffer.from(body), text: () => body, json: () => JSON.parse(body) as unknown, truncated: false, timing: { startedAt: new Date(0), elapsedMs: 1 } };
    }) };
    const media = [{ canonicalId: 'tmdb:27205', type: 'movie' as const, tmdbId: 27205, imdbId: 'tt1375666', title: 'Inception', year: 2010 }, { canonicalId: 'tmdb:1396:1:1', type: 'episode' as const, tmdbId: 1396, imdbId: 'tt0903747', title: 'Breaking Bad', year: 2008, season: 1, episode: 1 }, { canonicalId: 'tmdb:76479:2:1', type: 'episode' as const, tmdbId: 76479, imdbId: 'tt1190634', title: 'The Boys', year: 2019, season: 2, episode: 1 }];
    for (const identity of media) await expect(family.discoverMedia(identity, source, services, new AbortController().signal)).resolves.toBe(streams);
    expect(host.discover).toHaveBeenNthCalledWith(3, media[2], expect.objectContaining({ finalUrl: new URL('https://cinemaos.test/watch/tv/76479?season=2&episode=1') }), source.id, 'cinemaos', services, expect.any(AbortSignal));
  });
});
