{ pkgs ? import <nixpkgs> { } }:

pkgs.mkShell {
  packages = [ pkgs.nodejs_22 pkgs.electron pkgs.ffmpeg ];
  ELECTRON_OVERRIDE_DIST_PATH = "${pkgs.electron}/bin";
}
