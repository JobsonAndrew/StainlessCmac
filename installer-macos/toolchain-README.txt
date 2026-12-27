StainlessC AVR8 toolchain для macOS
===================================

Версия: 0.9.6 (компилятор StainlessC на базе GCC 16.2.0 + Binutils 2.47 +
         AVR-LibC 2.3.2 + AVRDUDE 8.3 + AVR-GDB 17.2 + clang-format 23.1.8)

StainlessC — независимый форк GCC 16.2.0, не GNU GCC. Компилятор сообщает
о себе как StainlessC; сообщения об ошибках направляются в трекер StainlessC.
Лицензии и исходники: licenses/THIRD-PARTY-NOTICES.md.

Это нативная сборка для macOS (Apple Silicon arm64; для Intel проект
собирается из исходников скриптом installer-macos/build-toolchain.sh).
Бинарники не требуют Homebrew, MSYS2 или Rosetta: библиотеки GMP, MPFR, MPC и
libusb встроены статически, используется только системный SDK macOS.

Состав:
  - компилятор StainlessC на базе GCC 16.2.0 (C frontend, target avr)
  - GNU Binutils 2.47 (avr-as, avr-ld, avr-objcopy, avr-size, ...)
  - AVR-LibC 2.3.2 (заголовки и библиотеки для AVR8)
  - AVRDUDE 8.3 (avrdude, avrdude.conf и обёртка sclang-avrdude)
  - AVR-GDB 17.2 (avr-gdb, отладка AVR, включая симулятор target sim)
  - clang-format 23.1.8 (форматтер C/C++) и команда sclang-format, которая
    корректно форматирует расширения StainlessC (:=, @, @=, @op=, @critical,
    методы структур)
  - обёртки sclang-gcc, sclang-objcopy, sclang-objdump, sclang-size,
    sclang-avrdude, sclang-gdb, sclang-format; sclang-env.sh для добавления
    bin в PATH.

Поддерживаются AVR8-устройства, включая ATmega328P и ATmega328PB.
Для ATmega328PB доступны:
  - avr/include/avr/iom328pb.h
  - avr/lib/avr5/crtatmega328pb.o
  - avr/lib/avr5/libatmega328pb.a

Быстрый старт
-------------

Если каталог bin этого тулчейна добавлен в PATH (например, установщиком
install.sh или командой source ~/sclang-toolchain/sclang-env.sh):

  avr-gcc -mmcu=atmega328pb -Os -Wall examples/led_counter.scl -o led.elf
  avr-objcopy -O ihex led.elf led.hex
  avr-size led.elf

Или через обёртки из каталога bin:

  ~/sclang-toolchain/bin/sclang-gcc -mmcu=atmega328pb -Os \
      examples/led_counter.scl -o led.elf
  ~/sclang-toolchain/bin/sclang-objcopy -O ihex led.elf led.hex
  ~/sclang-toolchain/bin/sclang-size led.elf

Обёртки sclang-* сами добавляют bin тулчейна в PATH на время вызова.
Для обычного сеанса терминала выполните:

  source ~/sclang-toolchain/sclang-env.sh

после чего доступны avr-gcc, avr-as, avr-ld, avr-objcopy, avrdude, avr-gdb и
другие команды. Установщик может прописать это в ~/.zshrc (или rc-файл
текущей оболочки).

Заголовки подключаются как обычно:

  #include <avr/io.h>

Каталог заголовков: avr/include

StainlessC
----------

StainlessC-методы структур включены по умолчанию; отключаются опцией -fno-sclang.
Методы также можно включить явно опцией -fsclang.
Внутри метода указатель на текущий объект называется self (например,
self->value). Прежнее имя this больше не поддерживается.

Атомарные операторы StainlessC (входят в -fsclang):
  :=          атомарная запись
  @expr       атомарное чтение
  lhs @= rhs  атомарное чтение rhs с обычной записью в lhs
  lhs @op=    атомарный read-modify-write
  @critical { ... }  критическая секция
Состояние прерываний (SREG) сохраняется и восстанавливается.
Для типов больше 4 байт включено предупреждение -Wsclang-atomic-size
(отключается -Wno-sclang-atomic-size).

Исходники можно сохранять с расширениями .scl и .sclang: компилятор
распознаёт их как C. Пример на StainlessC: examples/led_counter.scl.
Пример атомарных операторов: examples/atomic.scl.
Пример с таймером и атомарным счётчиком: examples/timer_ticks.scl.
Основной демонстрационный пример (методы, self, :=, @, @=, @op=, @critical)
— система программных таймеров на Timer0: examples/system_timer.sclang.

