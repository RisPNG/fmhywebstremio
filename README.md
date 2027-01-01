<p align="center"><img src="https://emojiapi.dev/api/v1/spider_web/256.png" width="80" alt=""></p>
<h1 align="center">FMHY's Website Streamer Addon for Stremio</h1>
<p align="center">Find streams for movies and series from sites listed by FMHY.</p>

## Install the addon

Open `/configure` on the HTTPS server hosting the addon. Select any sites you want to leave out, then choose **INSTALL** to open Stremio. You can also choose **Copy URL** to copy the manifest link with your selection.

Open a movie or an episode in Stremio. Each result shows the source and resolution on the first line and the audio language on the second. Availability depends on which [FMHY sources](https://github.com/fmhy/FMHY/wiki/Streaming) are working when you make the request.

To host your own copy, follow the [deployment guide](docs/deployment.md). It covers the build, startup checks and configuration page.

## Development

Use the Node.js version in [mise.toml](mise.toml). With mise active, run these commands from the project folder. If the shell selects a system installation of npm, prefix the command with `mise exec --`.

```sh
mise install
npm ci
npm run ci
npm run build
```

`npm run verify:contracts`, `npm run verify:diagnostics` and `npm run verify:registry` check individual parts of the addon. The generated registry is committed and checked in CI.

- [How a request works](docs/sources.md) explains how the addon selects sources and checks results.
- [Live extractability report](docs/sources.md#live-extractability-report) covers the maintenance checks.
- The [architecture](blueprint/ARCHITECTURE.md) and [implementation plan](blueprint/PLAN.md) describe the original design.

## License

This fork of [WebStreamrMBG](https://github.com/newman2x/WebStreamrMBG) keeps the [MIT License](LICENSE.txt).
