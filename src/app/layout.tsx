import type { Metadata, Viewport } from 'next';
import './globals.css';
import './features.css';
import './day-planning.css';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'https://datingroute.vercel.app'),
  title: 'DatingRoute - 데이트 코스 플래너',
  description:
    '나만의 데이트 코스를 계획하고 경로를 확인하세요. 장소 검색, 코스 생성, 경로 안내, YouTube/블로그 후기까지 한 곳에서.',
  keywords: ['데이트', '코스', '플래너', '맛집', '카페', '서울', '데이트코스'],
  appleWebApp: { capable: true, title: 'DatingRoute', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#D96C5C',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <head>
        {/* Preconnect & DNS-prefetch for the map and font CDNs to eliminate initial render blocking */}
        <link rel="preconnect" href="https://oapi.map.naver.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://oapi.map.naver.com" />
        <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://cdn.jsdelivr.net" />
        <link rel="preconnect" href="https://fonts.googleapis.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://fonts.googleapis.com" />
      </head>
      <body>
        {children}
      </body>
    </html>
  );
}
