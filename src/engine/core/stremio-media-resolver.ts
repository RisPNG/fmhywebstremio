import * as cheerio from 'cheerio';
import type { ExtractionResponse, MediaIdentity, MediaRequest, RequestServices } from './models';
import type { MediaResolver } from './runtime-stream-engine';

interface TmdbTitle { id: number; title?: string; name?: string; release_date?: string; first_air_date?: string }
interface CinemetaResponse { meta?: { name?: string; releaseInfo?: string; moviedb_id?: number; videos?: readonly { season?: number; episode?: number; title?: string }[] } }

export class StremioMediaResolver implements MediaResolver {
  public constructor(private readonly services: RequestServices, private readonly tmdbAccessToken: string) {}

  public async resolve(request: MediaRequest, signal: AbortSignal): Promise<MediaIdentity> {
    if (request.title) return { ...request, canonicalId: request.tmdbId ? `tmdb:${request.tmdbId}` : request.imdbId ?? `title:${request.title}`, title: request.title };
    let identity: MediaRequest & Pick<MediaIdentity, 'episodes'> = request;
    let tmdbPage: ExtractionResponse | undefined;
    if (request.imdbId) {
      const kind = request.type === 'movie' ? 'movie' : 'series';
      const response = await this.services.request({ url: new URL(`https://v3-cinemeta.strem.io/meta/${kind}/${request.imdbId}.json`), expectedContent: 'json' }, signal);
      const meta = (response.json() as CinemetaResponse).meta;
      if (!meta?.moviedb_id) tmdbPage = await this.services.request({ url: new URL(`https://www.themoviedb.org/redirect?external_source=imdb_id&external_id=${request.imdbId}`), headers: { 'accept-language': 'en-US' }, expectedContent: 'html' }, signal);
      const tmdbId = meta?.moviedb_id ?? Number(tmdbPage?.finalUrl.pathname.match(request.type === 'movie' ? /^\/movie\/(\d+)/ : /^\/tv\/(\d+)/)?.[1]);
      if (!meta?.name || !tmdbId) throw new Error(`Media metadata was not found for ${request.imdbId}`);
      const year = meta.releaseInfo?.match(/^\d{4}/)?.[0];
      const episodes = (meta.videos ?? []).flatMap((video) => {
        if (typeof video.season !== 'number' || !Number.isInteger(video.season) || video.season <= 0 || typeof video.episode !== 'number' || !Number.isInteger(video.episode) || video.episode <= 0) return [];
        const title = typeof video.title === 'string' ? video.title.trim() : '';
        return [{ season: video.season, episode: video.episode, ...(title && { title }) }];
      });
      identity = { ...request, tmdbId, title: meta.name, ...(year && { year: Number(year) }), ...(episodes.length && { episodes }) };
    }
    if (!identity.tmdbId) throw new Error('Media metadata was not found for the request');
    const canonicalId = `tmdb:${identity.tmdbId}`;
    if (!this.tmdbAccessToken) {
      if (!tmdbPage) return { ...identity, canonicalId, title: identity.title ?? '' };
      const $ = cheerio.load(tmdbPage.text());
      const title = $('meta[property="og:title"]').attr('content')?.trim();
      if (!title) throw new Error(`Media metadata was not found for TMDB ${identity.tmdbId}`);
      const year = $('.release_date').first().text().match(/\d{4}/)?.[0];
      return { ...identity, canonicalId, title, ...(year && { year: Number(year) }) };
    }
    const response = await this.services.request({ url: new URL(`https://api.themoviedb.org/3/${identity.type === 'movie' ? 'movie' : 'tv'}/${identity.tmdbId}`), headers: { authorization: `Bearer ${this.tmdbAccessToken}` }, expectedContent: 'json' }, signal);
    const media = response.json() as TmdbTitle;
    const title = media.title ?? media.name;
    if (media.id !== identity.tmdbId || !title) throw new Error(`Media metadata was not found for TMDB ${identity.tmdbId}`);
    const date = media.release_date ?? media.first_air_date;
    return { ...identity, canonicalId, title, ...(date && { year: Number(date.slice(0, 4)) }) };
  }
}
