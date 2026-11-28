import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'OrderFlow · Speak an Order. Run a Business.',
  description:
    'Multilingual voice-first B2B order capture, review, and stock-safe confirmation for FMCG distributors.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
