import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express, { NextFunction, Request, Response } from 'express';
// eslint-disable-next-line import/no-named-as-default
import rateLimit from 'express-rate-limit';
import winston from 'winston';
import { RuntimeStremioAdapter } from './addon/stremio-adapter';
import { HlsRelay } from './addon/stremio-adapter/hls-relay';
import { ConfigureController, HlsRelayController, ManifestController, StreamController } from './controller';
import { RuntimeStreamEngine, StremioMediaResolver } from './engine/core';
import { defaultFamilyHealthCorpora, DependencyGraph, FamilyHealthRunner, JsonDependencyStore, type SourceFamily } from './engine/health';
import { StreamSelector } from './engine/protocols';
import { deploymentSourceRegistry, MatcherRegistry, RegistryExtractorLookup, SourceRegistry } from './engine/registry';
import { ExtractionResolver } from './engine/resolver';
import { TransportDirector } from './engine/transport';
import { extractorRegistry as runtimeExtractorRegistry } from './extractors/registry.generated';
import { AnicineFamily } from './extractors/sources/anicine-family';
import { Arc018Family } from './extractors/sources/arc018-family';
import { ArrowTvFamily } from './extractors/sources/arrowtv-family';
import { AtlanticFamily } from './extractors/sources/atlantic-family';
import { BiliBiliFamily } from './extractors/sources/bilibili-family';
import { BingeBangFamily } from './extractors/sources/bingebang-family';
import { CineforkFamily } from './extractors/sources/cinefork-family';
import { CinegoFamily } from './extractors/sources/cinego-family';
import { CinemaOsFamily } from './extractors/sources/cinemaos-family';
import { CineruvFamily } from './extractors/sources/cineruv-family';
import { CinetaroFamily } from './extractors/sources/cinetaro-family';
import { CinriftFamily } from './extractors/sources/cinrift-family';
import { CynevaFamily } from './extractors/sources/cyneva-family';
import { DooplayFamily } from './extractors/sources/dooplay-family';
import { FlyflixFamily } from './extractors/sources/flyflix-family';
import { GreyBoxFamily } from './extractors/sources/greybox-family';
import { KkPhimFamily } from './extractors/sources/kkphim-family';
import { MilkBoxFamily } from './extractors/sources/milkbox-family';
import { MovieNerdsFamily } from './extractors/sources/movienerds-family';
import { MovyFamily } from './extractors/sources/movy-family';
import { PressPlayXFamily } from './extractors/sources/pressplayx-family';
import { PStreamFamily } from './extractors/sources/pstream-family';
import { SixtySevenMoviesFamily } from './extractors/sources/sixty-seven-movies-family';
import { SoaperFamily } from './extractors/sources/soaper-family';
import { TmdbEmbedCatalogFamily } from './extractors/sources/tmdb-embed-catalog-family';
import { envGet, envIsProd } from './utils';

if (envIsProd()) {
  console.log = console.warn = console.error = console.info = console.debug = () => { /* disable in favor of logger */ };
}

const logger = winston.createLogger({
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.cli(),
        winston.format.timestamp(),
        winston.format.printf(({ level, message, timestamp, id }) => `${timestamp} ${level} ${id}: ${message}`)),
    }),
  ],
});

const crashLogPath = join(tmpdir(), 'fmhy-webstream-crash.log');

process.on('uncaughtException', (error: Error) => {
  const msg = `Uncaught exception caught: ${error}, cause: ${error.cause}, stack: ${error.stack}`;
  console.error(msg);
  logger.error(msg);
  appendFileSync(crashLogPath, `${new Date().toISOString()} ${msg}\n`);
  process.exit(1);
});

process.on('unhandledRejection', (error: Error) => {
  const msg = `Unhandled rejection: ${error}, cause: ${error.cause}, stack: ${error.stack}`;
  console.error(msg);
  logger.error(msg);
  appendFileSync(crashLogPath, `${new Date().toISOString()} ${msg}\n`);
});

process.on('SIGTERM', () => {
  const msg = 'SIGTERM received';
  console.error(msg);
  appendFileSync(crashLogPath, `${new Date().toISOString()} ${msg}\n`);
  process.exit(0);
});

process.on('SIGINT', () => {
  const msg = 'SIGINT received';
  console.error(msg);
  appendFileSync(crashLogPath, `${new Date().toISOString()} ${msg}\n`);
  process.exit(0);
});

const addon = express();
addon.set('trust proxy', true);
addon.get('/', (_req, res) => {
  res.redirect('/configure');
});

if (envIsProd()) {
  addon.use(rateLimit({ windowMs: 60 * 1000, limit: 30, skip: req => req.path.startsWith('/hls-relay/') }));
  addon.use('/hls-relay', rateLimit({ windowMs: 60 * 1000, limit: 300 }));
}

addon.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Request-ID', randomUUID());

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');

  if (envIsProd()) {
    res.setHeader('Cache-Control', 'public, max-age=10');
  }

  next();
});

