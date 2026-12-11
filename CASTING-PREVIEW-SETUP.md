# YMCINEMA — admin-only casting test

This update replaces the preview-only switch with an active-administrator-only
test on the existing production website. The initial Casting Preview ZIP must
already be installed. No new environment variables are required.

1. Extract the update and commit the files to the existing main branch.
2. Let the normal production Vercel deployment finish.
3. Open YMCINEMA normally, sign in as an active administrator, choose a profile
   and a movie or episode, enter Safari/iPhone/iPad streaming, select a Watch
   option, then look below the player for AirPlay or Google Cast.
4. Normal viewers do not receive the experimental casting UI. Keep private
   access enabled; never change or remove the production authentication keys.

Test with media you are authorized to use. AirPlay may still be audio-only
depending on receiver/codec/source compatibility. Screen mirroring is a fallback.
Google Cast can require a second tap after initialization. The default receiver
can continue playback independently of the browser if disconnected; the
experiment is restricted to administrators, not released to regular members.
Test stop casting, switching source, navigation, and regular local playback.

Optional emergency off switch: add YM_CAST_ADMIN_TEST=false (Config, Production)
and redeploy. Existing YM_CAST_PREVIEW entries have no effect on main.
There are no changes to authentication, device/stream limits, source selection,
normal playback, Live TV, or the database. The extra admin lookup fails closed
if unavailable, so ordinary playback is not interrupted by an auth lookup error.
