import { createDecipheriv, createHmac, pbkdf2Sync } from 'node:crypto';
import type { ExtractionResponse, ExtractionResult, MediaIdentity, RequestServices, StreamCandidate } from '../../engine/core/models';

const contentSignatureKeys = { first: 'a7f3b9c2e8d4f1a6b5c9e2d7f4a8b3c6e1d9f7a4b2c8e5d3f9a6b4c1e7d2f8a5', second: 'd3f8a5b2c9e6d1f7a4b8c5e2d9f3a6b1c7e4d8f2a9b5c3e7d4f1a8b6c2e9d5f3' } as const;
const envelopePassphrase = 'a1b2c3d4e4f6477658455678901477567890abcdef1234567890abcdef123456';
const scraperTimeoutMs = 65000;

interface CinemaOsEnvelope {
  encrypted: string;
  cin: string;
  mao: string;
  salt: string;
}

interface CinemaOsPayload {
  sources?: Readonly<Record<string, { url?: string; type?: string; quality?: string; language?: string; langCode?: string }>>;
  captions?: readonly { url?: string; language?: string; label?: string }[];
}

export function decryptCinemaOsEnvelope(envelope: CinemaOsEnvelope): string {
  const key = pbkdf2Sync(envelopePassphrase, Buffer.from(envelope.salt, 'hex'), 100000, 32, 'sha256');
  const sealed = Buffer.from(envelope.encrypted + envelope.mao, 'hex');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.cin, 'hex'));
  decipher.setAuthTag(sealed.subarray(-16));
  return Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]).toString('utf8');
}

export interface CinemaOsHostArchitecture {
  discover(media: MediaIdentity, page: ExtractionResponse, sourceId: string, sourceExtractor: string, services: RequestServices, signal: AbortSignal): Promise<ExtractionResult>;
}

export class CinemaOsRelayHostArchitecture implements CinemaOsHostArchitecture {
  public async discover(media: MediaIdentity, page: ExtractionResponse, sourceId: string, sourceExtractor: string, services: RequestServices, signal: AbortSignal): Promise<ExtractionResult> {
    const scrapeToken = page.text().match(/scrapeToken\\":\\"([^"\\]+)\\"/)?.[1];
    if (!scrapeToken) return { type: 'failure', failure: { code: 'PAGE_STRUCTURE_CHANGED', message: 'CinemaOS watch page no longer declares its scrape token', stage: 'stage:extraction', sourceId, extractorId: 'cinemaos-relay', targetHost: page.finalUrl.hostname, observedAt: new Date(), diagnostic: { sensitivity: 'privileged', status: page.status, bodyCaptured: false, parserPath: 'scrapeToken' } } };
    const contentSignature = [['tmdbId', media.tmdbId], ['imdbId', media.imdbId], ['seasonId', media.season], ['episodeId', media.episode]].flatMap(([name, value]) => value ? [`${name}:${value}`] : []).join('|');
    const endpoint = new URL('/api/relay/scrape', page.finalUrl);
    endpoint.searchParams.set('type', media.type === 'movie' ? 'movie' : 'tv');
    endpoint.searchParams.set('tmdbId', String(media.tmdbId));
    if (media.imdbId) endpoint.searchParams.set('imdbId', media.imdbId);
    if (media.type === 'episode') {
      endpoint.searchParams.set('seasonId', String(media.season));
      endpoint.searchParams.set('episodeId', String(media.episode));
    }
    endpoint.searchParams.set('t', media.title ?? '');
    if (media.year) endpoint.searchParams.set('ry', String(media.year));
    endpoint.searchParams.set('secret', createHmac('sha256', contentSignatureKeys.second).update(createHmac('sha256', contentSignatureKeys.first).update(contentSignature).digest('hex')).digest('hex'));
    endpoint.searchParams.set('_st', scrapeToken);
    endpoint.searchParams.set('scraper', 'mb2');
    const response = await services.request({ url: endpoint, expectedContent: 'json', referrer: page.finalUrl, timeoutMs: scraperTimeoutMs, stateScope: { kind: 'source', key: sourceId } }, signal);
    let payload: CinemaOsPayload;
    try {
      payload = JSON.parse(decryptCinemaOsEnvelope((response.json() as { data: CinemaOsEnvelope }).data)) as CinemaOsPayload;
    } catch (error) {
      return { type: 'failure', failure: { code: 'RESPONSE_SCHEMA_CHANGED', message: error instanceof Error ? error.message : String(error), stage: 'stage:extraction', sourceId, extractorId: 'cinemaos-relay', targetHost: response.finalUrl.hostname, observedAt: new Date(), diagnostic: { sensitivity: 'privileged', status: response.status, bodyCaptured: false, parserPath: 'data.encrypted' } } };
    }
    const subtitles = (payload.captions ?? []).flatMap(track => track.url ? [{ url: new URL(track.url), ...(track.language && { language: track.language }), ...(track.label && { label: track.label }) }] : []);
    const streams: StreamCandidate[] = Object.values(payload.sources ?? {}).flatMap((stream) => {
      if (!stream.url) return [];
      const url = new URL(stream.url);
      const height = Number(stream.quality?.match(/\d+/)?.[0]);
      return [{ url, protocol: stream.type === 'hls' || /\.m3u8(?:$|\?)/i.test(url.pathname) ? 'hls' as const : 'http' as const, sourceId, sourceExtractor, hostExtractor: 'cinemaos-relay', ...(stream.quality && { label: stream.quality }), ...(height > 0 && { declaredResolution: { width: Math.round(height * 16 / 9), height } }), ...(stream.language && { language: stream.language }), ...(subtitles.length && { subtitles }), discoveredAt: new Date() }];
    });
    return streams.length ? { type: 'streams', streams } : { type: 'empty', reason: 'no-streams' };
  }
}
