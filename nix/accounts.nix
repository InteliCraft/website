{ lib, rustPlatform, pkg-config, sqlite }:
rustPlatform.buildRustPackage {
  pname = "intelicraft-accounts";
  version = "0.1.0";
  src = lib.cleanSourceWith {
    src = ../server;
    filter = path: type: !(lib.hasPrefix ".env" (baseNameOf path)) && baseNameOf path != "target";
  };
  cargoLock.lockFile = ../server/Cargo.lock;
  # Newer nixpkgs links libsqlite3-sys against the system SQLite instead of
  # its bundled copy, so provide it (nixos-26.11 failed with -lsqlite3).
  nativeBuildInputs = [ pkg-config ];
  buildInputs = [ sqlite ];
}
