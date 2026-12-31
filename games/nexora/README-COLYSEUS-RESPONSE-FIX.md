# Nexora Arena — Colyseus seat-reservation response fix

## What was fixed

The browser app loads `dist/bundle.js` directly (see `index.html`). The previous client expected a nested matchmaking response (`data.room.roomId`), while the live Colyseus endpoint in the supplied DevTools screenshot returned the flat response shape:

```json
{
  "name": "my_room",
  "sessionId": "...",
  "roomId": "...",
  "processId": "...",
  "devMode": true
}
```

The client now accepts both the flat and nested response formats, normalizes room metadata, and uses `roomId` + `processId` to construct the WebSocket URL. Both `src/colyseusSdk.ts` and the shipped `dist/bundle.js` were updated because the HTML loads the bundle, not the TypeScript source.

## Apply / test

1. Back up your currently deployed game files.
2. Deploy the contents of this ZIP to the same static hosting location as your game, replacing the existing `dist/bundle.js` and `src/colyseusSdk.ts` (and keeping the rest of the project intact).
3. Hard-refresh the browser (`Ctrl+Shift+R`) so the old bundle is not cached.
4. Open DevTools → Network → enable Preserve log → choose the WS filter.
5. Try Quick Match. A successful HTTP reservation should now be followed by a WebSocket request using the returned `processId` and `roomId`.

## Important limitation

This fixes the exact invalid-seat-reservation bug demonstrated by the supplied response JSON. It does not prove that the WebSocket handshake or room gameplay succeeds; those depend on the deployed Colyseus server, registered `my_room` implementation, and its protocol/version. If the next error appears, capture the WebSocket request and its Messages/Frames or the Console error. Do not change the hosted server URL just to apply this client-side fix.
