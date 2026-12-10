import type { SourceRegistryState } from './source-registry';

export const deploymentSourceRegistry: SourceRegistryState = {
  records: [
    {
      id: 'bilibili:bilibili.com',
      canonicalDomain: 'bilibili.tv',
      aliases: [
        'bilibili.com',
        'mikuinv.apicalshark.dedyn.io',
        'github.com',
        'watch.typetype.video',
        'typetype.video',
        'reddit.com',
      ],
      fmhy: {
        name: 'BiliBili',
        section: '▷ Video Streaming',
        tags: [
          'recommended',
        ],
        firstSeenAt: new Date(0),
        lastSeenAt: new Date(0),
      },
      family: {
        id: 'bilibili',
        confidence: 1,
        evidence: [
          {
            type: 'script-signature',
            fingerprint: 'bilibili-international-brand',
          },
          {
            type: 'script-signature',
            fingerprint: 'bilibili-bstar-metadata',
          },
          {
            type: 'asset-path',
            value: 'bilibili-bstar-client',
          },
        ],
        lastProbedAt: new Date(0),
      },
      probe: {
        outcome: 'matched',
        observedAt: new Date(0),
        finalUrl: 'https://www.bilibili.tv/',
      },
      status: 'supported',
    },
    {
      id: 'cinefork:cinefork.net',
      canonicalDomain: 'cinefork.net',
      aliases: [],
      fmhy: {
        name: 'Cinefork',
        section: '▷ P-Stream Forks',
        tags: [],
        firstSeenAt: new Date(0),
        lastSeenAt: new Date(0),
      },
      family: {
        id: 'cinefork',
        confidence: 1,
        evidence: [
          {
            type: 'script-signature',
            fingerprint: 'cinefork-brand',
          },
          {
            type: 'dom-shape',
            fingerprint: 'cinefork-runtime-config',
          },
          {
            type: 'asset-path',
            value: 'cinefork-vite-client',
          },
        ],
        lastProbedAt: new Date(0),
      },
      probe: {
        outcome: 'matched',
        observedAt: new Date(0),
        finalUrl: 'https://cinefork.net/',
      },
      status: 'supported',
    },
    {
      id: 'cinemaos:cinemaos.in',
      canonicalDomain: 'cinemaos.in',
      aliases: [
        'cinemaos.live',
        'cinemaos.tech',
        'cinemaos.me',
      ],
      fmhy: {
        name: 'CinemaOS',
        section: '▷ Stream Aggregators',
        tags: [],
        firstSeenAt: new Date(0),
        lastSeenAt: new Date(0),
      },
      family: {
        id: 'cinemaos',
        confidence: 1,
        evidence: [
          {
            type: 'script-signature',
            fingerprint: 'cinemaos-brand',
          },
          {
            type: 'route-shape',
            value: '/movie|tv/watch/{tmdbId}',
          },
          {
            type: 'asset-path',
            value: 'cinemaos-next-client',
          },
        ],
        lastProbedAt: new Date(0),
      },
      probe: {
        outcome: 'matched',
        observedAt: new Date(0),
        finalUrl: 'https://cinemaos.in/',
      },
      status: 'supported',
    },
    {
      id: 'kkphim:kkphim.com',
      canonicalDomain: 'kkphim.com',
      aliases: [
        'kkphim2.com',
      ],
      fmhy: {
        name: 'kkphim',
        section: '▷ Streaming / Phát trực tuyến',
        tags: [],
        firstSeenAt: new Date(0),
        lastSeenAt: new Date(0),
      },
      family: {
        id: 'kkphim',
        confidence: 1,
        evidence: [
          {
            type: 'script-signature',
            fingerprint: 'kkphim-brand',
          },
          {
            type: 'route-shape',
            value: 'kkphim-api-catalog',
          },
          {
            type: 'asset-path',
            value: 'kkphim-main-client',
          },
        ],
        lastProbedAt: new Date(0),
      },
      probe: {
        outcome: 'matched',
        observedAt: new Date(0),
        finalUrl: 'https://kkphim.com/',
      },
      status: 'supported',
    },
    {
      id: 'movienerds:movienerds.site',
      canonicalDomain: 'movienerds.site',
      aliases: [
        'vidflix.live',
        'movieplex.online',
      ],
      fmhy: {
        name: 'MovieNerds',
        section: '▷ Stream Aggregators',
        tags: [],
        firstSeenAt: new Date(0),
        lastSeenAt: new Date(0),
      },
      family: {
        id: 'movienerds',
        confidence: 1,
        evidence: [
          {
            type: 'script-signature',
            fingerprint: 'movienerds-brand',
          },
          {
            type: 'script-signature',
            fingerprint: 'movienerds-canonical-host',
          },
          {
            type: 'dom-shape',
            fingerprint: 'movienerds-vite-client',
          },
        ],
        lastProbedAt: new Date(0),
      },
      probe: {
        outcome: 'matched',
        observedAt: new Date(0),
        finalUrl: 'https://movienerds.site/',
      },
      status: 'supported',
    },
    {
      id: 'pressplay:pressplayz.top',
      canonicalDomain: 'pressplayz.top',
      aliases: [],
      fmhy: {
        name: 'PressPlay',
        section: '▷ Dedicated-Server',
        tags: [
          'recommended',
        ],
        firstSeenAt: new Date(0),
        lastSeenAt: new Date(0),
      },
      family: {
        id: 'pressplayx',
        confidence: 1,
        evidence: [
          {
            type: 'script-signature',
            fingerprint: 'pressplayx-brand',
          },
          {
            type: 'generator-meta',
            value: 'pressplayx-astro',
          },
          {
            type: 'route-shape',
            value: 'pressplayx-watch-slug',
          },
        ],
        lastProbedAt: new Date(0),
      },
      probe: {
        outcome: 'matched',
        observedAt: new Date(0),
        finalUrl: 'https://pressplayz.top/',
      },
      status: 'supported',
    },
    {
      id: 'sweetfox:111flix.net',
      canonicalDomain: '111flix.net',
      aliases: [
        'sweetfox.st',
        'sweetfox.app',
      ],
      fmhy: {
        name: 'SweetFox',
        section: '▷ Stream Aggregators',
        tags: [],
        firstSeenAt: new Date(0),
        lastSeenAt: new Date(0),
      },
      family: {
        id: 'sixty-seven-movies',
        confidence: 1,
        evidence: [
          {
            type: 'script-signature',
            fingerprint: 'sixty-seven-movies-brand',
          },
          {
            type: 'route-shape',
            value: 'sixty-seven-movies-catalog',
          },
          {
            type: 'asset-path',
            value: 'sixty-seven-movies-next-client',
          },
        ],
        lastProbedAt: new Date(0),
      },
      probe: {
        outcome: 'matched',
        observedAt: new Date(0),
        finalUrl: 'https://111flix.net/',
      },
      status: 'supported',
    },
  ],
  health: [
    {
      sourceId: 'bilibili:bilibili.com',
      lastOutcome: 'healthy',
      recentSuccesses: 3,
      recentFailures: 0,
      observedAt: new Date(0),
    },
    {
      sourceId: 'cinefork:cinefork.net',
      lastOutcome: 'healthy',
      recentSuccesses: 3,
      recentFailures: 0,
      observedAt: new Date(0),
    },
    {
      sourceId: 'cinemaos:cinemaos.in',
      lastOutcome: 'healthy',
      recentSuccesses: 3,
      recentFailures: 0,
      observedAt: new Date(0),
    },
    {
      sourceId: 'kkphim:kkphim.com',
      lastOutcome: 'healthy',
      recentSuccesses: 4,
      recentFailures: 0,
      observedAt: new Date(0),
    },
    {
      sourceId: 'movienerds:movienerds.site',
      lastOutcome: 'healthy',
      recentSuccesses: 3,
      recentFailures: 0,
      observedAt: new Date(0),
    },
    {
      sourceId: 'pressplay:pressplayz.top',
      lastOutcome: 'healthy',
      recentSuccesses: 2,
      recentFailures: 1,
      observedAt: new Date(0),
    },
    {
      sourceId: 'sweetfox:111flix.net',
      lastOutcome: 'healthy',
      recentSuccesses: 3,
      recentFailures: 0,
      observedAt: new Date(0),
    },
  ],
};
