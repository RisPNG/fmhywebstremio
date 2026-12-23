import * as cheerio from 'cheerio';
import type { ExtractionResult, FamilyEvidence, MediaIdentity, RequestServices, SourceRecord } from '../../engine/core/models';
import type { FamilyMatch, SourceFamily, SourceProbeSnapshot } from '../../engine/health';
import { type VidmolyHostArchitecture, VidmolyPlayerHostArchitecture } from '../hosts/vidmoly-host-architecture';

export class Arc018Family implements SourceFamily {
  public readonly id = 'arc018';

  public constructor(private readonly host: VidmolyHostArchitecture = new VidmolyPlayerHostArchitecture()) {}

  public classify(_source: SourceRecord, snapshot: SourceProbeSnapshot): FamilyMatch | null {
    const $ = cheerio.load(snapshot.htmlSample ?? '');
    const evidence: FamilyEvidence[] = [];
    if ($('meta[property="og:site_name"]').attr('content') === 'arc018') evidence.push({ type: 'script-signature', fingerprint: 'arc018-brand' });
    if ($('form[action$="/search"] input[name="keyword"]').length) evidence.push({ type: 'api-shape', fingerprint: 'arc018-catalog-search' });
    if ($('a[href$="/watch-movies-online/"]').length && $('a[href$="/watch-series-online/"]').length) evidence.push({ type: 'route-shape', value: 'arc018-catalog-navigation' });
    return evidence.length === 3 ? { familyId: this.id, confidence: 1, evidence } : null;
  }

  public async discoverMedia(media: MediaIdentity, source: SourceRecord, services: RequestServices, signal: AbortSignal): Promise<ExtractionResult> {
    if (!media.title || (media.type === 'episode' && (!media.season || !media.episode))) return { type: 'empty', reason: 'not-found' };
    const search = new URL('/search', `https://${source.canonicalDomain}`);
    search.searchParams.set('keyword', media.title);
    const response = await services.request({ url: search, expectedContent: 'html', stateScope: { kind: 'source', key: source.id } }, signal);
    const results = cheerio.load(response.text());
    const cards = results('a:has(> article)').toArray();
    if (!cards.length && !response.text().includes('No results found')) return { type: 'failure', failure: { code: 'PAGE_STRUCTURE_CHANGED', message: 'arc018 catalog search no longer exposes its result cards', stage: 'stage:discovery', sourceId: source.id, familyId: this.id, observedAt: new Date(), diagnostic: { sensitivity: 'privileged', status: response.status, bodyCaptured: false, parserPath: 'article' } } };
    const expectedTitle = media.title.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const match = cards.map(element => ({
      href: results(element).attr('href'),
      title: results(element).find('h3').text().toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(),
      year: Number(results(element).find('span').toArray().map(span => results(span).text().trim()).find(text => /^\d{4}$/.test(text))),
    })).find(card => card.title === expectedTitle && card.href?.includes(media.type === 'movie' ? '/watch-movie/' : '/watch-series/') && (media.year === undefined || card.year === media.year));
    if (!match?.href) return { type: 'empty', reason: 'not-found' };
    let page = await services.request({ url: new URL(match.href, response.finalUrl), expectedContent: 'html', referrer: response.finalUrl, stateScope: { kind: 'source', key: source.id } }, signal);
    if (media.type === 'episode') {
      const suffix = `/s${String(media.season).padStart(2, '0')}-e${String(media.episode).padStart(2, '0')}/`;
      const episode = cheerio.load(page.text())(`a[href$="${suffix}"]`).attr('href');
      if (!episode) return { type: 'empty', reason: 'not-found' };
      page = await services.request({ url: new URL(episode, page.finalUrl), expectedContent: 'html', referrer: page.finalUrl, stateScope: { kind: 'source', key: source.id } }, signal);
    }
    const token = cheerio.load(page.text())('[data-token]').attr('data-token');
    if (!token) return { type: 'failure', failure: { code: 'EMBED_NOT_FOUND', message: 'arc018 watch page no longer exposes its players token', stage: 'stage:extraction', sourceId: source.id, familyId: this.id, observedAt: new Date(), diagnostic: { sensitivity: 'privileged', status: page.status, bodyCaptured: false, parserPath: 'data-token' } } };
    const servers = await services.request({ url: new URL('/ajax/ajax.php', page.finalUrl), method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ [media.type === 'movie' ? 'players' : 'players_show']: token }).toString(), referrer: page.finalUrl, expectedContent: 'json', stateScope: { kind: 'source', key: source.id } }, signal);
    const listed = servers.json() as readonly { name?: string; link?: string }[];
    if (!Array.isArray(listed)) return { type: 'failure', failure: { code: 'RESPONSE_SCHEMA_CHANGED', message: 'arc018 players response is no longer a server list', stage: 'stage:extraction', sourceId: source.id, familyId: this.id, observedAt: new Date(), diagnostic: { sensitivity: 'privileged', status: servers.status, bodyCaptured: false, parserPath: 'servers' } } };
    // The arc018 server is a script-rendered player, so only the Vidmoly embed is readable.
    const vidmoly = listed.find(server => server.name === 'Vidmoly' && server.link)?.link;
    if (!vidmoly) return { type: 'empty', reason: 'no-streams' };
    return this.host.discover(media, new URL(vidmoly), source.id, this.id, services, signal, page.finalUrl);
  }
}
