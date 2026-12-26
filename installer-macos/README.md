# StainlessC Toolchain для macOS

Каталог содержит всё необходимое для нативной сборки, упаковки и установки
AVR8-тулчейна **StainlessC Toolchain** на macOS:

- компилятор StainlessC на базе GCC 16.2.0 (C-фронтенд, target `avr`);
- GNU Binutils 2.47 (`avr-as`, `avr-ld`, `avr-objcopy`, `avr-size`, ...);
- AVR-LibC 2.3.2;
- AVRDUDE 8.3 с libusb 1.0.30;
- AVR-GDB 17.2 со встроенным симулятором AVR;
- clang-format 23.1.8 и команда `sclang-format` для форматирования исходников
  StainlessC;
- обёртки `sclang-*`, `sclang-env.sh`, расширение VS Code, примеры и лицензии.

Тулчейн собирается как кросс-компилятор: хост — macOS (arm64 или x86_64),
цель — AVR8. Библиотеки GMP, MPFR, MPC и libusb встраиваются статически,
поэтому установленный пакет не зависит от Homebrew, MSYS2, Rosetta или
сторонних dylib. Используются только системные библиотеки macOS.

> Готовый пакет в GitHub Releases собран для Apple Silicon (arm64) и проверен
> на macOS 27.3 / Apple M4. Для Intel Mac и других версий macOS используйте
> сборку из исходников: скрипты не привязаны к arm64, но бинарный пакет
> x86_64 в релизе не публикуется.

## Быстрая установка (Apple Silicon)

```bash
curl -fLO https://github.com/JobsonAndrew/StainlessCmac/releases/download/v0.9.6-macos/StainlessC-Toolchain-0.9.6-macos-arm64.tar.gz
tar -xzf StainlessC-Toolchain-0.9.6-macos-arm64.tar.gz
bash StainlessC-Toolchain-0.9.6-macos-arm64/install.sh
```

Пакет устанавливается в `~/sclang-toolchain` (без `sudo`). `install.sh`:

- копирует тулчейн, документацию, примеры и лицензии;
- находит CLI VS Code (`code`/`code-insiders` или приложение в `/Applications`)
  и устанавливает расширение `sclang.sclang` из `extension/StainlessC.vsix`;
- добавляет `~/sclang-toolchain/bin` в `PATH`, прописывая блок в `~/.zshrc`
  (или `~/.bash_profile`/`~/.profile` — по текущей оболочке);
- снимает атрибут карантина (`com.apple.quarantine`) с файлов, если архив был
  скачан из интернета.

Флаги `install.sh`:

| Флаг | Назначение |
|---|---|
| `--prefix DIR` | установить в другой каталог. |
| `--vsix FILE` | установить указанный VSIX вместо встроенного. |
| `--no-path` | не изменять rc-файл оболочки. |
| `--no-extension` | не устанавливать расширение VS Code. |
| `--shell-rc FILE` | явно указать rc-файл для блока PATH. |
| `--force` | разрешить установку в непустой каталог без маркера StainlessC. |

После установки:

```bash
source ~/sclang-toolchain/sclang-env.sh
sclang-gcc -mmcu=atmega328pb -Os app.scl -o app.elf
sclang-objcopy -O ihex app.elf app.hex
sclang-format -i app.scl
```

Удаление: `bash ~/sclang-toolchain/uninstall.sh` (флаг
`--remove-extension` дополнительно удалит расширение VS Code; `--prefix DIR`
задаёт другой каталог).

## Требования для сборки

- macOS с Xcode Command Line Tools: `xcode-select --install` (нужны `clang`,
  `clang++`, `make`, `tar`, `curl`, `unzip`, `strip`).
- CMake 3.14+ — для сборки AVRDUDE. Если CMake не установлен, подойдёт
  бинарная поставка с <https://cmake.org/download/> или `brew install cmake`.
- Node.js 18+ и npm — только для пересборки расширения VS Code. Для упаковки
  уже собранного VSIX они не нужны.
