import { Platform } from 'react-native';
import type { Provider } from './index';
import { sentryProvider } from './sentry';

export const provider: Provider | null = process.env.EXPO_PUBLIC_JIEN_E2E === '1'
  ? async report => {
      window.dispatchEvent(new CustomEvent('jien-test-report', { detail: report }));
      throw new Error('Synthetic provider unavailable');
    }
  : Platform.OS === 'web' ? sentryProvider(process.env.EXPO_PUBLIC_SENTRY_DSN) : null;
