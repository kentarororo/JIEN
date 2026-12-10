# Tester sign-in (QA accounts)

Google blocks or challenges automated browsers, so tester agents (Grok, Claude) can't
use "Continue with Google" on the live app. Testers sign in on an unlisted page with an
email and password instead:

**https://jien-coral.vercel.app/qa-sign-in**

Normal visitors never see this form. `/` still shows Google sign-in only.

## Who can sign in
Supabase decides, not the repo. With email sign-ups switched off, only accounts Ken
creates by hand can sign in. Nothing in this repo holds an email, password or list.

A QA account is an ordinary JIEN account: same local database, sync, AI, export and
deletion paths. That's what makes the testing real.

## Ken's one-time setup (about 5 minutes)
1. **Supabase → Authentication → Sign In / Providers → Email**: turn the Email provider
   **on**, and turn **"Allow new users to sign up" off**. (Google sign-in is unaffected.)
2. **Authentication → Users → Add user → Create new user**: enter the tester email
   (a plus-address works, e.g. `you+jien-qa1@gmail.com`), set a password, tick
   **Auto Confirm User**.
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