- Свободное место: около 6–8 ГБ на время сборки (исходники, build-деревья,
  тулчейн).

Homebrew, MSYS2, Rosetta и системный `avr-gcc` не требуются. Сборка
проверена на macOS 27.3, Apple clang 21, Apple M4 (10 ядер, 16 ГБ ОЗУ).

## Сборка из исходников

Полная сборка:

```bash
# 1. Тулчейн: GMP, MPFR, MPC, Binutils, GCC (StainlessC), AVR-LibC, GDB,
#    libusb, AVRDUDE, clang-format и обёртка sclang-format.
#    Устанавливается в ~/sclang-toolchain.
bash installer-macos/build-toolchain.sh

# 2. Пересобрать расширение (нужно только если менялся vscode-sclang/).
(cd vscode-sclang && npm ci && npm run package)

# 3. Упаковать тулчейн: tar.gz + .sha256, с self-test.
bash installer-macos/build-installer.sh

# 4. Установить из получившегося архива.
tar -xzf installer-macos/dist/StainlessC-Toolchain-0.9.6-macos-arm64.tar.gz -C /tmp
bash /tmp/StainlessC-Toolchain-0.9.6-macos-arm64/install.sh
```

`build-toolchain.sh` принимает `--prefix DIR`, `--build-dir DIR`, `--jobs N`.
По умолчанию:

- префикс установки — `$HOME/sclang-toolchain`;
- каталог сборки — `$HOME/sclang-build-macos` (исходники, архивы, логи,
  build-деревья);
- число параллельных задач — число ядер CPU.

Сборка инкрементальная: уже установленные этапы (GMP/MPFR/MPC, Binutils, GCC,
AVR-LibC, GDB, libusb, AVRDUDE) определяются по файлам в префиксе и
пропускаются. Обёртка `sclang-format` пересобирается из исходника при каждом
запуске; `clang-format` скачивается один раз. Для чистой пересборки удалите
каталог сборки и префикс.

Скачиваемые компоненты и их SHA-256 (проверяются при загрузке):

| Компонент | Версия | Архив |
|---|---|---|
| GMP | 6.3.0 | `gmp-6.3.0.tar.bz2` |
| MPFR | 4.2.2 | `mpfr-4.2.2.tar.bz2` |
| MPC | 1.3.1 | `mpc-1.3.1.tar.gz` |
| GNU Binutils | 2.47 | `binutils-2.47.tar.xz` |
| AVR-LibC | 2.3.2 | `avr-libc-2.3.2.tar.bz2` |
| GDB | 17.2 | `gdb-17.2.tar.xz` |
| libusb | 1.0.30 | `libusb-1.0.30.tar.bz2` |
| AVRDUDE | 8.3 | `avrdude-8.3.tar.gz` |
| clang-format | 23.1.8 | `clang_format-23.1.8-py2.py3-none-macosx_11_0_arm64.whl` (arm64) / `clang_format-23.1.8-py2.py3-none-macosx_10_9_x86_64.whl` (x86_64) |

Исходники GCC 16.2.0 с изменениями StainlessC не скачиваются: используется
дерево этого репозитория (`$REPO_ROOT/gcc`). Версия в `gcc/BASE-VER` должна
быть `16.2.0`.

Основные параметры configure:

- GCC: `--target=avr --enable-languages=c --disable-nls --disable-werror
  --disable-bootstrap --disable-libssp --disable-libada --disable-shared
  --enable-static --with-dwarf2 --with-gnu-as --with-gnu-ld --without-isl
  --without-zstd --with-gmp/--with-mpfr/--with-mpc --disable-fixincludes`;
- Binutils: `--target=avr --disable-nls --disable-werror --disable-gprofng
  --disable-gold --disable-shared --enable-static --without-zstd`;
- AVR-LibC: `--host=avr` с компилятором из префикса;
- GDB: `--target=avr --disable-nls --disable-werror --enable-gdb
  --disable-binutils --disable-gas --disable-ld --disable-gdbserver
  --enable-sim --with-python=no`;
