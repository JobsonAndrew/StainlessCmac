#!/usr/bin/env bash
#
# Build the StainlessC AVR8 toolchain natively on macOS.
#
# The script installs/builds:
#   GMP, MPFR, MPC (host libraries, linked statically)
#   GNU Binutils 2.47 (target avr)
#   StainlessC (GCC 16.2.0 fork, target avr, C frontend)
#   AVR-LibC 2.3.2
#   AVR-GDB 17.2 (with the built-in AVR simulator)
#   libusb 1.0.30 and AVRDUDE 8.3
#   clang-format 23.1.8 (macOS wheel) and the sclang-format wrapper (host C++)
#
# Usage:
#   bash installer-macos/build-toolchain.sh
#   bash installer-macos/build-toolchain.sh --prefix "$HOME/sclang-toolchain"
#
# Environment:
#   SCLANG_TOOLCHAIN   install prefix (default: $HOME/sclang-toolchain)
#   SCLANG_BUILD_DIR   sources, logs and build trees (default: $HOME/sclang-build-macos)
#   JOBS               parallel make jobs (default: number of CPUs)
#   MAKE               make executable (default: make)
#   CMAKE              cmake executable (default: cmake)
#
# The build is incremental: completed stages are detected by their installed
# files and skipped on the next run. Delete the build directory to rebuild
# from scratch.

set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
REPO_ROOT=$(cd "$SCRIPT_DIR/.." && pwd)

PREFIX="${SCLANG_TOOLCHAIN:-$HOME/sclang-toolchain}"
BUILD_DIR="${SCLANG_BUILD_DIR:-$HOME/sclang-build-macos}"
JOBS="${JOBS:-$(sysctl -n hw.ncpu 2>/dev/null || echo 4)}"
MAKE_BIN="${MAKE:-make}"
CMAKE_BIN="${CMAKE:-cmake}"

VERSION="0.9.6"
GCC_VERSION="16.2.0"
BINUTILS_VERSION="2.47"
AVR_LIBC_VERSION="2.3.2"
GDB_VERSION="17.2"
AVRDUDE_VERSION="8.3"
GMP_VERSION="6.3.0"
MPFR_VERSION="4.2.2"
MPC_VERSION="1.3.1"
LIBUSB_VERSION="1.0.30"
CLANG_FORMAT_VERSION="23.1.8"
CLANG_FORMAT_URL_ARM64="https://files.pythonhosted.org/packages/0b/89/ccf3e3ae9069052af3e4a5e464d473b94900cf4b287d60489e485d4a73b5/clang_format-23.1.8-py2.py3-none-macosx_11_0_arm64.whl"
CLANG_FORMAT_URL_X86_64="https://files.pythonhosted.org/packages/b3/47/8878417bdf899c2c857ae7c355b3a3c872f25dbf3dd736f54b5921d80e7c/clang_format-23.1.8-py2.py3-none-macosx_10_9_x86_64.whl"

# SHA-256 of the source archives used by this port.
SHA_GMP="ac28211a7cfb609bae2e2c8d6058d66c8fe96434f740cf6fe2e47b000d1c20cb"
SHA_MPFR="9ad62c7dc910303cd384ff8f1f4767a655124980bb6d8650fe62c815a231bb7b"
SHA_MPC="ab642492f5cf882b74aa0cb730cd410a81edcdbec895183ce930e706c1c759b8"
SHA_BINUTILS="154ab23b60070e8f27013c22977f1129425d67d1e8acd6e13010e617811e4cff"
SHA_AVR_LIBC="92eb253d30cec94f2861a82d40d0b17ad79c0d95fce32b74ffccc26a70afb150"
SHA_GDB="1c036c0d72e4b3d1fb5c94c88632add6f9d76f4d7c4d2ea793c12a9f19a3228c"
SHA_LIBUSB="fea36f34f9156400209595e300840767ab1a385ede1dc7ee893015aea9c6dbaf"
SHA_AVRDUDE="6c6fe3606f2ef331e502fb9c1d418ba09eb9705e811efbe18259025a9787ee3d"
SHA_CLANG_FORMAT_ARM64="d2cf4a9b154dbd47f7524b534e2886a1e4b51f098257aac90a6e859155f08e83"
SHA_CLANG_FORMAT_X86_64="ada3873a68da6f65e04727427c3bf3e4f46f5f22954716f1cf3b15ebfd58a321"

