import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { themeBootScript, themeStylesheet } from '@quintara/design-tokens';
import { Header } from '@/components/header';
import { Providers } from './providers';
import { Motion } from '@/components/motion';
import './globals.css';
import { Footer } from '@/components/footer-line';
import { SecondStepGate } from '@/components/two-factor';
import { LapsedGate } from '@/components/membership';

/** Built without an API address, the app runs on sample data in the browser (a preview; see next.config.ts). */
const PREVIEW = !process.env.NEXT_PUBLIC_API_URL;

export const metadata: Metadata = {
  title: { default: 'Quintara', template: '%s | Quintara' },
  description: 'A private membership for founders, investors, creatives and executives.',
  // A preview on sample data is not for search engines.
  ...(PREVIEW ? { robots: { index: false, follow: false } } : {}),
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

// Dark is the brand look and the default; members can switch to light (saved on their device). Values come from the shared tokens.
const themeCss = themeStylesheet();

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <style dangerouslySetInnerHTML={{ __html: themeCss }} />
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500;1,600&family=Jost:wght@400;500;600;700&display=swap"
        />
      </head>
      <body>
        <a className="skip" href="#main">Skip to content</a>
        <Providers>
          <Header />
          <main id="main"><SecondStepGate><LapsedGate>{children}</LapsedGate></SecondStepGate></main>
          <Motion />
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
