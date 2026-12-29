{
  description = "Intelicraft website and account service";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";
  outputs = { self, nixpkgs }: {
    packages = nixpkgs.lib.genAttrs [ "x86_64-linux" "aarch64-linux" ] (system: {
      default = nixpkgs.legacyPackages.${system}.callPackage ./nix/package.nix {};
      accounts = nixpkgs.legacyPackages.${system}.callPackage ./nix/accounts.nix {};
    });
    nixosModules.default = import ./nix/module.nix;
  };
}
