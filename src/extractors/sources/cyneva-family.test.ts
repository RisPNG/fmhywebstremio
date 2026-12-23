import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ExtractionRequest, ExtractionResponse, RequestServices, SourceRecord } from '../../engine/core/models';
import type { SourceProbeSnapshot } from '../../engine/health';
import { CynevaFamily } from './cyneva-family';

const fixture = (name: string) => readFileSync(resolve(__dirname, `../__fixtures__/cyneva/${name}`), 'utf8');
const response = (url: URL, body: string): ExtractionResponse => ({ status: 200, headers: {}, finalUrl: url, redirectChain: [], body: Buffer.from(body), text: () => body, json: () => JSON.parse(body) as unknown, truncated: false, timing: { startedAt: new Date(0), elapsedMs: 1 } });

describe('Cyneva source family', () => {
  const source: SourceRecord = { id: 'cyneva:cyneva.space', canonicalDomain: 'cyneva.space', aliases: [], fmhy: { section: 'Stream Aggregators', tags: [], firstSeenAt: new Date(0), lastSeenAt: new Date(0) }, status: 'unknown' };
  const signal = new AbortController().signal;
  const media = { canonicalId: 'tmdb:27205', type: 'movie' as const, tmdbId: 27205, title: 'Inception', year: 2010 };
  const servicesFor = (client: string, catalogType = 'single'): RequestServices => ({ request: jest.fn(async (request: ExtractionRequest) => response(request.url, request.url.hostname === 'phimapi.com' ? JSON.stringify({ movie: { type: catalogType } }) : request.url.pathname === '/' ? fixture('home.html') : request.url.pathname.startsWith('/assets/') ? client : fixture('stream-movie.json'))) });
  const requested = (services: RequestServices) => (services.request as jest.Mock).mock.calls.map(([request]: [ExtractionRequest]) => request.url.href);

  test('recognizes the Cyneva client fingerprint', () => {
    const snapshot: SourceProbeSnapshot = { finalUrl: new URL('https://cyneva.space/'), status: 200, headers: {}, htmlSample: fixture('home.html'), assetPaths: [], scriptSignatures: [], routeHints: [] };
    expect(new CynevaFamily().classify(source, snapshot)).toMatchObject({ familyId: 'cyneva', confidence: 1 });
    expect(new CynevaFamily().classify(source, { ...snapshot, htmlSample: fixture('home.html').replace('<title>Cyneva', '<title>VidFlix') })).toBeNull();
  });

  test('publishes the playable sources of the exact media from the declared API', async () => {
    const services = servicesFor(fixture('client.txt'));
    const result = await new CynevaFamily().discoverMedia(media, source, services, signal);
    expect(result).toMatchObject({ type: 'streams', streams: [
      { url: new URL('https://api.cyneva.space/api/v1/proxy/hls/opaque?token=fixture'), protocol: 'hls', delivery: 'relayed', language: 'en', declaredResolution: { width: 1920, height: 1080 }, hostExtractor: 'cinejoy_ultra', subtitles: [{ url: new URL('https://api.cyneva.space/api/v1/proxy/subtitle?token=fixture'), label: 'EN', language: 'en' }] },
      { url: new URL('https://s5.phim1280.tv/20240911/qTL6xlyr/index.m3u8'), language: 'vi', hostExtractor: 'kkphim' },
    ] });
    expect(requested(services)).toContain('https://api.cyneva.space/api/v1/streams/movie/27205');
  });

  test('asks for an episode by season and number and rejects an answer for other media', async () => {
    const services = servicesFor(fixture('client.txt'));
    await expect(new CynevaFamily().discoverMedia({ canonicalId: 'tmdb:1396:5:16', type: 'episode', tmdbId: 1396, title: 'Breaking Bad', season: 5, episode: 16 }, source, services, signal)).resolves.toEqual({ type: 'empty', reason: 'not-found' });
    expect(requested(services)).toContain('https://api.cyneva.space/api/v1/streams/tv/1396?season=5&episode=16');
  });

  test('drops the KKPhim stream of a film when its catalog entry is a series', async () => {
    const result = await new CynevaFamily().discoverMedia(media, source, servicesFor(fixture('client.txt'), 'series'), signal);
    if (result.type !== 'streams') throw new Error('Expected Cyneva streams');
    expect(result.streams.map(stream => stream.hostExtractor)).toEqual(['cinejoy_ultra']);
  });

  test('reports a client that no longer declares its stream API', async () => {
    const services = servicesFor(fixture('client.txt').replace('/api/v1/streams/', '/api/v2/streams/'));
    await expect(new CynevaFamily().discoverMedia(media, source, services, signal)).resolves.toMatchObject({ type: 'failure', failure: { code: 'PAGE_STRUCTURE_CHANGED', stage: 'stage:discovery' } });
    expect(services.request).toHaveBeenCalledTimes(2);
  });
});
