import { randomBytes } from "node:crypto";
import { accounts } from "../server/account.ts";
import { startMock } from "../dev/mock-api/server.mjs";
import { dev } from "astro";

const secret = randomBytes(32).toString("hex");
const origin = "http://localhost:4321";
const market = "http://localhost:4322";
const mock = startMock(origin, secret);
const backend = accounts({
  origin,
  market,
  secret,
  database: ":memory:",
  oauth: {
    fake: {
      id: 123,
      login: "octodev",
      name: "Alex Developer",
      avatar_url: "/mark.svg",
      created_at: "2015-02-01T00:00:00Z",
    },
  },
}).listen(4323, "127.0.0.1");
process.env.PUBLIC_API_URL = market;
const site = await dev({ server: { host: "localhost", port: 4321 } });
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, async () => {
    mock.close();
    backend.close();
    await site.stop();
  });
