#!/usr/bin/env bash
#
# Package a built StainlessC AVR8 toolchain for macOS.
#
# The script stages the toolchain, strips unneeded debug information, adds
# wrappers, documentation, examples, licenses, the VS Code extension and the
# install/uninstall scripts, runs a self-test and writes a .tar.gz package
# with a SHA-256 file.
#
# Usage:
#   bash installer-macos/build-installer.sh
#   bash installer-macos/build-installer.sh --toolchain "$HOME/sclang-toolchain"
#
# Options:
#   --toolchain DIR     built toolchain (default: $HOME/sclang-toolchain)
#   --stage-dir DIR     staging directory (default: installer-macos/stage)
#   --output-dir DIR    output directory (default: installer-macos/dist)
#   --vsix FILE         VS Code extension package (default: newest
#                       vscode-sclang/StainlessC-*.vsix)
#   --keep-stage        keep the staged directory after packaging
#   --skip-self-test    skip the staged-toolchain self-test
#   --no-strip          do not strip debug information
#   --help              show this help
#
# The VS Code extension must be built first:
#   cd vscode-sclang && npm ci && npm run package

set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
REPO_ROOT=$(cd "$SCRIPT_DIR/.." && pwd)

TOOLCHAIN="${SCLANG_TOOLCHAIN:-$HOME/sclang-toolchain}"
STAGE_DIR="$SCRIPT_DIR/stage"
OUTPUT_DIR="$SCRIPT_DIR/dist"
VSIX=""
KEEP_STAGE=0
SKIP_SELFTEST=0
DO_STRIP=1

log()  { printf '\n==> %s\n' "$*"; }
note() { printf '    %s\n' "$*"; }
fail() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }
usage() { sed -n '2,28p' "$0" | sed 's/^# \{0,1\}//'; exit 0; }

while [ $# -gt 0 ]; do
    case "$1" in
        -h|--help) usage ;;
        --toolchain)
            [ $# -ge 2 ] || fail "--toolchain needs a directory"
            TOOLCHAIN=$2; shift 2 ;;
        --stage-dir)
            [ $# -ge 2 ] || fail "--stage-dir needs a directory"
            STAGE_DIR=$2; shift 2 ;;
        --output-dir)
            [ $# -ge 2 ] || fail "--output-dir needs a directory"
            OUTPUT_DIR=$2; shift 2 ;;
        --vsix)
            [ $# -ge 2 ] || fail "--vsix needs a file"
            VSIX=$2; shift 2 ;;
        --keep-stage) KEEP_STAGE=1; shift ;;
        --skip-self-test) SKIP_SELFTEST=1; shift ;;
        --no-strip) DO_STRIP=0; shift ;;
        *) fail "Unknown argument: $1 (try --help)" ;;
    esac
done

[ "$(uname -s)" = "Darwin" ] || fail "This packager supports macOS (Darwin) hosts only."
command -v ditto >/dev/null 2>&1 || fail "ditto is required (macOS standard tool)"
command -v shasum >/dev/null 2>&1 || fail "shasum is required"

