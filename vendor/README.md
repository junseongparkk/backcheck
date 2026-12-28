# vendor

`convex-browser.js` is the browser client from the `convex` npm package (1.52.0, Apache License 2.0), bundled as one ES module so the static app can connect to a Convex deployment without a build step. It is loaded only when `<meta name="backcheck-convex-url">` in `index.html` holds a deployment URL. Rebuild it with esbuild from `node_modules/convex/dist/esm/browser/index.js` after upgrading the `convex` dependency.
