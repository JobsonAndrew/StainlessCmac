#!/usr/bin/env bash
#
# Uninstall the StainlessC toolchain installed by install.sh.
#
# Options:
#   --prefix DIR        toolchain directory (default: $HOME/sclang-toolchain)
#   --remove-extension  also uninstall the VS Code extension
#   --force             remove a directory even without the StainlessC marker
#   --help              show this help

set -euo pipefail

PREFIX="${SCLANG_TOOLCHAIN:-$HOME/sclang-toolchain}"
REMOVE_EXTENSION=0
FORCE=0

log()  { printf '\n==> %s\n' "$*"; }
note() { printf '    %s\n' "$*"; }
fail() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }
usage() { sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'; exit 0; }

while [ $# -gt 0 ]; do
    case "$1" in
        -h|--help) usage ;;
        --prefix)
            [ $# -ge 2 ] || fail "--prefix needs a directory"
            PREFIX=$2; shift 2 ;;
        --remove-extension) REMOVE_EXTENSION=1; shift ;;
        --force) FORCE=1; shift ;;
        *) fail "Unknown argument: $1 (try --help)" ;;
    esac
done

[ "$(uname -s)" = "Darwin" ] || fail "This uninstaller is for macOS only."

case "$PREFIX" in
    /*) ;;
    *) PREFIX="$PWD/$PREFIX" ;;
esac
PREFIX=${PREFIX%/}

case "$PREFIX" in
    ""|"/"|"$HOME"|"$HOME/"|"/System"|"/System/"*|"/usr"|"/usr/"*|"/bin"|"/bin/"*|"/sbin"|"/sbin/"*|"/Applications"|"/Applications/"*)
        fail "Refusing to remove unsafe directory: $PREFIX" ;;
esac

if [ ! -d "$PREFIX" ]; then
    fail "Toolchain directory not found: $PREFIX"
fi
if [ ! -f "$PREFIX/.stainlessc-toolchain" ] && [ "$FORCE" -ne 1 ]; then
    fail "$PREFIX does not look like a StainlessC toolchain (marker file missing). Use --force to remove it anyway."
fi

log "Removing PATH entries"
rc_files=("$HOME/.zshrc" "$HOME/.bash_profile" "$HOME/.profile")
if [ -f "$PREFIX/.sclang-shell-rc" ]; then
    recorded_rc=$(head -n 1 "$PREFIX/.sclang-shell-rc")
    if [ -n "$recorded_rc" ]; then
        rc_files+=("$recorded_rc")
    fi
fi
for rc in "${rc_files[@]}"; do
    if [ -f "$rc" ] && grep -Fq '# >>> StainlessC toolchain >>>' "$rc"; then
        tmp="$rc.sclang-uninstall.$$"
        awk '
            $0 == "# >>> StainlessC toolchain >>>" { skip = 1; next }
            $0 == "# <<< StainlessC toolchain <<<" { skip = 0; next }
            !skip { print }
        ' "$rc" > "$tmp" && mv "$tmp" "$rc"
        note "Removed the StainlessC PATH block from $rc"
    fi
done

if [ "$REMOVE_EXTENSION" -eq 1 ]; then
    code_cli=""
    code_cli=$(command -v code 2>/dev/null || true)
    [ -n "$code_cli" ] || code_cli=$(command -v code-insiders 2>/dev/null || true)
    [ -n "$code_cli" ] || {
        for candidate in \
            "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code" \
            "/Applications/Visual Studio Code - Insiders.app/Contents/Resources/app/bin/code"; do
            if [ -x "$candidate" ]; then
                code_cli=$candidate
                break
            fi
        done
    }
    if [ -n "$code_cli" ]; then
        if "$code_cli" --uninstall-extension sclang.sclang; then
            note "VS Code extension sclang.sclang uninstalled"
        else
            note "Warning: VS Code did not report a removed extension"
        fi
    else
        note "VS Code CLI not found; remove the extension manually if needed"
    fi
fi

log "Removing $PREFIX"
rm -rf "$PREFIX"
note "StainlessC toolchain removed"
