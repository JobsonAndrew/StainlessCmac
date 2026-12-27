# StainlessC для macOS

**StainlessC** — экспериментальный язык для микроконтроллеров AVR8, развивающий
C23. Кодовое имя проекта — **StainlessClang**. Технические идентификаторы
сохранены для совместимости: ID расширения `sclang.sclang`, настройки
`sclang.*`, флаг `-fsclang`, расширения `.scl`/`.sclang`, манифест
`sclang.project.json`, каталоги тулчейна `~/sclang-toolchain` (macOS) и
`C:\sclang-toolchain` (Windows).

Этот репозиторий — macOS-порт проекта
[JobsonAndrew/StainlessC](https://github.com/JobsonAndrew/StainlessC). В нём то же
дерево исходников **GCC 16.2.0** с AVR-бэкендом и расширениями StainlessC
фронтенда C, а также:

- нативная сборка и установка AVR8-тулчейна на macOS (Apple Silicon; для Intel
  тулчейн собирается из исходников);
- упаковка тулчейна в self-contained `tar.gz` с установщиком `install.sh`;
- расширение VS Code, адаптированное для macOS (пути, порты, GDB, AVRDUDE);
- форматтер `sclang-format` на базе clang-format 23.1.8 с поддержкой
  расширений StainlessC и интеграцией в VS Code;
- исходники, установщик Windows-версии 0.9.6 и Windows-обёртка
  `sclang-format`, синхронизированные с исходным проектом.

StainlessC не является GNU GCC и не поддерживается проектом GCC; сведения о
лицензиях и исходниках находятся в
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

StainlessC — это C23 с двумя расширениями:

- **методы структур** — прототип метода объявляется в `struct`, определение
  пишется с квалификацией `Struct::method`, внутри доступен скрытый указатель
  `self`;
- **атомарные (блокирующие) операторы** — `:=`, `@`, `@=`, `@op=`, `@critical`
  для атомарного доступа к памяти с сохранением/восстановлением `SREG` на AVR8.

StainlessC вдохновлён языком **Cg** (C for Graphics) от **NVIDIA**. Отдельная
цель проекта — изящно решить особенности AVR8: 16- и 32-битные обращения на
8-битном ядре выполняются несколькими инструкциями, а ISR может прервать их
между инструкциями. Поэтому в язык введены блокирующие операторы: они делают
критический участок явным, а компилятор сам сохраняет и восстанавливает `SREG`
и маскирует прерывания на время атомарной части.

Задержки критических блоков можно измерить в расширении VS Code: команда
**StainlessC: Blocking Report** находит сгенерированные участки атомарных
операторов и `@critical` и показывает минимальную и максимальную задержку
прерываний в тактах и времени.

Если не использовать новые конструкции, программа компилируется как обычный
C23.

## Основной демонстрационный пример: система программных таймеров

Главный пример проекта — один самодостаточный файл
[sclang-examples/system_timer.sclang](sclang-examples/system_timer.sclang).
Он совмещает все расширения StainlessC с практической задачей — небольшой
системой программных таймеров на прерывании переполнения Timer0. Каждый шаг
поясняется комментариями в самом файле.

### Что происходит

- Timer0 работает в обычном режиме с делителем `clk/1024`. При 16 МГц он
  переполняется каждые `256 * 1024 / 16 000 000 = 16.384 мс`; одно
  переполнение — один тик системы.
- Обработчик `ISR(TIMER0_OVF_vect)` вызывает метод `Systemtimers_t::tick()`.
  Тот увеличивает счётчик переполнений и для каждого включённого таймера
  уменьшает `counter`. Когда `counter` доходит до нуля, таймер выставляет
  флаг события: периодический таймер перезагружает `counter` из `top`, а
  одноразовый — выключается.
- `Timer[0]` — периодический, 25 тиков: переключает светодиод на `PB5`
  примерно каждые 0.41 с. Он запускается замороженным.
- `Timer[1]` — одноразовый, 150 тиков: через ~2.46 с зажигает светодиод на
  `PB4` и размораживает `Timer[0]`, после чего `PB5` начинает мигать.
- Приложение опрашивает события через `STimer_t::get()`. Метод атомарно
  возвращает флаг и сбрасывает его, поэтому каждое событие обрабатывается
  ровно один раз.

Подключите светодиоды к `PB5` и `PB4` (активный высокий уровень). Времена
указаны для `F_CPU = 16 МГц`; при другой частоте они пропорционально меняются.

### Ключевой фрагмент

```c
uint8_t STimer_t::get(void)
{
    @critical {
        if (@self->flag) {
            self->flag := 0;
            return 1;
        }
        return 0;
    }
}

/* ... остальные методы STimer_t ... */

void Systemtimers_t::tick(void)
{
    self->ticks @+= 1;

    for (uint8_t i = 0; i < SYSTEM_TIMERS_SIZE; i++) {
        STimer_t *timer = &self->Timer[i];

        if (!timer->enabled) {
            continue;
        }

        if (timer->counter) {
            timer->counter @-= 1;
        }

        if (timer->counter == 0) {
            timer->flag := 1;
            if (timer->once) {
                timer->enabled := 0;
            } else {
                timer->counter := timer->top;
            }
        }
    }
}

static Systemtimers_t timers;

ISR(TIMER0_OVF_vect)
{
    timers.tick();
}

int main(void)
{
    DDRB |= _BV(PB5) | _BV(PB4);
    PORTB &= (uint8_t)~(_BV(PB5) | _BV(PB4));

    timers.begin();

    timers.Timer[0].set(25);
    timers.Timer[0].periodic();
    timers.Timer[0].start();
    timers.Timer[0].freeze();

    timers.Timer[1].set(150);
    timers.Timer[1].oneshot();
    timers.Timer[1].start();

    for (;;) {
        if (timers.Timer[1].get()) {
            PORTB @|= _BV(PB4);
            timers.Timer[0].unfreeze();
        }

        if (timers.Timer[0].get()) {
            PORTB @^= _BV(PB5);
        }
    }
}
```

Полный код с подробными комментариями — в
[sclang-examples/system_timer.sclang](sclang-examples/system_timer.sclang).
Версия с комментариями на русском языке —
[sclang-examples/system_timer_ru.sclang](sclang-examples/system_timer_ru.sclang).
Сборка на macOS:

```bash
sclang-gcc -mmcu=atmega328pb -Os sclang-examples/system_timer.sclang -o system_timer.elf
sclang-objcopy -O ihex system_timer.elf system_timer.hex
```

Сборка на Windows (PowerShell):

```powershell
C:\sclang-toolchain\bin\sclang-gcc.cmd -mmcu=atmega328pb -Os sclang-examples\system_timer.sclang -o system_timer.elf
C:\sclang-toolchain\bin\sclang-objcopy.cmd -O ihex system_timer.elf system_timer.hex
```

## Установка на macOS

Готовый пакет для Apple Silicon (arm64) публикуется в
[GitHub Releases](https://github.com/JobsonAndrew/StainlessCmac/releases)
(тег `v0.9.6-macos`):
`StainlessC-Toolchain-0.9.6-macos-arm64.tar.gz`. Установка не требует
`sudo`, Homebrew, MSYS2 или Rosetta:

```bash
curl -fLO https://github.com/JobsonAndrew/StainlessCmac/releases/download/v0.9.6-macos/StainlessC-Toolchain-0.9.6-macos-arm64.tar.gz
tar -xzf StainlessC-Toolchain-0.9.6-macos-arm64.tar.gz
bash StainlessC-Toolchain-0.9.6-macos-arm64/install.sh
```

`install.sh` копирует тулчейн в `~/sclang-toolchain`, добавляет его `bin` в
`PATH` (в `~/.zshrc` или rc-файл текущей оболочки), ставит расширение VS Code,
если находит CLI `code`, и кладёт документацию, примеры и лицензии внутрь
тулчейна. Каталог можно изменить параметром `--prefix <dir>`, а флаги
`--no-path` и `--no-extension` отключают соответствующее действие. Удаление:
`bash ~/sclang-toolchain/uninstall.sh`.

Пакет собран и проверен на macOS 27.3 (Apple M4). Для Intel Mac и других
версий macOS собирайте тулчейн из исходников — см. раздел
[«Сборка тулчейна»](#сборка-тулчейна-из-исходников-macos).

## Использование на macOS

Установщик сам добавляет `~/sclang-toolchain/bin` в `PATH`; в текущем окне
терминала можно выполнить:

```bash
source ~/sclang-toolchain/sclang-env.sh
sclang-gcc -mmcu=atmega328pb -Os sclang-examples/led_counter.scl -o led_counter.elf
sclang-objcopy -O ihex led_counter.elf led_counter.hex
sclang-size led_counter.elf
sclang-format sclang-examples/system_timer.sclang > /tmp/system_timer.sclang
```

`avr-gcc`, `avr-objcopy`, `avrdude`, `avr-gdb` и остальные бинарники тулчейна
также доступны напрямую. Обёртки `sclang-gcc`, `sclang-objcopy`,
`sclang-objdump`, `sclang-size`, `sclang-avrdude`, `sclang-gdb` сами добавляют
`bin` тулчейна в `PATH` на время вызова. Команда `sclang-format` также
находится в `bin`.

### Форматирование исходников

`sclang-format` корректно форматирует расширения StainlessC (`:=`, `@`, `@=`,
`@op=`, `@critical`, методы структур), временно экранируя их для clang-format
23.1.8 и восстанавливая после форматирования. Разрыва операторов и потери
комментариев/строк не происходит.

```bash
sclang-format src/main.sclang            # результат в stdout
sclang-format -i src/main.sclang         # изменить файл на месте
sclang-format --style=Google src/main.sclang
cat src/main.sclang | sclang-format
```

Стиль по умолчанию подбирается под примеры StainlessC: отступ 4 пробела,
Allman для функций, скобки управляющих конструкций и структур на той же
строке. Проектный `.clang-format` или `_clang-format` в каталоге исходника или
выше имеет приоритет. Сырой clang-format лежит в
`libexec/sclang-format/` и не предназначен для прямого запуска на `.scl` /
`.sclang`.

Прошивка через AVRDUDE 8.3 (USBasp, AVRISP mkII, Atmel-ICE, USBtinyISP,
Arduino as ISP и другие):

```bash
sclang-avrdude -p m328pb -c usbasp -U flash:w:led_counter.hex:i
sclang-avrdude -p m328pb -c arduino -P /dev/cu.usbserial-0001 -b 115200 \
    -U flash:w:led_counter.hex:i
```

Последовательный порт на macOS обычно называется `/dev/cu.usbserial-*` или
`/dev/cu.wchusbserial*` (`ls /dev/cu.*`); в Windows — `COM3`. Для USB-
программаторов порт не нужен.

Отладка: в тулчейн входит AVR-GDB 17.2, собранный из исходников GNU GDB с
симулятором AVR (`target sim`):

```bash
sclang-gcc -mmcu=atmega328pb -O0 -g -gdwarf-4 sclang-examples/led_counter.scl -o led.elf
sclang-gdb led.elf
(gdb) target sim
(gdb) load
(gdb) break main
(gdb) run
```

Расширение VS Code использует AVR-GDB из тулчейна автоматически.

## Расширение VS Code

Команды **StainlessC: Create New Project**, **Create Empty Project**,
**Build Active File**, **Build Project**, **Rebuild Firmware**,
**Blocking Report**, **Build and Flash**, **Flash HEX**,
**Run in AVR-GDB Simulator**, **Clear Build Output** и **Format Document**
работают с тулчейном из `sclang.toolchainPath`. Команда **Clear Build Output**
удаляет `.elf`/`.hex`/`.bin`/`.lss` текущего файла, а для проекта — и каталог `obj`.
Отчёт **Blocking Report** показывает задержки сгенерированных критических
участков. На macOS
значение по умолчанию — `~/sclang-toolchain`; если тулчейн установлен в другой
каталог, укажите путь в настройке. Сборка создаёт `.elf`, `.hex`, `.bin` и `.lss`
(`.hex`, `.bin` и `.lss` управляются настройками `sclang.generateHex`,
`sclang.generateBin` и `sclang.generateLss`). Для `.scl`/`.sclang`
форматирование доступно также через стандартное Format Document и Format on
Save; для `.c` используйте **StainlessC: Format Document**.

Основные сочетания (на macOS `Ctrl+Alt` = `Control+Option`):

- `Ctrl+Alt+B` — Build Active File;
- `Ctrl+Alt+Shift+B` — Build Project;
- `Ctrl+Alt+R` — Rebuild Firmware (clean + build);
- `Ctrl+Alt+U` — Build and Flash (пересобрать и прошить);
- `Ctrl+Alt+Shift+U` — Flash HEX (прошить уже собранный HEX);
- `Ctrl+Alt+D` — Run in AVR-GDB Simulator (отладочная сборка + запуск);
- `Ctrl+Alt+F` — Format Document.

Для запуска симулятора и отладки рабочая папка должна быть доверенной
(**Workspace Trust**). В Restricted Mode VS Code блокирует debug-сессии, хотя
сборка и прошивка могут работать. Если команда симулятора сообщает о
недоверенном workspace, используйте **Manage Workspace Trust** и доверьте папку.

Установка из репозитория:

```bash
code --install-extension vscode-sclang/StainlessC-0.9.6.vsix
```

Установщик тулчейна делает это автоматически, если находит VS Code.
Подробности — в [vscode-sclang/README.md](vscode-sclang/README.md).

## Сборка тулчейна из исходников (macOS)

Требуется macOS с Xcode Command Line Tools (`xcode-select --install`), CMake
3.14 или новее (для AVRDUDE) и — только если вы пересобираете расширение —
Node.js 18+ с npm. Homebrew не обязателен. Проверенная конфигурация: macOS
27.3, Apple clang 21, Apple M4.

```bash
# 1. Собрать компилятор, Binutils, AVR-LibC, AVR-GDB, libusb, AVRDUDE,
#    скачать clang-format и собрать обёртку sclang-format.
#    Тулчейн устанавливается в ~/sclang-toolchain и проходит smoke-test.
bash installer-macos/build-toolchain.sh

# 2. (Необязательно) Пересобрать расширение, если вы меняли vscode-sclang.
cd vscode-sclang && npm ci && npm run package && cd ..

# 3. Собрать tar.gz с установщиком, VSIX, документацией и SHA-256.
bash installer-macos/build-installer.sh

# 4. Установить получившийся пакет.
tar -xzf installer-macos/dist/StainlessC-Toolchain-0.9.6-macos-arm64.tar.gz -C /tmp
bash /tmp/StainlessC-Toolchain-0.9.6-macos-arm64/install.sh
```

После шага 1 тулчейн уже установлен в `~/sclang-toolchain`; шаг 4 нужен для
установки упакованной версии с расширением и скриптами установки. Скрипт
`build-toolchain.sh` скачивает GMP 6.3.0, MPFR 4.2.2, MPC 1.3.1, Binutils 2.47,
AVR-LibC 2.3.2, GDB 17.2, libusb 1.0.30, AVRDUDE 8.3 и clang-format 23.1.8
(macOS wheel) с проверкой SHA-256; исходники GCC 16.2.0 StainlessC и обёртки
`sclang-format` берутся из этого репозитория. Сборка
инкрементальная, готовые этапы пропускаются. Параметры: `--prefix <dir>`,
`--build-dir <dir>`, `--jobs N`; переменные окружения `SCLANG_TOOLCHAIN`,
`SCLANG_BUILD_DIR`, `JOBS`, `CMAKE`.

Требования и команды для 32/64-битных хостов, а также детали упаковки и
self-test описаны в [installer-macos/README.md](installer-macos/README.md).

В тулчейн включён C-фронтенд StainlessC; C++-фронтенд и `libstdc++` для AVR в
этой сборке не собираются (`avr-g++` отсутствует). Это соответствует
документированному языку StainlessC (C23); при необходимости C++ можно
добавить, изменив `--enable-languages` в `build-toolchain.sh`.

## Установщик Windows

В `installer/` находится проект сборки установщика (Inno Setup) для
AVR8-тулчейна **StainlessC Toolchain**: компилятор StainlessC на базе
GCC 16.2.0 + Binutils 2.47 + AVR-LibC 2.3.2 + AVRDUDE 8.3 + AVR-GDB 17.2 +
clang-format 23.1.8. Установщик кладёт runtime DLL MSYS2 внутрь тулчейна,
убирает отладочную информацию из исполняемых файлов и AVR-архивов (включая
DWARF5 из `libgcc.a`, который не понимает старый AVR-GDB 7.8), по желанию
добавляет `bin` в `PATH`, создаёт ярлыки в меню «Пуск» и умеет удаляться
штатным способом.

Готовый установщик лежит в репозитории:
[installer/dist/StainlessC-Toolchain-0.9.6-setup.exe](installer/dist/StainlessC-Toolchain-0.9.6-setup.exe).
Рядом находится файл с SHA-256. При пересборке скрипт обновляет установщик
в `installer/dist/`. Установщик кладёт тексты лицензий и
`THIRD-PARTY-NOTICES.md` в `<установка>\licenses`.

В установщик 0.9.6 встроен VSIX расширения VS Code версии 0.9.6; на странице
дополнительных задач есть галочка
**«Установить расширение StainlessC для VS Code»**. Если она отмечена и найден
`code.cmd`, расширение ставится автоматически. VSIX расширения версии 0.9.6
также лежит в репозитории:
[vscode-sclang/StainlessC-0.9.6.vsix](vscode-sclang/StainlessC-0.9.6.vsix).

Для прошивки используется встроенный в тулчейн AVRDUDE 8.3
(`C:\sclang-toolchain\bin\avrdude.exe`); расширение умеет собирать свежий HEX
и прошивать контроллер командами **Build and Flash** / **Flash HEX**.
Для отладки в тулчейн входит AVR-GDB 17.2 (`C:\sclang-toolchain\bin\avr-gdb.exe`);
расширение также может использовать внешний GDB из Atmel Studio, Microchip
XC8 или `PATH`; путь можно задать в `sclang.gdbPath`. Для форматирования
исходников в тулчейн включён `sclang-format` (обёртка над статическим
clang-format 23.1.8).

Подробности и команды сборки — в
[installer/README.md](installer/README.md). Windows-установщик не входит в
macOS-пакет и в macOS-сборке не используется.

## Сборка компилятора

StainlessC — форк дерева GCC 16.2.0; инструкции по сборке компилятора
находятся в `INSTALL/` и `gcc/doc/install.texi`. По умолчанию configure
помечает сборку как StainlessC и направляет сообщения об ошибках в трекер
StainlessC. Расширения включены по умолчанию (`-fsclang`), отключаются опцией
`-fno-sclang`.

Для сборки программ под AVR используется AVR-тулчейн на базе StainlessC
(поддерживаются AVR8-устройства, включая ATmega328P и ATmega328PB). Пример:

```powershell
C:\sclang-toolchain\bin\sclang-gcc.cmd -mmcu=atmega328pb -Os app.scl -o app.elf
C:\sclang-toolchain\bin\sclang-objcopy.cmd -O ihex app.elf app.hex
```

Готовый Windows-тулчейн распространяется установщиком (см. раздел выше);
приведённая команда показывает, как им пользоваться.

## Документация

- [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) — лицензии компонентов,
  исходный код и предложение исходников.
- [STAINLESSC.md](STAINLESSC.md) — полное описание языка, методов структур,
  атомарных операторов и текущих ограничений реализации.
- [STAINLESSC-DIFFERENCES.md](STAINLESSC-DIFFERENCES.md) — краткая сводка отличий от
  обычного C, примеры и команды сборки.
- [STAINLESSC-PROMPT.md](STAINLESSC-PROMPT.md) — готовый промпт для перевода
  существующего C-кода на StainlessC.
- [installer-macos/README.md](installer-macos/README.md) — сборка, упаковка и
  установка тулчейна для macOS, требования, self-test и форматирование.
- [installer/README.md](installer/README.md) — сборка Windows-установщика
  StainlessC Toolchain и состав Windows-тулчейна.
- [sclang-examples/system_timer.sclang](sclang-examples/system_timer.sclang) —
  **основной демонстрационный пример**: система программных таймеров на Timer0,
  все расширения StainlessC и подробные комментарии в одном файле.
- [sclang-examples/](sclang-examples/) — остальные примеры программ.
- [sclang-tests/](sclang-tests/) — тесты атомарных операторов и методов.
- [vscode-sclang/README.md](vscode-sclang/README.md) — расширение VS Code:
  подсветка StainlessC, языковой сервер (LSP), создание нового и пустого
  проекта, сборка одиночных файлов и проектов по `sclang.project.json`
  (ELF/HEX/BIN/LSS), пересборка, очистка, отчёт о блокирующих участках,
  прошивка через AVRDUDE, отладка через AVR-GDB и форматирование исходников.

## Состав репозитория

- `gcc/` — исходники форка GCC 16.2.0: C-фронтенд с расширениями StainlessC,
  AVR-бэкенд и остальные компоненты;
- `sclang-examples/`, `sclang-tests/` — примеры и тесты языка;
- `vscode-sclang/` — исходники расширения VS Code (версия 0.9.6; LSP,
  BIN/HEX/LSS, прошивка через AVRDUDE, отладка через AVR-GDB,
  форматирование, отчёт о блокирующих участках);
- `installer-macos/` — скрипты сборки и упаковки macOS-тулчейна, обёртки,
  `install.sh`/`uninstall.sh`, шаблоны README и лицензий;
- `installer/` — скрипты сборки установщика StainlessC Toolchain для Windows,
  исходник общей обёртки `sclang-format` и её Windows-бинари
  (синхронизированы с исходным репозиторием).

## История

История репозитория начинается с импорта релизного дерева GCC 16.2.0
(`releases/gcc-16.2.0`), поверх которого идут коммиты StainlessC. Полная
история GCC-зеркала в этот репозиторий не переносилась. macOS-порт добавлен
поверх исходного репозитория
[JobsonAndrew/StainlessC](https://github.com/JobsonAndrew/StainlessC): нативная
сборка тулчейна, установщик, адаптация расширения VS Code и документации.
Windows-часть, расширение и общие инструменты синхронизируются с исходным
репозиторием (версия 0.9.6).

## Лицензия

StainlessC — независимый форк GCC 16.2.0; он не является GNU GCC. Исходный
код форка находится в этом репозитории. Полный список компонентов, лицензий
и предложение исходников — в [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

GCC распространяется под GNU GPLv3 и совместимыми лицензиями; см. файлы
`COPYING*` в корне. AVRDUDE 8.3 распространяется под GNU GPLv2 — см.
`installer/licenses-README.txt` и файл `COPYING` в корне. AVR-GDB 17.2
распространяется под GNU GPLv3 — см. `installer/licenses-README.txt` и
`installer/vendor/gdb/README.md`. clang-format 23.1.8 распространяется под
Apache-2.0 с LLVM Exception — см. `installer/vendor/sclang-format/README.md`
и тексты лицензий в macOS-пакете (`licenses/`). GMP, MPFR, MPC и libusb
распространяются под LGPL/GPL; их тексты входят в macOS-пакет (`licenses/`) и
`installer/licenses-README.txt`. Расширение VS Code распространяется под MIT —
см. `vscode-sclang/LICENSE`.
