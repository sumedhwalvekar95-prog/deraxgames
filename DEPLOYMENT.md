# DERAX GAMES — deployment and integration notes

## Included

- Existing DERAX website pages, styling and supplied brand artwork.
- Nexora's actual browser client, shipped `dist/bundle.js`, source files and game assets.
- Deadfall Protocol's actual browser client, shipped `dist/bundle.js`, source files, models, textures, audio and server source.
- Nexora's separate Colyseus server source in `backend/nexora-server/` (without vendored `node_modules`).
- Same-origin launch pages at `/play/nexora/` and `/play/deadfall/`.
- Fullscreen controls and direct return links to DERAX.

## Static website deployment

Publish the contents of this directory as the site root on Cloudflare Pages, Netlify, or a static host that supports large static assets and custom domains. Do not publish the ZIP itself as the site root. Configure the DERAX domain to point to that deployment.

Game clients are served from `/games/nexora/` and `/games/deadfall/`. Launch shells are served from `/play/nexora/` and `/play/deadfall/`. The launch pages no longer redirect to Vercel or itch.io.

## Nexora multiplayer

The newly supplied Nexora client ZIP is now the integrated client. Its source and shipped `dist/bundle.js` both target:

`https://nexora-multiplayer-production.up.railway.app`

The integration preserves that Railway endpoint and the Colyseus client. The supplied package documents the flat-versus-nested matchmaking response compatibility fix; comparison against the previously integrated Nexora package shows that the SDK compatibility code was already present there, while this new package changes the configured server endpoint in both source and compiled bundle. Moving the browser client does not require changing the multiplayer host. The included `backend/nexora-server/` project is a separate Colyseus server source tree; it is not proven to be the currently deployed production room server. Do not point the client at it unless you deploy and validate that exact server and its room protocol.

If the existing Colyseus service is retired, deploy the correct compatible Colyseus server separately (Railway or Colyseus Cloud), then update the endpoint in `games/nexora/src/multiplayer.ts` and rebuild the client bundle. The shipped bundle must also be rebuilt because the HTML loads `dist/bundle.js`.

## Deadfall Protocol multiplayer

The Deadfall client currently defaults to `ws://localhost:8080`. That is a development default, not a public production endpoint. The supplied server is in `games/deadfall/server/` and uses a Node.js WebSocket server on `process.env.PORT` (default 8080).

To enable Deadfall multiplayer publicly:
1. Deploy `games/deadfall/server/` as a separate Node.js service (Railway is suitable).
2. Set its start command to `npm start` and use Node.js 22 or a compatible supported runtime.
3. Obtain the deployed service's secure WebSocket URL (`wss://...`).
4. In Deadfall's multiplayer setup UI, enter that URL instead of localhost.

Single-player browser gameplay does not require this WebSocket server. The source bundle's multiplayer code remains included.

## Runtime dependencies and browser requirements

Both games are WebGL browser games. Players need a modern browser with WebGL support. Nexora uses its existing Colyseus networking dependency. Deadfall's supplied HTML uses import-map URLs for Three.js and Rapier from jsDelivr and a touch-gamepad script from Google's gstatic host. Those remain external runtime dependencies; the game files themselves are served from DERAX. Fully self-hosting those libraries requires vendoring compatible versions and retesting the build, rather than blindly replacing URLs.

## Legal / asset-rights check

The supplied Deadfall `LICENSES.txt` documents licenses for included software libraries (including Three.js and Rapier). It does not, by itself, establish ownership or redistribution rights for every original game asset, model, texture, sound, font or other creative work. Confirm DERAX has the necessary rights for all bundled game content and third-party dependencies before making the deployment public. The supplied notices and license file are preserved.

## Validation performed

- Confirmed both supplied game projects contain browser entry HTML and a compiled `dist/bundle.js`.
- Confirmed Nexora has a Colyseus endpoint configured in source.
- Confirmed Deadfall contains a WebSocket server source and a localhost development default.
- Confirmed DERAX's previous PLAY links pointed to Vercel and itch.io and replaced them with same-origin launch routes.

A live multiplayer session, production backend health, browser rendering on target devices, and the legal status of every game asset cannot be verified from ZIP contents alone. Test these in the deployed environment before announcing public availability.


## Nexora update from the additional client ZIP

The additional `nexora-arena-client-host-fix.zip` replaces the earlier Nexora client files in this package. Its `src/multiplayer.ts` and compiled `dist/bundle.js` point at the Railway host above. The package includes `README-COLYSEUS-RESPONSE-FIX.md`, which documents the flat-versus-nested Colyseus seat-reservation response fix. Comparing the new ZIP with the previously integrated client shows that the SDK compatibility code was already present; the material client change in this ZIP is the configured server endpoint. The game launcher loads this actual compiled bundle through the game's own `index.html`.

This update addresses the client-side compatibility issue described by the supplied package. It does not establish that the Railway service is currently online, that it exposes the expected `my_room` room, or that its server and client Colyseus protocol versions match. Verify those in a live browser session. If the browser's Network → WS panel shows a failed handshake, the server deployment/logs and exact close/error response are needed to identify the remaining issue.


## Project Cosmos integration

The Project Cosmos ZIP contains a real Three.js browser game with a compiled `dist/bundle.js`, source TypeScript, GLB models, textures, fonts and audio. It has been added under `games/cosmos/`, with a DERAX detail page (`cosmos.html`), home/library cards, same-origin launcher (`play/cosmos/`) and original generated cover art (`assets/cosmos-cover.webp`).

The game HTML uses an import map to load Three.js 0.186.1 and Rapier 0.21.0 from jsDelivr, plus a touch-gamepad script from gstatic. The compiled bundle includes a local-storage fallback for its Pillowfort save-state integration, so ordinary local saves do not require a Pillowfort runtime. These CDN dependencies remain external; fully self-hosting them requires vendoring and retesting the exact versions. The game is a browser WebGL project, but gameplay rendering and input still need live testing on supported browsers.

The ZIP includes `LICENSES.txt` for bundled third-party libraries. It does not establish rights to every original game asset; confirm ownership/permission for all creative assets before public distribution.
