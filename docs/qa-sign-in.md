# Tester sign-in (QA accounts)

Google blocks or challenges automated browsers, so tester agents (Grok, Claude) can't
use "Continue with Google" on the live app. Testers sign in on an unlisted page with an
email and password instead:

**https://jien-coral.vercel.app/qa-sign-in**

Normal visitors never see this form. `/` still shows Google sign-in only.

## Who can sign in
Use an existing, confirmed QA account with email and password sign-in enabled.
This repo cannot check the live Supabase dashboard settings.

A QA account is an ordinary JIEN account: same local database, sync, AI, export and
deletion paths. That's what makes the testing real.

## What each proof covers
- **Existing QA account.** Sign in at `/qa-sign-in` with email and password on one
  device. Sync a test entry, then sign in with the same account on a second device
  and check that the entry is restored. This does not prove first-time Google sign-in.
- **First-time Google sign-in.** With Ken's go-ahead, use an authorised disposable
  Google account that has never used JIEN. Choose "Continue with Google" on `/`
  and check that Google OAuth creates a new JIEN account and signs it in.

## Ken's one-time setup (about 5 minutes)
1. Leave the project-wide **Allow new users to sign up** setting as Ken has it for
   public sign-in. Only Ken decides whether to change auth settings.
   [Supabase documents](https://supabase.com/docs/guides/auth/general-configuration)
   that disabling this setting limits sign-in to existing users, which can block
   a new Google user from registering.
2. Ken can create a tester by hand under **Authentication → Users → Add user → Create new user**.
   Enter the tester email, set a password and select **Auto Confirm User**.
   This requires no change to the sign-up setting.
3. **SQL editor**, to flag it as a QA account so it can be excluded from analytics and
   wiped later:
   ```sql
   update auth.users
   set raw_app_meta_data = raw_app_meta_data || '{"is_qa": true}'
   where email = '<the tester email>';
   ```
4. Give the email and password to the tester yourself (paste it into the agent's own
   settings or prompt on your machine). Never put it in an issue, PR or file here.

To find or wipe QA accounts later:
```sql
select id, email, created_at from auth.users where raw_app_meta_data->>'is_qa' = 'true';
```
Delete them from Authentication → Users; JIEN's account-deletion path removes their data.

## What the tester sees
- Wrong email or password → "Email or password is wrong."
- Email provider off → "Email sign-in is switched off for this project…"
- Account not confirmed → "This tester account isn't confirmed yet…"
- No connection → "Couldn't reach the account service…"

After sign-in the tester lands on the normal start screen and uses the app as a person
would.
