{ config, lib, pkgs, ... }:
let
  cfg = config.services.intelicraft-website;
  site = pkgs.callPackage ./package.nix { };
  accounts = pkgs.callPackage ./accounts.nix { };
in {
  options.services.intelicraft-website = {
    enable = lib.mkEnableOption "Intelicraft website and accounts";
    domain = lib.mkOption {
      type = lib.types.str;
      default = "intelicraft.dev";
    };
    environmentFile = lib.mkOption {
      type = lib.types.str;
      default = "/run/secrets/intelicraft-website";
      description = "Runtime environment file with GitHub credentials and marketplace session secret.";
    };
  };

  config = lib.mkIf cfg.enable {
    systemd.services.intelicraft-accounts = {
      description = "Intelicraft GitHub accounts";
      wantedBy = [ "multi-user.target" ];
      after = [ "network.target" ];
      environment = {
        DATABASE_PATH = "/var/lib/intelicraft-accounts/accounts.sqlite";
        SITE_ORIGIN = "https://${cfg.domain}";
        PUBLIC_API_URL = "https://plugins.intelicraft.dev";
      };
      serviceConfig = {
        ExecStart = "${accounts}/bin/intelicraft-accounts";
        EnvironmentFile = cfg.environmentFile;
        StateDirectory = "intelicraft-accounts";
        StateDirectoryMode = "0700";
        DynamicUser = true;
        Restart = "on-failure";
        NoNewPrivileges = true;
        ProtectSystem = "strict";
        ProtectHome = true;
        PrivateTmp = true;
        UMask = "0077";
      };
    };
    services.caddy = {
      enable = true;
      virtualHosts = {
        "www.${cfg.domain}".extraConfig = "redir https://${cfg.domain}{uri} permanent";
        "${cfg.domain}".extraConfig = ''
          root * ${site}
          encode zstd gzip
          header {
            Content-Security-Policy "default-src 'self'; connect-src 'self' https://plugins.intelicraft.dev; img-src 'self' https://avatars.githubusercontent.com https://raw.githubusercontent.com https://github.com https://user-images.githubusercontent.com https://private-user-images.githubusercontent.com data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
            Strict-Transport-Security "max-age=31536000; includeSubDomains"
            X-Content-Type-Options nosniff
            Referrer-Policy strict-origin-when-cross-origin
          }
          header /_astro/* Cache-Control "public, max-age=31536000, immutable"
          handle /api/* {
            reverse_proxy 127.0.0.1:4323
          }
          handle {
            # A plugin published after the build has no page yet: serve the
            # template, which loads it from the marketplace. try_files takes
            # no matcher, so it would send every path (assets included) there.
            @newplugin {
              path_regexp ^/plugins/[a-z0-9._-]+/?$
              not file {path}/index.html
            }
            rewrite @newplugin /plugins/~/index.html
            file_server
          }
        '';
      };
    };
  };
}