Форматирование исходников
------------------------

Команда sclang-format форматирует исходники StainlessC через clang-format
23.1.8. Операторы :=, @, @=, @op= и @critical на время работы clang-format
экранируются, поэтому форматирование не разрывает их на части. Содержимое
комментариев и строковых литералов сохраняется.

  sclang-format src/main.sclang            # результат в stdout
  sclang-format -i src/main.sclang         # форматировать файл на месте
  sclang-format --style=Google src/main.sclang
  cat src/main.sclang | sclang-format      # stdin -> stdout
  sclang-format --help

Стиль по умолчанию поставляется в share/sclang-format/.clang-format и
подобран под примеры StainlessC (отступ 4 пробела, Allman для функций,
фигурные скобки управляющих конструкций и структур на той же строке).
Если в каталоге исходника или выше есть .clang-format или _clang-format,
используется он. Остальные опции clang-format передаются через sclang-format.
Не запускайте libexec/sclang-format/clang-format напрямую для .scl/.sclang:
без обёртки он не знает операторов StainlessC.

В VS Code для файлов .scl/.sclang работает обычное Format Document
(в том числе Format on Save). Для файлов .c с расширениями StainlessC
используйте команду «StainlessC: Format Document». Команда доступна и для
.scl/.sclang.

Прошивка AVRDUDE
----------------

В каталоге bin находится avrdude с конфигурацией avrdude.conf. Пример
прошивки HEX через USBasp:

  avrdude -p m328pb -c usbasp -U flash:w:app.hex:i

Через обёртку:

  sclang-avrdude -p m328pb -c usbasp -U flash:w:app.hex:i

Для Arduino/STK500-загрузчика укажите последовательный порт и скорость
(на macOS это обычно /dev/cu.usbserial-* или /dev/cu.wchusbserial*):

  avr-objcopy -O ihex app.elf app.hex
  sclang-avrdude -p m328pb -c arduino -P /dev/cu.usbserial-0001 -b 115200 \
      -U flash:w:app.hex:i

Порт программатора можно посмотреть командой:

  ls /dev/cu.*

Для USB-программаторов (USBasp, AVRISP mkII, Atmel-ICE, USBtinyISP) порт не
нужен. При первом обращении к USB-устройству macOS может запросить доступ к
устройству (USB-программатору) — разрешите его.

Расширение StainlessC для VS Code умеет собирать HEX и прошивать контроллер
через AVRDUDE (команды Build and Flash / Flash HEX); программатор и порт
задаются в настройках расширения или выбираются при первом запуске.

Отладка
-------

Для сборки ELF с отладочной информацией добавьте -g -gdwarf-4 (или
-gdwarf-2), например:

  avr-gcc -mmcu=atmega328pb -O0 -g -gdwarf-4 examples/led_counter.scl -o led.elf

В комплект входит AVR-GDB 17.2 (bin/avr-gdb), собранный из исходников GNU GDB.
Он поддерживает симулятор AVR (target sim) и удалённые цели (target remote),
а также DWARF4/DWARF5. Расширение StainlessC для VS Code запускает GDB
автоматически. При желании можно использовать внешний avr-gdb, указав его в
настройке sclang.gdbPath. Отладочная информация библиотек из libgcc.a удалена,
поэтому старый AVR-GDB 7.8 также корректно читает DWARF пользовательского кода.

Расширение VS Code
------------------

В каталоге extension находится VSIX-файл расширения StainlessC для VS Code.
Установщик ставит его автоматически, если находит CLI VS Code (code или
code-insiders). Если расширение не установилось, выполните:

  code --install-extension <каталог установки>/extension/StainlessC.vsix

После установки перезапустите VS Code. Настройка sclang.toolchainPath по
умолчанию указывает на ~/sclang-toolchain; если тулчейн установлен в другой
каталог, укажите его в этой настройке.

Документация находится в каталоге docs:
  docs/STAINLESSC.md
  docs/STAINLESSC-DIFFERENCES.md
  docs/STAINLESSC-PROMPT.md
  docs/README.md

Лицензии компонентов, сведения об исходниках и предложение исходников — в
каталоге licenses (включая licenses/THIRD-PARTY-NOTICES.md). clang-format
распространяется под Apache-2.0 с LLVM Exception; тексты — в
licenses/LLVM-LICENSE.txt и licenses/clang-format-LICENSE.md.

Проект StainlessC для macOS: https://github.com/JobsonAndrew/StainlessCmac
Исходный проект StainlessC:  https://github.com/JobsonAndrew/StainlessC
