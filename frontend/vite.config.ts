/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/** The apps carry their own copy of the interface, so there is no web server to send the usual
 *  security headers. This puts the same policy in the page itself, allowing only the app's own files
 *  and the API. */
function appPolicy(api: string): Plugin {
  const origin = api.match(/^https?:\/\/[^/]+/)?.[0] ?? ''
  const socket = origin.replace(/^http/, 'ws')
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    `connect-src 'self' ${origin} ${socket}`.trim(),
    "object-src 'none'",
    "base-uri 'none'",
  ].join('; ')
  return {
    name: 'app-policy',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' },
    ],
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_')
  return {
    plugins: [react(), ...(env.VITE_APP_SHELL === '1' ? [appPolicy(env.VITE_API_BASE_URL ?? '')] : [])],
    // Small fonts and captions must stay files: the site's security policy blocks embedded ones.
    build: { assetsInlineLimit: 0 },
    test: {
      // Style files read as text (?raw) keep their text; the rest stay blank.
      css: { include: [/\?raw/] },
      environment: 'jsdom',
      globals: true,
      testTimeout: 15000,
      setupFiles: ['./src/test-setup.ts'],
    },
  }
})
