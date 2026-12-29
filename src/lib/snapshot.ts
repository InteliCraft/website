import { catalog, type Plugin } from "./catalog";

let snapshot: Promise<Plugin[]> | undefined;

export function getSnapshot() {
  return (snapshot ??= process.env.OFFLINE === "1" ? Promise.resolve([]) : catalog());
}
