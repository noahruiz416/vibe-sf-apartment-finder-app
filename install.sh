#!/bin/sh
# Installs or updates Vibe on macOS and Linux, then opens it. Windows uses install.ps1.
#
#   curl -fsSL https://raw.githubusercontent.com/noahruiz416/vibe-sf-apartment-finder-app/main/install.sh | sh
#
# Everything goes in ~/.vibe-apartments, including a private copy of Node.js. It needs no password.
# An update replaces app/ and never touches data/. If your data is inside app/, it is copied to the new version.
# For tests: VIBE_ARCHIVE is another address for the code, and VIBE_NO_START=1 does not start Vibe.
set -eu

ARCHIVE=${VIBE_ARCHIVE:-https://github.com/noahruiz416/vibe-sf-apartment-finder-app/archive/refs/heads/main.tar.gz}
NODE_SITE=https://nodejs.org/dist/latest-v24.x
HOME_DIR=$HOME/.vibe-apartments
APP=$HOME_DIR/app
NODE_DIR=$HOME_DIR/node
BIN=$HOME_DIR/bin

say() { printf '\n%s\n' "$*"; }
fail() { printf '\nVibe was not installed: %s\n' "$*" >&2; exit 1; }
download() { curl -fsSL --retry 3 -o "$2" "$1" || fail "could not download $1. Check your internet connection and run the command again."; }

install_node() {
  case $("$NODE_DIR/bin/node" --version 2>/dev/null || true) in v24.*) return ;; esac
  case $(uname -s) in
    Darwin) system=darwin ;;
    Linux) system=linux ;;
    *) fail "this script supports macOS and Linux. On Windows, use the PowerShell command in the README." ;;
  esac
  case $(uname -m) in
    arm64 | aarch64) chip=arm64 ;;
    x86_64 | amd64) chip=x64 ;;
    *) fail "Node.js has no download for this processor ($(uname -m))." ;;
  esac
  say "Downloading Node.js, which runs Vibe..."
  download "$NODE_SITE/SHASUMS256.txt" "$TEMP/sums"
  line=$(grep -E "  node-v[0-9.]+-$system-$chip\.tar\.gz$" "$TEMP/sums") || fail "Node.js has no download for $system-$chip."
  file=${line##* }
  download "$NODE_SITE/$file" "$TEMP/$file"
  if command -v sha256sum >/dev/null 2>&1; then sum=$(sha256sum "$TEMP/$file"); else sum=$(shasum -a 256 "$TEMP/$file"); fi
  [ "${sum%% *}" = "${line%% *}" ] || fail "the Node.js download is damaged. Run the command again."
  rm -rf "$NODE_DIR"
  mkdir -p "$NODE_DIR"
  tar -xzf "$TEMP/$file" -C "$NODE_DIR" --strip-components 1
  "$NODE_DIR/bin/node" --version >/dev/null 2>&1 || fail "Node.js does not run on this version of your system. Update the system and try again."
}

install_app() {
  say "Downloading Vibe..."
  download "$ARCHIVE" "$TEMP/vibe.tar.gz"
  new=$HOME_DIR/app.new
  # An earlier update that stopped between the two moves below
  if [ ! -d "$APP" ] && [ -d "$HOME_DIR/app.old" ]; then mv "$HOME_DIR/app.old" "$APP"; fi
  rm -rf "$new"
  mkdir -p "$new"
  tar -xzf "$TEMP/vibe.tar.gz" -C "$new" --strip-components 1
  if [ -f "$APP/.env" ]; then
    cp -p "$APP/.env" "$new/.env"
  elif [ ! -d "$APP/data" ]; then # older copies without settings keep their data in there
    (umask 077 && printf 'VIBE_DATA_DIR=~/.vibe-apartments/data\n' > "$new/.env")
  fi
  say "Setting up Vibe. This can take a few minutes..."
  if ! (cd "$new" && npm ci --no-audit --no-fund && npm run build) > "$HOME_DIR/install.log" 2>&1 < /dev/null; then
    tail -n 20 "$HOME_DIR/install.log" >&2
    fail "the setup stopped. The full log is in $HOME_DIR/install.log"
  fi
  # Keep the old version until the new one is ready.
  if [ -f "$APP/build/main.js" ]; then node "$APP/build/main.js" stop || fail "stop Vibe and run the command again."; fi
  if [ -d "$APP" ]; then node "$new/build/main.js" keep-data "$APP" || fail "your data could not be copied to the new version. Nothing has changed."; fi
  rm -rf "$HOME_DIR/app.old"
  if [ -d "$APP" ]; then mv "$APP" "$HOME_DIR/app.old"; fi
  mv "$new" "$APP"
  rm -rf "$HOME_DIR/app.old"
}

install_command() {
  other=$(command -v vibe || true)
  if [ -n "$other" ] && [ "$other" != "$BIN/vibe" ]; then
    say "Note: another program is named vibe ($other). In new terminal windows, vibe opens this app instead."
  fi
  mkdir -p "$BIN"
  cat > "$BIN/vibe" <<'END'
#!/bin/sh
# Opens Vibe. Other commands: vibe stop, vibe update, vibe refresh, vibe schedule 07:00
[ $# -gt 0 ] || set -- open
exec "$HOME/.vibe-apartments/node/bin/node" "$HOME/.vibe-apartments/app/build/main.js" "$@"
END
  chmod +x "$BIN/vibe"
  line='export PATH="$HOME/.vibe-apartments/bin:$PATH"'
  case ${SHELL:-} in
    */zsh) profile=${ZDOTDIR:-$HOME}/.zshrc ;;
    */bash)
      profile=$HOME/.bashrc
      # Terminal on a Mac opens login shells, which skip .bashrc.
      if [ "$(uname -s)" = Darwin ]; then
        profile=$HOME/.profile
        if [ -f "$HOME/.bash_profile" ]; then profile=$HOME/.bash_profile; fi
      fi ;;
    */fish)
      profile=${XDG_CONFIG_HOME:-$HOME/.config}/fish/config.fish
      line='fish_add_path "$HOME/.vibe-apartments/bin"' ;;
    *) profile=$HOME/.profile ;;
  esac
  mkdir -p "$(dirname "$profile")"
  if ! grep -qF "$line" "$profile" 2>/dev/null; then printf '\n# Vibe apartment finder\n%s\n' "$line" >> "$profile"; fi
}

main() {
  for tool in curl tar; do command -v "$tool" >/dev/null 2>&1 || fail "it needs $tool. Install $tool and run the command again."; done
  mkdir -p "$HOME_DIR"
  TEMP=$(mktemp -d)
  trap 'rm -rf "$TEMP"' EXIT
  install_node
  original_path=$PATH
  PATH=$NODE_DIR/bin:$PATH
  export PATH
  install_app
  PATH=$original_path
  install_command
  say "Vibe is installed. To open it later, open a new terminal window and type: vibe
To get the newest version, type: vibe update"
  if [ -z "${VIBE_NO_START:-}" ]; then "$BIN/vibe"; fi
}

# The last line, so a download that is cut off does nothing.
main
