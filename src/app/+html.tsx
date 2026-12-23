import { spacing, themes } from '@/theme/tokens';
import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <style>{`
          body[data-jien-boot]::before {
            content: "";
            position: fixed;
            inset: 0;
            z-index: 1;
            pointer-events: none;
            background: ${themes.light.colors.canvas} center / ${spacing.jumbo + spacing.xl}px no-repeat url(/icons/icon.svg);
          }
          @media (prefers-color-scheme: dark) {
            body[data-jien-boot]::before { background-color: ${themes.dark.colors.canvas}; }
          }
        `}</style>
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />
        <meta name="theme-color" content="#71452F" />
        <meta name="application-name" content="JIEN" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="JIEN" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png" />
        <link rel="icon" href="/icons/icon.svg" type="image/svg+xml" />
        <title>JIEN</title>
        <ScrollViewStyleReset />
        <style>{`
          [id^="jien-tab-"]:focus { outline: none; }
          [id^="jien-tab-"]:focus:not(:focus-visible) { border-color: transparent !important; }
        `}</style>
      </head>
      <body data-jien-boot="">{children}</body>
    </html>
  );
}
