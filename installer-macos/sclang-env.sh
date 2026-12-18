# Source this file to add the StainlessC toolchain to PATH:
#   source ~/sclang-toolchain/sclang-env.sh
if [ -n "${BASH_SOURCE:-}" ]; then
    _sclang_source=$BASH_SOURCE
elif [ -n "${ZSH_VERSION:-}" ]; then
    eval '_sclang_source=${(%):-%x}'
else
    _sclang_source=$0
fi
_sclang_root=$(CDPATH= cd -- "$(dirname -- "$_sclang_source")" && pwd)
case ":${PATH}:" in
    *":${_sclang_root}/bin:"*) ;;
    *) PATH="${_sclang_root}/bin:${PATH}"; export PATH ;;
esac
unset _sclang_root _sclang_source
