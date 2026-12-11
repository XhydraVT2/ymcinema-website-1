# YMCINEMA casting preview — not a production rollout

The only existing files modified are the dedicated Apple streams page and the
shared player component (optional control only). The normal media loading,
Watch options, autoplay, account/device/stream checks and Live TV are unchanged.

## Install safely
1. Create a new GitHub branch from the **current deployed version** (e.g.
   `casting-preview`). Do NOT upload to main or promote a deployment.
2. Extract this ZIP into the branch at the repository root, preserving paths.
   Commit the changed files. If your current player differs from the last
   working copy, compare the two small integration edits before replacing it.
3. In Vercel, add `YM_CAST_PREVIEW` = `true` as a Config environment
   variable for **Preview only** (prefer scope to the testing branch).
4. Redeploy that branch if needed, then open its Preview URL. Sign in normally,
   select a movie or episode and open Safari/iPhone/iPad streaming.
   Verify the preview URL is private; never share a privileged preview bypass.
5. Select a Watch option. An optional AirPlay or Google Cast control appears
   below the existing player. AirPlay opens Apple's native picker. On Android
   Chrome or desktop Chrome, Google Cast first initializes the SDK; tap again
   to choose a TV. Use the same Wi-Fi network. Google Cast needs a compatible
   receiver and a source playable by that receiver; normal viewing still works
   if casting fails.

## Test
- Verify normal playback before using either button.
- Test AirPlay video + audio, disconnect, and normal local playback.
- If only audio plays, use iPhone Control Center > Screen Mirroring instead;
  the source/receiver may not support the video codec or direct HLS delivery.
  An AirPlay picker alone cannot repair the source.
- Test Google Cast with a compatible, authorized HLS/MP4 stream. Try Stop
  casting, changing the Watch option, switching episodes, and returning to
  local playback. Verify the TV stops on membership/device revocation.
- Check that the live TV and other pages are unchanged.
- Test receiving first with the admin account, not an existing customer.

## Important limitation
The default Google receiver loads the media independently. The code
revalidates the current viewing slot, tries to stop the receiver on local
play, page navigation, player unmount, and revocation, but cannot guarantee
that the television stops if the browser crashes or disconnects. Direct
preview casting is therefore **not approved for production use**. Strict
remote session enforcement would require a receiver and authorized media
delivery tied to server-side revocation. Phone/desktop screen mirroring
instead keeps playback within the existing player and is the safer fallback.
Preview-only gating prevents the control from appearing in Vercel production,
even if the flag is mistakenly enabled there.

## Disable / revert
Unset the Preview environment variable and redeploy, or delete the test branch.
There are no database changes, package installs, or production settings needed.
