#!/usr/bin/env bash
#
# Install the StainlessC toolchain package into ~/sclang-toolchain.
#
# Run this script from the extracted package directory:
#   bash install.sh
#
# Options:
#   --prefix DIR        install directory (default: $HOME/sclang-toolchain)
#   --vsix FILE         VS Code extension package to install
#   --no-path           do not modify the shell rc file
#   --no-extension      do not try to install the VS Code extension
#   --shell-rc FILE     rc file to update for PATH (default: auto-detect)
#   --force             install into a non-empty directory that is not a
#                       previous StainlessC toolchain
#   --help              show this help

set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
PREFIX="${SCLANG_TOOLCHAIN:-$HOME/sclang-toolchain}"
VSIX=""
ADD_PATH=1
INSTALL_EXTENSION=1
FORCE=0
SHELL_RC=""

log()  { printf '\n==> %s\n' "$*"; }
note() { printf '    %s\n' "$*"; }
fail() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }
usage() { sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0; }

while [ $# -gt 0 ]; do
    case "$1" in
        -h|--help) usage ;;
        --prefix)
            [ $# -ge 2 ] || fail "--prefix needs a directory"
            PREFIX=$2; shift 2 ;;
        --vsix)
            [ $# -ge 2 ] || fail "--vsix needs a file"
            VSIX=$2; shift 2 ;;
        --no-path) ADD_PATH=0; shift ;;
        --no-extension) INSTALL_EXTENSION=0; shift ;;
        --shell-rc)
            [ $# -ge 2 ] || fail "--shell-rc needs a file"
            SHELL_RC=$2; shift 2 ;;
        --force) FORCE=1; shift ;;
        *) fail "Unknown argument: $1 (try --help)" ;;
    esac
done

[ "$(uname -s)" = "Darwin" ] || fail "This installer is for macOS only."
command -v ditto >/dev/null 2>&1 || fail "ditto is required (macOS standard tool)"

