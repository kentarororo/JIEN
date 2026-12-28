import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

import { isSoftKeyboardOpen } from '@/lib/ui/app-shell';

/** True while the on-screen keyboard is up, so bottom chrome can step aside instead of riding on top of it. */
export function useSoftKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'web') {
      const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
      const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
      const show = Keyboard.addListener(showEvent, () => setVisible(true));
      const hide = Keyboard.addListener(hideEvent, () => setVisible(false));
      return () => {
        show.remove();
        hide.remove();
      };
    }

    const viewport = typeof window === 'undefined' ? undefined : window.visualViewport;
    if (!viewport) return undefined;
    const update = () => setVisible(isSoftKeyboardOpen({
      layoutHeight: document.documentElement.clientHeight,
      visualHeight: viewport.height,
      visualScale: viewport.scale,
    }));
    update();
    viewport.addEventListener('resize', update);
    return () => viewport.removeEventListener('resize', update);
  }, []);

  return visible;
}
