import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { plantumlProxy } from './vite.proxy.js';

// Dev server proxies /api -> the local diagram-agent bridge
// (diagram_agent/server.py, :8770), so the browser talks same-origin and CORS
// stays out of the way. (matrix-safe itself runs on :8765; the bridge fronts it.)
const AGENT = process.env.AGENT_URL || 'http://127.0.0.1:8770';
// Always proxy /plantuml so preview <img src="/plantuml/svg/…"> is a real SVG,
// not Vite's SPA index.html. Default target is plantuml.com; airgap-dev.sh sets
// PLANTUML_PROXY to a local plantuml-server (prefix stripped — see vite.proxy.js).

const proxy = {
  '/api': {
    target: AGENT,
    changeOrigin: true,
    configure: (p) => p.on('error', (err) => console.error('[agent proxy]', err.message)),
  },
  '/plantuml': {
    ...plantumlProxy(),
    configure: (p) => p.on('error', (err) => console.error('[plantuml proxy]', err.message)),
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy,
  },
  preview: { proxy },
});