SRC_DIR="$BUILD_DIR/src"
DL_DIR="$BUILD_DIR/dl"
DEPS="$BUILD_DIR/deps"
LOG_DIR="$BUILD_DIR/logs"

log()  { printf '\n==> %s\n' "$*"; }
note() { printf '    %s\n' "$*"; }
fail() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

usage() {
    sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//'
    exit 0
}

while [ $# -gt 0 ]; do
    case "$1" in
        -h|--help) usage ;;
        --prefix)
            [ $# -ge 2 ] || fail "--prefix needs a directory"
            PREFIX=$2
            shift 2
            ;;
        --build-dir)
            [ $# -ge 2 ] || fail "--build-dir needs a directory"
            BUILD_DIR=$2
            shift 2
            ;;
        --jobs)
            [ $# -ge 2 ] || fail "--jobs needs a number"
            JOBS=$2
            shift 2
            ;;
        *) fail "Unknown argument: $1 (try --help)" ;;
    esac
done

SRC_DIR="$BUILD_DIR/src"
DL_DIR="$BUILD_DIR/dl"
DEPS="$BUILD_DIR/deps"
LOG_DIR="$BUILD_DIR/logs"

# Resolve the prefix without requiring it to exist yet.
case "$PREFIX" in
    /*) ;;
    *) PREFIX="$PWD/$PREFIX" ;;
esac
PREFIX=${PREFIX%/}
[ -n "$PREFIX" ] || fail "Refusing to use / as the install prefix"
[ "$PREFIX" != "/" ] || fail "Refusing to use / as the install prefix"

[ "$(uname -s)" = "Darwin" ] || fail "This builder supports macOS (Darwin) hosts only."
command -v curl >/dev/null 2>&1 || fail "curl is required"
command -v tar >/dev/null 2>&1 || fail "tar is required"
command -v clang >/dev/null 2>&1 || fail "Xcode command line tools (clang) are required"
command -v clang++ >/dev/null 2>&1 || fail "Xcode command line tools (clang++) are required"
command -v unzip >/dev/null 2>&1 || fail "unzip is required"
command -v "$MAKE_BIN" >/dev/null 2>&1 || fail "$MAKE_BIN is required (macOS ships GNU make)"
[ -f "$REPO_ROOT/gcc/BASE-VER" ] || fail "GCC source tree not found at $REPO_ROOT/gcc"
GCC_TREE_VERSION=$(tr -d '[:space:]' < "$REPO_ROOT/gcc/BASE-VER")
[ "$GCC_TREE_VERSION" = "$GCC_VERSION" ] ||
    fail "Expected GCC $GCC_VERSION in $REPO_ROOT, found $GCC_TREE_VERSION"

mkdir -p "$SRC_DIR" "$DL_DIR" "$DEPS" "$LOG_DIR" "$PREFIX"

note "Host:       macOS $(sw_vers -productVersion 2>/dev/null || echo '?') $(uname -m)"
note "Prefix:     $PREFIX"
note "Build dir:  $BUILD_DIR"
note "Jobs:       $JOBS"
note "Sources:    $REPO_ROOT"

sha256_of() {
    shasum -a 256 "$1" | awk '{print $1}'
}

download() {
    local name=$1 url=$2 want=$3
    local dest="$DL_DIR/$name"
    if [ -f "$dest" ] && [ "$(sha256_of "$dest")" = "$want" ]; then
        note "Using cached $name"
        return 0
    fi
    log "Downloading $name"
    rm -f "$dest" "$dest.part"
    if ! curl -fL --retry 5 --retry-delay 3 -o "$dest.part" "$url"; then
        rm -f "$dest.part"
        fail "Could not download $url"
    fi
    if [ "$(sha256_of "$dest.part")" != "$want" ]; then
        rm -f "$dest.part"
        fail "SHA-256 mismatch for $name"
    fi
    mv "$dest.part" "$dest"
}

extract() {
    local archive=$1 dir=$2
    if [ -d "$SRC_DIR/$dir" ]; then
        return 0
    fi
    log "Extracting $archive"
    tar -xf "$DL_DIR/$archive" -C "$SRC_DIR"
    [ -d "$SRC_DIR/$dir" ] || fail "Archive $archive did not create $dir"
}

build_step() {
    local name=$1
    shift
    note "$name"
    if ! "$@" >"$LOG_DIR/$(echo "$name" | tr ' /' '__').log" 2>&1; then
        printf '\n--- last 80 lines of the failed log ---\n' >&2
        tail -n 80 "$LOG_DIR/$(echo "$name" | tr ' /' '__').log" >&2
        fail "Build step failed: $name"
    fi
}

# --------------------------------------------------------------------------
# Host libraries (GMP, MPFR, MPC)
# --------------------------------------------------------------------------
build_prerequisites() {
    log "GMP $GMP_VERSION, MPFR $MPFR_VERSION, MPC $MPC_VERSION"
    download "gmp-$GMP_VERSION.tar.bz2" \
        "https://gcc.gnu.org/pub/gcc/infrastructure/gmp-$GMP_VERSION.tar.bz2" "$SHA_GMP"
    download "mpfr-$MPFR_VERSION.tar.bz2" \
        "https://gcc.gnu.org/pub/gcc/infrastructure/mpfr-$MPFR_VERSION.tar.bz2" "$SHA_MPFR"
    download "mpc-$MPC_VERSION.tar.gz" \
        "https://gcc.gnu.org/pub/gcc/infrastructure/mpc-$MPC_VERSION.tar.gz" "$SHA_MPC"
    extract "gmp-$GMP_VERSION.tar.bz2" "gmp-$GMP_VERSION"
    extract "mpfr-$MPFR_VERSION.tar.bz2" "mpfr-$MPFR_VERSION"
    extract "mpc-$MPC_VERSION.tar.gz" "mpc-$MPC_VERSION"

    if [ -f "$DEPS/lib/libgmp.a" ]; then
        note "GMP already built"
    else
        mkdir -p "$BUILD_DIR/build-gmp"
        (
            cd "$BUILD_DIR/build-gmp"
            build_step "gmp-configure" \
                "$SRC_DIR/gmp-$GMP_VERSION/configure" \
                --prefix="$DEPS" --disable-shared --enable-static
            build_step "gmp-make" "$MAKE_BIN" -j"$JOBS"
            build_step "gmp-install" "$MAKE_BIN" install
        )
    fi

    if [ -f "$DEPS/lib/libmpfr.a" ]; then
        note "MPFR already built"
    else
        mkdir -p "$BUILD_DIR/build-mpfr"
        (
            cd "$BUILD_DIR/build-mpfr"
            build_step "mpfr-configure" \
                "$SRC_DIR/mpfr-$MPFR_VERSION/configure" \
                --prefix="$DEPS" --disable-shared --enable-static --with-gmp="$DEPS"
            build_step "mpfr-make" "$MAKE_BIN" -j"$JOBS"
            build_step "mpfr-install" "$MAKE_BIN" install
        )
    fi

    if [ -f "$DEPS/lib/libmpc.a" ]; then
        note "MPC already built"
    else
        mkdir -p "$BUILD_DIR/build-mpc"
        (
            cd "$BUILD_DIR/build-mpc"
            build_step "mpc-configure" \
                "$SRC_DIR/mpc-$MPC_VERSION/configure" \
                --prefix="$DEPS" --disable-shared --enable-static \
                --with-gmp="$DEPS" --with-mpfr="$DEPS"
            build_step "mpc-make" "$MAKE_BIN" -j"$JOBS"
            build_step "mpc-install" "$MAKE_BIN" install
        )
    fi
}

# --------------------------------------------------------------------------
# GNU Binutils (avr-as, avr-ld, avr-objcopy, ...)
# --------------------------------------------------------------------------
build_binutils() {
    log "GNU Binutils $BINUTILS_VERSION (target avr)"
    if [ -x "$PREFIX/bin/avr-as" ] && [ -x "$PREFIX/bin/avr-ld" ] &&
       [ -x "$PREFIX/bin/avr-objcopy" ]; then
        note "Binutils already installed in $PREFIX"
        return 0
    fi
    download "binutils-$BINUTILS_VERSION.tar.xz" \
        "https://ftp.gnu.org/gnu/binutils/binutils-$BINUTILS_VERSION.tar.xz" "$SHA_BINUTILS"
    extract "binutils-$BINUTILS_VERSION.tar.xz" "binutils-$BINUTILS_VERSION"
    mkdir -p "$BUILD_DIR/build-binutils"
    (
        cd "$BUILD_DIR/build-binutils"
        build_step "binutils-configure" \
            "$SRC_DIR/binutils-$BINUTILS_VERSION/configure" \
            --target=avr --prefix="$PREFIX" \
            --disable-nls --disable-werror --disable-gprofng --disable-gold \
            --disable-shared --enable-static --without-zstd
        build_step "binutils-make" "$MAKE_BIN" -j"$JOBS"
        build_step "binutils-install" "$MAKE_BIN" install
    )
}

# --------------------------------------------------------------------------
# StainlessC compiler (GCC 16.2.0 fork)
# --------------------------------------------------------------------------
build_gcc() {
    log "StainlessC compiler (GCC $GCC_VERSION, target avr, C frontend)"
    if [ -x "$PREFIX/bin/avr-gcc" ]; then
        gcc_banner=$("$PREFIX/bin/avr-gcc" --version 2>/dev/null || true)
        case "$gcc_banner" in
            *StainlessC*)
                note "StainlessC compiler already installed in $PREFIX"
                return 0
                ;;
        esac
    fi
    [ -x "$REPO_ROOT/configure" ] || fail "GCC configure script not found in $REPO_ROOT"
    mkdir -p "$BUILD_DIR/build-gcc"
    (
        cd "$BUILD_DIR/build-gcc"
        if [ ! -f Makefile ]; then
            CFLAGS="${CFLAGS:--O2}" CXXFLAGS="${CXXFLAGS:--O2}" \
            build_step "gcc-configure" \
                "$REPO_ROOT/configure" \
                --target=avr --prefix="$PREFIX" \
                --enable-languages=c \
                --disable-nls --disable-werror --disable-bootstrap \
                --disable-libssp --disable-libada \
                --disable-shared --enable-static \
                --with-dwarf2 --with-gnu-as --with-gnu-ld \
                --without-isl --without-zstd \
                --with-gmp="$DEPS" --with-mpfr="$DEPS" --with-mpc="$DEPS" \
                --disable-fixincludes
        else
            note "Reusing existing GCC build tree"
        fi
        build_step "gcc-make" "$MAKE_BIN" -j"$JOBS"
        build_step "gcc-install" "$MAKE_BIN" install
    )
}

# --------------------------------------------------------------------------
# AVR-LibC
# --------------------------------------------------------------------------
build_avrlibc() {
    log "AVR-LibC $AVR_LIBC_VERSION"
    if [ -f "$PREFIX/avr/include/avr/io.h" ] && [ -f "$PREFIX/avr/lib/libc.a" ]; then
        note "AVR-LibC already installed in $PREFIX"
        return 0
    fi
    download "avr-libc-$AVR_LIBC_VERSION.tar.bz2" \
        "https://github.com/avrdudes/avr-libc/releases/download/avr-libc-2_3_2-release/avr-libc-$AVR_LIBC_VERSION.tar.bz2" \
        "$SHA_AVR_LIBC"
    extract "avr-libc-$AVR_LIBC_VERSION.tar.bz2" "avr-libc-$AVR_LIBC_VERSION"
    mkdir -p "$BUILD_DIR/build-avr-libc"
    (
        cd "$BUILD_DIR/build-avr-libc"
        PATH="$PREFIX/bin:$PATH"
        export PATH
        if [ ! -f Makefile ]; then
            build_guess=$("$SRC_DIR/avr-libc-$AVR_LIBC_VERSION/config.guess")
            CC=avr-gcc AR=avr-ar RANLIB=avr-ranlib AS=avr-as LD=avr-ld \
            build_step "avr-libc-configure" \
                "$SRC_DIR/avr-libc-$AVR_LIBC_VERSION/configure" \
                --host=avr --build="$build_guess" --prefix="$PREFIX" \
                --disable-dependency-tracking
        else
            note "Reusing existing AVR-LibC build tree"
        fi
        build_step "avr-libc-make" "$MAKE_BIN" -j"$JOBS"
        build_step "avr-libc-install" "$MAKE_BIN" install
    )
}

# --------------------------------------------------------------------------
# AVR-GDB with the AVR simulator
# --------------------------------------------------------------------------
build_gdb() {
    log "AVR-GDB $GDB_VERSION (target avr, built-in simulator)"
    if [ -x "$PREFIX/bin/avr-gdb" ]; then
        note "AVR-GDB already installed in $PREFIX"
        return 0
    fi
    download "gdb-$GDB_VERSION.tar.xz" \
        "https://ftp.gnu.org/gnu/gdb/gdb-$GDB_VERSION.tar.xz" "$SHA_GDB"
    extract "gdb-$GDB_VERSION.tar.xz" "gdb-$GDB_VERSION"
    mkdir -p "$BUILD_DIR/build-gdb"
    (
        cd "$BUILD_DIR/build-gdb"
        CFLAGS="${CFLAGS:--O2}" CXXFLAGS="${CXXFLAGS:--O2}" \
        build_step "gdb-configure" \
            "$SRC_DIR/gdb-$GDB_VERSION/configure" \
            --target=avr --prefix="$PREFIX" \
            --disable-nls --disable-werror \
            --enable-gdb --disable-binutils --disable-gas --disable-ld \
            --disable-gdbserver --enable-sim \
            --with-gmp="$DEPS" --with-mpfr="$DEPS" \
            --with-python=no
        build_step "gdb-make" "$MAKE_BIN" -j"$JOBS"
        build_step "gdb-install" "$MAKE_BIN" install
    )
}

# --------------------------------------------------------------------------
# libusb and AVRDUDE
# --------------------------------------------------------------------------
build_libusb() {
    log "libusb $LIBUSB_VERSION"
    if [ -f "$DEPS/lib/libusb-1.0.a" ]; then
        note "libusb already built"
        return 0
    fi
    download "libusb-$LIBUSB_VERSION.tar.bz2" \
        "https://github.com/libusb/libusb/releases/download/v$LIBUSB_VERSION/libusb-$LIBUSB_VERSION.tar.bz2" \
        "$SHA_LIBUSB"
    extract "libusb-$LIBUSB_VERSION.tar.bz2" "libusb-$LIBUSB_VERSION"
    mkdir -p "$BUILD_DIR/build-libusb"
    (
        cd "$BUILD_DIR/build-libusb"
        build_step "libusb-configure" \
            "$SRC_DIR/libusb-$LIBUSB_VERSION/configure" \
            --prefix="$DEPS" --disable-shared --enable-static
        build_step "libusb-make" "$MAKE_BIN" -j"$JOBS"
        build_step "libusb-install" "$MAKE_BIN" install
    )
}

build_avrdude() {
    log "AVRDUDE $AVRDUDE_VERSION"
    if [ -x "$PREFIX/bin/avrdude" ]; then
        note "AVRDUDE already installed in $PREFIX"
        return 0
    fi
    command -v "$CMAKE_BIN" >/dev/null 2>&1 ||
        fail "cmake is required for AVRDUDE; install CMake 3.14+ or set CMAKE=/path/to/cmake"
    download "avrdude-$AVRDUDE_VERSION.tar.gz" \
        "https://github.com/avrdudes/avrdude/archive/refs/tags/v$AVRDUDE_VERSION.tar.gz" "$SHA_AVRDUDE"
    extract "avrdude-$AVRDUDE_VERSION.tar.gz" "avrdude-$AVRDUDE_VERSION"
    mkdir -p "$BUILD_DIR/build-avrdude"
    (
        cd "$BUILD_DIR/build-avrdude"
        build_step "avrdude-configure" \
            "$CMAKE_BIN" -S "$SRC_DIR/avrdude-$AVRDUDE_VERSION" -B . \
            -DCMAKE_INSTALL_PREFIX="$PREFIX" \
            -DCMAKE_BUILD_TYPE=Release \
            -DCMAKE_PREFIX_PATH="$DEPS" \
            -DCMAKE_LIBRARY_PATH="$DEPS/lib" \
            -DCMAKE_INCLUDE_PATH="$DEPS/include;$DEPS/include/libusb-1.0" \
            -DCMAKE_REQUIRED_INCLUDES="$DEPS/include;$DEPS/include/libusb-1.0" \
            -DCMAKE_C_FLAGS="-I$DEPS/include -I$DEPS/include/libusb-1.0" \
            -UHAVE_LIBUSB_H -UHAVE_LIBUSB_1_0_LIBUSB_H \
            -DBUILD_DOC=OFF \
            -DUSE_EXTERNAL_LIBS=OFF \
            -DCMAKE_EXE_LINKER_FLAGS="-framework IOKit -framework CoreFoundation -framework Security -lobjc"
        build_step "avrdude-make" "$CMAKE_BIN" --build . --parallel "$JOBS"
        build_step "avrdude-install" "$CMAKE_BIN" --install .
    )
    if [ -f "$PREFIX/etc/avrdude.conf" ]; then
        cp "$PREFIX/etc/avrdude.conf" "$PREFIX/bin/avrdude.conf"
    fi
}

# --------------------------------------------------------------------------
# clang-format and the StainlessC-aware sclang-format wrapper
# --------------------------------------------------------------------------
build_formatter() {
    log "clang-format $CLANG_FORMAT_VERSION and sclang-format"

    local wheel url sha
    case "$(uname -m)" in
        arm64)
            wheel="clang_format-${CLANG_FORMAT_VERSION}-py2.py3-none-macosx_11_0_arm64.whl"
            url="$CLANG_FORMAT_URL_ARM64"
            sha="$SHA_CLANG_FORMAT_ARM64"
            ;;
        x86_64)
            wheel="clang_format-${CLANG_FORMAT_VERSION}-py2.py3-none-macosx_10_9_x86_64.whl"
            url="$CLANG_FORMAT_URL_X86_64"
            sha="$SHA_CLANG_FORMAT_X86_64"
            ;;
        *) fail "No prebuilt clang-format wheel for this architecture: $(uname -m)" ;;
    esac

    mkdir -p "$PREFIX/bin" "$PREFIX/libexec/sclang-format" \
        "$PREFIX/share/sclang-format" "$PREFIX/licenses"
    local engine="$PREFIX/libexec/sclang-format/clang-format"

    if [ ! -x "$engine" ] || \
       ! "$engine" --version 2>/dev/null | grep -Fq "version $CLANG_FORMAT_VERSION"; then
        download "$wheel" "$url" "$sha"
        unzip -p "$DL_DIR/$wheel" "clang_format/data/bin/clang-format" \
            > "$engine"
        chmod +x "$engine"
    else
        note "Using installed clang-format $CLANG_FORMAT_VERSION"
    fi

    cp "$SCRIPT_DIR/resources/sclang-format.yaml" \
        "$PREFIX/share/sclang-format/.clang-format"

    build_step "sclang-format-compile" \
        clang++ -std=c++17 -O2 -Wall -Wextra \
        -o "$PREFIX/bin/sclang-format" "$REPO_ROOT/installer/tools/sclang-format.cpp"
    chmod +x "$PREFIX/bin/sclang-format"

    "$engine" --version | sed -n '1p'
    "$PREFIX/bin/sclang-format" --version | sed -n '1p'
}

# --------------------------------------------------------------------------
# Runtime wrappers, documentation, examples and licenses
# --------------------------------------------------------------------------
install_runtime_files() {
    log "Installing wrappers, documentation, examples and licenses"
    mkdir -p "$PREFIX/bin" "$PREFIX/docs" "$PREFIX/examples" "$PREFIX/tests" \
        "$PREFIX/licenses" "$PREFIX/share"

    cp "$SCRIPT_DIR"/wrappers/sclang-* "$PREFIX/bin/"
    chmod +x "$PREFIX"/bin/sclang-*
    cp "$SCRIPT_DIR/sclang-env.sh" "$PREFIX/sclang-env.sh"
    chmod +x "$PREFIX/sclang-env.sh"

    cp "$REPO_ROOT/README.md" "$PREFIX/docs/"
    cp "$REPO_ROOT/STAINLESSC.md" "$PREFIX/docs/"
    cp "$REPO_ROOT/STAINLESSC-DIFFERENCES.md" "$PREFIX/docs/"
cp "$REPO_ROOT/STAINLESSC-PROMPT.md" "$PREFIX/docs/"
    cp "$REPO_ROOT/THIRD-PARTY-NOTICES.md" "$PREFIX/docs/"
    cp "$SCRIPT_DIR/toolchain-README.txt" "$PREFIX/README.txt"
    cp -Rp "$REPO_ROOT/sclang-examples/." "$PREFIX/examples/"
    cp -Rp "$REPO_ROOT/sclang-tests/." "$PREFIX/tests/"

    cp "$REPO_ROOT/COPYING"         "$PREFIX/licenses/GPL-2.0.txt"
    cp "$REPO_ROOT/COPYING3"        "$PREFIX/licenses/GPL-3.0.txt"
    cp "$REPO_ROOT/COPYING.LIB"     "$PREFIX/licenses/LGPL-2.1.txt"
    cp "$REPO_ROOT/COPYING3.LIB"    "$PREFIX/licenses/LGPL-3.0.txt"
    cp "$REPO_ROOT/COPYING.RUNTIME" "$PREFIX/licenses/GCC-RUNTIME-EXCEPTION.txt"
    cp "$REPO_ROOT/THIRD-PARTY-NOTICES.md" "$PREFIX/licenses/"
    cp "$SCRIPT_DIR/licenses-README.txt" "$PREFIX/licenses/"
    cp "$SCRIPT_DIR/licenses/LLVM-LICENSE.txt" "$PREFIX/licenses/LLVM-LICENSE.txt"
    cp "$SCRIPT_DIR/licenses/clang-format-LICENSE.md" "$PREFIX/licenses/clang-format-LICENSE.md"
    cp "$SCRIPT_DIR/licenses/clang-format-wheel-COPYING.md" "$PREFIX/licenses/clang-format-wheel-COPYING.md"

    # Component license texts are taken from the downloaded sources when available.
    copy_license() {
        local source=$1 target=$2
        if [ -f "$source" ]; then
            cp "$source" "$PREFIX/licenses/$target"
        fi
    }
    copy_license "$SRC_DIR/gmp-$GMP_VERSION/COPYING"             "gmp-COPYING.txt"
    copy_license "$SRC_DIR/mpfr-$MPFR_VERSION/COPYING"           "mpfr-COPYING.txt"
    copy_license "$SRC_DIR/mpfr-$MPFR_VERSION/COPYING.LESSER"    "mpfr-COPYING.LESSER.txt"
    copy_license "$SRC_DIR/mpc-$MPC_VERSION/COPYING"             "mpc-COPYING.txt"
    copy_license "$SRC_DIR/mpc-$MPC_VERSION/COPYING.LESSER"      "mpc-COPYING.LESSER.txt"
    copy_license "$SRC_DIR/libusb-$LIBUSB_VERSION/COPYING"       "libusb-COPYING.txt"
    copy_license "$SRC_DIR/avr-libc-$AVR_LIBC_VERSION/LICENSE"   "AVR-LibC-LICENSE.txt"
    copy_license "$SRC_DIR/avrdude-$AVRDUDE_VERSION/COPYING"     "AVRDUDE-COPYING.txt"
    copy_license "$SRC_DIR/binutils-$BINUTILS_VERSION/COPYING3"  "binutils-COPYING3.txt"
    copy_license "$SRC_DIR/gdb-$GDB_VERSION/COPYING3"            "GDB-COPYING3.txt"

    if [ -f "$PREFIX/etc/avrdude.conf" ]; then
        cp "$PREFIX/etc/avrdude.conf" "$PREFIX/bin/avrdude.conf"
    fi

    printf 'StainlessC Toolchain %s (macOS %s, host %s)\nGCC %s, Binutils %s, AVR-LibC %s, AVRDUDE %s, AVR-GDB %s, clang-format %s\n' \
        "$VERSION" "$(sw_vers -productVersion 2>/dev/null || echo '?')" "$(uname -m)" \
        "$GCC_VERSION" "$BINUTILS_VERSION" "$AVR_LIBC_VERSION" "$AVRDUDE_VERSION" "$GDB_VERSION" "$CLANG_FORMAT_VERSION" \
        > "$PREFIX/.stainlessc-toolchain"
    printf '%s\n' "$VERSION" > "$PREFIX/VERSION"

    case ":$PATH:" in
        *":$PREFIX/bin:"*) ;;
        *) note "Add the toolchain to PATH with: export PATH=\"$PREFIX/bin:\$PATH\"" ;;
    esac
}

smoke_test() {
    log "Smoke test"
    local tmp
    tmp=$(mktemp -d "${TMPDIR:-/tmp}/sclang-build-smoke.XXXXXX")
    (
        set -e
        cd "$tmp"
        "$PREFIX/bin/avr-gcc" --version | sed -n '1p'
        "$PREFIX/bin/avr-gcc" -mmcu=atmega328pb -Os \
            "$PREFIX/examples/led_counter.scl" -o led_counter.elf
        "$PREFIX/bin/avr-objcopy" -O ihex led_counter.elf led_counter.hex
        "$PREFIX/bin/avr-gcc" -mmcu=atmega328pb -Os \
            "$PREFIX/examples/atomic.scl" -o atomic.elf
        "$PREFIX/bin/avr-gcc" -mmcu=atmega328pb -Os \
            "$PREFIX/examples/system_timer.sclang" -o system_timer.elf
        "$PREFIX/bin/sclang-format" --version >/dev/null
        "$PREFIX/bin/sclang-format" "$PREFIX/examples/system_timer.sclang" \
            > system_timer_formatted.sclang
        "$PREFIX/bin/sclang-format" system_timer_formatted.sclang \
            > system_timer_formatted2.sclang
        cmp system_timer_formatted.sclang system_timer_formatted2.sclang
        "$PREFIX/bin/avr-gcc" -mmcu=atmega328pb -Os \
            system_timer_formatted.sclang -o system_timer_formatted.elf
        if [ -x "$PREFIX/bin/avr-gdb" ]; then
            "$PREFIX/bin/avr-gdb" -batch -ex "target sim" -ex "quit" >/dev/null 2>&1
        fi
    ) || {
        rm -rf "$tmp"
        fail "Smoke test failed"
    }
    rm -rf "$tmp"
    note "The toolchain built the examples successfully."
}

build_prerequisites
build_binutils
build_gcc
build_avrlibc
build_gdb
build_libusb
build_avrdude
build_formatter
install_runtime_files
smoke_test

log "Done"
note "Toolchain installed to: $PREFIX"
note "Compiler: $("$PREFIX/bin/avr-gcc" --version | sed -n '1p')"
note "Add it to PATH: source \"$PREFIX/sclang-env.sh\""
note "Build the distributable package: bash installer-macos/build-installer.sh --toolchain \"$PREFIX\""
