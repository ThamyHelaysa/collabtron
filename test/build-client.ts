import { build } from "esbuild";

// The bundle the Server serves, as `pnpm build:client` makes it: once, before any test file reads it.
export async function setup() {
  await build({ entryPoints: ["src/client/main.ts"], bundle: true, format: "esm", outdir: "dist/client", logLevel: "warning" });
}
