#!/usr/bin/env bash
#
# StainlessC atomic operator tests.
# Requires an AVR StainlessC toolchain with the atomic operators enabled.
# Run with: bash sclang-tests/atomic/run-tests.sh
#
# AVR_GCC may point to an avr-gcc executable; otherwise avr-gcc is used
# from PATH or from the local toolchain directories.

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

TMP=${TMPDIR:-/tmp}/sclang-atomic-tests.$$
mkdir -p "$TMP"
trap 'rm -rf "$TMP"' EXIT

COMMON=(-mmcu=atmega328pb -Os -Wall -fsclang)

fail ()
{
  echo "FAIL: $*" >&2
  exit 1
}

compile_asm ()
{
  local src=$1
  local out=$2

  if ! "$AVR_GCC" "${COMMON[@]}" -Werror -S "$ROOT/$src" -o "$out" \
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

compile_asm ok.scl "$TMP/ok.s"
grep -Eq 'in[[:space:]]+[^,]+,__SREG__' "$TMP/ok.s" \
  || fail "atomic save sequence is missing in ok.s"
grep -Eq 'out[[:space:]]+__SREG__,' "$TMP/ok.s" \
  || fail "atomic restore sequence is missing in ok.s"
grep -Eq '^[[:space:]]*cli[[:space:]]*$' "$TMP/ok.s" \
  || fail "cli is missing in ok.s"

# The RHS call in store_call must be evaluated before interrupts are disabled.
awk '
  /^store_call:/ { in_fn = 1; next }
  in_fn && /\.size[[:space:]]+store_call/ { in_fn = 0 }
  in_fn && /next8/ { call_line = NR }
  in_fn && /in[[:space:]]+r[0-9]+,__SREG__/ {
    if (!call_line || NR <= call_line)
      bad = 1
    seen = 1
    in_fn = 0
  }
  END { exit (seen && call_line && !bad) ? 0 : 1 }
' "$TMP/ok.s" \
  || fail "RHS is not evaluated before the critical section in store_call"

compile_asm critical.scl "$TMP/critical.s"
grep -Eq 'out[[:space:]]+__SREG__,' "$TMP/critical.s" \
  || fail "critical section restore is missing in critical.s"

expect_error bad-struct.scl "requires a scalar or pointer type"
expect_error bad-bitfield.scl "cannot be applied to a bit-field"
expect_error bad-rmw-float.scl "atomic read-modify-write requires an integer or pointer"
expect_error bad-lvalue.scl "operand of '@' must be an lvalue"
expect_error bad-load-assign.scl "operand of '@=' must be an lvalue"
expect_error bad-critical-label.scl "label is not allowed inside '@critical'"
expect_error bad-critical-case.scl "switch label would jump into '@critical'"

# The size warning must be present by default and suppressible by -Wno-....
if ! "$AVR_GCC" "${COMMON[@]}" -S "$ROOT/wide.scl" -o "$TMP/wide.s" \
     >"$TMP/wide.err" 2>&1; then
  cat "$TMP/wide.err" >&2
  fail "wide.scl did not compile"
fi
grep -Fq "disables interrupts for a multi-byte copy" "$TMP/wide.err" \
  || fail "size warning is missing for an 8-byte atomic store"

if ! "$AVR_GCC" "${COMMON[@]}" -Wno-sclang-atomic-size \
     -S "$ROOT/wide.scl" -o "$TMP/wide2.s" >"$TMP/wide2.err" 2>&1; then
  cat "$TMP/wide2.err" >&2
  fail "wide.scl did not compile with -Wno-sclang-atomic-size"
fi
if grep -Fq "disables interrupts for a multi-byte copy" "$TMP/wide2.err"; then
  cat "$TMP/wide2.err" >&2
  fail "size warning was not suppressed by -Wno-sclang-atomic-size"
fi

# -fno-sclang must restore ordinary C and reject the atomic syntax.
if "$AVR_GCC" -mmcu=atmega328pb -Os -fno-sclang -S "$ROOT/ok.scl" \
     -o "$TMP/no-sclang.s" >"$TMP/no-sclang.err" 2>&1; then
  fail "ok.scl compiled with -fno-sclang"
fi

echo "All StainlessC atomic operator tests passed."
