import { fixtures } from "../../dev/mock-api/fixtures";
import { catalog, type Plugin } from "./catalog";
export const offline = process.env.OFFLINE === "1";
let snapshot: Promise<Plugin[]> | undefined;
export function getSnapshot() {
  return (snapshot ??= offline ? Promise.resolve(fixtures.plugins) : catalog());
}
