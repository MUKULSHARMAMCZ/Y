import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Project y',
    short_name: 'Project y',
    description: 'Open discussion with transparent, human moderation.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#FAF9F6',
    theme_color: '#141413',
    categories: ['social', 'news'],
    icons: [
      {
        src: '/pwa-icon/any-192',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-icon/any-512',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-icon/maskable-512',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    shortcuts: [
      { name: 'New post', url: '/?compose=1' },
      { name: 'Notifications', url: '/notifications' },
      { name: 'Search', url: '/search' },
    ],
  };
}
