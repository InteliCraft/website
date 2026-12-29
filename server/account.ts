import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

type Github = {
  id: number;
  login: string;
  name: string | null;
  avatar_url: string;
  created_at: string;
};
type Config = {
  origin: string;
  market: string;
  secret: string;
  database: string;
  oauth: { client: string; secret: string } | { fake: Github };
};
const token = () => randomBytes(32).toString("base64url");
const hash = (value: string) => createHash("sha256").update(value).digest("base64url");
const session = "__Secure-intelicraft_session";
const flow = "__Host-intelicraft_oauth";
const lifetime = 7 * 86400;

function cookie(req: IncomingMessage, name: string) {
  const matches = req.headers.cookie
    ?.split(";")
    .map((s) => s.trim())
    .filter((s) => s.startsWith(name + "="));
  return matches?.length === 1 ? matches[0].slice(name.length + 1) : "";
}
async function body(req: IncomingMessage) {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 4096) return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
async function github(url: string, options: RequestInit) {
  const r = await fetch(url, { ...options, signal: AbortSignal.timeout(8000), redirect: "error" });
  if (!r.ok) throw Error("GitHub request failed");
  return r.json();
}

export function accounts(config: Config) {
  const { origin, market, secret, oauth } = config;
  const domain = new URL(origin).hostname;
  const db = new DatabaseSync(config.database);
  db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, login TEXT, name TEXT, bio TEXT DEFAULT '', avatar_url TEXT, created_at TEXT);
 CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user TEXT REFERENCES users(id) ON DELETE CASCADE, expires INTEGER);`);
  const pending = new Map<
    string,
    { state: string; verifier: string; target: string; expires: number }
  >();
  const makeCookie = (key: string, value: string, age: number) =>
    `${key}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}` +
    (key === session && domain !== "localhost" ? `; Domain=${domain}` : "");
  const callback = origin + "/api/auth/github/callback";

  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Type", "application/json");
    const end = (status: number, data?: unknown) => {
      res.statusCode = status;
      res.end(JSON.stringify(data));
    };
    const redirect = (to: string) => {
      res.setHeader("Location", to);
      end(302);
    };
    const { pathname, searchParams } = new URL(req.url!, origin);
    const route = req.method + " " + pathname;
    const key = hash(cookie(req, session));
    if (
      req.method !== "GET" &&
      (req.headers.origin !== origin ||
        req.headers["content-type"]?.split(";")[0] !== "application/json")
    )
      return end(403);

    function login(profile: Github, target: string) {
      if (!Number.isSafeInteger(profile.id) || !profile.login || !profile.created_at)
        return end(502);
      const id = String(profile.id);
      db.prepare(
        `INSERT INTO users(id,login,name,avatar_url,created_at) VALUES(?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET login=excluded.login,avatar_url=excluded.avatar_url`,
      ).run(
        id,
        profile.login,
        profile.name || profile.login,
        profile.avatar_url,
        profile.created_at,
      );
      db.prepare("DELETE FROM sessions WHERE expires<=? OR hash=?").run(Date.now(), key);
      const value = token();
      db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
        hash(value),
        id,
        Date.now() + lifetime * 1000,
      );
      res.setHeader("Set-Cookie", [makeCookie(flow, "", 0), makeCookie(session, value, lifetime)]);
      redirect(target);
    }

    if (route === "GET /api/auth/github/login") {
      const target = URL.parse(searchParams.get("return_to") || "/", origin);
      if (
        !target ||
        target.origin !== origin ||
        target.username ||
        target.password ||
        target.pathname.startsWith("/api/")
      )
        return end(400);
      if ("fake" in oauth) return login(oauth.fake, target.href);
      for (const [k, v] of pending) if (v.expires < Date.now()) pending.delete(k);
      if (pending.size >= 4096) return end(429);
      const state = token(),
        verifier = token(),
        browser = token();
      pending.set(browser, { state, verifier, target: target.href, expires: Date.now() + 600000 });
      res.setHeader("Set-Cookie", makeCookie(flow, browser, 600));
      return redirect(
        "https://github.com/login/oauth/authorize?" +
          new URLSearchParams({
            client_id: oauth.client,
            redirect_uri: callback,
            state,
            code_challenge: hash(verifier),
            code_challenge_method: "S256",
            scope: "",
          }),
      );
    }
    if (route === "GET /api/auth/github/callback" && "client" in oauth) {
      const browser = cookie(req, flow),
        attempt = pending.get(browser),
        code = searchParams.get("code");
      if (
        !attempt ||
        attempt.expires < Date.now() ||
        attempt.state !== searchParams.get("state") ||
        !code
      )
        return end(400, { error: "Sign-in cancelled or expired. Please try again." });
      pending.delete(browser);
      const { access_token } = await github("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: { Accept: "application/json" },
        body: new URLSearchParams({
          code,
          client_id: oauth.client,
          client_secret: oauth.secret,
          redirect_uri: callback,
          code_verifier: attempt.verifier,
        }),
      });
      if (!access_token) return end(401);
      return login(
        await github("https://api.github.com/user", {
          headers: { Authorization: "Bearer " + access_token, "User-Agent": "Intelicraft-website" },
        }),
        attempt.target,
      );
    }
    if (
      route === "GET /api/session" &&
      !timingSafeEqual(
        Buffer.from(hash(req.headers.authorization || "")),
        Buffer.from(hash("Bearer " + secret)),
      )
    )
      return end(403);
    const user = db
      .prepare(
        "SELECT users.* FROM users JOIN sessions ON users.id=sessions.user WHERE hash=? AND expires>?",
      )
      .get(key, Date.now());
    if (!user) return end(401);
    if (route === "GET /api/session") {
      const { id, login, name, avatar_url, created_at } = user;
      return end(200, { id, login, name, avatar_url, created_at });
    }
    if (route === "GET /api/me") return end(200, user);
    if (route === "PATCH /api/me") {
      const data = await body(req);
      if (
        typeof data?.name !== "string" ||
        !data.name.trim() ||
        data.name.length > 80 ||
        typeof data.bio !== "string" ||
        data.bio.length > 320
      )
        return end(400);
      db.prepare("UPDATE users SET name=?,bio=? WHERE id=?").run(
        data.name.trim(),
        data.bio.trim(),
        user.id,
      );
      return end(204);
    }
    if (route === "DELETE /api/me") {
      if ((await body(req))?.confirm !== user.login) return end(400);
      const response = await fetch(market + "/v1/me", {
        method: "DELETE",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          Cookie: session + "=" + cookie(req, session),
        },
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return end(503);
      db.prepare("DELETE FROM users WHERE id=?").run(user.id);
    } else if (route === "POST /api/auth/logout") {
      db.prepare("DELETE FROM sessions WHERE hash=?").run(key);
    } else return end(404);
    res.setHeader("Set-Cookie", makeCookie(session, "", 0));
    end(204);
  }
  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      res.statusCode = 502;
      res.end('{"error":"Account operation failed"}');
    });
  });
  server.on("close", () => db.close());
  return server;
}
