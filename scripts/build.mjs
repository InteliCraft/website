if (process.argv.includes("--offline")) process.env.OFFLINE = "1";
const { build } = await import("astro");
await build({});
await import("./verify.mjs");
