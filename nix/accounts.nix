{ lib, rustPlatform }:
rustPlatform.buildRustPackage {
  pname = "intelicraft-accounts";
  version = "0.1.0";
  src = lib.cleanSourceWith {
    src = ../server;
    filter = path: type: !(lib.hasPrefix ".env" (baseNameOf path)) && baseNameOf path != "target";
  };
  cargoLock.lockFile = ../server/Cargo.lock;
}
