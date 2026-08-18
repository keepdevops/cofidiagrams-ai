// Vite proxy for the SPA's same-origin `/plantuml` preview URLs.
//
// Host-process `npm run dev` has no nginx. Without this proxy Vite's SPA
// fallback serves index.html for `/plantuml/svg/…`, the preview <img> fails
// to decode it, and the console logs `preview image failed`.
//
// Two layouts:
//   unset PLANTUML_PROXY  → public plantuml.com (keeps `/plantuml` prefix)
//   PLANTUML_PROXY=url    → local plantuml-server (svg at root; strip prefix)

export function plantumlProxy(env = process.env) {
  const local = env.PLANTUML_PROXY;
  if (local) {
    return {
      target: local,
      changeOrigin: true,
      rewrite: (path) => path.replace(/^\/plantuml/, ''),
    };
  }
  return {
    target: 'https://www.plantuml.com',
    changeOrigin: true,
  };
}
