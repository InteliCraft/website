import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { startMock } from "../dev/mock-api/server.mjs";
import { dev } from "astro";

const secret = randomBytes(32).toString("hex");
const origin = "http://localhost:4321";
process.env.PUBLIC_API_URL = "http://localhost:4322";
const mock = startMock(origin, secret);
const backend = spawn(
  "cargo",
  ["run", "--locked", "--manifest-path", "server/Cargo.toml", "--features", "mock"],
  {
    env: { ...process.env, WEBSITE_SESSION_SECRET: secret },
    stdio: ["ignore", "pipe", "inherit"],
  },
);
process.on("exit", () => backend.kill());
backend.once("exit", (code) => process.exit(code ?? 0));
await new Promise((resolve) => backend.stdout.once("data", resolve));
const site = await dev({ server: { host: "localhost", port: 4321 } });
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, async () => {
    mock.close();
    await site.stop();
    backend.kill();
  });
