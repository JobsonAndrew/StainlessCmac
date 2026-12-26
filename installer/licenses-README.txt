Лицензии компонентов StainlessC Toolchain
=====================================

StainlessC — независимый форк GCC 16.2.0, а не GNU GCC. Название GCC
используется только для указания на исходный проект и его лицензию. Продукт и
сборка называются StainlessC / StainlessC Toolchain. Имена исполняемых файлов
(avr-gcc.exe и др.) сохранены для совместимости с AVR-сборками.

Полные исходники StainlessC, перечень лицензий и предложение исходников
находятся в THIRD-PARTY-NOTICES.md (в этом же каталоге) и в репозитории:
https://github.com/JobsonAndrew/StainlessC

GNU Compiler Collection (GCC) 16.2.0
  Лицензия: GNU GPLv3 (GPL-3.0.txt), с исключением для runtime-библиотек
  (GCC-RUNTIME-EXCEPTION.txt). Дополнительно приложены GPL-2.0.txt,
  LGPL-2.1.txt и LGPL-3.0.txt из дерева GCC.
  Исходники: https://github.com/JobsonAndrew/StainlessC (StainlessC-форк GCC 16.2.0),
             https://gcc.gnu.org/

GNU Binutils 2.47
  Лицензия: GNU GPLv3 (GPL-3.0.txt).
  Исходники: https://www.gnu.org/software/binutils/

AVR-LibC 2.3.2
  Лицензия: BSD-подобная лицензия AVR-LibC (см. документацию AVR-LibC в
  каталоге share/doc).
  Исходники: https://www.nongnu.org/avr-libc/

AVRDUDE 8.3
  Лицензия: GNU GPLv2 (GPL-2.0.txt).
  Исходники: https://github.com/avrdudes/avrdude

AVR-GDB 17.2
  Лицензия: GNU GPLv3 (GPL-3.0.txt).
  Бинарник: https://github.com/ZakKemble/avr-gcc-build (release v16.1.0-1).
  Исходники: https://sourceware.org/git/binutils-gdb.git (GDB 17.2),
             https://github.com/ZakKemble/avr-gcc-build

clang-format 23.1.8 (статическая сборка для Windows) и обёртка sclang-format
  clang-format — часть LLVM, лицензия Apache License 2.0 с LLVM Exception
  (LLVM-LICENSE.txt). Бинарник взят из релиза
  https://github.com/cpp-linter/clang-tools-static-binaries (llvm-23.1.8,
  clang-format-23_windows-amd64.exe); статическая сборка не требует
  Microsoft VC++ Redistributable.
  Обёртка sclang-format написана для StainlessC; её исходник находится в
  installer/tools/sclang-format.cpp репозитория StainlessC.
  Исходники: https://github.com/llvm/llvm-project
             https://github.com/cpp-linter/clang-tools-static-binaries

MSYS2 runtime (msys-2.0.dll, msys-stdc++-6.dll и др.) и библиотеки GMP, MPFR, MPC, ISL
  msys-2.0.dll распространяется по лицензии GNU GPLv2+ с исключениями
  Cygwin/MSYS2 (см. MSYS2-runtime-COPYING.txt). msys-stdc++-6.dll —
  runtime-библиотека GCC, распространяется под GPLv3+ с GCC Runtime Library
  Exception.
  GMP, MPFR, MPC, ISL распространяются под LGPL/GPL. В комплект включены
  доступные тексты лицензий: isl-LICENSE.txt, mpfr-COPYING.txt,
  mpfr-COPYING.LESSER.txt. Полные исходники и лицензии этих библиотек
  доступны в upstream-проектах.

Тексты лицензий приведены в этом каталоге. Полные исходные тексты
компонентов доступны по ссылкам выше и в соответствующих upstream-проектах.
