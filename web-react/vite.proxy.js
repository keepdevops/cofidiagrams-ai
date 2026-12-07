// Vite proxy for the SPA's same-origin `/plantuml` preview URLs.
//
// Host-process `npm run dev` has no nginx. Without this proxy Vite's SPA
// fallback serves index.html for `/plantuml/svg/…`, the preview <img> fails
// to decode it, and the console logs `preview image failed`.
//
// The target is a LOCAL plantuml-server (svg at root, so the prefix is stripped):
// PLANTUML_PROXY, or :8079 (the container scripts/airgap-dev.sh starts). There is
// deliberately no public fallback: preview URLs carry the whole diagram.

export const DEFAULT_PLANTUML_PROXY = 'http://127.0.0.1:8079';

export function plantumlProxy(env = process.env) {
  return {
    target: env.PLANTUML_PROXY || DEFAULT_PLANTUML_PROXY,
    changeOrigin: true,
    rewrite: (path) => path.replace(/^\/plantuml/, ''),
  };
}
