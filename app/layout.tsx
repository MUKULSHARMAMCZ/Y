import type { Metadata, Viewport } from 'next';
import { Fraunces, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import { AppProvider } from '../src/components/AppProvider';
import { ServiceWorkerRegister } from '../src/components/ServiceWorkerRegister';

const fraunces = Fraunces({
  subsets: ['latin'],
  weight: ['400', '600', '700'],
  variable: '--font-display',
  display: 'swap',
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

/** Mobile viewport and browser chrome colors */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#FAF9F6' },
    { media: '(prefers-color-scheme: dark)', color: '#0D0E10' },
  ],
};

export const metadata: Metadata = {
  appleWebApp: {
    capable: true,
    title: 'Project y',
    statusBarStyle: 'black-translucent',
  },
  formatDetection: { telephone: false },
  title: 'Project y — By vexdev',
  applicationName: 'Project y',
  authors: [{ name: 'vexdev' }],
  creator: 'vexdev',
  description:
    'A social network for open discussion with transparent, policy-based human moderation.',
  openGraph: {
    title: 'Project y — By vexdev',
    description:
      'Open discussion and debate with transparent, policy-based human moderation.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Project y — By vexdev',
    description:
      'Open discussion and debate with transparent, policy-based human moderation.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
      className={`${fraunces.variable} ${plusJakartaSans.variable} ${jetbrainsMono.variable}`}
    >
      <body
        suppressHydrationWarning
        className="min-h-screen bg-[#FAF9F6] text-[#141413] dark:bg-[#0D0E10] dark:text-[#F2F1ED] antialiased selection:bg-[#1E40AF]/15 selection:text-[#1E40AF] dark:selection:bg-[#60A5FA]/25 dark:selection:text-[#BFDBFE]"
      >
        <AppProvider>{children}</AppProvider>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
