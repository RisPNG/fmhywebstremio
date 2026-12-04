import { createCipheriv } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ExtractionRequest, ExtractionResponse, MediaIdentity, RequestServices, SourceRecord } from '../../engine/core/models';
import type { SourceProbeSnapshot } from '../../engine/health';
import { TransportFailure } from '../../engine/transport/transport-director';
import { CineforkFamily } from './cinefork-family';

const fixture = (name: string) => readFileSync(resolve(__dirname, `../__fixtures__/cinefork/${name}`), 'utf8');
const response = (url: URL, body: string): ExtractionResponse => ({ status: 200, headers: {}, finalUrl: url, redirectChain: [], body: Buffer.from(body), text: () => body, json: () => JSON.parse(body) as unknown, truncated: false, timing: { startedAt: new Date(0), elapsedMs: 1 } });
const envelopeKey = Buffer.alloc(32, 7);
const wasm = Buffer.concat([Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 0, 1 + 7 + 32, 7]), Buffer.from('cinekey'), envelopeKey]);
const binaryResponse = (url: URL, body: Buffer): ExtractionResponse => ({ ...response(url, ''), body, text: () => body.toString('latin1'), json: () => JSON.parse(body.toString('utf8')) as unknown });
const encrypted = (body: string) => {
  const nonce = Buffer.alloc(12, 3);
  const cipher = createCipheriv('chacha20', envelopeKey, Buffer.concat([Buffer.from([1, 0, 0, 0]), nonce]));
  return Buffer.concat([Buffer.from([1]), nonce, cipher.update(body, 'utf8'), cipher.final()]);
};
const failure = (code: 'HTTP_NOT_FOUND' | 'HTTP_SERVER_ERROR', url: URL) => new TransportFailure({ code, message: code, stage: 'stage:transport', observedAt: new Date(0), diagnostic: { sensitivity: 'privileged', bodyCaptured: false, finalUrl: url.href } });

