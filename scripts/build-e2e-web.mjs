import { buildWeb } from './build-web.mjs';

buildWeb(process.cwd(), {
  ...process.env,
  EXPO_PUBLIC_JIEN_E2E: '1',
  EXPO_PUBLIC_SENTRY_DSN: '',
  EXPO_PUBLIC_SUPABASE_URL: 'https://jien-e2e.supabase.co',
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_jien_e2e',
});
