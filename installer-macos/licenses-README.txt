Лицензии компонентов StainlessC Toolchain (macOS)
=================================================

StainlessC — независимый форк GCC 16.2.0, а не GNU GCC. Название GCC
используется только для указания на исходный проект и его лицензию. Продукт и
сборка называются StainlessC / StainlessC Toolchain. Имена исполняемых файлов
(avr-gcc и др.) сохранены для совместимости с AVR-сборками.

Полные исходники StainlessC (включая скрипты сборки для macOS), перечень
лицензий и предложение исходников находятся в THIRD-PARTY-NOTICES.md (в этом
же каталоге) и в репозитории:
https://github.com/JobsonAndrew/StainlessCmac

Исходный проект StainlessC: https://github.com/JobsonAndrew/StainlessC

GNU Compiler Collection (GCC) 16.2.0 (основа StainlessC)
  Лицензия: GNU GPLv3 (GPL-3.0.txt), с исключением для runtime-библиотек
  (GCC-RUNTIME-EXCEPTION.txt). Дополнительно приложены GPL-2.0.txt,
  LGPL-2.1.txt и LGPL-3.0.txt из дерева GCC.
  Исходники: https://github.com/JobsonAndrew/StainlessCmac
             (StainlessC-форк GCC 16.2.0), https://gcc.gnu.org/

GNU Binutils 2.47
  Лицензия: GNU GPLv3 (GPL-3.0.txt, binutils-COPYING3.txt).
  Исходники: https://www.gnu.org/software/binutils/

AVR-LibC 2.3.2
  Лицензия: BSD-подобная лицензия AVR-LibC (AVR-LibC-LICENSE.txt).
  Исходники: https://www.nongnu.org/avr-libc/
             https://github.com/avrdudes/avr-libc

AVRDUDE 8.3
  Лицензия: GNU GPLv2 (GPL-2.0.txt, AVRDUDE-COPYING.txt).
  Исходники: https://github.com/avrdudes/avrdude

AVR-GDB 17.2
  Лицензия: GNU GPLv3 (GPL-3.0.txt, GDB-COPYING3.txt).
  Исходники: https://sourceware.org/git/binutils-gdb.git (GDB 17.2).
  В macOS-сборке AVR-GDB собран из исходников GNU GDB 17.2 с включённым
  симулятором AVR (target sim); бинарник AVR-GDB из Windows-установщика не
  используется.

GMP 6.3.0, MPFR 4.2.2, MPC 1.3.1
  Лицензии: LGPL/GPL (gmp-COPYING.txt, mpfr-COPYING.txt,
  mpfr-COPYING.LESSER.txt, mpc-COPYING.txt, mpc-COPYING.LESSER.txt).
  Библиотеки собраны статически и встроены в хост-компоненты тулчейна.
  Исходники: https://gmplib.org/, https://www.mpfr.org/,
             https://www.multiprecision.org/

libusb 1.0.30
  Лицензия: GNU LGPL v2.1+ (libusb-COPYING.txt).
  Собрана статически; используется AVRDUDE для USB-программаторов.
  Исходники: https://github.com/libusb/libusb

clang-format 23.1.8 и обёртка sclang-format
  clang-format — часть LLVM, лицензия Apache License 2.0 с LLVM Exception
  (LLVM-LICENSE.txt). Бинарник взят из Python-пакета clang-format
  (clang-format-LICENSE.md; упаковка: clang-format-wheel-COPYING.md).
  Обёртка sclang-format написана для StainlessC; её исходник находится в
  installer-macos/tools/sclang-format.cpp репозитория StainlessCmac.
  Исходники: https://github.com/llvm/llvm-project
             https://github.com/ssciwr/clang-format-wheel

Расширение VS Code
  Лицензия: MIT (см. vscode-sclang/LICENSE и vscode-sclang/NOTICE.md).
  Исходники: https://github.com/JobsonAndrew/StainlessCmac/tree/main/vscode-sclang

MSYS2 runtime, использовавшийся в Windows-установщике, в macOS-сборку не
входит: на macOS не требуется ни MSYS2, ни MinGW.

Тексты лицензий приведены в этом каталоге. Полные исходные тексты
компонентов доступны по ссылкам выше и в соответствующих upstream-проектах.
Скрипт сборки тулчейна и точные версии/контрольные суммы исходников —
в installer-macos/build-toolchain.sh репозитория StainlessCmac.
