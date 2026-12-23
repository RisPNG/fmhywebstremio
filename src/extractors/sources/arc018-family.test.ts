import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ExtractionRequest, ExtractionResponse, MediaIdentity, RequestServices, SourceRecord } from '../../engine/core/models';
import type { SourceProbeSnapshot } from '../../engine/health';
import { Arc018Family } from './arc018-family';

const fixture = (name: string) => readFileSync(resolve(__dirname, `../__fixtures__/arc018/${name}`), 'utf8');
const response = (url: URL, body: string): ExtractionResponse => ({ status: 200, headers: {}, finalUrl: url, redirectChain: [], body: Buffer.from(body), text: () => body, json: () => JSON.parse(body) as unknown, truncated: false, timing: { startedAt: new Date(0), elapsedMs: 1 } });

describe('arc018 source family', () => {
  const source: SourceRecord = { id: 'arc018:arc018.stream', canonicalDomain: 'arc018.stream', aliases: [], fmhy: { firstSeenAt: new Date(0), lastSeenAt: new Date(0) }, status: 'unknown' };
  const movie: MediaIdentity = { canonicalId: 'tmdb:985416', type: 'movie', tmdbId: 985416, title: 'Spilt Gravy on Rice', year: 2022 };
  const episode: MediaIdentity = { canonicalId: 'tmdb:1396:1:2', type: 'episode', tmdbId: 1396, title: 'Breaking Bad', year: 2008, season: 1, episode: 2 };
  const signal = new AbortController().signal;
  const servicesFor = (change: (path: string, body: string) => string = (_path, body) => body): RequestServices => ({ request: jest.fn(async (request: ExtractionRequest) => {
    const path = request.url.pathname;
    const name = path === '/search' ? 'search.html' : path === '/ajax/ajax.php' ? 'servers.json' : path.startsWith('/watch-movie/') ? 'movie.html' : path.startsWith('/watch-series/') ? 'series.html' : path.startsWith('/episode/') ? 'episode.html' : 'vidmoly.html';
    return response(request.url, change(path, fixture(name)));
  }) });

  test('recognizes the arc018 catalog', () => {
    const snapshot: SourceProbeSnapshot = { finalUrl: new URL('https://arc018.stream/'), status: 200, headers: {}, htmlSample: fixture('home.html'), assetPaths: [], scriptSignatures: [], routeHints: [] };
    expect(new Arc018Family().classify(source, snapshot)).toMatchObject({ familyId: 'arc018', confidence: 1 });
    expect(new Arc018Family().classify(source, { ...snapshot, htmlSample: fixture('home.html').replace('content="arc018"', 'content="other"') })).toBeNull();
  });

  test.each([
    ['movie', movie, 'players=movie-token'],
    ['episode', episode, 'players_show=episode-token'],
  ])('reads the Vidmoly playlist of the exact %s', async (_type, media, body) => {
    const services = servicesFor();
    await expect(new Arc018Family().discoverMedia(media, source, services, signal)).resolves.toMatchObject({ type: 'streams', streams: [{ url: new URL('https://media.test/hls2/fixture/master.m3u8?t=token'), protocol: 'hls', delivery: 'relayed', headers: { origin: 'https://kaembed.net', referer: 'https://kaembed.net/' }, sourceExtractor: 'arc018', hostExtractor: 'vidmoly-player' }] });
    expect(services.request).toHaveBeenCalledWith(expect.objectContaining({ method: 'POST', body }), signal);
  });

  test.each([
    ['another year', { ...movie, year: 1999 }],
    ['an unlisted title', { ...movie, title: 'Kahar' }],
    ['a missing episode', { ...episode, episode: 9 }],
  ])('treats %s as absent', async (_name, media) => {
    await expect(new Arc018Family().discoverMedia(media, source, servicesFor(), signal)).resolves.toEqual({ type: 'empty', reason: 'not-found' });
  });

  test('distinguishes an empty search from a changed search page', async () => {
    await expect(new Arc018Family().discoverMedia(movie, source, servicesFor(() => fixture('search-absent.html')), signal)).resolves.toEqual({ type: 'empty', reason: 'not-found' });
    await expect(new Arc018Family().discoverMedia(movie, source, servicesFor(() => '<main></main>'), signal)).resolves.toMatchObject({ type: 'failure', failure: { code: 'PAGE_STRUCTURE_CHANGED' } });
  });

  test.each([
    ['/watch-movie/spilt-gravy-on-rice-2022-watch-online/', 'EMBED_NOT_FOUND', '<section></section>'],
    ['/ajax/ajax.php', 'RESPONSE_SCHEMA_CHANGED', '{}'],
    ['/embed-fixture.html', 'PAGE_STRUCTURE_CHANGED', '<script></script>'],
  ])('keeps a changed %s contract as a typed failure', async (changed, code, replacement) => {
    const services = servicesFor((path, body) => path === changed ? replacement : body);
    await expect(new Arc018Family().discoverMedia(movie, source, services, signal)).resolves.toMatchObject({ type: 'failure', failure: { code } });
  });
});