case "$TOOLCHAIN" in /*) ;; *) TOOLCHAIN="$PWD/$TOOLCHAIN" ;; esac
case "$STAGE_DIR" in /*) ;; *) STAGE_DIR="$PWD/$STAGE_DIR" ;; esac
case "$OUTPUT_DIR" in /*) ;; *) OUTPUT_DIR="$PWD/$OUTPUT_DIR" ;; esac
TOOLCHAIN=${TOOLCHAIN%/}
STAGE_DIR=${STAGE_DIR%/}
OUTPUT_DIR=${OUTPUT_DIR%/}

ARCH=$(uname -m)
case "$ARCH" in
    arm64|x86_64) ;;
    *) fail "Unsupported macOS architecture: $ARCH" ;;
esac

# Keep the package version in sync with the VS Code extension unless overridden.
PACKAGE_JSON="$REPO_ROOT/vscode-sclang/package.json"
VERSION=$(awk -F'"' '/^  "version":/ { print $4; exit }' "$PACKAGE_JSON" 2>/dev/null)
[ -n "$VERSION" ] || fail "Could not read the extension version from $PACKAGE_JSON"
STAGE_NAME="StainlessC-Toolchain-${VERSION}-macos-${ARCH}"
STAGE_ROOT="$STAGE_DIR/$STAGE_NAME"
TARBALL_NAME="$STAGE_NAME.tar.gz"

require_file() {
    [ -f "$1" ] || fail "$2 not found: $1"
}
require_exec() {
    [ -x "$1" ] || fail "$2 not found or not executable: $1"
}

log "Checking the source toolchain"
require_exec "$TOOLCHAIN/bin/avr-gcc" "StainlessC compiler"
require_exec "$TOOLCHAIN/bin/avr-objcopy" "avr-objcopy"
require_file "$TOOLCHAIN/libexec/gcc/avr/16.2.0/cc1" "cc1"
require_exec "$TOOLCHAIN/bin/avr-gdb" "AVR-GDB"
require_exec "$TOOLCHAIN/bin/avrdude" "AVRDUDE"
require_exec "$TOOLCHAIN/libexec/sclang-format/clang-format" "clang-format engine"
require_exec "$TOOLCHAIN/bin/sclang-format" "sclang-format"
require_file "$TOOLCHAIN/share/sclang-format/.clang-format" "sclang-format style"
require_file "$TOOLCHAIN/avr/include/avr/io.h" "AVR-LibC header avr/io.h"
require_file "$TOOLCHAIN/avr/lib/libc.a" "AVR-LibC libc.a"
if [ ! -f "$TOOLCHAIN/bin/avrdude.conf" ] && [ -f "$TOOLCHAIN/etc/avrdude.conf" ]; then
    cp "$TOOLCHAIN/etc/avrdude.conf" "$TOOLCHAIN/bin/avrdude.conf"
fi
require_file "$TOOLCHAIN/bin/avrdude.conf" "avrdude.conf"
note "Toolchain: $TOOLCHAIN"
note "Compiler:  $("$TOOLCHAIN/bin/avr-gcc" --version | sed -n '1p')"

if [ -z "$VSIX" ]; then
    VSIX=$(ls -t "$REPO_ROOT"/vscode-sclang/StainlessC-*.vsix 2>/dev/null | head -n 1 || true)
fi
[ -n "$VSIX" ] && [ -f "$VSIX" ] ||
    fail "VS Code extension package not found. Build it with: cd vscode-sclang && npm ci && npm run package"
case "$VSIX" in /*) ;; *) VSIX="$PWD/$VSIX" ;; esac
note "VSIX:      $VSIX"

case "$STAGE_ROOT" in
    ""|"/"|"$HOME"|"$HOME/"|"$REPO_ROOT"|"$REPO_ROOT/") fail "Refusing unsafe stage directory: $STAGE_ROOT" ;;
esac
case "$STAGE_DIR" in
    ""|"/") fail "Refusing unsafe stage directory: $STAGE_DIR" ;;
esac

log "Staging $STAGE_NAME"
mkdir -p "$STAGE_DIR" "$OUTPUT_DIR"
if [ -e "$STAGE_ROOT" ]; then
    rm -rf "$STAGE_ROOT"
fi
mkdir -p "$STAGE_ROOT"
ditto "$TOOLCHAIN" "$STAGE_ROOT"

# Refresh files that come from the repository rather than from the build tree.
mkdir -p "$STAGE_ROOT/bin" "$STAGE_ROOT/docs" "$STAGE_ROOT/examples" \
    "$STAGE_ROOT/tests" "$STAGE_ROOT/licenses" "$STAGE_ROOT/extension"
cp "$SCRIPT_DIR"/wrappers/sclang-* "$STAGE_ROOT/bin/"
chmod +x "$STAGE_ROOT"/bin/sclang-*
cp "$SCRIPT_DIR/sclang-env.sh" "$STAGE_ROOT/sclang-env.sh"
chmod +x "$STAGE_ROOT/sclang-env.sh"
cp "$REPO_ROOT/README.md" "$STAGE_ROOT/docs/"
cp "$REPO_ROOT/STAINLESSC.md" "$STAGE_ROOT/docs/"
cp "$REPO_ROOT/STAINLESSC-DIFFERENCES.md" "$STAGE_ROOT/docs/"
cp "$REPO_ROOT/STAINLESSC-PROMPT.md" "$STAGE_ROOT/docs/"
cp "$REPO_ROOT/THIRD-PARTY-NOTICES.md" "$STAGE_ROOT/docs/"
cp "$SCRIPT_DIR/toolchain-README.txt" "$STAGE_ROOT/README.txt"
cp -Rp "$REPO_ROOT/sclang-examples/." "$STAGE_ROOT/examples/"
cp -Rp "$REPO_ROOT/sclang-tests/." "$STAGE_ROOT/tests/"
cp "$SCRIPT_DIR/licenses-README.txt" "$STAGE_ROOT/licenses/"
cp "$REPO_ROOT/THIRD-PARTY-NOTICES.md" "$STAGE_ROOT/licenses/"
cp "$SCRIPT_DIR/licenses/LLVM-LICENSE.txt" "$STAGE_ROOT/licenses/LLVM-LICENSE.txt"
cp "$SCRIPT_DIR/licenses/clang-format-LICENSE.md" "$STAGE_ROOT/licenses/clang-format-LICENSE.md"
cp "$SCRIPT_DIR/licenses/clang-format-wheel-COPYING.md" "$STAGE_ROOT/licenses/clang-format-wheel-COPYING.md"
mkdir -p "$STAGE_ROOT/share/sclang-format"
cp "$SCRIPT_DIR/resources/sclang-format.yaml" "$STAGE_ROOT/share/sclang-format/.clang-format"
if [ -f "$TOOLCHAIN/bin/avrdude.conf" ]; then
    cp "$TOOLCHAIN/bin/avrdude.conf" "$STAGE_ROOT/bin/avrdude.conf"
fi
cp "$VSIX" "$STAGE_ROOT/extension/StainlessC.vsix"
cp "$SCRIPT_DIR/install.sh" "$SCRIPT_DIR/uninstall.sh" "$STAGE_ROOT/"
chmod +x "$STAGE_ROOT/install.sh" "$STAGE_ROOT/uninstall.sh"
find "$STAGE_ROOT" -name '.DS_Store' -type f -delete 2>/dev/null || true
find "$STAGE_ROOT" -name '._*' -type f -delete 2>/dev/null || true

if [ "$DO_STRIP" -eq 1 ]; then
    log "Stripping debug information"
    find "$STAGE_ROOT" -type d -name '*.dSYM' -prune -exec rm -rf {} + 2>/dev/null || true
    host_stripped=0
    while IFS= read -r file; do
        if file -b "$file" 2>/dev/null | grep -q 'Mach-O'; then
            if strip -S "$file" >/dev/null 2>&1; then
                host_stripped=$((host_stripped + 1))
            fi
        fi
    done < <(find "$STAGE_ROOT" -type f -print)
    archive_stripped=0
    if [ -x "$STAGE_ROOT/bin/avr-objcopy" ]; then
        for dir in "$STAGE_ROOT/avr/lib" "$STAGE_ROOT/lib/gcc/avr"; do
            [ -d "$dir" ] || continue
            while IFS= read -r archive; do
                if "$STAGE_ROOT/bin/avr-objcopy" --strip-debug "$archive" >/dev/null 2>&1; then
                    archive_stripped=$((archive_stripped + 1))
                else
                    note "Warning: could not strip $archive"
                fi
            done < <(find "$dir" -type f -name '*.a' -print)
        done
    fi
    note "Stripped $host_stripped Mach-O files and $archive_stripped AVR archives"
else
    note "Skipping strip (--no-strip)"
fi

selftest_tmp=""
cleanup() {
    if [ -n "$selftest_tmp" ] && [ -d "$selftest_tmp" ]; then
        rm -rf "$selftest_tmp"
    fi
}
trap cleanup EXIT

if [ "$SKIP_SELFTEST" -eq 0 ]; then
    log "Self-test with a minimal PATH"
    selftest_tmp=$(mktemp -d "${TMPDIR:-/tmp}/sclang-installer-selftest.XXXXXX")
    (
        set -e
        export PATH="$STAGE_ROOT/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        cd "$selftest_tmp"

        version=$("$STAGE_ROOT/bin/avr-gcc" --version | sed -n '1p')
        case "$version" in
            *StainlessC*) ;;
            *) echo "Compiler does not identify itself as StainlessC: $version" >&2; exit 1 ;;
        esac

        "$STAGE_ROOT/bin/avr-gcc" -mmcu=atmega328pb -Os \
            "$STAGE_ROOT/examples/led_counter.scl" -o led_counter.elf
        "$STAGE_ROOT/bin/avr-objcopy" -O ihex led_counter.elf led_counter.hex
        "$STAGE_ROOT/bin/avr-gcc" -mmcu=atmega328pb -Os \
            "$STAGE_ROOT/examples/system_timer.sclang" -o system_timer.elf

        "$STAGE_ROOT/bin/sclang-format" --version >/dev/null
        "$STAGE_ROOT/bin/sclang-format" "$STAGE_ROOT/examples/system_timer.sclang" \
            > system_timer_formatted.sclang
        "$STAGE_ROOT/bin/sclang-format" system_timer_formatted.sclang \
            > system_timer_formatted2.sclang
        cmp system_timer_formatted.sclang system_timer_formatted2.sclang
        "$STAGE_ROOT/bin/avr-gcc" -mmcu=atmega328pb -Os \
            system_timer_formatted.sclang -o system_timer_formatted.elf

        # The extension passes -C explicitly; the AVRDUDE default search finds
        # ../etc/avrdude.conf relative to the executable. Test both.
        "$STAGE_ROOT/bin/avrdude" -p m328pb -c dryrun \
            -U "flash:w:$selftest_tmp/led_counter.hex:i" >/dev/null 2>&1
        "$STAGE_ROOT/bin/avrdude" -C "$STAGE_ROOT/bin/avrdude.conf" \
            -p m328pb -c dryrun -U "flash:w:$selftest_tmp/led_counter.hex:i" >/dev/null 2>&1

        "$STAGE_ROOT/bin/avr-gdb" -batch -ex "target sim" -ex "quit" >/dev/null 2>&1

        # Wrappers must work even with the toolchain bin directory not in PATH.
        PATH="/usr/bin:/bin:/usr/sbin:/sbin"
        "$STAGE_ROOT/bin/sclang-gcc" -mmcu=atmega328pb -Os \
            "$STAGE_ROOT/examples/atomic.scl" -o atomic.elf
        "$STAGE_ROOT/bin/sclang-objcopy" -O ihex atomic.elf atomic.hex
        "$STAGE_ROOT/bin/sclang-gdb" -batch -ex "target sim" -ex "quit" >/dev/null 2>&1

        AVR_GCC="$STAGE_ROOT/bin/avr-gcc" bash "$STAGE_ROOT/tests/methods/run-tests.sh"
        AVR_GCC="$STAGE_ROOT/bin/avr-gcc" bash "$STAGE_ROOT/tests/atomic/run-tests.sh"
    ) || fail "Self-test failed"
    note "Compiler, wrappers, formatter, AVRDUDE dry-run, AVR-GDB target sim and language tests passed."
else
    note "Self-test skipped (--skip-self-test)"
fi

log "Writing $TARBALL_NAME"
rm -f "$OUTPUT_DIR/$TARBALL_NAME" "$OUTPUT_DIR/$TARBALL_NAME.sha256"
COPYFILE_DISABLE=1 tar -czf "$OUTPUT_DIR/$TARBALL_NAME" -C "$STAGE_DIR" "$STAGE_NAME"
(
    cd "$OUTPUT_DIR"
    shasum -a 256 "$TARBALL_NAME" > "$TARBALL_NAME.sha256"
)

size=$(du -h "$OUTPUT_DIR/$TARBALL_NAME" | awk '{print $1}')
sha=$(awk '{print $1}' "$OUTPUT_DIR/$TARBALL_NAME.sha256")
log "Done"
note "Package: $OUTPUT_DIR/$TARBALL_NAME ($size)"
note "SHA-256: $sha"
note "Install: tar -xzf \"$OUTPUT_DIR/$TARBALL_NAME\" -C /tmp && bash \"/tmp/$STAGE_NAME/install.sh\""

if [ "$KEEP_STAGE" -eq 0 ]; then
    rm -rf "$STAGE_ROOT"
else
    note "Stage kept: $STAGE_ROOT"
fi
