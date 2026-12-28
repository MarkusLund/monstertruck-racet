import { relayPlugin } from './server/relay.js';

// host: true gjør spillet tilgjengelig for andre maskiner på nettet (og via tunnel, derfor allowedHosts).
export default {
  plugins: [relayPlugin()],
  // Testserverne har hvert sitt hurtiglager (se playwright.config.js), så de kan starte samtidig og ved siden av npm start.
  ...(process.env.TEST_CACHE ? { cacheDir: `node_modules/.vite-test/${process.env.TEST_CACHE}` } : {}),
  server: { host: true, allowedHosts: true, ...(process.env.NO_HMR ? { hmr: false } : {}) },
  preview: { host: true, allowedHosts: true },
};
