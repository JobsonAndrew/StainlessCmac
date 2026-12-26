# sclang-format для Windows

Готовые файлы для Windows-тулчейна StainlessC. Их использует
`installer/tools/install-sclang-format.ps1` и `installer/build-installer.ps1`.

| Файл | Что это |
|---|---|
| `sclang-format.exe` | StainlessC-обёртка над clang-format, исходник — `installer/tools/sclang-format.cpp` |
| `clang-format.exe` | статический `clang-format` 23.1.8 для Windows x64 |
| `sclang-format.yaml` | стиль StainlessC по умолчанию |
| `LLVM-LICENSE.txt` | лицензия LLVM/Clang (Apache-2.0 с LLVM Exception) |

## Происхождение

`clang-format.exe` взят из релиза
[`cpp-linter/clang-tools-static-binaries`](https://github.com/cpp-linter/clang-tools-static-binaries)
`llvm-23.1.8`, файл `clang-format-23_windows-amd64.exe`:

- SHA-256: `7A838E783B5715422EA33730B7FDA717D1E7FA9D629F08896EA2FD43F5934864`
- SHA-512: `2BB92CA26FA45067E0F2D5B1EC602D4CB30CD8F93CA3B08739272307B3E20E38485FD0B8DBF8D475B9A41997463F22DE2D4A19B50A465F07BE447B11B93A9315`
- версия: `clang-format 23.1.8` (проверено через `clang-format.exe --version`)
- исходники LLVM/Clang: <https://github.com/llvm/llvm-project>
- исходники статической сборки: <https://github.com/cpp-linter/clang-tools-static-binaries>

Бинарник статический: зависит только от системных DLL Windows, Microsoft VC++
Redistributable не требуется.

## Сборка обёртки

Обёртка собирается из `installer/tools/sclang-format.cpp` компилятором MSYS2:

```bash
g++ -std=c++17 -O2 -Wall -Wextra -o sclang-format.exe sclang-format.cpp
```

`g++` и runtime-библиотеки MSYS2 (`msys-2.0.dll`, `msys-gcc_s-seh-1.dll`,
`msys-stdc++-6.dll`) уже входят в требования Windows-тулчейна.
Скомпилированная обёртка в этом каталоге имеет SHA-256
`515759FBB52EE8651D5FAEA4ACA37567C70AB99EFFA1342EEAB37DF3D91BD38F`.

Стиль `sclang-format.yaml` скопирован из macOS-сборки StainlessC:
`installer-macos/resources/sclang-format.yaml` репозитория StainlessCmac.
