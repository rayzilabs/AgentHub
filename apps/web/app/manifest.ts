import type { MetadataRoute } from 'next';
import { THEME_COLORS } from '@/lib/theme-color';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'AgentHub',
    short_name: 'AgentHub',
    description: '雇用專業人士做好的 agent，讓他們在你的專案裡一起工作',
    start_url: '/',
    display: 'standalone',
    lang: 'zh-Hant-TW',
    background_color: THEME_COLORS.light,
    theme_color: THEME_COLORS.light,
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
