import { accounts } from "./account.ts";
function required(key: string) {
  const value = process.env[key];
  if (!value) throw Error("Missing " + key);
  return value;
}
const secret = required("WEBSITE_SESSION_SECRET");
if (secret.length < 32) throw Error("Use at least 32 random characters for WEBSITE_SESSION_SECRET");
const origin = process.env.SITE_ORIGIN || "https://intelicraft.dev";
const market = process.env.PUBLIC_API_URL || "https://plugins.intelicraft.dev";
for (const url of [origin, market])
  if (new URL(url).origin !== url || !url.startsWith("https://"))
    throw Error("Expected HTTPS origin");
accounts({
  origin,
  market,
  secret,
  database: required("DATABASE_PATH"),
  oauth: {
    client: required("GITHUB_CLIENT_ID"),
    secret: required("GITHUB_CLIENT_SECRET"),
  },
}).listen(Number(process.env.PORT || 4323), "127.0.0.1");
