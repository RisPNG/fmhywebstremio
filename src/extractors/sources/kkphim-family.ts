import * as cheerio from 'cheerio';
import type { ExtractionResponse, ExtractionResult, FamilyEvidence, MediaIdentity, RequestServices, SourceRecord, StreamCandidate } from '../../engine/core/models';
import type { FamilyMatch, SourceFamily, SourceProbeSnapshot } from '../../engine/health';
import { TransportFailure } from '../../engine/transport/transport-director';

interface KkPhimEpisode { name?: string; slug: string; filename: string; link_embed: string; link_m3u8?: string }
interface KkPhimResponse {
  status?: boolean;
  movie?: { tmdb?: { id?: string; type?: string; season?: number | null } };
  episodes?: readonly { server_name: string; server_data?: readonly KkPhimEpisode[] }[];
}
interface KkPhimSearchResponse {
  data?: { items?: readonly { slug: string; origin_name?: string; type?: string; year?: number; tmdb?: { id?: string | null } }[] };
}

// Aggregators find KKPhim entries by title, so a film request can be answered with the first episode of a series sharing its name.
export async function isKkPhimSeriesEntry(slug: string, sourceId: string, services: RequestServices, signal: AbortSignal): Promise<boolean> {
  try {
    const catalog = (await services.request({ url: new URL(`https://phimapi.com/phim/${slug}`), expectedContent: 'json', stateScope: { kind: 'source', key: sourceId } }, signal)).json() as { movie?: { type?: string; tmdb?: { type?: string | null } } };
    return catalog.movie?.type === 'series' || catalog.movie?.tmdb?.type === 'tv';
  } catch (error) {
    if (!(error instanceof TransportFailure)) throw error;
    return true;
  }
}

export class KkPhimFamily implements SourceFamily {
  public readonly id = 'kkphim';

  public classify(_source: SourceRecord, snapshot: SourceProbeSnapshot): FamilyMatch | null {
    const $ = cheerio.load(snapshot.htmlSample ?? '');
    const evidence: FamilyEvidence[] = [];
    if (/\bKKPhim\b/i.test($('title').text()) && $('img[alt="KKPhim"]').length) evidence.push({ type: 'script-signature', fingerprint: 'kkphim-brand' });
    if ($('a[href="/api-document"]').length && $('a[href^="/phim/"]').length) evidence.push({ type: 'route-shape', value: 'kkphim-api-catalog' });
    if ($('script[src]').toArray().some(element => /^\/js\/main\.js(?:\?|$)/.test($(element).attr('src') ?? ''))) evidence.push({ type: 'asset-path', value: 'kkphim-main-client' });
    return evidence.length === 3 ? { familyId: this.id, confidence: 1, evidence } : null;
  }

  public async discoverMedia(media: MediaIdentity, source: SourceRecord, services: RequestServices, signal: AbortSignal): Promise<ExtractionResult> {
    if (!media.tmdbId || (media.type === 'episode' && (!media.season || !media.episode))) return { type: 'empty', reason: 'not-found' };
    let response: ExtractionResponse | undefined;
    try {
      response = await services.request({ url: new URL(`https://phimapi.com/tmdb/${media.type === 'movie' ? 'movie' : 'tv'}/${media.tmdbId}`), expectedContent: 'json', stateScope: { kind: 'source', key: source.id } }, signal);
    } catch (error) {
      if (!(error instanceof TransportFailure) || error.failure.code !== 'HTTP_NOT_FOUND') throw error;
    }
    let catalog = response?.json() as KkPhimResponse | undefined;
    const mapped = catalog !== undefined && catalog.status !== false;
    if (!mapped) {
      // KKPhim leaves some films without a TMDB ID, so those are matched by their original title and release year.
      if (media.type !== 'movie' || !media.title || media.year === undefined) return { type: 'empty', reason: 'not-found' };
      const search = new URL('https://phimapi.com/v1/api/tim-kiem');
      search.searchParams.set('keyword', media.title);
      const results = await services.request({ url: search, expectedContent: 'json', stateScope: { kind: 'source', key: source.id } }, signal);
      const items = (results.json() as KkPhimSearchResponse).data?.items;
      if (!Array.isArray(items)) return { type: 'failure', failure: { code: 'RESPONSE_SCHEMA_CHANGED', message: 'KKPhim search no longer returns its result items', stage: 'stage:discovery', sourceId: source.id, familyId: this.id, observedAt: new Date(), diagnostic: { sensitivity: 'privileged', status: results.status, bodyCaptured: false, parserPath: 'data.items' } } };
      const expectedTitle = media.title.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      const match = items.find(item => !item.tmdb?.id && item.type === 'single' && item.year === media.year && item.origin_name?.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() === expectedTitle);
      if (!match) return { type: 'empty', reason: 'not-found' };
      response = await services.request({ url: new URL(`https://phimapi.com/phim/${match.slug}`), expectedContent: 'json', stateScope: { kind: 'source', key: source.id } }, signal);
      catalog = response.json() as KkPhimResponse;
    }
    if (catalog?.status !== true || !catalog.movie?.tmdb || !Array.isArray(catalog.episodes) || catalog.episodes.some(server => !Array.isArray(server.server_data))) return { type: 'failure', failure: { code: 'RESPONSE_SCHEMA_CHANGED', message: 'KKPhim lookup no longer contains its media identity and episode servers', stage: 'stage:discovery', sourceId: source.id, familyId: this.id, observedAt: new Date(), diagnostic: { sensitivity: 'privileged', status: response?.status as number, bodyCaptured: false, parserPath: 'movie.tmdb/episodes.server_data' } } };
    const identity = catalog.movie.tmdb;
    if (mapped && (Number(identity.id) !== media.tmdbId || identity.type !== (media.type === 'movie' ? 'movie' : 'tv') || (media.type === 'episode' && identity.season !== media.season))) return { type: 'empty', reason: 'not-found' };
    const streams: StreamCandidate[] = catalog.episodes.flatMap(server => (server.server_data ?? []).flatMap((episode: KkPhimEpisode) => {
      const number = episode.name?.match(/^(?:Tập\s*)?0*(\d+)$/iu)?.[1];
      if (!episode.link_m3u8 || (media.type === 'episode' && Number(number) !== media.episode)) return [];
      const player = new URL(episode.link_embed);
      return [{ url: new URL(episode.link_m3u8), protocol: 'hls', delivery: 'relayed', headers: { origin: player.origin, referer: new URL('/', player).href }, label: `${server.server_name} · ${episode.filename}`, sourceId: source.id, sourceExtractor: this.id, hostExtractor: 'phimapi', discoveredAt: new Date() }];
    }));
    return streams.length ? { type: 'streams', streams } : { type: 'empty', reason: 'no-streams' };
  }
}
