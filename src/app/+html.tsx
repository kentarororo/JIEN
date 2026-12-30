import { spacing, themes } from '@/theme/tokens';
import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

import { SHELL_VIEWPORT, shellCss, splashLinks, themeColourMeta } from '@/lib/ui/app-shell';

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
        <meta name="viewport" content={SHELL_VIEWPORT} />
        {themeColourMeta().map((meta) => <meta key={meta.media} name="theme-color" media={meta.media} content={meta.content} />)}
        <meta name="application-name" content="JIEN" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="JIEN" />
        <meta name="format-detection" content="telephone=no" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png" />
        <link rel="icon" href="/icons/icon.svg" type="image/svg+xml" />
        {splashLinks().map((link) => <link key={link.href} rel="apple-touch-startup-image" href={link.href} media={link.media} />)}
        <link rel="preload" as="image" href="/icons/icon-192.png" />
        <ScrollViewStyleReset />
        <style>{shellCss()}</style>
      </head>
      <body data-jien-boot="">{children}</body>
    </html>
  );
}
