import { ScrollViewStyleReset } from 'expo-router/html';
import { spacing, themes } from '@/theme/tokens';
import type { PropsWithChildren } from 'react';

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />
        <meta name="theme-color" content="#71452F" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="application-name" content="JIEN" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="JIEN" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png" />
        <link rel="icon" href="/icons/icon.svg" type="image/svg+xml" />
        <title>JIEN</title>
        <ScrollViewStyleReset />
        <style>{`
          #jien-boot::before {
            content: "";
            width: ${spacing.jumbo + spacing.xl}px;
            height: ${spacing.jumbo + spacing.xl}px;
            margin-bottom: ${spacing.lg}px;
            background: center / contain no-repeat url(/icons/icon.svg);
          }
          @media (prefers-color-scheme: dark) {
            #jien-boot { background-color: ${themes.dark.colors.canvas} !important; }
          }
          [id^="jien-tab-"]:focus { outline: none; }
          [id^="jien-tab-"]:focus:not(:focus-visible) { border-color: transparent !important; }
        `}</style>
      </head>
      <body>{children}</body>
    </html>
  );
}
