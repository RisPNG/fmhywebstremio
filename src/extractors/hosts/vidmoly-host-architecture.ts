import type { ExtractionResult, MediaIdentity, RequestServices } from '../../engine/core/models';

export interface VidmolyHostArchitecture {
  discover(media: MediaIdentity, player: URL, sourceId: string, sourceExtractor: string, services: RequestServices, signal: AbortSignal, referrer: URL): Promise<ExtractionResult>;
}

export class VidmolyPlayerHostArchitecture implements VidmolyHostArchitecture {
  public async discover(_media: MediaIdentity, player: URL, sourceId: string, sourceExtractor: string, services: RequestServices, signal: AbortSignal, referrer: URL): Promise<ExtractionResult> {
    const page = await services.request({ url: player, expectedContent: 'html', referrer, stateScope: { kind: 'source', key: sourceId } }, signal);
    const file = page.text().match(/sources:\s*\[\s*\{\s*file:\s*(['"])(https:\/\/[^'"]+\.m3u8[^'"]*)\1/)?.[2];
    if (!file) return { type: 'failure', failure: { code: 'PAGE_STRUCTURE_CHANGED', message: 'Vidmoly player no longer declares its playlist', stage: 'stage:extraction', sourceId, extractorId: 'vidmoly-player', targetHost: page.finalUrl.hostname, observedAt: new Date(), diagnostic: { sensitivity: 'privileged', status: page.status, bodyCaptured: false, parserPath: 'sources.file' } } };
    return { type: 'streams', streams: [{ url: new URL(file), protocol: 'hls', delivery: 'relayed', headers: { origin: page.finalUrl.origin, referer: new URL('/', page.finalUrl).href }, sourceId, sourceExtractor, hostExtractor: 'vidmoly-player', discoveredAt: new Date() }] };
  }
}
