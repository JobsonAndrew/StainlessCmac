> Этот установщик предназначен только для Windows. Нативная сборка и
> установка для macOS описаны в [installer-macos/README.md](../installer-macos/README.md).

# Установщик StainlessC Toolchain

`StainlessC-Toolchain-0.9.5-setup.exe` — установщик Windows для AVR8-тулчейна
**StainlessC Toolchain**: компилятор StainlessC на базе GCC 16.2.0 + Binutils
2.47 + AVR-LibC 2.3.2 + AVRDUDE 8.3 + AVR-GDB 17.2 + clang-format 23.1.8,
собранный Inno Setup.

StainlessC — независимый форк GCC 16.2.0, а не GNU GCC. Лицензии компонентов,
исходный код и предложение исходников описаны в
[THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md); установщик также кладёт
этот файл в `<установка>\licenses\THIRD-PARTY-NOTICES.md`.

## Что делает установщик

- Устанавливает тулчейн в каталог, выбранный пользователем (по умолчанию
  `C:\sclang-toolchain`, чтобы совпадать со значением по умолчанию
  `sclang.toolchainPath` в VS Code-расширении).
- Убирает отладочную информацию из `.exe` (`strip --strip-unneeded`) и из
  AVR-архивов `.a` (`avr-objcopy --strip-debug`) — размер тулчейна уменьшается
  с ~2,1 ГБ до ~0,4 ГБ. Заодно из `libgcc.a` удаляется DWARF5, который не
  понимает AVR-GDB 7.8 из Atmel Studio/Microchip XC8; отладочная сборка
  пользовательского кода с `-g -gdwarf-4` при этом работает.
- Кладёт рядом с компилятором runtime DLL MSYS2 (`msys-2.0.dll` и др.),
  поэтому отдельная установка MSYS2 для работы тулчейна не требуется.
- Заменяет обёртки `sclang-*.cmd` на версии без привязки к `C:\msys64`.
- Добавляет AVRDUDE 8.3 (`bin\avrdude.exe` и `bin\avrdude.conf`) и обёртку
  `sclang-avrdude.cmd`.
- Добавляет AVR-GDB 17.2 (`bin\avr-gdb.exe`) с поддержкой симулятора AVR —
  отладка работает без Atmel Studio и Microchip XC8.
- Добавляет `sclang-format` — обёртку над clang-format 23.1.8, которая
  сохраняет операторы StainlessC при форматировании. Устанавливаются
  `bin\sclang-format.exe`, статический `libexec\sclang-format\clang-format.exe`
  и стиль `share\sclang-format\.clang-format`.
- Добавляет `README.txt`, `docs/`, `examples/`, `licenses/` (включая
  `THIRD-PARTY-NOTICES.md`) и `sclang-env.cmd`.
- По умолчанию (задача «Добавить каталог bin тулчейна в системный PATH»)
  добавляет `<установка>\bin` в **начало** системного `PATH` (чтобы runtime DLL
  тулчейна имели приоритет над возможной отдельной установкой MSYS2); при
  удалении установщик убирает только ту запись PATH, которую добавил сам.
- По умолчанию (задача «Установить расширение StainlessC для VS Code») запускает
  `code --install-extension` для встроенного `extension\StainlessC.vsix`
  (расширение версии 0.9.5), если
  находит CLI VS Code (в `%LOCALAPPDATA%\Programs\Microsoft VS Code`, Program
  Files, `Program Files (x86)` или `PATH`; также ищется Insiders). Если VS Code
  не найден, установка продолжается, а VSIX остаётся в
  `<установка>\extension\StainlessC.vsix` для ручной установки. Галочку можно
  снять.
- Создаёт ярлыки в меню «Пуск»: README, Examples, StainlessC Command Prompt,
  Uninstall.
- Умеет удаляться штатным средством Windows / Inno Setup.

## Требования для сборки

На машине сборки нужны:

- исходный тулчейн — по умолчанию `C:\sclang-toolchain`
  (`bin\avr-gcc.exe`, `libexec\gcc\avr\16.2.0\cc1.exe` и т.д.);
- собранный VSIX расширения VS Code (`vscode-sclang\StainlessC-*.vsix`); по
  умолчанию берётся самый свежий, либо путь задаётся параметром `-Vsix`;
- готовый `avr-gdb.exe` 17.2 — по умолчанию
  `installer\vendor\gdb\avr-gdb.exe` (можно задать `-GdbExe`);
- MSYS2 в `C:\msys64\usr\bin` (нужны `strip.exe` и runtime DLL:
  `msys-2.0.dll`, `msys-gcc_s-seh-1.dll`, `msys-gmp-10.dll`,
  `msys-isl-23.dll`, `msys-mpc-3.dll`, `msys-mpfr-6.dll`,
  `msys-stdc++-6.dll`);
- Inno Setup 6+ (`ISCC.exe`; установленный Inno Setup ищется автоматически
  в `%LOCALAPPDATA%\Programs\Inno Setup 6` и `Program Files`);
