import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Providers } from './providers';
import './globals.css';

export const metadata: Metadata = {
  title: 'Maison Quintara',
  description: 'Pieces made in Cape Town and beyond by Quintara, its members and the ateliers it works with.',
  icons: { icon: '/quintara-emblem.png' },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#16302B' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500&family=Cinzel:wght@600&family=Jost:wght@400;500;600;700&display=swap" />
      </head>
      <body>
        <a className="skip" href="#collection">Skip to the collection</a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
