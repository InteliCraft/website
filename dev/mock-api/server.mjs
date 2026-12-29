import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { fixtures } from "./fixtures.ts";

export function startMock(origin, secret) {
  const users = new Map();
  return createServer(async (req, res) => {
    const reply = (status, data) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    };
    res.setHeader("Vary", "Origin");
    if (req.headers.origin === origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Access-Control-Allow-Methods", "GET,PUT,DELETE,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    } else if (req.method !== "GET") return reply(403);
    if (req.method === "OPTIONS") return reply(204);
    if (req.method === "GET" && req.url === "/v1/index.json") {
      const index = structuredClone(fixtures);
      for (const p of index.plugins) {
        const rating = p.rating;
        let total = Math.round(rating.average * rating.count);
        for (const ratings of users.values())
          if (ratings[p.id]) {
            total += ratings[p.id];
            rating.count++;
          }
        rating.average = rating.count ? total / rating.count : 0;
      }
      const etag = '"' + createHash("sha256").update(JSON.stringify(index)).digest("hex") + '"';
      res.setHeader("ETag", etag);
      res.setHeader("Cache-Control", "no-cache");
      return req.headers["if-none-match"] === etag ? reply(304) : reply(200, index);
    }
    if (req.method !== "GET" && req.headers["content-type"] !== "application/json")
      return reply(415);
    const cookie = req.headers.cookie
      ?.split(";")
      .map((c) => c.trim())
      .find((c) => c.startsWith("__Secure-intelicraft_session="));
    if (!cookie) return reply(401);
    try {
      const r = await fetch("http://127.0.0.1:4323/api/session", {
        headers: { cookie, Authorization: "Bearer " + secret },
        redirect: "error",
        signal: AbortSignal.timeout(3000),
      });
      if (!r.ok) return reply(r.status === 401 ? 401 : 503);
      const user = await r.json();
      if (!users.has(user.id)) users.set(user.id, Object.create(null));
      const ratings = users.get(user.id);
      if (req.url === "/v1/me") {
        if (req.method === "GET") return reply(200, { ...user, ratings });
        if (req.method === "DELETE") {
          users.delete(user.id);
          return reply(204);
        }
      }
      const id = req.url.match(/^\/v1\/plugins\/([a-z0-9._-]+)\/rating$/)?.[1];
      if (!fixtures.plugins.some((p) => p.id === id)) return reply(404);
      if (req.method === "DELETE") delete ratings[id];
      else if (req.method === "PUT") {
        let data = "";
        for await (const chunk of req) {
          data += chunk;
          if (data.length > 100) return reply(400);
        }
        let stars;
        try {
          stars = JSON.parse(data).stars;
        } catch {
          return reply(400);
        }
        if (!Number.isInteger(stars) || stars < 1 || stars > 5) return reply(400);
        ratings[id] = stars;
      } else return reply(405);
      return reply(204);
    } catch {
      return reply(503);
    }
  }).listen(4322, "localhost");
}
