# YMCINEMA — Admin member names, trials and renewal

This change is admin-only in the application. The database migration is additive:
it creates two nullable columns and one restricted function; it does not update
existing names, expiry dates, status, devices, viewing profiles or membership roles.

## Deployment
1. Preserve the current production deployment as a rollback point.
2. During a quiet period, run the separate YMCINEMA-Membership-Terms.sql in your
   existing Supabase SQL Editor. Copy the entire file. All three confirmation
   columns should be true. Do not run individual lines.
3. Add the changed files in the ZIP at their existing paths, preferably on a
   preview branch first. Preview may share production Supabase: use a disposable
   test member, not an actual community account. Do not change invite email
   redirect or authentication settings.
4. Test adding a name on one existing test membership, then create/activate a
   2-day trial, activate a month, renew and suspend on test accounts. Verify
   existing playback and administrator access before promoting to production.

## Behavior
- Name is optional on invitation, and editable per existing account via Add name
  or Membership. It is not a viewer profile and editing it never changes access.
- No expiry remains the default for invitations, consistent with prior behavior.
- Trial = 48 hours from invitation or manual activation.
- Paid = one calendar month in Panama time. Conversion from trial starts at now.
  Renewing an unexpired paid membership adds one month to the current expiry;
  renewal after expiration starts at now.
- Term changes require confirmation and activate the selected member; they do
  not alter device/stream allowances. All administrator accounts are protected.
- Existing manual suspension is via Status > Suspended > Save. Use Enabled +
  Save to resume an unexpired membership; renew if already expired.
- Existing backend expiry enforcement blocks new access and playback checks;
  current players with heartbeat enforcement normally stop at the next check
  (about 30 seconds under normal conditions). No cron job or automated billing.
- The timestamp shown is Panama time. Expiry is shown independently of manual
  enabled/suspended status. Existing indefinite accounts stay indefinite unless
  you explicitly change their term.

Rollback website: revert only this ZIP's changed files and redeploy the preceding
version. Keep the added columns/function. Note that membership expiry dates you
explicitly assign will continue to be enforced by the existing system.
