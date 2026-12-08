import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Providers } from './providers';
import './globals.css';

export const metadata: Metadata = {
  title: 'Maison Quintara · The Art of Living',
  description: 'Maison Quintara, the fashion and lifestyle house of Quintara. The Art of Living: clothing, accessories, leather goods, art and objects for the home, made by makers we know by name.',
  icons: { icon: '/quintara-emblem.png' },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#163A2F' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;1,400;1,500&family=Cinzel:wght@600;700&family=Jost:wght@300;400;500;600&display=swap" />
      </head>
      <body>
        <a className="skip" href="#collection">Skip to the collection</a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