const runtimeTransport = new TransportDirector({ perHostConcurrency: 2 });
const runtimeRelay = new HlsRelay();
const runtimeSourceRegistry = new SourceRegistry();
const runtimeDependencies = new DependencyGraph();
const startupValidation = new Map<string, unknown>();
const runtimeDependencyStore = new JsonDependencyStore(`${envGet('EXTRACTABILITY_DATA_DIR') ?? '.data/extractability'}/dependencies.json`);
const runtimeFamilies = new Map<string, SourceFamily>([['anicine', new AnicineFamily()], ['arc018', new Arc018Family()], ['arrowtv', new ArrowTvFamily()], ['atlantic', new AtlanticFamily()], ['bilibili', new BiliBiliFamily()], ['bingebang', new BingeBangFamily()], ['cinemaos', new CinemaOsFamily()], ['cineruv', new CineruvFamily()], ['cinefork', new CineforkFamily()], ['cinego', new CinegoFamily()], ['cinetaro', new CinetaroFamily()], ['cinrift', new CinriftFamily()], ['cyneva', new CynevaFamily()], ['dooplay', new DooplayFamily()], ['flyflix', new FlyflixFamily()], ['greybox', new GreyBoxFamily()], ['kkphim', new KkPhimFamily()], ['milkbox', new MilkBoxFamily()], ['movienerds', new MovieNerdsFamily()], ['movy', new MovyFamily()], ['pressplayx', new PressPlayXFamily()], ['pstream', new PStreamFamily()], ['sixty-seven-movies', new SixtySevenMoviesFamily()], ['soaper', new SoaperFamily()], ['tmdb-embed-catalog', new TmdbEmbedCatalogFamily()]]);

addon.use('/', (new ConfigureController(runtimeSourceRegistry)).router);
addon.use('/', (new ManifestController(runtimeSourceRegistry)).router);

const runtimeResolver = new ExtractionResolver(new RegistryExtractorLookup(new MatcherRegistry(runtimeExtractorRegistry)), runtimeTransport, { onDelegation: (_parent, child) => {
  const sourceId = child.hints?.['sourceId'];
  const familyId = child.hints?.['sourceExtractor'];
  if (typeof sourceId === 'string' && typeof familyId === 'string') runtimeDependencies.record({ sourceId, familyId, provider: child.url.hostname, observedAt: new Date() });
} });
const runtimeHealth = new FamilyHealthRunner(runtimeResolver, new StreamSelector(runtimeTransport), runtimeTransport, runtimeSourceRegistry, 0.5, runtimeDependencies);
const runtimeEngine = new RuntimeStreamEngine(new StremioMediaResolver(runtimeTransport, envGet('TMDB_ACCESS_TOKEN') ?? ''), runtimeSourceRegistry, runtimeFamilies, runtimeResolver, runtimeTransport, runtimeDependencies, runtimeDependencyStore);
addon.use('/', (new HlsRelayController(runtimeRelay)).router);
addon.use('/', (new StreamController(logger, new RuntimeStremioAdapter(runtimeEngine, runtimeSourceRegistry, runtimeRelay))).router);

// error handler needs to stay at the end of the stack
addon.use((err: Error, _req: Request, _res: Response, next: NextFunction) => {
  logger.error(`Error: ${err}, cause: ${err.cause}, stack: ${err.stack}`);

  return next(err);
});

addon.get('/startup', async (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

addon.get('/ready', async (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

addon.get('/live', async (_req: Request, res: Response) => {
  const sources = runtimeSourceRegistry.runtimeEligible();
  const details = Object.fromEntries(sources.map(source => [source.canonicalDomain, runtimeSourceRegistry.health().get(source.id)?.lastOutcome]));
  res.status(sources.length > 0 ? 200 : 503).json({ status: sources.length > 0 ? 'ok' : 'error', details });
});

addon.get('/stats', async (_req: Request, res: Response) => {
  res.json({
    revision: envGet('RENDER_GIT_COMMIT') ?? 'development',
    runtime: { node: process.version, undici: process.versions['undici'], platform: process.platform },
    sources: runtimeSourceRegistry.list().length,
    runtimeEligible: runtimeSourceRegistry.runtimeEligible().length,
    dependencies: runtimeDependencies.list().length,
    startupValidation: Object.fromEntries(startupValidation),
  });
});

const port = parseInt(envGet('PORT') || '51546');
(async () => {
  runtimeSourceRegistry.restore(deploymentSourceRegistry);
  runtimeDependencies.restore(await runtimeDependencyStore.load());
  if (envIsProd()) {
    for (const source of runtimeSourceRegistry.runtimeEligible()) {
      const family = source.family && runtimeFamilies.get(source.family.id);
      const corpus = source.family && defaultFamilyHealthCorpora.get(source.family.id);
      if (family && corpus) {
        const outcome = await runtimeHealth.run(source, family, corpus, new AbortController().signal);
        startupValidation.set(source.id, { status: outcome.status, extractable: outcome.extractable, cases: outcome.cases.map(test => ({ caseId: test.caseId, stages: test.stages, ...(test.failure && { failure: { code: test.failure.code, stage: test.failure.stage, targetHost: test.failure.targetHost, ...(test.failure.diagnostic.status !== undefined && { status: test.failure.diagnostic.status }), ...(test.failure.diagnostic.contentType && { contentType: test.failure.diagnostic.contentType }), ...(test.failure.diagnostic.transport && { transport: test.failure.diagnostic.transport }) } }) })) });
      }
    }
  }
  const dependencyReloadIntervalMs = Number(envGet('EXTRACTABILITY_RELOAD_INTERVAL_MS') ?? 60000);
  if (dependencyReloadIntervalMs > 0) setInterval(() => {
    void runtimeDependencyStore.load().then(edges => edges.forEach(edge => runtimeDependencies.record(edge))).catch((error: unknown) => logger.error(`Could not reload extraction dependencies: ${error instanceof Error ? error.message : String(error)}`));
  }, dependencyReloadIntervalMs).unref();
  addon.listen(port, (error) => {
    if (error) throw error;
    logger.info(`Add-on Repository URL: http://127.0.0.1:${port}/manifest.json`);
  });
})();