- AVRDUDE: CMake, статический libusb, `BUILD_DOC=OFF`.

Собирается C-фронтенд StainlessC (как в документации языка); C++-фронтенд
(`avr-g++`) в этот тулчейн не включается. При необходимости его можно
добавить, изменив `--enable-languages` в `build-toolchain.sh`.

## Сборка пакета

```bash
bash installer-macos/build-installer.sh [options]
```

| Параметр | Назначение |
|---|---|
| `--toolchain DIR` | исходный тулчейн (по умолчанию `$HOME/sclang-toolchain`). |
| `--stage-dir DIR` | каталог staging (по умолчанию `installer-macos/stage`). |
| `--output-dir DIR` | каталог результатов (по умолчанию `installer-macos/dist`). |
| `--vsix FILE` | VSIX расширения (по умолчанию самый свежий `vscode-sclang/StainlessC-*.vsix`). |
| `--keep-stage` | не удалять staging-каталог после упаковки. |
| `--skip-self-test` | пропустить self-test. |
| `--no-strip` | не удалять отладочную информацию. |

Результат:

- `installer-macos/dist/StainlessC-Toolchain-0.9.6-macos-<arch>.tar.gz`;
- `installer-macos/dist/StainlessC-Toolchain-0.9.6-macos-<arch>.tar.gz.sha256`.

Версия пакета берётся из `vscode-sclang/package.json`; имя архитектуры —
`uname -m` (`arm64` или `x86_64`). Внутри архива — каталог
`StainlessC-Toolchain-0.9.6-macos-<arch>/` с `install.sh`, `uninstall.sh`,
тулчейном, `extension/StainlessC.vsix`, `docs/`, `examples/`, `tests/` и
`licenses/`.

При упаковке `build-installer.sh`:

1. проверяет наличие `avr-gcc`, `avr-objcopy`, `cc1`, `avr-gdb`, `avrdude`,
   AVR-LibC, `avrdude.conf`, `sclang-format`, `clang-format` и стиля
   `share/sclang-format/.clang-format`;
2. копирует тулчейн в staging и обновляет обёртки, документацию, примеры и
   лицензии из репозитория;
3. удаляет отладочную информацию из Mach-O файлов (`strip -S`) и из
   AVR-архивов (`avr-objcopy --strip-debug`);
4. удаляет `.dSYM`, добавляет VSIX и скрипты установки;
5. выполняет self-test в окружении с минимальным `PATH`:
   - `avr-gcc --version` должен содержать `StainlessC`;
   - сборка `examples/led_counter.scl` и генерация HEX;
   - сборка основного примера `examples/system_timer.sclang` (системные
     таймеры и все StainlessC-расширения в одном файле);
   - форматирование `examples/system_timer.sclang` командой `sclang-format`,
     проверка идемпотентности и сборка отформатированного файла;
   - `avrdude -c dryrun` (с `-C` и без него);
   - `avr-gdb -batch -ex "target sim" -ex "quit"`;
   - обёртки `sclang-gcc`, `sclang-objcopy`, `sclang-gdb` при `PATH` без
     каталога тулчейна;
   - `sclang-tests/methods/run-tests.sh` и
     `sclang-tests/atomic/run-tests.sh`;
6. пишет tar.gz и файл SHA-256.

## Форматирование

Команда `sclang-format` входит в тулчейн и корректно форматирует расширения
StainlessC (`:=`, `@`, `@=`, `@op=`, `@critical`, методы структур). Она
использует clang-format 23.1.8, но перед вызовом экранирует операторы
StainlessC, а затем восстанавливает их.

```bash
sclang-format src/main.sclang            # результат в stdout
sclang-format -i src/main.sclang         # форматировать на месте
sclang-format --style=Google src/main.sclang
```

