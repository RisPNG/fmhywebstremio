# Deploy the addon

## Build and start the server

Use the Node.js version in [mise.toml](../mise.toml). From the project folder, run the following commands.

```sh
npm ci
npm run build
npm start
```

The [Procfile](../Procfile) uses the same start command. The server reads `PORT` from the hosting platform and defaults to `51546`.

## Check the deployment

Before publishing, run `npm run verify:deployment`. It builds and starts the production entry point on a temporary local port, then verifies readiness, manifest, configuration, and stream-route contracts.

The contract check runs in development mode. Verify the deployed revision and production startup results through `/stats` and the eligible sources through `/live`, then request known movie and episode streams and read their media. Source reachability and extraction checks must run from the hosting network, where upstream access rules can differ from the local network.

Expose the service over HTTPS and verify these endpoints before installing it in Stremio:

- `/startup` and `/ready` return `{ "status": "ok" }`;
- `/manifest.json` returns the `fmhy-webstream` manifest by default;
- `/configure` renders the configuration page;
- `/stream/movie/<id>.json` reaches the stream adapter.

Production deployments may set `MANIFEST_ID` and `MANIFEST_NAME`, but each independently deployed fork must keep a unique manifest ID. FMHY synchronization is maintenance work and must not run on the user stream-request path.

Ordinary Stremio IMDb IDs are resolved through Cinemeta. `TMDB_ACCESS_TOKEN` is optional and enriches explicit `tmdb:` requests for source families that search by title and year; ID-native families can serve explicit TMDB requests without it.

## Maintain sources

Before implementing a source, run `npm run probe:reachability -- vidbox.vc soapgo.to bingebang.tv` from the deployment environment. On Render's built service, use `node dist/cli/probe-reachability.js vidbox.vc soapgo.to bingebang.tv`. The command accepts at most ten exact domains from a freshly fetched FMHY directory, uses the existing bounded transport, and prints sanitized results with the deployment revision. It does not change source eligibility or expose an HTTP endpoint. A `reachable` result only confirms a page response; extraction and external playback still require the full audit and production verification.

The maintainer's Linux workstation has an authorized SSH key and the `fmhy-render` host alias in `~/.ssh/config`. Use `ssh fmhy-render` for this service's shell without a dashboard login. Render uses its own Node runtime and does not have mise installed. The key remains outside the repository and can be revoked under Render Account settings → SSH Public Keys → Faris Linux workstation.

Run `npm run test:extractability` before committing an extractor change. In addition to the ignored live report, the command refreshes the committed deployment registry with every currently passed source. This makes passed sources available to stateless Render deployments as soon as the commit is deployed.

Hosts with shared persistent storage may additionally run `npm run maintain:extractability` as a separate long-lived process. It refreshes the persisted FMHY source registry and dependency report every six hours by default. Release a one-shot audit's generated deployment registry to change the production source set. The addon reloads dependency edges every minute, but persisted source eligibility never overrides the shipped registry or production startup validation.
