import * as cheerio from 'cheerio';
import type { ExtractionResult, FamilyEvidence, MediaIdentity, RequestServices, SourceRecord, StreamCandidate } from '../../engine/core/models';
import type { FamilyMatch, SourceFamily, SourceProbeSnapshot } from '../../engine/health';
import { isKkPhimSeriesEntry } from './kkphim-family';

interface CynevaStreamResponse {
  media?: { type?: string; tmdbId?: number };
  sources?: readonly { id?: string; url?: string; kind?: string; resolution?: number; serverName?: string; providerId?: string; languages?: readonly string[] }[];
  subtitles?: readonly { url?: string; label?: string; lang?: string }[];
}

export class CynevaFamily implements SourceFamily {
  public readonly id = 'cyneva';

  public classify(_source: SourceRecord, snapshot: SourceProbeSnapshot): FamilyMatch | null {
    const $ = cheerio.load(snapshot.htmlSample ?? '');
    const evidence: FamilyEvidence[] = [];
    if (/^Cyneva\s*[–—-]/i.test($('title').text())) evidence.push({ type: 'script-signature', fingerprint: 'cyneva-brand' });
    if ($('#root .cv-boot-skel').length) evidence.push({ type: 'dom-shape', fingerprint: 'cyneva-boot-skeleton' });
    if ($('script[type="module"][src^="/assets/index-"]').length) evidence.push({ type: 'asset-path', value: 'cyneva-vite-client' });
    return evidence.length === 3 ? { familyId: this.id, confidence: 1, evidence } : null;
  }

  public async discoverMedia(media: MediaIdentity, source: SourceRecord, services: RequestServices, signal: AbortSignal): Promise<ExtractionResult> {
    if (!media.tmdbId || (media.type === 'episode' && (!media.season || !media.episode))) return { type: 'empty', reason: 'not-found' };
    const home = await services.request({ url: new URL(`https://${source.canonicalDomain}/`), expectedContent: 'html', stateScope: { kind: 'source', key: source.id } }, signal);
    const client = cheerio.load(home.text())('script[type="module"][src]').attr('src');
    const script = client ? await services.request({ url: new URL(client, home.finalUrl), expectedContent: 'text', referrer: home.finalUrl, maxBytes: 2 * 1024 * 1024, stateScope: { kind: 'source', key: source.id } }, signal) : undefined;
    const api = script?.text().match(/[\w$]+="(https:\/\/api\.[^"/]+)",[\w$]+=[\w$]+\.replace\(/)?.[1];
    if (!api || !script?.text().includes('/api/v1/streams/')) return { type: 'failure', failure: { code: 'PAGE_STRUCTURE_CHANGED', message: 'Cyneva application no longer declares its stream API', stage: 'stage:discovery', sourceId: source.id, familyId: this.id, targetHost: source.canonicalDomain, observedAt: new Date(), diagnostic: { sensitivity: 'privileged', status: home.status, bodyCaptured: false, parserPath: 'client-api' } } };
    const type = media.type === 'movie' ? 'movie' : 'tv';
    const endpoint = new URL(`/api/v1/streams/${type}/${media.tmdbId}`, api);
    if (media.type === 'episode') {
      endpoint.searchParams.set('season', String(media.season));
      endpoint.searchParams.set('episode', String(media.episode));
    }
    const response = await services.request({ url: endpoint, expectedContent: 'json', headers: { origin: home.finalUrl.origin, referer: home.finalUrl.href }, timeoutMs: 40000, stateScope: { kind: 'source', key: source.id } }, signal);
    const payload = response.json() as CynevaStreamResponse;
    if (!payload.media || !Array.isArray(payload.sources)) return { type: 'failure', failure: { code: 'RESPONSE_SCHEMA_CHANGED', message: 'Cyneva stream response did not contain sources', stage: 'stage:extraction', sourceId: source.id, familyId: this.id, targetHost: endpoint.hostname, observedAt: new Date(), diagnostic: { sensitivity: 'privileged', status: response.status, bodyCaptured: false, parserPath: 'sources' } } };
    if (payload.media.tmdbId !== media.tmdbId || payload.media.type !== type) return { type: 'empty', reason: 'not-found' };
    const catalogSlug = media.type === 'movie' ? payload.sources.find(stream => stream.providerId === 'kkphim')?.id?.match(/^kkphim:(.+)$/)?.[1] : undefined;
    const seriesEntry = catalogSlug !== undefined && await isKkPhimSeriesEntry(catalogSlug, source.id, services, signal);
    const subtitles = (payload.subtitles ?? []).flatMap(track => track.url ? [{ url: new URL(track.url, api), ...(track.label && { label: track.label }), ...(track.lang && { language: track.lang }) }] : []);
    const streams: StreamCandidate[] = payload.sources.flatMap((stream) => {
      if (!stream.url || (stream.kind !== 'hls' && stream.kind !== 'mp4') || (seriesEntry && stream.providerId === 'kkphim')) return [];
      return [{ url: new URL(stream.url, api), protocol: stream.kind === 'hls' ? 'hls' as const : 'http' as const, ...(stream.kind === 'hls' && { delivery: 'relayed' as const }), ...(stream.languages?.length === 1 && { language: stream.languages[0] as string }), ...(stream.serverName && { label: stream.serverName }), ...(stream.resolution && { declaredResolution: { width: Math.round(stream.resolution * 16 / 9), height: stream.resolution } }), ...(subtitles.length && { subtitles }), sourceId: source.id, sourceExtractor: this.id, ...(stream.providerId && { hostExtractor: stream.providerId }), discoveredAt: new Date() }];
    });
    return streams.length ? { type: 'streams', streams } : { type: 'empty', reason: 'no-streams' };
  }
}
