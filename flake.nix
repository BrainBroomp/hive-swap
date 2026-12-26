{
  description = "HiveSwap dev shell — Bun 1.5.0 + Python/Pillow";
  inputs = { nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable"; };
  outputs = { self, nixpkgs }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" ];
      forAllSystems = nixpkgs.lib.genAttrs systems;
      bun150 = pkgs: pkgs.stdenvNoCC.mkDerivation {
        pname = "bun"; version = "1.5.0";
        src = pkgs.fetchurl {
          url = "https://github.com/oven-sh/bun/releases/download/bun-v1.5.0/bun-linux-x64.zip";
          hash = "sha256-qIJw1DASw90L9B8Zd691OFHDg7F5yImuHbqCLENTO44=";
        };
        nativeBuildInputs = [ pkgs.unzip ];
        dontUnpack = true;
        installPhase = ''
          unzip -q $src
          mkdir -p $out/bin
          install -m755 bun-linux-x64/bun $out/bin/bun
          ln -s bun $out/bin/bunx
        '';
        meta.mainProgram = "bun";
      };
    in {
      packages = forAllSystems (system: let pkgs = nixpkgs.legacyPackages.${system}; in { bun = bun150 pkgs; default = bun150 pkgs; });
      devShells = forAllSystems (system: let pkgs = nixpkgs.legacyPackages.${system}; in {
        default = pkgs.mkShell {
          packages = [
            (bun150 pkgs)
            (pkgs.python3.withPackages (ps: [ ps.pillow ]))
          ];
          shellHook = ''
            echo "bun $(bun --version) | python $(python3 --version) | Pillow $(python3 -c 'import PIL; print(PIL.__version__)')"
          '';
        };
      });
    };
}
