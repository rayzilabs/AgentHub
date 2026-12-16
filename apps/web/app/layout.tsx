import type { Metadata, Viewport } from 'next';
import { LXGW_WenKai_TC, Noto_Sans_TC } from 'next/font/google';
import { Nav } from '@/components/nav';
import { Providers } from '@/components/providers';
import { themeBootScript } from '@/lib/theme-color';
import 'katex/dist/katex.min.css';
import './globals.css';

const wenkai = LXGW_WenKai_TC({ weight: ['400', '700'], variable: '--font-wenkai', preload: false, display: 'swap' });
const noto = Noto_Sans_TC({ weight: ['400', '500', '700'], variable: '--font-noto', preload: false, display: 'swap' });

export const metadata: Metadata = {
  title: 'AgentHub',
  description: '雇用專業人士做好的 agent，讓他們在你的專案裡一起工作',
  // 加到 iPhone 主畫面後以全螢幕開啟；狀態列用 default（black-translucent 在淺色模式會變白字看不見）
  appleWebApp: { capable: true, title: 'AgentHub', statusBarStyle: 'default' },
};

// theme-color 不放這裡，由 themeBootScript 建立（原因見 lib/theme-color.ts）
export const viewport: Viewport = {
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // data-theme 由下面的 script 在 hydration 前設定，伺服器端不知道，所以忽略這個差異
    <html lang="zh-Hant-TW" className={`${wenkai.variable} ${noto.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body className="min-h-screen">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-surface focus:shadow-float focus:px-3 focus:py-2 focus:text-link">跳到主要內容</a>
        <Providers>
          <Nav />
          <main id="main" className="scroll-mt-[var(--nav-h,57px)] mx-auto w-full min-w-0 max-w-6xl pb-[max(4rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:pl-[max(1.5rem,env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))]">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
