#!/usr/bin/env bash
#
# StainlessC method receiver tests.
# Requires an AVR StainlessC toolchain with the receiver named "self".
# Run with: bash sclang-tests/methods/run-tests.sh

set -u

ROOT=$(cd "$(dirname "$0")" && pwd)
AVR_GCC=${AVR_GCC:-avr-gcc}

if ! command -v "$AVR_GCC" >/dev/null 2>&1; then
  for dir in \
      "${SCLANG_TOOLCHAIN:-$HOME/sclang-toolchain}/bin" \
      "$HOME/sclang-toolchain/bin" \
      /c/sclang-toolchain/bin /c/avrgc-build/install/bin; do
    if [ -x "$dir/avr-gcc" ] || [ -x "$dir/avr-gcc.exe" ]; then
      PATH="$dir:$PATH"
      case "$dir" in /c/*) PATH="$PATH:/c/msys64/usr/bin" ;; esac
      export PATH
      break
    fi
  done
fi

if ! command -v "$AVR_GCC" >/dev/null 2>&1; then
  echo "avr-gcc not found; set AVR_GCC or PATH" >&2
  exit 2
fi

TMP=${TMPDIR:-/tmp}/sclang-method-tests.$$
mkdir -p "$TMP"
trap 'rm -rf "$TMP"' EXIT

COMMON=(-mmcu=atmega328pb -Os -Wall -fsclang)

fail ()
{
  echo "FAIL: $*" >&2
  exit 1
}

compile_link ()
{
  local src=$1
  local out=$2

  if ! "$AVR_GCC" "${COMMON[@]}" -Werror "$ROOT/$src" -o "$out" \
       >"$TMP/compile.err" 2>&1; then
    cat "$TMP/compile.err" >&2
    fail "$src did not compile"
  fi
}

expect_error ()
{
  local src=$1
  local pattern=$2

  if "$AVR_GCC" "${COMMON[@]}" -c "$ROOT/$src" -o "$TMP/out.o" \
       >"$TMP/negative.err" 2>&1; then
    fail "$src compiled unexpectedly"
  fi

  if ! grep -Fq "$pattern" "$TMP/negative.err"; then
    cat "$TMP/negative.err" >&2
    fail "$src did not report: $pattern"
  fi
}

compile_link method-self.scl "$TMP/method-self.elf"
compile_link field-self.scl "$TMP/field-self.elf"
compile_link global-self.c "$TMP/global-self.elf"

expect_error bad-self-parameter.scl \
  "StainlessC method parameter 'self' conflicts with the implicit receiver"
expect_error bad-self-local.scl "redeclared as different kind of symbol"
expect_error bad-self-function.c \
  "called object 'self' is not a function or function pointer"
expect_error old-this.scl "'this' undeclared"

echo "All StainlessC method receiver tests passed."
