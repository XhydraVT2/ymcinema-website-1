# YMCINEMA — Safari MKV playback trial

This incremental patch assumes the previous Provider and Apple Smart Play Trial
is already deployed. It adds an experimental browser-side MKV remuxer using
Mediabunny 1.66.7. It copies compatible original video and audio packets into
small fragmented MP4 chunks; it does not require a separately hosted MP4/HLS
version or convert the entire file before starting. Use streams and files you
have permission to play.

## Install

1. Extract the ZIP into the root of the existing website project, retaining the
   folders and replacing matching files.
2. Commit all included files to GitHub. The updated package.json and
   package-lock.json install the new Mediabunny dependency during Vercel build.
3. In Vercel -> Settings -> Environment Variables, add:
   YM_SAFARI_MKV_TRIAL_ENABLED=true (Production).
4. Redeploy the latest commit. No manifest, Supabase or TV app change needed.

## Test on iPhone/iPad/Mac Safari

1. Open an authorized movie/episode through the existing HDHub Play route.
2. Select an individual provider tab (HDHub, DesiFlix, or PenguPlay). The default
   Apple Smart Play tab still looks for HLS/MP4, unchanged during this test.
3. Tap a Watch option labeled MKV experiment. Prefer a 1080p source first.
4. The player should show checking container/codecs, then preparing video
   fragments. If autoplay is blocked, tap Play. Allow up to 35 seconds for the
   experimental startup.
5. Check picture, sound, playback stability, pause/resume and buffered seeking.
   Send the exact displayed error if it does not play.

This new path activates only for an explicit MKV selection in the HDHub trial
on Apple browsers. Desktop Smart Play, normal playback, other routes, and the
existing account/device playback gate are not changed.

## Limits

- Remote media must allow web browser access (CORS) and suitable byte-range
  reads. There is no server media proxy or attempt to circumvent restrictions.
- Only codecs Safari can decode inside MP4 are supported. The experiment selects
  a compatible original audio track, and fails if audio exists but cannot be
  safely copied, rather than playing silently. It does not transcode video/audio.
- The first experiment has rolling buffered seek only, not full random access
  or resume from arbitrary offsets. It retains a limited buffer and throttles
  processing when ahead of playback. No embedded subtitles, multiple audio
  switching or casting in the MKV mode.
- No guarantee for every file, 4K or long movie playback. Native iPhone Safari
  playback still needs testing. ManagedMediaSource requires recent Safari.

## Rollback

Set YM_SAFARI_MKV_TRIAL_ENABLED=false in Vercel and redeploy. This disables the
new MKV playback path without disturbing your existing Smart Play settings.

## Verified locally

- 66 automated tests passed (including generated H.264/AAC MKV to fragmented
  MP4, stream verification with ffprobe, codec rejection and buffered seek).
- Next.js production build passed.
- Headless Chromium played the generated H.264/AAC MKV through the exact remux
  module both from a local Blob and over HTTP byte-range requests, with picture
  and a buffered seek to 3 seconds. This is not an iPhone/Safari device test.
