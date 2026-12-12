# Food data and meal-photo analysis

JIEN keeps saved meals as editable SQLite snapshots. A provider outage or later label
change therefore cannot rewrite a user's history, and manual logging never depends on
a network service.

## Current sources

- The account-owned on-device starter/recent-food cache answers immediately and works
  offline. A completed editable row can be saved as a private custom food, updated in
  place, and reused from the same local search. The shortcut stays on that device;
  meals created from it remain ordinary durable meal snapshots and follow the existing
  account sync path.
- [USDA FoodData Central](https://fdc.nal.usda.gov/api-guide/) supplies generic and
  branded food search through the `food-search` Supabase Edge Function when its
  server-only API key is configured.
- [Open Food Facts](https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/)
  supplies global community-contributed search and barcode matches. Its values can be
  incomplete, so JIEN displays the source and keeps every portion and macro editable.
  The `food-search` Edge Function uses Open Food Facts' Search-a-licious POST API,
  considers up to 24 relevance-ranked matches, and stably moves products tagged for
  Singapore ahead of other results without hiding global matches. The existing direct
  lookup remains a best-effort no-account fallback, and barcode lookup stays direct.
  Clients opt into the normalized `open_food_facts` response source explicitly so an
  Edge Function deploy remains compatible with older web bundles during rollout.
- [FatSecret Platform](https://platform.fatsecret.com/platform-api) supplies localized
  branded and generic search through the authenticated `food-search` Edge Function
  only when server credentials and explicit durable-snapshot licensing are both
  configured. JIEN uses v5 detailed servings, preferring FatSecret's default serving
  and then a 100 g serving, and displays `FatSecret Platform` on every returned item.
- Meal-photo estimates use the authenticated, consent-gated `analyze-food-photo` Edge
  Function through the tester's Vault-encrypted Gemini key, with an optional
  deployment-owned Gemini or Anthropic fallback. The compressed image
  stays in the account-scoped local retry queue and is not added to the durable meal
  log by capture alone. Web photo bytes use a separate account-scoped IndexedDB
  payload store, rather than inflating the serialized SQLite history. Capture or selection opens a review
  sheet immediately; a successful analysis inserts every normalized result into the
  editable meal draft exactly once. Retryable failures retain the photo and context,
  and saved AI-derived items carry request provenance plus a completed AI status.
  The same review path recognizes a nutrition-label image: the provider is instructed
  to transcribe the stated serving instead of estimating a visible plate. The user must
  still verify the label values before saving the result as a meal item or private food.

FatSecret, USDA, and Open Food Facts enrichment are best-effort. FatSecret and USDA
run behind the signed-in server boundary while Open Food Facts remains the no-account
fallback. Search results remain usable if the local cache write fails, and barcode
digits remain visible if no product matches.

## Singapore and regional coverage

JIEN ships 170 offline Singapore hawker, kopitiam, drink, snack, and side-dish starter
records. Each record is labelled `JIEN estimate (SG)`, uses a named standard portion,
and stores the ingredient-and-gram breakdown used to calculate it. Nutrients are
derived from USDA FoodData Central ingredients and the calorie value is recomputed
from protein, carbohydrate, and fat. FoodData Central data are United States
government works released under CC0/public domain; JIEN retains the supporting FDC
identifiers in the recipe metadata and credits the source here.

Ingredient identifiers and per-100 g nutrients are checked against the official
FoodData Central SR Legacy and FNDDS downloads. When FoodData Central has no exact
local preparation, the ingredient breakdown names the closest proxy (for example,
fish cake for fish ball or flour tortilla for a cooked wrapper). Recipe weights are
then adjusted to the named Singapore serving; the FDC identifier describes the
ingredient basis, not an official value for the composed dish.

These are recipe-derived reference estimates, not measurements of a particular stall.
Oil, sauces, portion size, and preparation vary substantially, so every value remains
editable before logging and can be saved as a private food. Local Singapore estimates
rank ahead of generic online-provider matches, work in both Add Food and Quick Add,
and stay available with no connection. User-created private foods still rank first.

Local search ranks the full device catalogue before limiting the returned results.
It must not truncate the cache before matching: provider caching can otherwise push
Singapore estimates and private foods past an arbitrary SQL row limit. Recent meal
history remains bounded to the latest 1,000 items; this does not limit catalogue foods.

The original small offline set of public-domain FoodData Central records for rice
noodles, tempeh, edamame, chicken curry with rice, and congee remains available with
its USDA identifiers. The Health Promotion Board's Singapore Food Insights Database
is not copied into JIEN because its published website terms restrict reproduction and
commercial use without prior written permission. No HPB values are used by the SG
starter set.

Catalogue additions are seeded at database startup independently of the schema
version. A v21 device receives missing SG records in one local transaction; repeated
startup leaves existing cache rows, private foods, usage timestamps and saved meals
unchanged. This adds missing records only, so it does not revise previously seeded
nutrition. A failed seed retries at the next startup. No schema version is consumed.

The first #121 expansion adds 15 records, including sambal kangkong, kueh pie tee,
kueh salat, cendol/chendol, ayam penyet, roti john, teh O peng and Hainanese curry
rice. Kangkong uses the existing cooked-spinach nutrient basis; cendol jelly uses
the existing cooked-rice-noodle basis. Both proxies are explicit in ingredient
metadata. Lean pork soup uses loin as a lean-pork estimate rather than pretending
to measure a particular stall's ribs. All portions and macros remain editable.
The ~400-record target remains outstanding, including chain and bubble-tea coverage.

When an online name search returns no match—or the provider is temporarily
unavailable—the meal logger offers to carry that name into an editable blank row.
After the serving and macros are complete, `Save as private food`
performs one local SQLite transaction and immediately makes the item searchable. It
never waits for an API response and never clears provider caches, meal history, or
authentication storage.

## Why not MyFitnessPal

MyFitnessPal does not provide a self-serve public food API. Its API is private and
available only to approved partners, so JIEN must not depend on access that has not
been granted. See MyFitnessPal's [API access page](https://www.myfitnesspal.com/apps/api/version).

The repository boundary remains provider-neutral. FatSecret is implemented as the
first localized commercial provider, but its standard API terms say search responses
may permanently store only `food_id` and `serving_id`; JIEN's offline-first meal log
also needs to retain the selected name, portion, and nutrition snapshot. Credentials
alone therefore do not activate the provider. The deployment must have a FatSecret
agreement that explicitly permits those durable per-user snapshots and set the
licensing assertion described below. Open Food Facts-derived records remain
attributed and logically distinguishable from proprietary datasets.

JIEN never bulk-caches FatSecret search results. An unselected result remains in the
current search screen only. If the user selects it and saves the meal, the editable
nutrition values become part of that user's durable meal snapshot; that specific use
is why the licensing assertion is required.

## Server configuration

The client contains and stores no provider secret. Testers connect a personal key in
Settings > AI connection; `ai-settings` verifies it with a minimal real
`generateContent` request—not just a model lookup—and stores it encrypted
in Supabase Vault. Deployment owners may still configure `USDA_FDC_API_KEY`,
`PHOTO_AI_PROVIDER`, and the selected provider pair (`GEMINI_API_KEY` plus
`GEMINI_MODEL`, or `ANTHROPIC_API_KEY` plus `ANTHROPIC_MODEL`) as Supabase secrets and
deploy the functions listed in `supabase/functions/README.md`. `auto` prefers a
complete Gemini pair and then a complete Anthropic pair. Without those secrets,
local/manual logging and Open Food Facts lookup remain available; the photo review
sheet names the deployment action required instead of leaving a selected photo inert.

FatSecret configuration is server-only:

- `FATSECRET_CLIENT_ID` and `FATSECRET_CLIENT_SECRET` are the Platform OAuth client.
- `FATSECRET_REGION=SG` and `FATSECRET_LANGUAGE=en` localize the v5 search; omit both
  to use FatSecret's US default.
- `FATSECRET_OFFLINE_SNAPSHOT_LICENSED=true` is an explicit deployment assertion that
  JIEN's FatSecret agreement permits the permanent editable nutrition snapshots used
  by its SQLite-first meal history. Do not set it for Basic/Premier Free access or on
  the assumption that credentials alone grant storage rights.

The Edge Function requests an OAuth client-credentials token with `premier` scope,
caches that token only in the server isolate until shortly before expiry, and never
sends credentials or access tokens to the browser. If any FatSecret setting is absent,
the license assertion is false, or the provider is temporarily unavailable, USDA and
Open Food Facts continue without deleting or rewriting any local meal data.
The supported optional deployment-fallback setup is
`powershell -ExecutionPolicy Bypass -File .\scripts\configure-photo-ai.ps1` from the
repository root. It uses the stable low-cost `gemini-3.5-flash-lite` image/structured-output model
and never writes the key into the Expo bundle or Git history.

Google sign-in supplies only the Supabase identity used for authentication and RLS.
No Google provider access token is sent to Gemini, and a Gemini/ChatGPT consumer
subscription is unrelated to inference. A separate Gemini API key is required. JIEN
does not impose a daily meal-photo cap; Google controls the project's quota, rate
limits, and billing. JIEN still bounds photo size, request duration, retries, and
provider output so uncapped product access does not mean an unbounded request.

Google responses are classified separately: 401/403 means the key/project did not
permit generation, 404 means the selected model is unavailable, 429 means project
quota is exhausted, and 400 means JIEN's request contract needs updating. The app
must not describe all of these as a rejected key.

`scripts/deploy-ai-slice.ps1` resolves the installed Supabase CLI directly and uses
server-side function bundling, so Docker is not required. Before `db push`, it checks
that every local migration version has a matching remote version. If another release
records a version concurrently, it rechecks the complete history and continues only
when every local migration is confirmed remotely; genuine migration failures still
stop the deployment.

## Economy rice builder

Add food offers a device-local plate builder: choose 200 g white/brown rice or
100 g white rice, then one to three different dishes. Each option has an explicit
ingredient-and-gram recipe using the same FoodData Central basis as the SG set.
The preview sums those portions; adding creates one editable `JIEN estimate (SG)`
meal item. The builder does not save a meal by itself. The normal Add to day action
writes the meal snapshot and sync queue together, offline. Closing the builder keeps
its selections for this screen visit; only added meal items survive draft recovery.
These are approximate scoops/pieces, not stall or chain measurements. Additional
gravy or larger servings should be reflected by editing the resulting plate.

## FatSecret Singapore switch-on checklist

1. Obtain written permission for durable editable per-user nutrition snapshots; verify Singapore access is included.
2. Set server secrets `FATSECRET_CLIENT_ID`, `FATSECRET_CLIENT_SECRET`, `FATSECRET_REGION=SG`, `FATSECRET_LANGUAGE=en` and, only with that permission, `FATSECRET_OFFLINE_SNAPSHOT_LICENSED=true`.
3. Deploy `food-search`; run the mocked `supabase/functions/_shared/fatsecret-food.test.ts` integration check (included in `pnpm test`) to verify v5 requests carry `region=SG` and `language=en`.
4. Search a known SG item while signed in, verify the FatSecret attribution and portion, then save and reopen it offline; credentials and licensing are still required for this live check.
