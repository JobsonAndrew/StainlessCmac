StainlessC AVR8 toolchain
=====================

Версия: 0.9.6 (компилятор StainlessC на базе GCC 16.2.0 + Binutils 2.47 +
         AVR-LibC 2.3.2 + AVRDUDE 8.3 + AVR-GDB 17.2 + clang-format 23.1.8)

StainlessC — независимый форк GCC 16.2.0, не GNU GCC. Компилятор сообщает
о себе как StainlessC; сообщения об ошибках направляются в трекер StainlessC.
Лицензии и исходники: licenses\THIRD-PARTY-NOTICES.md.

Состав:
  - компилятор StainlessC на базе GCC 16.2.0 (C frontend, target avr)
  - GNU Binutils 2.47 (avr-as, avr-ld, avr-objcopy, avr-size, ...)
  - AVR-LibC 2.3.2 (заголовки и библиотеки для AVR8)
  - AVRDUDE 8.3 (avrdude.exe и avrdude.conf, прошивка AVR-контроллеров)
  - AVR-GDB 17.2 (avr-gdb.exe, отладка AVR, включая симулятор target sim)
  - clang-format 23.1.8 (статическая сборка) и обёртка sclang-format.exe,
    понимающая операторы StainlessC
  - runtime DLL MSYS2 (msys-2.0.dll, msys-gmp-10.dll, msys-mpfr-6.dll,
    msys-mpc-3.dll, msys-isl-23.dll, msys-gcc_s-seh-1.dll, msys-stdc++-6.dll).
    Отдельная установка MSYS2 не требуется.

Поддерживаются AVR8-устройства, включая ATmega328P и ATmega328PB.
Для ATmega328PB доступны:
  - avr/include/avr/iom328pb.h
  - avr/lib/avr5/crtatmega328pb.o
  - avr/lib/avr5/libatmega328pb.a

Быстрый старт
-------------

Если каталог bin этого тулчейна добавлен в PATH:

  avr-gcc -mmcu=atmega328pb -Os -Wall examples\blink328pb.c -o blink.elf
  avr-objcopy -O ihex blink.elf blink.hex
  avr-size blink.elf

Или через обёртки из каталога bin:

  <каталог установки>\bin\sclang-gcc.cmd -mmcu=atmega328pb -Os ^
      examples\blink328pb.c -o blink.elf
  <каталог установки>\bin\sclang-objcopy.cmd -O ihex blink.elf blink.hex
  <каталог установки>\bin\sclang-size.cmd blink.elf

Обёртки sclang-*.cmd сами добавляют <каталог установки>\bin в PATH на время
вызова. Для обычного сеанса cmd можно выполнить:

  call <каталог установки>\sclang-env.cmd

после чего доступны avr-gcc, avr-as, avr-ld, avr-objcopy и другие команды.
В ярлыке «StainlessC Command Prompt» это делается автоматически.

Заголовки подключаются как обычно:

  #include <avr/io.h>

Каталог заголовков: <каталог установки>\avr\include

StainlessC
------

StainlessC-методы структур включены по умолчанию; отключаются опцией -fno-sclang.
Методы также можно включить явно опцией -fsclang.
Внутри метода указатель на текущий объект называется self (например,
self->value). Прежнее имя this больше не поддерживается.

Атомарные операторы StainlessC (входят в -fsclang):
  :=        атомарная запись
  @expr     атомарное чтение
  lhs @= rhs  атомарное чтение rhs с обычной записью в lhs
  lhs @op=  атомарный read-modify-write
  @critical { ... }  критическая секция
Состояние прерываний (SREG) сохраняется и восстанавливается.
Для типов больше 4 байт включено предупреждение -Wsclang-atomic-size
(отключается -Wno-sclang-atomic-size).

Исходники можно сохранять с расширениями .scl и .sclang: компилятор
распознаёт их как C. Пример на StainlessC: examples\led_counter.scl.
Пример атомарных операторов: examples\atomic.scl.
Пример с таймером и атомарным счётчиком: examples\timer_ticks.scl.
Основной демонстрационный пример (методы, self, :=, @, @=, @op=, @critical)
— система программных таймеров на Timer0: examples\system_timer.sclang.

Форматирование исходников
-------------------------

Команда sclang-format.exe форматирует исходники StainlessC через clang-format
23.1.8. Операторы :=, @, @=, @op= и @critical на время работы clang-format
экранируются, поэтому форматирование не разрывает их на части. Содержимое
комментариев и строковых литералов сохраняется.

  sclang-format src\main.sclang              # результат в stdout
  sclang-format -i src\main.sclang           # изменить файл на месте
  sclang-format --style=Google src\main.sclang
  type src\main.sclang | sclang-format       # stdin -> stdout
  sclang-format --help

Стиль по умолчанию находится в share\sclang-format\.clang-format; если в
каталоге исходника или выше есть .clang-format / _clang-format, используется
он. Сам clang-format.exe лежит в libexec\sclang-format и не предназначен для
прямого запуска на файлах .scl/.sclang без обёртки.

Прошивка AVRDUDE
----------------

В каталоге bin находится avrdude.exe с конфигурацией avrdude.conf. Пример
прошивки HEX через USBasp:

  avrdude -p m328pb -c usbasp -U flash:w:app.hex:i

Через обёртку:

  sclang-avrdude -p m328pb -c usbasp -U flash:w:app.hex:i

Для Arduino/STK500-загрузчика укажите последовательный порт и скорость
(пример для COM3):

  avrdude -p m328pb -c arduino -P COM3 -b 115200 -U flash:w:app.hex:i

Расширение StainlessC для VS Code умеет собирать HEX и прошивать контроллер
через AVRDUDE (команды Build and Flash / Flash HEX); программатор и порт
задаются в настройках расширения или выбираются при первом запуске.

Отладка
-------

Для сборки ELF с отладочной информацией добавьте -g -gdwarf-4 (или
-gdwarf-2), например:

  avr-gcc -mmcu=atmega328pb -O0 -g -gdwarf-4 examples\led_counter.scl -o led.elf

В комплект входит AVR-GDB 17.2 (bin\avr-gdb.exe). Он поддерживает симулятор
AVR (target sim) и удалённые цели (target remote), а также DWARF4/DWARF5.
Расширение StainlessC для VS Code запускает GDB автоматически. При желании можно
использовать внешний avr-gdb (Atmel Studio/Microchip XC8 или новую сборку GNU
GDB), указав его в настройке sclang.gdbPath. Отладочная информация библиотек
из libgcc.a удалена, поэтому старый AVR-GDB 7.8 также корректно читает DWARF
пользовательского кода.

Расширение VS Code
------------------

В каталоге extension находится VSIX-файл расширения StainlessC для VS Code
(версия 0.9.6). Установщик может поставить его автоматически, если при установке
была отмечена задача «Установить расширение StainlessC для VS Code» и найден CLI
VS Code. Если расширение не установилось (VS Code не найден, галочка снята
или установка запускалась вручную), выполните:

  code --install-extension <каталог установки>\extension\StainlessC.vsix

После установки перезапустите VS Code.

Документация находится в каталоге docs:
  docs\STAINLESSC.md
  docs\STAINLESSC-DIFFERENCES.md

Лицензии компонентов, сведения об исходниках и предложение исходников — в
каталоге licenses (включая licenses\THIRD-PARTY-NOTICES.md). clang-format
распространяется под Apache-2.0 с LLVM Exception; текст — в
licenses\LLVM-LICENSE.txt.

Проект StainlessC: https://github.com/JobsonAndrew/StainlessC
