# YMCINEMA Safari MKV diagnostic update

Incremental patch for the already deployed Safari MKV Playback Trial.
This adds diagnostics, not a promise of a fix for a particular remote file.

1. Extract into your existing website project root, keep folders intact, commit
   to GitHub, and let Vercel deploy. Keep YM_SAFARI_MKV_TRIAL_ENABLED=true.
   No new dependency, manifest, Supabase or Android TV changes.
2. On the iPhone, open https://ymcinemavm.vercel.app/mkv-diagnostic after signing
   in as usual. Test Native MP4, then Test MKV. If necessary, tap the video's
   play control. Both tests use a generated four-second color-pattern video
   with a tone; the MKV test remuxes a small local Blob into fragmented MP4.
   The sample is original and contains no third-party movie footage.
3. Send the result log screenshot after each test. If the MKV sample plays,
   the browser remux path works with compatible local media. Retry the
   original authorized MKV Watch option and send the new error screenshot.
   If the native sample or MKV sample fails, the diagnostic log identifies
   where the local playback path failed.
4. Remote stream errors now show a fixed diagnostic stage, safe error category,
   HTTP code when available and range header visibility. Network/CORS
   failures are not distinguishable with certainty from the browser alone.
   No signed source URL, raw exceptions, or credentials appear in messages.

The existing Smart Play paths remain unchanged. The experiment is manual only;
full random-access seeking, multiple audio track switching and embedded
subtitles are not implemented. If remote media does not allow web fetch access,
the provider must support browser playback or supply an authorized compatible
stream. This patch does not proxy media or bypass host restrictions.

Rollback: set YM_SAFARI_MKV_TRIAL_ENABLED=false and redeploy.
