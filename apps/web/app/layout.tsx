import './globals.css';
import './learn.css';
import './console.css';
import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';

/**
 * Three faces, chosen for the two surfaces.
 *
 * Source Serif 4 sets lesson prose and headings. A student on this page is
 * reading continuously for twenty minutes, and a serif with real optical sizing
 * is measurably easier to stay in than a grotesque tuned for interface labels.
 *
 * IBM Plex Sans does the interface: nav, buttons, form labels, and every word
 * in the console. Neutral on purpose — it should not be noticed.
 *
 * JetBrains Mono carries figures a reader compares rather than reads: lesson
 * durations, quiz scores, certificate serials, rendition bitrates, the console's
 * column headers. Proportional digits do not line up in a column, and lining up
 * is the entire job.
 *
 * The Source Serif file carries both the weight and the optical-size axes, which
 * is what gives the same face a different shape at 17px and at 52px.
 *
 * The faces are self-hosted latin-subset woff2 files, committed in
 * `app/fonts/<Face>/` beside their SIL Open Font License. `next/font/google`
 * downloads them during `next build` instead, and CI failed on that fetch
 * intermittently: a build that depends on a third party is not reproducible.
 * `lib/identity.test.ts` and `web/scripts/identity-distinct.mjs` read the face
 * names from the single-quoted `./fonts/<Face>/` paths below, so keep that shape.
 */
const display = localFont({
  src: [
    {
      path: './fonts/Source_Serif_4/source-serif-4-latin-opsz-normal.woff2',
      weight: '200 900',
      style: 'normal',
    },
  ],
  display: 'swap',
  variable: '--font-display',
  // A serif, so its metric-matched fallback is one too.
  adjustFontFallback: 'Times New Roman',
});
const ui = localFont({
  src: [
    {
      path: './fonts/IBM_Plex_Sans/ibm-plex-sans-latin-wght-normal.woff2',
      weight: '100 700',
      style: 'normal',
    },
  ],
  display: 'swap',
  variable: '--font-ui',
});
const mono = localFont({
  src: [
    {
      path: './fonts/JetBrains_Mono/jetbrains-mono-latin-wght-normal.woff2',
      weight: '100 800',
      style: 'normal',
    },
  ],
  display: 'swap',
  variable: '--font-mono',
});

export const metadata: Metadata = {
  title: { default: 'LMS', template: '%s · LMS' },
  description: 'Video courses with quizzes and certificates that anyone can check.',
};

/**
 * Matches the browser chrome to the page.
 *
 * Both values are the Console `--bg`, because that is what the document element
 * paints; the Learn scope repaints its own subtree. Without this, a mobile
 * browser draws its address bar in the default colour and the page appears to
 * float on a differently-coloured strip.
 */
export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0b1220' },
    { media: '(prefers-color-scheme: light)', color: '#f8fafc' },
  ],
};

/**
 * The root layout owns only what is genuinely global: the document, the fonts
 * and the stylesheets.
 *
 * The chrome lives one level down, in the two route groups. `(learn)` and
 * `(console)` each render their own `<Nav>` inside their own `data-surface`
 * wrapper, so the nav takes the palette of the surface it sits on. Hoisting it
 * here would paint a warm page with a monochrome bar across the top.
 *
 * Route groups do not appear in the URL, so every existing route, link and test
 * selector is unaffected by the split.
 */
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${ui.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
