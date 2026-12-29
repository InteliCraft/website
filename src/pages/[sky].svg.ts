import type { APIRoute } from "astro";

export const getStaticPaths = () => ["night", "day"].map((sky) => ({ params: { sky } }));

// Snap the landscape to a six-pixel grid. Both palettes share the same terrain.
export const GET: APIRoute = ({ params }) => {
  const night = params.sky === "night";
  const [top, horizon, ridge, lit, snow, wood, pine, ground, cloud] = night
    ? [
        "#0c0f16",
        "#244998",
        "#183777",
        "#2755a3",
        "#578be5",
        "#14285a",
        "#101d39",
        "#0c0f16",
        "#233968",
      ]
    : [
        "#ffffff",
        "#c2e0ff",
        "#99bcf5",
        "#bad7ff",
        "#f4faff",
        "#749fea",
        "#4877c8",
        "#ffffff",
        "#fff",
      ];
  let seed = 881;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 110" preserveAspectRatio="none" shape-rendering="crispEdges">
 <defs>
 <linearGradient id="sky" x2="0" y2="1"><stop stop-color="${top}"/><stop offset="1" stop-color="${horizon}"/></linearGradient>
 <linearGradient id="fade" x2="0" y2="1"><stop stop-color="${ground}" stop-opacity="0"/><stop offset="1" stop-color="${ground}"/></linearGradient>
 </defs><path fill="url(#sky)" d="M0 0H240V76H0Z"/>`;
  const path = (color: string, d: string, opacity = 1) => {
    svg += `<path fill="${color}" opacity="${opacity}" d="${d}"/>`;
  };
  for (let i = 0; i < 120; i++) {
    const x = Math.floor(random() * 240),
      y = Math.floor(random() * 54);
    if (x > 48 && x < 192) continue;
    path(
      night ? "#b9daff" : "#548fee",
      `M${x} ${y}h.45v.45h-.45z`,
      +(random() * 0.6 + 0.22).toFixed(2),
    );
  }
  for (const [x, y] of [
    [15, 18],
    [42, 29],
    [30, 9],
    [200, 25],
    [230, 10],
    [219, 40],
    [52, 42],
    [187, 38],
  ]) {
    path(night ? "#a0caff" : "#6aaaff", `M${x} ${y}h.45v1h1v.45h-1v1h-.45v-1h-1v-.45h1Z`);
  }
  path(
    night ? "#dfedff" : "#ffce67",
    night
      ? "M214 14h2v3h1v1h1v1h3v1h-1v1h-5v-1h-1v-1h-1v-4h1Z"
      : "M214 14h5v1h1v1h1v5h-1v1h-1v1h-5v-1h-1v-1h-1v-5h1v-1h1Z",
  );
  for (const [x, y] of [
    [-5, 32],
    [26, 36],
    [40, 48],
    [189, 43],
    [225, 29],
    [201, 32],
  ]) {
    path(cloud, `M${x} ${y}h4v-1h2v-2h1v-1h6v1h2v2h4v1h4v1h-23Z`, 0.68);
    path(cloud, `M${x - 4} ${y + 2}h7v1h-7Z`, 0.6);
  }
  // Layer angular peaks with scattered snow along the sunlit slopes.
  for (const [cx, cy, w] of [
    [44, 53, 25],
    [198, 50, 24],
    [2, 44, 28],
    [234, 48, 30],
    [28, 49, 26],
    [210, 54, 30],
    [15, 39, 32],
    [224, 38, 33],
  ]) {
    let face = "",
      light = "",
      cap = "";
    for (let x = -w; x <= w; x++) {
      const y = cy + Math.floor(Math.abs(x) * 0.8 + random() * 2);
      const column = `M${x + cx} ${y}h1v${83 - y}h-1Z`;
      face += column;
      if ((cx < 120 ? x : -x) >= 0) {
        light += `M${x + cx} ${y}h1v${Math.floor(random() * 6 + Math.abs(x) * 0.9 + 1)}h-1Z`;
      }
      if (Math.abs(x) < 8 && random() > 0.07)
        cap += `M${x + cx} ${y}h1v${Math.max(1, Math.floor(6 - Math.abs(x) * 0.46 + random() * 3 - (x * (cx < 120 ? 1 : -1) < 0 ? 3 : 0)))}h-1Z`;
    }
    path(ridge, face);
    path(lit, light);
    path(snow, cap, 0.9);
  }
  for (let layer = 0; layer < 3; layer++) {
    const color = [wood, pine, night ? "#0c1426" : "#315caa"][layer];
    let trees = "";
    for (let x = 0; x < 240; x++) {
      const y = Math.round(
        54 + Math.min(x, 240 - x) * 0.49 + layer * 11 + Math.sin(x * 0.31) * 2 + random() * 2,
      );
      trees += `M${x} ${y}h1V110h-1Z`;
      if ((x < 56 || x > 184) && random() > 0.52) {
        const height = 2 + Math.floor(random() * (3 + layer * 4));
        trees += `M${x} ${y - height}h1v${height + 1}h-1Z`;
        for (let j = 2; j < height; j += 2) {
          const r = Math.ceil(j / 4);
          trees += `M${x - r} ${y - height + j}h${r * 2 + 1}v1h-${r * 2 + 1}Z`;
        }
      }
    }
    path(color, trees);
  }
  path("url(#fade)", "M0 72H240V110H0Z");
  return new Response(svg + "</svg>", { headers: { "Content-Type": "image/svg+xml" } });
};