case "$PREFIX" in
    /*) ;;
    *) PREFIX="$PWD/$PREFIX" ;;
esac
PREFIX=${PREFIX%/}
[ -n "$PREFIX" ] && [ "$PREFIX" != "/" ] || fail "Refusing to install into /"

require_file() {
    [ -f "$1" ] || fail "$2 not found: $1"
}
require_exec() {
    [ -x "$1" ] || fail "$2 not found or not executable: $1"
}

require_exec "$SCRIPT_DIR/bin/avr-gcc" "StainlessC compiler"
require_exec "$SCRIPT_DIR/bin/avr-objcopy" "avr-objcopy"
require_exec "$SCRIPT_DIR/bin/avrdude" "AVRDUDE"
require_exec "$SCRIPT_DIR/bin/avr-gdb" "AVR-GDB"
require_exec "$SCRIPT_DIR/bin/sclang-format" "sclang-format"
require_file "$SCRIPT_DIR/share/sclang-format/.clang-format" "sclang-format style"
require_file "$SCRIPT_DIR/avr/include/avr/io.h" "AVR-LibC header avr/io.h"

mkdir -p "$PREFIX"
SRC_REAL=$(cd "$SCRIPT_DIR" && pwd -P)
PREFIX_REAL=$(cd "$PREFIX" && pwd -P)
if [ "$SRC_REAL" = "$PREFIX_REAL" ]; then
    fail "The package is already installed in $PREFIX. Extract it somewhere else and run install.sh from there."
fi
case "$PREFIX_REAL" in
    "$SRC_REAL"/*) fail "The target directory must not be inside the package directory: $PREFIX" ;;
esac
case "$SRC_REAL" in
    "$PREFIX_REAL"/*) fail "The package directory must not be inside the target directory: $SRC" ;;
esac

if [ -d "$PREFIX" ] && [ -n "$(ls -A "$PREFIX" 2>/dev/null || true)" ] &&
   [ ! -f "$PREFIX/.stainlessc-toolchain" ] && [ "$FORCE" -ne 1 ]; then
    fail "Target directory $PREFIX is not empty and is not a previous StainlessC toolchain. Use --force or --prefix <dir>."
fi

log "Installing StainlessC Toolchain into $PREFIX"
ditto "$SCRIPT_DIR" "$PREFIX" || fail "Could not copy files to $PREFIX"
chmod +x "$PREFIX"/bin/sclang-* "$PREFIX/sclang-env.sh" 2>/dev/null || true
chmod +x "$PREFIX/install.sh" "$PREFIX/uninstall.sh" 2>/dev/null || true

# Remove the quarantine flag from files that came from a downloaded archive,
# so that the unsigned local toolchain binaries can be executed directly.
if command -v xattr >/dev/null 2>&1; then
    xattr -dr com.apple.quarantine "$PREFIX" >/dev/null 2>&1 || true
fi

TOOLCHAIN_VERSION=$(cat "$PREFIX/VERSION" 2>/dev/null || echo "unknown")
printf 'StainlessC Toolchain %s\n' "$TOOLCHAIN_VERSION" > "$PREFIX/.stainlessc-toolchain"
note "Toolchain version: $TOOLCHAIN_VERSION"

find_code_cli() {
    local candidate
    candidate=$(command -v code 2>/dev/null || true)
    if [ -n "$candidate" ] && [ -x "$candidate" ]; then
        printf '%s\n' "$candidate"
        return 0
    fi
    candidate=$(command -v code-insiders 2>/dev/null || true)
    if [ -n "$candidate" ] && [ -x "$candidate" ]; then
        printf '%s\n' "$candidate"
        return 0
    fi
    for candidate in \
        "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code" \
        "/Applications/Visual Studio Code - Insiders.app/Contents/Resources/app/bin/code" \
        "$HOME/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"; do
        if [ -x "$candidate" ]; then
            printf '%s\n' "$candidate"
            return 0
        fi
    done
    return 1
}

if [ "$INSTALL_EXTENSION" -eq 1 ]; then
    if [ -z "$VSIX" ]; then
        if [ -f "$PREFIX/extension/StainlessC.vsix" ]; then
            VSIX="$PREFIX/extension/StainlessC.vsix"
        else
            VSIX=$(ls -t "$PREFIX"/extension/StainlessC-*.vsix 2>/dev/null | head -n 1 || true)
        fi
    fi
    if [ -n "$VSIX" ] && [ -f "$VSIX" ]; then
        code_cli=$(find_code_cli 2>/dev/null || true)
        if [ -n "$code_cli" ]; then
            log "Installing the StainlessC VS Code extension"
            if "$code_cli" --install-extension "$VSIX" --force; then
                note "Extension installed. Restart VS Code if it is running."
            else
                note "Warning: VS Code refused to install the extension. Install it manually:"
                note "  code --install-extension \"$VSIX\""
            fi
        else
            note "VS Code CLI was not found. Install the extension manually after installing VS Code:"
            note "  code --install-extension \"$PREFIX/extension/StainlessC.vsix\""
        fi
    else
        note "VSIX package not found; the VS Code extension was not installed."
    fi
fi

if [ "$ADD_PATH" -eq 1 ]; then
    if [ -z "$SHELL_RC" ]; then
        case "${SHELL:-}" in
            */zsh)  SHELL_RC="$HOME/.zshrc" ;;
            */bash) SHELL_RC="$HOME/.bash_profile" ;;
            *)      SHELL_RC="$HOME/.profile" ;;
        esac
    fi
    block_start="# >>> StainlessC toolchain >>>"
    block_end="# <<< StainlessC toolchain <<<"
    if [ -f "$SHELL_RC" ] && grep -Fq "$block_start" "$SHELL_RC"; then
        note "PATH entry already present in $SHELL_RC"
    else
        mkdir -p "$(dirname "$SHELL_RC")"
        {
            printf '\n%s\n' "$block_start"
            printf 'export PATH="%s/bin:$PATH"\n' "$PREFIX"
            printf '%s\n' "$block_end"
        } >> "$SHELL_RC" || fail "Could not update $SHELL_RC"
        note "Added the toolchain bin directory to PATH in $SHELL_RC"
    fi
    printf '%s\n' "$SHELL_RC" > "$PREFIX/.sclang-shell-rc"
fi

cat <<MSG

StainlessC Toolchain installed successfully.

  Toolchain: $PREFIX
  Compiler:  $PREFIX/bin/avr-gcc
  Docs:      $PREFIX/docs/README.md
  Examples:  $PREFIX/examples/
  Licenses:  $PREFIX/licenses/

To use it in the current terminal without restarting:

  source "$PREFIX/sclang-env.sh"

Then, for example:

  sclang-gcc -mmcu=atmega328pb -Os app.scl -o app.elf
  sclang-objcopy -O ihex app.elf app.hex
  sclang-format -i app.scl

In VS Code use the StainlessC extension (sclang.sclang). The default
sclang.toolchainPath is ~/sclang-toolchain; change it if you installed
the toolchain elsewhere.

Uninstall with: bash "$PREFIX/uninstall.sh"
MSG