- PowerShell 5.1+ (скрипт совместим с Windows PowerShell);
- архив AVRDUDE 8.3 `avrdude-v8.3-windows-x64.zip` — скрипт скачивает его в
  `installer\cache` (или можно указать готовый файл через `-AvrdudeZip`).

## Сборка

```powershell
cd C:\avrgc
.\installer\build-installer.ps1
```

Если выполнение PowerShell-скриптов запрещено политикой:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\installer\build-installer.ps1
```

Результат: `installer\dist\StainlessC-Toolchain-0.9.5-setup.exe` и файл
`StainlessC-Toolchain-0.9.5-setup.exe.sha256`.

Собранный установщик и его SHA-256 уже добавлены в репозиторий
(`installer/dist/`). При пересборке они перезаписываются.

Полезные параметры:

| Параметр | Назначение |
|---|---|
| `-Toolchain <path>` | Исходный тулчейн (по умолчанию `C:\sclang-toolchain`). |
| `-Msys2Bin <path>` | Каталог `strip.exe` и runtime DLL (по умолчанию `C:\msys64\usr\bin`). |
| `-StageDir <path>` | Каталог staging (по умолчанию `installer\stage`). |
| `-OutputDir <path>` | Каталог результата (по умолчанию `installer\dist`). |
| `-Iscc <path>` | Путь к `ISCC.exe`. |
| `-Vsix <path>` | VSIX расширения VS Code, встраиваемый в установщик (по умолчанию — самый свежий `vscode-sclang\StainlessC-*.vsix`). |
| `-AvrdudeZip <path>` | Официальный архив `avrdude-v8.3-windows-x64.zip` (по умолчанию скачивается в `installer\cache`). |
| `-GdbExe <path>` | Готовый `avr-gdb.exe` 17.2 (по умолчанию `installer\vendor\gdb\avr-gdb.exe`). |
| `-KeepStage` | Не удалять staging-каталог после сборки. |
| `-SkipSelfTest` | Пропустить проверочную сборку примеров. |

Во время сборки выполняется self-test: staging-тулчейн собирает
`examples\led_counter.scl` и `examples\atomic.scl` при `PATH`, в котором нет
`C:\msys64\usr\bin`, проверяет `avrdude -c dryrun` на полученном HEX, а также
`avr-gdb -batch -ex "target sim"`. Отдельно проверяется `sclang-format`:
версия, идемпотентное форматирование `atomic.scl` и сборка отформатированного
файла. Это проверяет переносимость, наличие runtime DLL, обёрток, AVRDUDE,
AVR-GDB и форматтера.

## Файлы

- `sclang-toolchain.iss` — скрипт Inno Setup (файлы, ярлыки, PATH,
  деинсталляция, опциональная установка расширения VS Code, русский/английский
  интерфейс).
- `build-installer.ps1` — staging, strip, упаковка, self-test, вызов ISCC.
- `wrappers/` — шаблоны `sclang-*.cmd` (включая `sclang-avrdude.cmd`) и
  `sclang-env.cmd` без MSYS2.
- `vendor/gdb/` — `avr-gdb.exe` 17.2 и сведения об источнике/хеше.
- `toolchain-README.txt` — README, который попадёт в установленный тулчейн.
- `licenses-README.txt` — пояснение по лицензиям компонентов;
  `THIRD-PARTY-NOTICES.md` (из корня репозитория) — лицензии и предложение
  исходников, копируется в `licenses\THIRD-PARTY-NOTICES.md`;
- `tools/sclang-format.cpp` — исходник обёртки `sclang-format`;
  `tools/install-sclang-format.ps1` — установка форматтера в существующий
  тулчейн;
- `vendor/sclang-format/` — статический `clang-format.exe` 23.1.8, собранная
  обёртка, стиль и лицензия LLVM.

Для сборки установщика не требуется установленный Atmel Studio/Microchip XC8:
AVR-GDB берётся из `vendor\gdb`.

## Примечания

- Версия установщика — `0.9.5`, базовая версия GCC — `16.2.0`. При изменении версии
  обновите `#define MyAppVersion` в `sclang-toolchain.iss`, README и
  `README.txt`.
- Установщик требует прав администратора (запись в `C:\sclang-toolchain` по
  умолчанию и изменение системного `PATH`). Каталог установки можно изменить
  в мастере.
- Если тулчейн установлен не в `C:\sclang-toolchain`, укажите этот каталог в
  настройке `sclang.toolchainPath` VS Code-расширения.
- Установщик включает `extension\StainlessC.vsix` и может поставить расширение в
  VS Code по галочке. Если VS Code не найден или галочка снята, VSIX остаётся
  в каталоге установки; его можно поставить вручную:
  `code --install-extension <установка>\extension\StainlessC.vsix`.
- Полный исходный код StainlessC (форк GCC) — в этом репозитории
  https://github.com/JobsonAndrew/StainlessCmac и в исходном проекте
  https://github.com/JobsonAndrew/StainlessC; исходники Binutils, AVR-LibC и
  MSYS2 — в соответствующих upstream-проектах.
