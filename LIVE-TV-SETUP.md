# YMCINEMA — Live TV update

This is an additive patch for the supplied working project (archive commit
294e4573d50133c1af65c4c7d610ea9e87575891). Extract the ZIP at the repository root,
preserving directories; overwrite only matching files. Do not replace the entire
repository or remove existing files.

## Vercel setup

1. In the existing YMCINEMA Vercel project, open Settings → Environment Variables.
2. Add `STREMIO_LIVE_TV_MANIFEST` with your full private HighFly Sports Streams
   manifest JSON URL. Set it for Production (and Preview only if intended).
   Enter the URL there yourself; never put the real URL in GitHub or a public
   `NEXT_PUBLIC_` variable.
3. Keep the existing Supabase, private access, TMDB, and provider settings.
   Live TV is available only when `YM_PRIVATE_ACCESS_ENABLED=true` and the
   existing device registration and simultaneous stream functions are working.
   No new database tables, SQL migrations, packages, or provider variables
   are required.
4. Commit the changed/new files to the existing branch and deploy (or redeploy
   after adding the environment variable).
5. Sign in as a member on a registered device and open `/live-tv` from the menu.
   Select a returned event, then a numbered Watch option, then press Play.
   Use Reconnect / fresh links if a temporary link expires.

## Verification

- Run `npm install`, then `npm run build` and
  `node --test tests/live-tv.test.mjs` from the repository root.
- Confirm cricket catalog entries appear first, with accurate live/upcoming
  badges only where the provider supplies evidence. Empty categories are
  hidden; no fixtures are fabricated.
- Select a live event, check Watch labels, test native playback on iPhone/iPad
  Safari and HLS playback in a desktop browser, switch sources, and stop playback.
- With two registered devices, confirm the site's existing stream limit rejects
  a new viewing session when the limit has been reached. Confirm revocation
  stops playback and that leaving or stopping releases the session.
- Confirm existing movie and series playback, sign-in, and membership pages
  work as before.

## Scope and limitations

The adapter makes fresh uncached requests to the configured manifest and
advertised sport catalogs. The private manifest URL is never returned to
the browser; the temporary media link must reach the authorized browser
for direct playback. Live catalog and stream APIs fail closed when private
access is disabled. Stream resolution verifies a current playback session
using the existing heartbeat RPC. The player uses native HLS where supported
and the existing hls.js package otherwise, with explicit playback (no
autoplay). There is no media proxy or workaround for provider CORS, unsupported
codecs, required custom request headers, DRM, or blocked streams. Use only
streams you are authorized to deliver.

Provider responses were simulated in automated tests; the actual tokenized
manifest and real live playback need deployment verification. The UI supports
standard Stremio sport catalogs (metas) and URL-based HLS/MP4 streams.
