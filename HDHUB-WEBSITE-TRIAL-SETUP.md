# YMCINEMA — HDHub website trial (Stage 1)

This archive is a **patch**, with paths relative to your existing GitHub repository.
Copy the included files into the matching locations and commit them. Do not replace
or delete the rest of the repository. No website database migration or TV app change
is required.

## Vercel setup

Add these environment variables to the existing project, in the environment where you
want to test (Production or Preview). If testing on the live Production website,
the button is visible to existing permitted members while enabled.

| Key | Value |
| --- | --- |
| YM_HDHUB_TRIAL_ENABLED | true |
| STREMIO_HDHUB_MANIFEST | The same complete manifest URL already in the local Android TV secrets.properties |

Keep the manifest server-side (Secret, not NEXT_PUBLIC). Do not paste it into GitHub.
Keep all existing manifest variables and the existing Supabase settings unchanged.
Redeploy after setting the variables.

## Test

1. Open a movie detail page and select **HDHub Play**.
2. It opens a separate page and tries to start automatically using the existing video
   controls and viewing-access gate.
3. Smart Play prioritizes known HLS/MP4 containers and selects higher quality first
   within the same compatibility tier. It tries at most three candidates, within a
   14-second startup budget *after* source lookup and viewing authorization.
4. Each Watch source is still listed with quality and container format. Press a Watch
   button to try it manually. Smart Play can be restarted deliberately; this restarts
   the playback attempt from the beginning.
5. For series, test an individual episode from the episode card or use the season
   and episode selectors in the HDHub page.
6. On Safari (including iPhone/iPad), known MKV sources are skipped by Smart Play,
   and the browser may ask you to tap Play. Known format is not a guarantee of
   supported codecs, CORS, range seeking or audio.
7. Apple Streams, More Streams and Original Play are separate fallback links.
   The selected season and episode are preserved where applicable. The fallback is
   a user choice during this trial so you can tell exactly what HDHub itself can play.
8. Automatic source switching stops once playback actually begins. This update
   does not yet add midstream recovery or synchronized Continue Watching to the website.
   Existing TV synchronization is untouched.

No server-side video proxy or conversion was added. If HDHub supplies only MKV or
unsupported codecs for a title, Safari might require the existing Apple provider.
Startup time depends on the provider, the connection and browser autoplay policy;
10 seconds is a target, not a guarantee.

## Turn the trial off

Set YM_HDHUB_TRIAL_ENABLED=false in Vercel and redeploy. This hides the detail/episode
buttons and disables both the trial page and source API. The manifest can stay in
Vercel or be removed. Original web playback and the TV app remain unchanged.

## Verification

- Production build completed with placeholder configuration.
- All 53 automated tests passed, including 8 HDHub-specific tests.
- Local HTTP smoke checks: flag off returns 404; malformed episode with flag on returns 400.
- No live HDHub stream was accessed or tested; the actual configured manifest and
  physical Windows/Apple device testing are still needed.

Included existing files: lib/Detail.js, components/EpisodeBrowser.js,
components/TestStreamPlayer.js, app/apple-streams/[type]/[id]/page.js,
app/more-streams/[type]/[id]/page.js, env.local.example.

Included new files: lib/hdhub-trial.mjs, lib/hdhub-smart.mjs,
app/api/hdhub-streams/route.js, app/hdhub-play/[type]/[id]/page.js,
tests/hdhub-trial.test.mjs.
