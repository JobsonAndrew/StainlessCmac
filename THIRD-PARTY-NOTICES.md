# StainlessC: сторонние компоненты, лицензии и исходный код

**StainlessC** — независимый форк **GNU Compiler Collection (GCC) 16.2.0** с
AVR-бэкендом и расширениями C-фронтенда (методы структур и атомарные
операторы). StainlessC не является GNU GCC, не поддерживается и не одобряется
проектом GCC или Free Software Foundation. Название **GCC** используется
только для указания на исходный проект и его лицензию. Продукт и сборка
называются **StainlessC** / **StainlessC Toolchain**, а не GCC.

Имена части исполняемых файлов и обёрток (`avr-gcc`, `avr-gcc.exe`,
`sclang-gcc`, `sclang-gcc.cmd` и т. п.) сохранены для совместимости с
AVR-сборками. Они не означают, что StainlessC является официальной сборкой GCC.
Компилятор StainlessC сообщает о себе как о StainlessC на базе GCC 16.2.0 и
направляет сообщения об ошибках в трекер StainlessC, а не в GCC.

Этот репозиторий — macOS-порт проекта
[JobsonAndrew/StainlessC](https://github.com/JobsonAndrew/StainlessC):
нативная сборка тулчейна для macOS, установщик и адаптированное расширение
VS Code. Windows-установщик, Windows-обёртка `sclang-format` и их артефакты
синхронизируются с исходным проектом.

## Лицензии и сохранённые уведомления

Исходный GCC распространяется под GNU GPLv3+ с GCC Runtime Library Exception.
Изменённые файлы StainlessC остаются под теми же лицензиями, что и
соответствующие файлы GCC; история изменений находится в git-репозитории
StainlessC. Тексты лицензий и уведомления об авторских правах сохранены в
дереве исходников (`COPYING`, `COPYING3`, `COPYING.LIB`, `COPYING3.LIB`,
`COPYING.RUNTIME`) и в установленном тулчейне (`licenses/`).

Остальные компоненты StainlessC Toolchain распространяются под своими
лицензиями:

| Компонент | Лицензия | Исходники |
|---|---|---|
| GCC 16.2.0 (основа StainlessC) | GPLv3+ с GCC Runtime Library Exception | этот репозиторий: <https://github.com/JobsonAndrew/StainlessCmac>; исходный проект: <https://github.com/JobsonAndrew/StainlessC>; upstream: <https://gcc.gnu.org/git/?p=gcc.git> |
| GNU Binutils 2.47 | GPLv3+ | <https://www.gnu.org/software/binutils/> |
| AVR-LibC 2.3.2 | BSD-подобная лицензия AVR-LibC | <https://www.nongnu.org/avr-libc/>, <https://github.com/avrdudes/avr-libc> |
| AVRDUDE 8.3 | GPLv2 | <https://github.com/avrdudes/avrdude> |
| AVR-GDB 17.2 | GPLv3 | <https://sourceware.org/git/binutils-gdb.git>; в macOS-пакете собирается из исходников GNU GDB 17.2 с симулятором AVR |
| libusb 1.0.30 (macOS-пакет) | LGPLv2.1+ | <https://github.com/libusb/libusb> |
| clang-format 23.1.8 и обёртка sclang-format (macOS-пакет) | Apache-2.0 с LLVM Exception; упаковка clang-format wheel — Apache-2.0 | <https://github.com/llvm/llvm-project>; <https://github.com/ssciwr/clang-format-wheel>; исходник обёртки — этот репозиторий |
| clang-format 23.1.8 (статическая сборка для Windows) и обёртка `sclang-format` | Apache-2.0 с LLVM Exception; исходник обёртки — этот репозиторий | <https://github.com/llvm/llvm-project>; <https://github.com/cpp-linter/clang-tools-static-binaries>; `installer/tools/sclang-format.cpp` |
| MSYS2 runtime (только Windows-установщик) | GPLv2+ с исключениями Cygwin/MSYS2 | <https://www.msys2.org/>; см. `licenses/MSYS2-runtime-COPYING.txt` в установленном Windows-тулчейне |
| GMP 6.3.0, MPFR 4.2.2, MPC 1.3.1 (и ISL в Windows-сборке) | LGPL/GPL | <https://gmplib.org/>, <https://www.mpfr.org/>, <https://www.multiprecision.org/>, <https://repo.or.cz/isl.git> |
| Расширение VS Code | MIT; часть грамматики основана на vscode-cpp-tools (MIT) | см. `vscode-sclang/NOTICE.md` |

GMP, MPFR, MPC и libusb в macOS-пакете собраны статически и встроены в
исполняемые файлы; их тексты лицензий входят в `licenses/` установленного
тулчейна. MSYS2 runtime в macOS-пакет не входит.

## Соответствующий исходный код

Исходный код этой версии StainlessC (macOS-порт) доступен в репозитории
<https://github.com/JobsonAndrew/StainlessCmac>, тег `v0.9.6-macos`. В нём
находится полное дерево исходников GCC 16.2.0 с изменениями StainlessC, а
также исходники расширения, скриптов сборки и установки macOS, обёрток,
примеров и тестов.

Исходный Windows-проект StainlessC 0.9.6 доступен в репозитории
<https://github.com/JobsonAndrew/StainlessC>, тег `v0.9.6`; там же находятся
исходники Windows-установщика, Windows-обёртки `sclang-format` и её сборочных
файлов.

Скрипт сборки macOS-тулчейна (`installer-macos/build-toolchain.sh`) содержит
точные версии и SHA-256 всех скачиваемых компонентов (GMP, MPFR, MPC, Binutils,
AVR-LibC, GDB, libusb, AVRDUDE), а также версию clang-format 23.1.8 и
SHA-256 macOS-wheel. Исходники GCC StainlessC берутся из дерева этого
репозитория, исходник общей обёртки `sclang-format` — из
`installer/tools/sclang-format.cpp`.

Если вы получили бинарную сборку StainlessC без сопроводительного исходного
кода, вы можете запросить соответствующий исходный код через
<https://github.com/JobsonAndrew/StainlessCmac/issues> (или
<https://github.com/JobsonAndrew/StainlessC/issues> для Windows-сборки).
Исходный код предоставляется под GNU GPLv3+ (и совместимыми лицензиями) без
взимания платы за сам исходный код; возможные расходы на носитель и доставку
могут быть взысканы. Предложение действительно в течение трёх лет с даты
получения этой бинарной сборки.

Высокоуровневое описание изменений StainlessC находится в
<https://github.com/JobsonAndrew/StainlessCmac/blob/v0.9.6-macos/STAINLESSC.md> и
<https://github.com/JobsonAndrew/StainlessCmac/blob/v0.9.6-macos/STAINLESSC-DIFFERENCES.md>
(исходная версия — в репозитории
<https://github.com/JobsonAndrew/StainlessC/blob/v0.9.6/STAINLESSC.md>).
Тексты лицензий компонентов и дополнительные сведения приведены в `licenses/`
установленного тулчейна, в `installer-macos/licenses-README.txt` и в
`installer/licenses-README.txt` репозитория.
