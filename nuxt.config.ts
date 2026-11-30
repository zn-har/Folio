export default defineNuxtConfig({
  ssr: false,
  devtools: { enabled: false },
  serverDir: 'backend/nuxt',
  css: ['@fontsource-variable/public-sans/wght.css', '~/assets/main.css'],
  app: { head: { title: 'Folio · Client workspace', meta: [{ name: 'theme-color', content: '#ffffff' }] } },
  nitro: {
    devProxy: {
      '/api': { target: 'http://127.0.0.1:' + (process.env.FOLIO_API_PORT || '8000') + '/api', changeOrigin: false },
    },
  },
})
