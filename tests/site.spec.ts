import { test, expect, type Page } from "@playwright/test";

async function login(page: Page, path = "/plugins/lang-rust/") {
  await page.goto(path);
  await page.getByRole("link", { name: "Sign in with GitHub" }).click();
  await expect(page.locator("summary")).toContainText("octodev");
}
for (const theme of ["dark", "light"] as const) {
  test("landing in " + theme, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto("/");
    const editor = page.locator(".frame img");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("built in Rust");
    await expect(editor).toHaveJSProperty("complete", true);
    await expect
      .poll(() => editor.evaluate((img: HTMLImageElement) => img.currentSrc))
      .toContain(theme);
    await page.getByRole("button", { name: "Toggle color theme" }).click();
    await page.reload();
    const next = theme === "dark" ? "light" : "dark";
    await page.locator(".map img").scrollIntoViewIfNeeded();
    await expect
      .poll(() => editor.evaluate((img: HTMLImageElement) => img.currentSrc))
      .toContain(next);
    await expect
      .poll(() => page.locator(".map img").evaluate((img: HTMLImageElement) => img.currentSrc))
      .toContain(next);
  });
}
test("search, sort and navigate", async ({ page }) => {
  await page.goto("/plugins/");
  const first = page.locator(".card:visible h2").first();
  await expect(first).toHaveText("Rust");
  for (const [label, name] of [
    ["Name", "Alternate Keymap"],
    ["Installs", "Dusk"],
    ["Updated", "Aurora"],
    ["Rating", "Rust"],
  ]) {
    await page.getByRole("combobox").selectOption({ label });
    await expect(first).toHaveText(name);
  }
  await page.getByRole("searchbox").fill("xml");
  await expect(page.locator(".card:visible")).toHaveCount(1);
  await first.click();
  await expect(page.locator("#readme")).toContainText("About XML");
  await page.getByLabel("Version").selectOption("0.1.0");
  await expect(page.locator("#versions")).toContainText("Unverified build");
});
test("shared session, rate, change, remove and sign out", async ({ page }) => {
  await login(page);
  for (const star of [5, 3]) {
    await page
      .locator("#rate label")
      .nth(star - 1)
      .click();
    await expect(page.locator("#feedback")).toHaveText("Rating saved.");
    await page.reload();
    await expect(page.getByRole("radio", { name: star + " stars" })).toBeChecked();
  }
  await page.getByText("Remove rating").click();
  await expect(page.locator("#feedback")).toHaveText("Rating removed.");
  await page.locator("summary").click();
  await page.getByText("Sign out").click();
  await expect(page.getByText("Sign in to rate")).toBeVisible();
  await expect
    .poll(async () => (await page.request.get("http://localhost:4322/v1/me")).status())
    .toBe(401);
});
test("keyboard rating", async ({ page }) => {
  await login(page);
  await expect(page.locator("#rate")).toBeVisible();
  for (let i = 0; i < 20 && !(await page.locator("#rate :focus").count()); i++)
    await page.keyboard.press("Tab");
  await expect(page.getByRole("radio").first()).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.locator("#feedback")).toHaveText("Rating saved.");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio").nth(1)).toBeChecked();
  await expect(page.locator("#feedback")).toHaveText("Rating saved.");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.locator("#feedback")).toHaveText("Rating removed.");
});
for (const [code, message] of [
  [403, "too new"],
  [404, "no longer available"],
  [429, "Too many"],
  [401, "Sign in again"],
] as const) {
  test("rating error " + code, async ({ page }) => {
    await login(page);
    await page.route("**/v1/plugins/*/rating", (route) =>
      route.fulfill({
        status: code,
        headers: {
          "Access-Control-Allow-Origin": "http://localhost:4321",
          "Access-Control-Allow-Credentials": "true",
        },
      }),
    );
    await page.locator("#rate label").last().click();
    await expect(page.locator("#feedback")).toContainText(message);
    if (code === 401) await expect(page.getByText("Sign in to rate")).toBeVisible();
    else await expect(page.getByRole("radio").last()).not.toBeChecked();
  });
}
test("edit and delete account revokes other sessions and removes ratings", async ({
  page,
  browser,
}) => {
  await login(page);
  await page.locator("#rate label").first().click();
  await expect(page.locator("#feedback")).toHaveText("Rating saved.");
  const other = await browser.newPage({ baseURL: "http://localhost:4321" });
  await login(other, "/account/");
  await page.goto("/account/");
  await page.getByLabel("Display name").fill("Test user");
  await page.getByLabel("Bio").fill("My bio");
  await page.getByText("Save changes").click();
  await expect(page.getByRole("status")).toHaveText("Changes saved.");
  await page.reload();
  await expect(page.getByLabel("Display name")).toHaveValue("Test user");
  await page.getByLabel(/confirm/).fill("octodev");
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page).toHaveURL("/");
  expect((await other.request.get("/api/me")).status()).toBe(401);
  await other.close();
  await login(page);
  await expect(page.locator("#rate")).toBeVisible();
  await expect(page.locator("#rate input:checked")).toHaveCount(0);
});
test("rejects unsafe login redirects, forged writes and unauthenticated introspection", async ({
  request,
}) => {
  expect(
    (
      await request.get("/api/auth/github/login?return_to=https://example.com", { maxRedirects: 0 })
    ).status(),
  ).toBe(400);
  expect(
    (
      await request.patch("/api/me", {
        data: { name: "hello", bio: "" },
        headers: { Origin: "https://example.com" },
      })
    ).status(),
  ).toBe(403);
  expect((await request.get("/api/session")).status()).toBe(403);
});
test("refresh sanitizes README and replaces snapshot", async ({ page }) => {
  await page.route("**/v1/index.json", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.plugins[0].readme =
      '**Live README** <script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">unsafe</a>';
    await route.fulfill({
      response,
      json: data,
      headers: { "Access-Control-Allow-Origin": "http://localhost:4321" },
    });
  });
  await page.goto("/plugins/lang-rust/");
  await expect(page.locator("#readme strong")).toHaveText(["Live README"]);
  await expect(page.locator("#readme script,#readme [onerror],#readme [href]")).toHaveCount(0);
});
test("README images load from GitHub only", async ({ page }) => {
  const shot = "https://raw.githubusercontent.com/octo/plugin/main/shot.png";
  await page.route("https://raw.githubusercontent.com/**", (route) =>
    route.fulfill({ status: 404, body: "" }),
  );
  await page.route("**/v1/index.json", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.plugins[0].readme =
      `![A screenshot](${shot}) ![A tracker](https://tracker.example/pixel.png) ` +
      "![Plain](http://raw.githubusercontent.com/octo/plugin/main/x.png)";
    await route.fulfill({
      response,
      json: data,
      headers: { "Access-Control-Allow-Origin": "http://localhost:4321" },
    });
  });
  await page.goto("/plugins/lang-rust/");
  await expect(page.locator("#readme img")).toHaveCount(1);
  await expect(page.locator("#readme img")).toHaveAttribute("src", shot);
  await expect(page.locator("#readme img")).toHaveAttribute("alt", "A screenshot");
});
test("download offers the Flatpak and the AppImage", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Download" })
    .click();
  const download = page.locator("#download");
  await expect(download).toBeInViewport();
  const flatpakref = "https://flatpak.intelicraft.dev/dev.intelicraft.Intelicraft.flatpakref";
  await expect(download.locator("pre")).toHaveText(`flatpak install --user \\\n  ${flatpakref}`);
  await expect(download.getByRole("link", { name: "Open in Software Center" })).toHaveAttribute(
    "href",
    flatpakref,
  );
  await expect(download.getByRole("link", { name: "Download AppImage" })).toHaveAttribute(
    "href",
    "https://github.com/InteliCraft/editor/releases/latest",
  );
  await expect(page.getByRole("link", { name: "Download for Linux" })).toHaveAttribute(
    "href",
    "#download",
  );
});
test("mobile layout at 360px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  for (const path of ["/", "/plugins/", "/plugins/lang-rust/", "/account/", "/docs/publishing/"]) {
    expect((await page.goto(path))?.ok()).toBeTruthy();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  }
});
