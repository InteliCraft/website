{ lib, buildNpmPackage, nodejs_24 }:
buildNpmPackage {
  pname = "intelicraft-website";
  version = "0.1.0";
  nodejs = nodejs_24;
  src = lib.cleanSourceWith {
    src = ../.;
    filter = path: type: !(lib.hasPrefix ".env" (baseNameOf path)) && !(builtins.elem (baseNameOf path) [
      "server" "node_modules" "dist" ".cache" ".git" ".astro" "test-results" "playwright-report" "result"
    ]);
  };
  npmDepsHash = "sha256-iGPGM2aD7V8kuOGmLshw4Y4iEJjK948zuPwstRn8yGE=";
  env.ASTRO_TELEMETRY_DISABLED = "1";
  npmBuildFlags = [ "--" "--offline" ];
  installPhase = ''
    mkdir -p $out
    cp -r dist/. $out/
  '';
}
