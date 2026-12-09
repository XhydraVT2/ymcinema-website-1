# YMCINEMA — Viewer profiles

Additive profile selection for private access mode only. Each member can create
up to 10 named profiles, with six original gradient avatars. The chooser appears
at the start of a new tab/session, remembers the selection within that tab, and
offers an animated personalized greeting. Switch profiles from the account menu.

## Deploy
1. Run the entire separate YMCINEMA-Viewer-Profiles.sql in the existing YMCINEMA
   Supabase project; verify all three result columns are true.
2. Upload the changed files in the ZIP at the same paths, commit and wait for Vercel.
3. Test with an ordinary member and the admin account. Open a new tab, create two
   profiles, select one, switch, rename and delete a test profile. Check that no
   new device is registered by any profile operation. Test existing screen limits.
4. Existing members do not need new accounts or passwords.

The profile migration adds one table and one service-only creation function.
It does not replace any existing login, device, stream or membership function.
Profile names are scoped to the authenticated account. Profiles do not represent
individual authentication identities or grant extra devices or streams; existing
account-level limits and the admin exemption remain authoritative. Profiles do not
yet have separate watch history, preferences or parental controls.

Profile picker is separate from security. Existing account/admin recovery routes
remain accessible. If the profile service is temporarily unavailable, the picker
offers a retry and a continue-without-profile option; middleware still enforces
the existing security checks.

Rollback: revert only this ZIP's changes in GitHub and redeploy. The independent
profile table can remain in place; do not drop it merely to roll back the website.
