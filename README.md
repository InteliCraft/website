# Intelicraft website

[Open the site](https://intelicraft.dev) · [Editor](https://github.com/InteliCraft/editor) · [Plugin registry](https://github.com/InteliCraft/plugins)

Astro renders the public pages at build time. An Axum service with SQLx and
SQLite handles GitHub login, profiles, session lookup and account deletion.
The marketplace at `plugins.intelicraft.dev` owns the catalog and ratings.
See the [shared-session API contract](docs/api-contract.md).

## Develop

Use Node.js 24 LTS, npm, stable Rust with Cargo and a C compiler for bundled SQLite.

```sh
npm ci
npm run dev
```

Open [localhost:4321](http://localhost:4321). The command starts all three
processes, with mock marketplace data on port 4322 and the account service on 4323. Sign in with GitHub uses a fake identity and an in-memory database.
Production builds omit the Cargo `mock` feature. Never deploy a mock binary.

```sh
npm run lint
npm run check
cargo fmt --manifest-path server/Cargo.toml --check
cargo clippy --locked --manifest-path server/Cargo.toml -- -D warnings
cargo test --locked --manifest-path server/Cargo.toml
npx playwright install chromium
npm test
```

To use an installed Chromium, set `CHROMIUM_PATH` to its executable.
Stop the dev server before running Playwright. The tests start their own.

## Build

```sh
npm run build
npm run build -- --offline
nix build .#default .#accounts --no-link
```

The first command requires a reachable schema-2 index. Set `PUBLIC_API_URL`
to change its origin. The offline build ships an empty catalog and a plugin
page template. The browser loads the live index before displaying any plugins.
Only local development and tests use mock data. Caddy serves the
`/plugins/~/` template for any plugin without a prebuilt page. The build checks
the landing page's JS and CSS budget and disallows inline scripts and styles.
`npm run preview` only previews static assets.

Replace both `src/assets/showcase-{dark,light}.png` files together. Use the same
layout, ideally at 2400 × 1500 pixels. Astro generates responsive WebP
variants. Update [the attribution](docs/sources.md) when refreshing assets.

## Deploy on NixOS

The flake exposes `packages.<system>.default`, `packages.<system>.accounts`
and `nixosModules.default`. The module also works from non-flake NixOS
configurations using a recent nixpkgs with Node 24 and Rust 1.95 or newer.
Caddy serves static files and proxies `/api/*` to the loopback Axum listener.
Systemd keeps SQLite in `/var/lib/intelicraft-accounts`.

Create a GitHub OAuth app with callback
`https://intelicraft.dev/api/auth/github/callback`. Provision a root-readable
environment file at `/run/secrets/intelicraft-website` outside the Nix store.
Use a fresh random secret, for example from `openssl rand -hex 32`. Configure
the same session lookup secret on the marketplace.

```dotenv
GITHUB_CLIENT_ID=<OAuth client ID>
GITHUB_CLIENT_SECRET=<OAuth client secret>
WEBSITE_SESSION_SECRET=<random shared secret>
```

For a standalone service, also set `DATABASE_PATH`, `SITE_ORIGIN` and
`PUBLIC_API_URL`, then run `npm start`. The NixOS module provides those
three values. All subdomains must be trusted because the production cookie
is shared. A different apex requires a marketplace under the same parent
domain, matching Origin and CORS settings, and matching API and CSP URLs.

### Non-flake import

The following pin uses a verified source archive. Add the import and options
in `/etc/nixos/configuration.nix`.

```nix
{ ... }:
let
  website = builtins.fetchTarball {
    url = "https://github.com/InteliCraft/website/archive/85dd7d6775f9da8d735acb585d8a4342b1774ec1.tar.gz";
    sha256 = "sha256-/9pGnwbDrIR2MBGMXbysODnFc3jW11wDD0NMm6dPpks=";
  };
in {
  imports = [ (website + "/nix/module.nix") ];
  services.intelicraft-website = {
    enable = true;
    domain = "intelicraft.dev";
  };
}
```

For a tag-based deployment, replace the `website` binding with the following
example. It assumes `v0.1.0` is tagged at the exact revision above. Use the
commit pin until that tag is published. Verify the unpacked hash for each tag.

```nix
website = builtins.fetchTarball {
  url = "https://github.com/InteliCraft/website/archive/refs/tags/v0.1.0.tar.gz";
  sha256 = "sha256-/9pGnwbDrIR2MBGMXbysODnFc3jW11wDD0NMm6dPpks=";
};
```

```sh
nix-prefetch-url --unpack https://github.com/InteliCraft/website/archive/refs/tags/v0.1.0.tar.gz
```

After updating dependencies, regenerate the npm lockfile, set `npmDepsHash`
in `nix/package.nix` to `lib.fakeHash`, run `nix build`, copy the reported
hash and rebuild. Commit Rust dependency changes with `server/Cargo.lock`.

## License

[MIT](LICENSE-MIT) OR [Apache-2.0](LICENSE-APACHE). See
[editor asset credits](docs/sources.md). Not affiliated with JetBrains s.r.o.
