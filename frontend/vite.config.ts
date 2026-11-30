import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// Learn English — Fase 1, paso 1 (cimientos).
// PWA: el manifiesto y el service worker solo precachean el shell de la app.
// Las respuestas de la API llevan `Cache-Control: no-store` (ADR §5, C20),
// así que el service worker NUNCA cachea /api/*: handler NetworkOnly.
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // Registro automático del service worker (inyecta la llamada a
      // registerSW en el build; en dev el SW está desactivado).
      injectRegister: 'auto',
      includeAssets: ['assets/sine/*.webp', 'assets/sine/*.jpg'],
      manifest: {
        name: 'Learn English',
        short_name: 'Learn English',
        description:
          'Aprende inglés con Sine: prueba de nivel, lecciones, diccionario y práctica rápida.',
        lang: 'es',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        // Sin `orientation`: la app es responsive para móvil Y escritorio
        // (RF-20/CA-20); bloquear la PWA instalada en vertical es incorrecto
        // en escritorio (corrección F-1, revisión del Tech Lead, paso 1).
        background_color: '#0f3d47',
        theme_color: '#0f3d47',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: '/icons/maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Solo el shell y los assets estáticos van a caché.
        // La API nunca se cachea: sus respuestas llevan no-store.
        runtimeCaching: [
          {
            urlPattern: /^https?:\/\/[^/]+\/api\/.*$/i,
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
  server: {
    // Puerto del frontend en desarrollo (ADR §11, C19: el origen CORS
    // de desarrollo es http://localhost:5173, puerto incluido).
    port: 5173,
    strictPort: true,
  },
});
