export type Plugin = {
  id: string;
  name: string;
  description: string;
  repo: string;
  homepage: string;
  tags: string[];
  verified: boolean;
  updated: string;
  readme: string | null;
  icon: string | null;
  rating: { average: number; count: number };
  installs: number;
  versions: {
    version: string;
    api: string;
    sha256: string;
    size: number;
    download_url: string;
    attested: boolean;
    provenance: { repo: string; workflow: string; commit: string; run_url: string } | null;
    capabilities: Record<string, unknown>;
  }[];
};
export const api = import.meta.env.PUBLIC_API_URL || "https://plugins.intelicraft.dev";
export async function catalog(): Promise<Plugin[]> {
  const r = await fetch(api + "/v1/index.json", {
    cache: "no-cache",
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw Error("Marketplace index HTTP " + r.status);
  const data = await r.json();
  if (
    data.schema !== 2 ||
    !Array.isArray(data.plugins) ||
    !data.plugins.every(
      (p: Plugin) =>
        /^[a-z0-9._-]+$/.test(p.id) && !/^\.+$/.test(p.id) && Array.isArray(p.versions),
    )
  )
    throw Error("Expected a schema-2 marketplace index");
  return data.plugins;
}
export function summary(plugin: Plugin) {
  const { rating, installs } = plugin;
  return {
    rating: rating.count ? rating.average.toFixed(1) : "Unrated",
    count: "(" + rating.count.toLocaleString("en-US") + ")",
    installs: installs.toLocaleString("en-US") + " installs",
  };
}
export function repoLink(repo: string) {
  return /^https:\/\/github\.com\//i.test(repo) ? repo : "https://github.com/" + repo;
}
export function permissions(value: Plugin["versions"][number]["capabilities"]) {
  return value && Object.keys(value).length
    ? JSON.stringify(value, null, 2)
    : "No permissions requested";
}
export const readmeTags = [
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "ul",
  "ol",
  "li",
  "pre",
  "code",
  "em",
  "strong",
  "del",
  "a",
  "hr",
  "br",
  "table",
  "thead",
  "tbody",
  "th",
  "tr",
  "td",
  "kbd",
  "img",
];
/**
 * Hosts a README image may load from. Only GitHub's: an image from any
 * other host would tell its owner who reads the page. Keep in step with
 * `img-src` in nix/module.nix.
 */
export const readmeImageHosts = [
  "raw.githubusercontent.com",
  "github.com",
  "user-images.githubusercontent.com",
  "private-user-images.githubusercontent.com",
];
export const readmeImageAttributes = ["src", "alt", "title", "width", "height"];
/** Whether a README image may load from `src`. */
export function readmeImage(src: string | null | undefined) {
  try {
    const url = new URL(src ?? "");
    return url.protocol === "https:" && readmeImageHosts.includes(url.hostname);
  } catch {
    return false;
  }
}
