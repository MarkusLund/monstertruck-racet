import { relayPlugin } from './server/relay.js';

// Appen bruker samme side som nettet, men en annen inngang. ?app viser den i en vanlig nettleser under utvikling.
const appEntry = (always) => ({
  name: 'app-inngang',
  transformIndexHtml: {
    order: 'pre',
    handler: (html, ctx) => (always || /[?&]app\b/.test(ctx.originalUrl || '')
      ? html.replace('/src/web/main.js', '/src/app/main.js').replace('initial-scale=1', 'initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover') : html),
  },
});

// `vite build` bygger nettutgaven til dist/, og `vite build --mode app` bygger appen til ios/www/.
// host: true gjør spillet tilgjengelig for andre maskiner på nettet (og via tunnel, derfor allowedHosts).
export default ({ mode }) => ({
  plugins: [relayPlugin(), appEntry(mode === 'app')],
  optimizeDeps: { entries: ['index.html'] }, // ellers leter Vite også i ios/www/ og .claude/worktrees/
  ...(mode === 'app' ? { base: './', build: { outDir: 'ios/www' } } : {}),
  // Apple TV: all koden i én fil, som JavaScriptCore kan kjøre (npm run build:tv).
  ...(mode === 'tv' ? { build: { outDir: 'ios/TV', emptyOutDir: false, copyPublicDir: false, target: 'safari26', lib: { entry: 'src/tv/main.js', name: 'spill', formats: ['iife'], fileName: () => 'spill.js' } } } : {}),
  // Testserverne har hvert sitt hurtiglager (se playwright.config.js), så de kan starte samtidig og ved siden av npm start.
  ...(process.env.TEST_CACHE ? { cacheDir: `node_modules/.vite-test/${process.env.TEST_CACHE}` } : {}),
  server: { host: true, allowedHosts: true, watch: { ignored: ['ios', '.claude'].map((d) => `${import.meta.dirname}/${d}/**`) }, ...(process.env.NO_HMR ? { hmr: false } : {}) },
  preview: { host: true, allowedHosts: true },
});
