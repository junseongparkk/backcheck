import { defineApp } from "convex/server";
import staticHosting from "@convex-dev/static-hosting/convex.config";

// App-owned root routing: convex/http.ts keeps /api/... paths and registers
// the static site routes from the static-hosting component for everything else.
const app = defineApp();
app.use(staticHosting);

export default app;
