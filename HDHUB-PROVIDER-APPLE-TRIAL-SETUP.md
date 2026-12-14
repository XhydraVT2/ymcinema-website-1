# YMCINEMA website — provider and Apple Smart Play trial

## Install
Extract the ZIP into the root of the existing GitHub website project, preserving directories and replacing the matching files. Commit them and let Vercel deploy. This is an incremental patch for the already deployed HDHub Smart Play trial, not a full website replacement.

No new environment variables are required if the existing HDHub and PenguPlay settings are configured. Keep the existing private manifest URLs in Vercel:
- YM_HDHUB_TRIAL_ENABLED=true
- STREMIO_HDHUB_MANIFEST
- STREMIO_PENGU_MANIFEST
- STREMIO_APPLE_MANIFEST / STREMIO_PLAVIO_MANIFEST / STREMIO_CLOUD_MANIFEST (if configured)
- Optional STREMIO_DESIFLIX_MANIFEST overrides the existing STREMIO_EXTRA_MANIFEST or the site's existing DesiTVHub default.

Do not put private manifest URLs in GitHub. No new SQL, Android TV or Fire TV update is required.

## Test
1. Windows: open the existing HDHub Play option. It still defaults to HDHub Smart Play. Select DesiFlix or PenguPlay at the top to test a title unavailable on HDHub. Each individual mode searches only its own provider.
2. iPhone/iPad/Mac Safari: open HDHub Play. The default is Apple Smart Play; it looks for recognized HLS or MP4 candidates across the configured providers. It skips known MKV and unidentified formats rather than assuming they are compatible.
3. The available Watch options remain available for manual testing. Other existing playback routes are unchanged.
4. Test a series episode as well as movies and test both working and missing titles. Provider tabs preserve the selected season and episode.

Apple-compatible containers do not guarantee compatible codecs or a playable stream. Browser autoplay restrictions may require a tap. The trial does not transcode or remux media. Stream lookup and playback depend on provider availability. This update adds routing and playback selection, not website/TV Continue Watching synchronization.

## Rollback switches (optional)
- YM_HDHUB_BACKUP_TEST_ENABLED=false hides the individual DesiFlix and PenguPlay trial choices, independently of Apple auto mode.
- YM_APPLE_AUTO_ENABLED=false restores the HDHub trial default on Safari.
- YM_HDHUB_TRIAL_ENABLED=false disables the whole HDHub trial.
Redeploy after changing an environment variable.

## Verification
62 automated tests passed; Next.js production build passed. Actual playback on live providers and Safari devices still needs real-device testing.
