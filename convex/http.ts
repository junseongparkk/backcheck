import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { components, internal } from "./_generated/api";
import { registerStaticRoutes } from "@convex-dev/static-hosting";

const http = httpRouter();

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "access-control-allow-origin": "*"
    }
  });
}

http.route({
  path: "/api/health",
  method: "GET",
  handler: httpAction(async () => jsonResponse({ ok: true, app: "backcheck" }))
});

// Shared receipt JSON: /api/receipt/<receiptId> requires the share token in the
// X-Backcheck-Share-Token header, the same access rule as the app query. An
// invalid id, unknown receipt, missing token, wrong token, and revoked token
// all return the same 404 body.
http.route({
  pathPrefix: "/api/receipt/",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const receiptId = decodeURIComponent(url.pathname.slice("/api/receipt/".length));
    const shareToken = request.headers.get("x-backcheck-share-token") || "";
    if (!/^r_[0-9a-f]{16}$/.test(receiptId) || !shareToken) {
      return jsonResponse({ error: "Receipt not found" }, 404);
    }
    const payload = await ctx.runQuery(internal.receipts.getForHttp, { receiptId, shareToken });
    if (!payload) return jsonResponse({ error: "Receipt not found" }, 404);
    return new Response(payload, {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
        "access-control-allow-origin": "*"
      }
    });
  })
});

// The static-hosting component serves the built site at the root (SPA
// fallback to index.html); app HTTP routes above stay at /api/...
registerStaticRoutes(http, components.staticHosting);

export default http;