Стиль по умолчанию лежит в `share/sclang-format/.clang-format`; проектный
`.clang-format` / `_clang-format` в каталоге файла или выше имеет приоритет.
Сырой `clang-format` находится в `libexec/sclang-format/` и не предназначен
для прямого запуска на исходниках StainlessC.

В VS Code для `.scl`/`.sclang` работает стандартное Format Document; для `.c`
используйте команду «StainlessC: Format Document». Обе команды используют
`sclang-format`.

## Ручная проверка

После установки:

```bash
source ~/sclang-toolchain/sclang-env.sh
avr-gcc --version | head -1                 # StainlessC ... GCC 16.2.0
cp sclang-examples/system_timer.sclang /tmp/system_timer.sclang
sclang-format -i /tmp/system_timer.sclang
sclang-gcc -mmcu=atmega328pb -Os sclang-examples/atomic.scl -o /tmp/atomic.elf
sclang-objcopy -O ihex /tmp/atomic.elf /tmp/atomic.hex
AVR_GCC=avr-gcc bash sclang-tests/atomic/run-tests.sh
AVR_GCC=avr-gcc bash sclang-tests/methods/run-tests.sh
avrdude -p m328pb -c dryrun -U flash:w:/tmp/atomic.hex:i
avr-gdb -batch -ex "target sim" -ex "quit"
```

Для проверки отладки соберите ELF с `-g -gdwarf-4` и используйте
`avr-gdb` или расширение VS Code.

## Публикация релиза

Пакет можно приложить к GitHub Release:

```bash
gh release create v0.9.6-macos \
  installer-macos/dist/StainlessC-Toolchain-0.9.6-macos-arm64.tar.gz \
  installer-macos/dist/StainlessC-Toolchain-0.9.6-macos-arm64.tar.gz.sha256 \
  vscode-sclang/StainlessC-0.9.6.vsix \
  --title "StainlessC Toolchain 0.9.6 for macOS (arm64)" \
  --notes "Native macOS build of StainlessC AVR8 toolchain (GCC 16.2.0, Binutils 2.47, AVR-LibC 2.3.2, AVRDUDE 8.3, AVR-GDB 17.2)."
```

## Отличия от Windows-установщика

- Нет MSYS2/DLL: на macOS используются системные библиотеки, остальное
  встроено статически.
- Нет Inno Setup/реестра: установка в пользовательский каталог, `PATH` через
  rc-файл оболочки, удаление через `uninstall.sh`.
- AVR-GDB собирается из исходников GNU GDB 17.2 с симулятором (`target sim`);
  Windows-бинарник `installer/vendor/gdb/avr-gdb.exe` не используется.
- Последовательные порты называются `/dev/cu.*` вместо `COM3`.
- Расширение VS Code ищет тулчейн в `~/sclang-toolchain` по умолчанию и
  поддерживает `~` в `sclang.toolchainPath`.

## Устранение неполадок

- **`xcrun: error: invalid active developer path`** — выполните
  `xcode-select --install`.
- **`cmake: command not found`** — установите CMake и добавьте его в `PATH`.
- **`fatal error: avr/io.h: No such file or directory`** — компилятор взят не
  из тулчейна StainlessC или AVR-LibC не установлена; проверьте
  `~/sclang-toolchain`/префикс и `PATH`.
- **macOS блокирует запуск бинарника** — `install.sh` снимает карантин;
  вручную: `xattr -dr com.apple.quarantine ~/sclang-toolchain`.
- **Расширение не нашло тулчейн** — проверьте `sclang.toolchainPath`; пустое
  значение означает `~/sclang-toolchain` (macOS) или `C:\sclang-toolchain`
  (Windows).
- **Сборка GCC остановилась** — смотрите последние строки
  `~/sclang-build-macos/logs/*.log`; после исправления запустите скрипт
  повторно, готовые этапы будут пропущены.

Исходный проект: <https://github.com/JobsonAndrew/StainlessC>.
macOS-порт: <https://github.com/JobsonAndrew/StainlessCmac>.
