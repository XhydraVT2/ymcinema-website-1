# Safari MKV normal request behavior test

Incremental update for the Safari MKV Diagnostic patch. Replace
lib/safari-mkv-remux.mjs and tests/safari-mkv-remux.test.mjs with the included
files. Commit to GitHub and wait for Vercel to deploy. Keep
YM_SAFARI_MKV_TRIAL_ENABLED=true as before. No new variables or dependencies.

The experimental MKV request uses the web platform's standard
strict-origin-when-cross-origin referrer policy rather than no-referrer.
This allows the actual website origin to be disclosed on ordinary
cross-origin HTTPS requests. It does not impersonate any other origin,
send third-party credentials, proxy the server, or override access rules.
Other playback modes are unchanged.

On the iPhone, after deployment, reload the title page and test an authorized
MKV option, preferably 1080p. Send the resulting error if it still fails.

If the server continues returning HTTP 403 or a NETWORK error, the media
provider needs to verify authorization for your website, browser CORS
support, byte-range GET requests and Content-Range exposure. There is no
client-side guarantee of access to remote streams.

Local verification: all 68 automated tests passed; an approved test origin
served an MKV through normal cross-origin Range requests, playback and buffered
seeking passed. Real provider playback on Safari is still unverified.