describe('Cinefork source family', () => {
  const source: SourceRecord = { id: 'cinefork:cinefork.net', canonicalDomain: 'cinefork.net', aliases: [], fmhy: { firstSeenAt: new Date(0), lastSeenAt: new Date(0) }, status: 'unknown' };
  const movie: MediaIdentity = { canonicalId: 'tmdb:27205', type: 'movie', tmdbId: 27205, title: 'Inception', year: 2010 };
  const episode: MediaIdentity = { canonicalId: 'tmdb:1396:5:16', type: 'episode', tmdbId: 1396, title: 'Breaking Bad', year: 2008, season: 5, episode: 16 };
  const signal = new AbortController().signal;
  const servicesFor = (overrides: Readonly<Record<string, string | TransportFailure>> = {}): RequestServices => ({ request: jest.fn(async (request: ExtractionRequest) => {
    const path = request.url.pathname;
    if (path === '/') return response(request.url, fixture('home.html'));
    if (path === '/wasm/crypto.wasm') return binaryResponse(request.url, wasm);
    if (path.startsWith('/assets/')) return response(request.url, overrides['client.txt'] as string ?? fixture('client.txt'));
    if (request.url.hostname === 'play.xpass.top') {
      const playlist = overrides['xpass-playlist'] ?? fixture('xpass-playlist.json');
      if (playlist instanceof TransportFailure) throw playlist;
      return response(request.url, playlist);
    }
    const server = path.split('/')[3] as string;
    const provider = ({ zeus: 'vidfast', triton: 'vidfast', ares: 'lordflix', helios: 'xpass', talos: 'vidrock' } as Readonly<Record<string, string>>)[server] ?? server;
    const name = `${provider}-${path.includes('/movie/') ? 'inception' : 'breaking-bad-s05e16'}.json`;
    const body = overrides[provider] ?? (existsSync(resolve(__dirname, `../__fixtures__/cinefork/${name}`)) ? fixture(name) : failure('HTTP_SERVER_ERROR', request.url));
    if (body instanceof TransportFailure) throw body;
    return response(request.url, body);
  }) });
  const requested = (services: RequestServices) => (services.request as jest.Mock).mock.calls.map(([request]: [ExtractionRequest]) => request.url);

  test('requires the declared Cinefork identity and application assets', () => {
    const family = new CineforkFamily();
    const html = fixture('home.html');
    const snapshot: SourceProbeSnapshot = { finalUrl: new URL('https://cinefork.net/'), status: 200, headers: {}, htmlSample: html, assetPaths: [], scriptSignatures: [], routeHints: [] };
    expect(family.classify(source, snapshot)).toMatchObject({ familyId: 'cinefork', confidence: 1 });
    for (const altered of [html.replace('<title>Cinefork</title>', '<title>Other</title>'), html.replace('/config.js', '/other.js'), html.replace('id="root"', 'id="app"')]) expect(family.classify(source, { ...snapshot, htmlSample: altered })).toBeNull();
  });

  test('reads the declared servers and returns each supported provider stream with its player identity', async () => {
    const services = servicesFor();
    const result = await new CineforkFamily().discoverMedia(movie, source, services, signal);
    if (result.type !== 'streams') throw new Error('Expected Cinefork streams');
    expect(result.streams.map(stream => stream.hostExtractor)).toEqual(['zeus-api', 'ares-api', 'chimera-api', 'chimera-api', 'triton-api', 'helios-api', 'xpass-player', 'xpass-player', 'talos-api']);
    expect(result.streams.every(stream => stream.protocol === 'hls' && stream.delivery === 'relayed' && stream.sourceId === source.id && stream.sourceExtractor === 'cinefork')).toBe(true);
    expect(result.streams.map(stream => stream.url.hostname)).toEqual(['proxy.cinextream.cc', 'proxy.cinextream.cc', 'noisy-feather-adb6.ryklcd0086.workers.dev', 'noisy-feather-adb6.ryklcd0086.workers.dev', 'proxy.cinextream.cc', 'proxy.cinextream.cc', 'tik.1x2.space', 'tik.1x2.space', 'proxy.cinextream.cc']);
    expect(result.streams[0]?.headers).toEqual({ origin: 'https://cinefork.net', referer: 'https://cinefork.net/' });
    expect(result.streams.find(stream => stream.hostExtractor === 'talos-api')?.language).toBe('English');
    expect(result.streams.find(stream => stream.hostExtractor === 'helios-api')?.language).toBeUndefined();
    expect(requested(services).map(url => url.pathname + url.search).slice(0, 3)).toEqual(['/', '/assets/index-DPMIW4m5.js', '/wasm/crypto.wasm']);
    expect(requested(services).slice(3).map(url => url.pathname + url.search).sort()).toEqual([
      '/api/ext/ares/api/movie/27205?server=miami&worker=1&data=en',
      '/api/ext/chimera/api/movie/27205?worker=1&data=en',
      '/api/ext/helios/movie/27205?server=1&worker=1&data=en',
      '/api/ext/talos/api/movie/27205?server=orion&worker=1&data=en',
      '/api/ext/triton/api/movie/27205?server=2&worker=1&data=en',
      '/api/ext/zeus/api/movie/27205?server=1&worker=1&data=en',
      '/mdata/FhSRJyc1bW9UFomkT1gzTq/1/playlist.json',
      '/vip/fClFHYaU_SyR24gq9BvFCjniooM183qEsYrT2ixoBYZU8dkrUo8zIRf0NtQ16r6gfLL5-Q/1/playlist.json',
    ]);
  });

  test('plays one xpass server of each group directly, starting with the selected one, and keeps the proxied sources when they fail', async () => {
    const payload = JSON.parse(fixture('xpass-inception.json')) as { servers: { name: string; url: string }[] };
    const servers = [payload.servers[0], { name: 'TIK 2', url: 'https://play.xpass.top/mdata/second/1/playlist.json' }, payload.servers[1]];
    const services = servicesFor({ xpass: JSON.stringify({ ...payload, selectedServer: 'VIP 1', servers }) });
    const result = await new CineforkFamily().discoverMedia(movie, source, services, signal);
    if (result.type !== 'streams') throw new Error('Expected Cinefork streams');
    expect(requested(services).filter(url => url.hostname === 'play.xpass.top').map(url => url.href)).toEqual([servers[2]?.url, servers[0]?.url]);
    expect(result.streams.find(stream => stream.hostExtractor === 'xpass-player')).toMatchObject({ url: new URL(JSON.parse(fixture('xpass-playlist.json')).playlist[0].sources[0].file), protocol: 'hls', headers: { referer: 'https://play.xpass.top/' } });
    const blocked = await new CineforkFamily().discoverMedia(movie, source, servicesFor({ 'xpass-playlist': failure('HTTP_SERVER_ERROR', new URL('https://play.xpass.top/')) }), signal);
    if (blocked.type !== 'streams') throw new Error('Expected Cinefork streams');
    expect(blocked.streams.map(stream => stream.hostExtractor)).toContain('helios-api');
    expect(blocked.streams.map(stream => stream.hostExtractor)).not.toContain('xpass-player');
  });

  test('decrypts enveloped provider responses with the key declared by the crypto module', async () => {
    const services = servicesFor();
    const plain = services.request;
    const enveloped: RequestServices = { request: jest.fn(async (request: ExtractionRequest) => {
      const result = await plain(request, signal);
      return request.url.pathname.startsWith('/api/ext/ares/') ? binaryResponse(request.url, encrypted(result.text())) : result;
    }) };
    const result = await new CineforkFamily().discoverMedia(movie, source, enveloped, signal);
    if (result.type !== 'streams') throw new Error('Expected Cinefork streams');
    expect(result.streams.filter(stream => stream.hostExtractor === 'ares-api')).toHaveLength(1);
  });

  test('requests the exact season and episode and keeps only responses that echo them', async () => {
    const services = servicesFor();
    const result = await new CineforkFamily().discoverMedia(episode, source, services, signal);
    if (result.type !== 'streams') throw new Error('Expected Cinefork streams');
    expect(new Set(result.streams.map(stream => stream.hostExtractor))).toEqual(new Set(['zeus-api', 'ares-api', 'chimera-api', 'triton-api', 'helios-api', 'xpass-player', 'talos-api']));
    expect(requested(services).map(url => url.pathname)).toContain('/api/ext/helios/tv/1396/5/16');
    expect(requested(services).map(url => url.pathname)).toContain('/api/ext/chimera/api/tv/1396/5/16');
    const original = JSON.parse(fixture('vidfast-breaking-bad-s05e16.json')) as object;
    for (const change of [{ season: 1 }, { episode: 1 }, { title: 'Another Series' }, { id: '1' }]) {
      const mismatched = servicesFor({ vidfast: JSON.stringify({ ...original, ...change }) });
      const outcome = await new CineforkFamily().discoverMedia(episode, source, mismatched, signal);
      if (outcome.type !== 'streams') throw new Error('Expected the other providers to remain');
      expect(outcome.streams.some(stream => stream.hostExtractor === 'zeus-api' || stream.hostExtractor === 'triton-api')).toBe(false);
    }
  });

  test('ignores a movie response that does not identify the requested media', async () => {
    const result = await new CineforkFamily().discoverMedia(movie, source, servicesFor({ ...Object.fromEntries(['lordflix', 'vidfast', 'vidrock', 'xpass'].map(provider => [provider, fixture('movy-inception.json')])), chimera: '{"servers":[]}' }), signal);
    expect(result).toEqual({ type: 'empty', reason: 'no-streams' });
    const anotherTitle = await new CineforkFamily().discoverMedia({ ...movie, title: 'Another Title' }, source, servicesFor(), signal);
    if (anotherTitle.type !== 'streams') throw new Error('Expected providers that do not declare a title to remain');
    expect(anotherTitle.streams.some(stream => stream.hostExtractor === 'zeus-api')).toBe(false);
  });

  test('keeps unavailable media absent and reports a source whose providers all fail', async () => {
    const family = new CineforkFamily();
    const unavailable = Object.fromEntries(['chimera', 'lordflix', 'vidfast', 'vidrock', 'xpass'].map(provider => [provider, JSON.stringify({ success: false })]));
    await expect(family.discoverMedia(movie, source, servicesFor(unavailable), signal)).resolves.toEqual({ type: 'empty', reason: 'no-streams' });
    const missing = Object.fromEntries(['chimera', 'lordflix', 'vidfast', 'vidrock', 'xpass'].map(provider => [provider, failure('HTTP_NOT_FOUND', new URL('https://cinefork.net/'))]));
    await expect(family.discoverMedia(movie, source, servicesFor(missing), signal)).resolves.toEqual({ type: 'empty', reason: 'no-streams' });
    const broken = Object.fromEntries(['chimera', 'lordflix', 'vidfast', 'vidrock', 'xpass'].map(provider => [provider, failure('HTTP_SERVER_ERROR', new URL('https://cinefork.net/'))]));
    await expect(family.discoverMedia(movie, source, servicesFor(broken), signal)).rejects.toBeInstanceOf(TransportFailure);
    await expect(family.discoverMedia({ ...movie, tmdbId: 0 }, source, servicesFor(), signal)).resolves.toEqual({ type: 'empty', reason: 'not-found' });
  });

  test('reports a changed server declaration', async () => {
    await expect(new CineforkFamily().discoverMedia(movie, source, servicesFor({ 'client.txt': fixture('client.txt').replaceAll('responseType', 'kind') }), signal)).resolves.toMatchObject({ type: 'failure', failure: { code: 'PAGE_STRUCTURE_CHANGED' } });
  });
});
