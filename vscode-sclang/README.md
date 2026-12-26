# StainlessC для VS Code

Расширение для языка **StainlessC** (кодовое имя — **StainlessClang**):
подсветка кода, языковой сервер (LSP), сборка, прошивка и отладка программ под
AVR8-микроконтроллеры прямо из редактора.

Отдельная утилита **StainlessC: Blocking Report** измеряет минимальную и
максимальную задержку критических блоков — сгенерированных участков атомарных
операторов и `@critical` — и выводит отчёт в канал **StainlessC**.

Для совместимости сохранены префикс `sclang` и старые идентификаторы: ID
расширения `sclang.sclang`, настройки `sclang.*`, `sclang.project.json`, флаг
`-fsclang`. Основное расширение файлов — `.sclang`; `.scl` поддерживается для
совместимости. Каталог тулчейна по умолчанию — `~/sclang-toolchain` на macOS
и `C:\sclang-toolchain` на Windows.

## Возможности

- Языковой режим **StainlessC** для файлов `.sclang` (основное расширение) и
  `.scl` (совместимость). В нём доступны стандартная C-подсветка, контекстный
  указатель `self`, объявления/вызовы методов вида `Point::sum(...)` и
  атомарные операторы `:=`, `@`, `@=`, `@op=` и `@critical`.
- Дополнительная подсветка StainlessC-конструкций (`self->`, `Type::method`,
  `:=`, `@=`, `@op=`, `@`, `@critical`) в обычных файлах `.c` и `.cpp` без
  смены языкового режима. В C/C++-файлах `self` подсвечивается только как
  `self->`, чтобы не затрагивать обычные идентификаторы `self`.
- **Создание проекта с нуля.** Команда **StainlessC: Create New Project** создаёт
  `sclang.project.json`, `src/main.sclang`, `README.md` и `.gitignore`.
- **Создание пустого проекта.** Команда
  **StainlessC: Create Empty Project** создаёт ту же структуру проекта, что и
  **Create New Project**, но `src/main.sclang` содержит только необходимые
  `#include` и базовый `main`.
- **Языковой сервер (LSP)** для файлов `.sclang` и `.scl`:
  - диагностика ошибок и предупреждений настоящим `avr-gcc -fsyntax-only`;
  - дополнение после `self->`, `объект.` и `объект->` (поля и методы структуры);
  - подсказки при наведении, переход к определению поля, метода, функции,
    глобальной переменной и типа;
  - символы документа и поиск символов по проекту.
- **Отладка через AVR-GDB** (DAP):
  - AVR-GDB 17.2 входит в тулчейн 0.9.6; также поддерживается внешний
    `avr-gdb` (`avr-gdb.exe` на Windows);
  - встроенный симулятор GDB (`target sim`) или удалённый GDB-сервер
    (`target remote host:port`);
  - точки останова, условные точки останова, шаг с заходом/выходом/обходом,
    стек, локальные переменные, вычисление выражений;
  - команда **StainlessC: Build Debug File** собирает отладочный ELF
    (`-O0 -g -gdwarf-4`) для текущего файла или проекта;
  - команда **StainlessC: Run in AVR-GDB Simulator** собирает отладочный ELF
    и сразу запускает симулятор.
- **Прошивка через AVRDUDE**:
  - **StainlessC: Build and Flash** собирает свежий HEX и прошивает контроллер;
  - **StainlessC: Flash HEX** прошивает уже собранный HEX без сборки;
  - программатор выбирается при первом запуске или командой
    **StainlessC: Select Programmer**;
  - поддерживаются USBasp, Arduino as ISP, AVRISP mkII, STK500v2,
    USBtinyISP, Bus Pirate, Atmel-ICE и произвольные идентификаторы AVRDUDE.
- Команда **StainlessC: Build Active File**:
  - компилирует текущий `.c`/`.sclang`/`.scl` файл;
  - собирает `.elf`, `.hex`, `.bin` и `.lss` (`.hex`, `.bin` и `.lss`
    управляются настройками `sclang.generateHex`, `sclang.generateBin` и
    `sclang.generateLss`);
  - показывает ошибки и предупреждения компилятора в панели **Problems**;
  - пишет вывод сборки в канал **StainlessC**.
- Команда **StainlessC: Build Project** для многопроектной сборки:
  - читает манифест `sclang.project.json`;
  - компилирует все исходники из манифеста и линкует их в один `.elf`;
  - по умолчанию создаёт `.hex`, `.bin` и `.lss`;
  - ошибки компиляции всех файлов попадают в **Problems**.
- Команда **StainlessC: Rebuild Firmware** удаляет ELF/HEX/BIN/LSS (и каталог
  `obj` проекта) и заново собирает прошивку; для проекта используется
  `sclang.project.json`, иначе текущий файл. Команда доступна в заголовке
  редактора, строке состояния, контекстном меню и по `Ctrl+Alt+R`.
- Выбор микроконтроллера из списка всех AVR8-устройств, поддерживаемых
  компилятором. По умолчанию выбран `atmega328pb`.
- Кнопки в строке состояния: текущий МК, **Flash**, **Build**, **Clear**,
  **Rebuild** и **Project** (последняя появляется, когда найден `sclang.project.json`).
- Быстрый запуск сборки одиночного файла: `Ctrl+Alt+B`, кнопка `▶` в
  заголовке файла `.sclang`, контекстное меню проводника или палитра команд.
- Быстрый запуск сборки проекта: `Ctrl+Alt+Shift+B`, кнопка `$(rocket)` в
  заголовке редактора, кнопка **Project** в строке состояния или палитра
  команд.
- Быстрый запуск пересборки: `Ctrl+Alt+R`, кнопка `$(refresh)` в заголовке
  редактора, кнопка **Rebuild** в строке состояния, контекстное меню или
  палитра команд.
- **Отчёт о блокирующих участках.** Команда **StainlessC: Blocking Report**
  анализирует все сгенерированные участки атомарных операторов и `@critical`,
  выводит табличный отчёт с минимальным и максимальным размером и добавочной
  задержкой прерываний, учитывает ветвления, помечает вложенные участки и
  вызовы функций, а для циклов считает максимум неограниченным. `F_CPU` берётся
  из `-DF_CPU=...` в настройках или манифесте, иначе используется 16 МГц.
- Быстрый запуск прошивки: кнопка `⚡` в заголовке файла `.sclang`, кнопка
  **Flash** в строке состояния, контекстное меню или палитра команд.
- Команда **StainlessC: Clear Build Output** удаляет `.elf`/`.hex`/`.bin`/`.lss`
  текущего файла; если найден `sclang.project.json`, удаляются выходные файлы
  проекта и каталог `obj`. Команда доступна кнопкой **Clear** в строке
  состояния, в заголовке редактора и в контекстных меню.
- **Форматирование исходников** через `sclang-format` из тулчейна: стандартное
  **Format Document** для `.sclang`/`.scl`, отдельная команда
  **StainlessC: Format Document** для `.sclang`/`.scl` и `.c`/`.cpp`
  (клавиши `Ctrl+Alt+F`, на macOS `Control+Option+F`), а также форматирование
  при сохранении (`editor.formatOnSave`).

## Горячие клавиши

На macOS `Ctrl+Alt` соответствует `Control+Option`.

| Действие | Комбинация | Команда |
|---|---|---|
| Собрать текущий файл | `Ctrl+Alt+B` | StainlessC: Build Active File |
| Собрать проект | `Ctrl+Alt+Shift+B` | StainlessC: Build Project |
| Пересобрать прошивку (clean + build) | `Ctrl+Alt+R` | StainlessC: Rebuild Firmware |
| Запустить симулятор (debug build + launch) | `Ctrl+Alt+D` | StainlessC: Run in AVR-GDB Simulator |
| Пересобрать и прошить | `Ctrl+Alt+U` | StainlessC: Build and Flash |
| Прошить уже собранный HEX | `Ctrl+Alt+Shift+U` | StainlessC: Flash HEX |
| Отформатировать файл | `Ctrl+Alt+F` | StainlessC: Format Document |

Команда **Rebuild Firmware** сама определяет проект по `sclang.project.json`.
Если файл не входит в проект, она очищает и пересобирает только его.
Стандартное **Format Document** для `.sclang`/`.scl` также доступно на
`Shift+Option+F` (macOS) или `Shift+Alt+F` (Windows/Linux).

## Требования

- VS Code 1.85 или новее.
- Собранный StainlessC AVR8-тулчейн. На Windows он устанавливается в
  `C:\sclang-toolchain` установщиком из этого репозитория, на macOS — в
  `~/sclang-toolchain` пакетом из репозитория
  [StainlessCmac](https://github.com/JobsonAndrew/StainlessCmac). Пустое значение настройки
  `sclang.toolchainPath` означает этот каталог по умолчанию; `~` и `~/...`
  раскрываются. Компилятор тулчейна — StainlessC, независимый форк GCC 16.2.0;
  лицензии и исходники описаны в `THIRD-PARTY-NOTICES.md`:
  - компилятор: `~/sclang-toolchain/bin/avr-gcc` (macOS) или
    `C:\sclang-toolchain\bin\avr-gcc.exe` (Windows);
  - `avr-objcopy` и `avr-objdump` находятся там же.
- На Windows для работы тулчейна используется runtime MSYS2
  (`C:\msys64\usr\bin`). Путь можно изменить в настройке
  `sclang.msys2BinPath`. На macOS MSYS2 не нужна.
- AVR-GDB 17.2 входит в тулчейн 0.9.6 (`bin/avr-gdb` на macOS,
  `bin\avr-gdb.exe` на Windows). Расширение также ищет внешний GDB в Atmel
  Studio, Microchip XC8, `PATH` и в каталоге тулчейна. Путь можно явно задать
  в настройке `sclang.gdbPath` или в поле `gdbPath` конфигурации запуска.
- Для прошивки используется AVRDUDE 8.3 из тулчейна (`bin/avrdude` и
  `avrdude.conf` на macOS, `bin\avrdude.exe` на Windows). Путь можно задать в
  `sclang.avrdudePath`. Также понадобится подключённый программатор или
  загрузчик.
- Тулчейн для отладки и прошивки рекомендуется ставить из пакета версии 0.9.6
  или новее: он включает AVRDUDE 8.3 и AVR-GDB 17.2, а из `libgcc.a` в нём
  удалена DWARF5-отладочная информация, поэтому отладка совместима и со старым
  GDB 7.8 из Atmel Studio/Microchip XC8. Отладочная сборка использует
  `-gdwarf-4` (при желании можно заменить на `-gdwarf-2`).
- Для форматирования нужен `sclang-format` в `bin` тулчейна. Он входит в
  Windows-тулчейн 0.9.6 из этого репозитория и в macOS-тулчейн из
  [StainlessCmac](https://github.com/JobsonAndrew/StainlessCmac).

## Установка

Установить собранный `.vsix` из каталога расширения:

```bash
code --install-extension ./StainlessC-0.9.6.vsix
```

(В Windows PowerShell: `code --install-extension .\StainlessC-0.9.6.vsix`.)
Либо открыть VS Code → Extensions → `...` → **Install from VSIX...**.

Установщик тулчейна может поставить расширение сам. На macOS это делает
`install.sh` из пакета, на Windows — установщик (галочка **«Установить
расширение StainlessC для VS Code»** на странице дополнительных задач, если
найден CLI `code.cmd`). Если VS Code не найден или галочка снята, VSIX
остаётся в `<установка>/extension/StainlessC.vsix` (на Windows — с обратными
слешами) — его можно установить вручную командой выше. Текущий установщик
тулчейна 0.9.6 ставит расширение версии 0.9.6.

## Создание проекта с нуля

Команда **StainlessC: Create New Project** создаёт полный проект:

1. выберите родительский каталог;
2. введите имя проекта;
3. расширение создаст:

```text
<проект>/
  sclang.project.json
  src/main.sclang
  README.md
  .gitignore
```

В `sclang.project.json` подставляются текущий МК из `sclang.mcu` (по умолчанию
`atmega328pb`), `-DF_CPU=16000000UL` и флаги `generateHex`, `generateBin` и
`generateLss` (все включены). `src/main.sclang` содержит мигание
`PB0` через StainlessC-методы. После создания можно открыть проект, собрать его
командой **Build Project** и прошить через **Build and Flash**.

Команда **StainlessC: Create Empty Project** создаёт ту же структуру, что и
**Create New Project**:

```text
<проект>/
  sclang.project.json
  src/main.sclang
  README.md
  .gitignore
```

Отличие только в содержимом `src/main.sclang`: вместо демонстрационного
`Blink_t` остаются необходимые include и базовый `main`:

```c
#include <avr/io.h>
#include <stdint.h>

int main(void)
{
    return 0;
}
```

Манифест, README и `.gitignore` создаются теми же функциями, что и в полном
проекте, поэтому пустой проект собирается через **Build Project**.

## Сборка одиночного файла

1. Откройте файл `.sclang`, `.scl` или `.c`.
2. Нажмите `Ctrl+Alt+B`, кнопку `▶` в строке состояния или выполните команду
   **StainlessC: Build Active File**.
3. Результат появится в каталоге `build` рядом с исходником:
   - `имя.elf`;
   - `имя.hex` (если включена настройка `sclang.generateHex`);
   - `имя.bin` (если включена настройка `sclang.generateBin`);
   - `имя.lss` (если включена настройка `sclang.generateLss`) — листинг с
     дизассемблированием ELF.

Например, для `blink328pb.sclang` с МК `atmega328pb` появятся
`build/blink328pb.elf`, `build/blink328pb.hex`, `build/blink328pb.bin` и
`build/blink328pb.lss`.

Расширение передаёт компилятору опцию `-x c`, поэтому файлы `.sclang` и
`.scl` компилируются как C без дополнительных настроек. Компилятор StainlessC
также распознаёт эти расширения напрямую.

## Сборка проекта

Для проекта из нескольких файлов (например, прошивки с `main.sclang` и
модулями) положите в корень проекта манифест `sclang.project.json`:

```json
{
  "name": "msphoenix",
  "mcu": "atmega328pb",
  "sources": [
    "msphoenix/*.sclang"
  ],
  "includeDirectories": [
    "msphoenix"
  ],
  "compilerFlags": [
    "-std=gnu23",
    "-funsigned-char",
    "-funsigned-bitfields",
    "-fpack-struct",
    "-fshort-enums",
    "-fno-strict-aliasing",
    "-DNDEBUG",
    "-ffunction-sections",
    "-fdata-sections"
  ],
  "linkerFlags": [
    "-mrelax",
    "-Wl,--gc-sections"
  ],
  "outputDirectory": "build",
  "outputName": "msphoenix",
  "generateHex": true,
  "generateBin": true,
  "generateLss": true
}
```

Затем откройте любой файл проекта и выполните **StainlessC: Build Project**
(`Ctrl+Alt+Shift+B`, кнопка `$(rocket)` в заголовке, кнопка **Project** в
строке состояния или палитра команд). Расширение:

1. найдёт `sclang.project.json`, поднимаясь от открытого файла (или от
   корня workspace) вверх;
2. развернёт шаблоны `sources` относительно каталога манифеста;
3. скомпилирует каждый исходник в `<outputDirectory>/obj/...` с флагами
   `compilerFlags`;
4. слинкует объектные файлы с флагами `linkerFlags` в
   `<outputDirectory>/<outputName>.elf`;
5. при `generateHex` создаст `<outputName>.hex`;
6. при `generateBin` создаст `<outputName>.bin`;
7. при `generateLss` создаст `<outputName>.lss` с дизассемблированием ELF.

### Поля манифеста

| Поле | Обязательное | Описание |
|---|---|---|
| `sources` | да | Массив шаблонов исходников относительно каталога манифеста. Поддерживаются `*`, `?` и `**`. Каждый шаблон должен совпасть хотя бы с одним файлом. |
| `name` | нет | Имя проекта для сообщений. По умолчанию — имя каталога манифеста. |
| `mcu` | нет | МК для `-mmcu=`. Если не задан, берётся настройка `sclang.mcu`. |
| `optimization` | нет | Флаг оптимизации. Если не задан, берётся настройка `sclang.optimization`. |
| `includeDirectories` | нет | Каталоги для `-I` относительно каталога манифеста. |
| `compilerFlags` | нет | Дополнительные флаги компиляции (передаются после настроечных). |
| `linkerFlags` | нет | Флаги компоновки (`-mrelax`, `-Wl,--gc-sections`, ...). |
| `outputDirectory` | нет | Каталог результатов. Если не задан, берётся настройка `sclang.outputDirectory`. |
| `outputName` | нет | Имя итогового `.elf`/`.hex`/`.bin`/`.lss` без расширения. По умолчанию — `name`. |
| `generateHex` | нет | Создавать ли HEX. Если не задан, берётся настройка `sclang.generateHex`. |
| `generateBin` | нет | Создавать ли BIN. Если не задан, берётся настройка `sclang.generateBin`. |
| `generateLss` | нет | Создавать ли LSS. Если не задан, берётся настройка `sclang.generateLss`. |

Пути `sources`, `includeDirectories` и `outputDirectory` считаются от
каталога манифеста; для `outputDirectory` также поддерживаются
`${workspaceFolder}` и `${fileDirname}`.

## Отчёт о блокирующих участках

Команда **StainlessC: Blocking Report** (палитра команд) анализирует текущий
проект (`sclang.project.json`) или, если проект не найден, текущий файл
`.sclang`/`.scl`/`.c`. Она компилирует исходники в ассемблер с `-g1`, находит
все сгенерированные последовательности `in ...,__SREG__; cli` …
`out __SREG__,...` для атомарных операторов и `@critical` и печатает табличный
отчёт в канал **StainlessC**.

Каждый участок — строка таблицы с колонками `#`, `Location`, `Function`,
`Scope`, `Size, B`, `Delay, cycles`, `Delay, time` и `Notes`:

- `Scope` — `outer` или `nested`; вложенный участок входит в путь внешнего;
- `Size, B` — минимальный и максимальный размер в байтах (от `in SREG` до
  соответствующего `out SREG`);
- `Delay, cycles` и `Delay, time` — минимальная и максимальная задержка в
  тактах и времени (от завершения `cli` до соответствующего `out SREG`);
- `Notes` — предупреждения `calls` (тела вызываемых функций не учитываются),
  `unknown`, `loop` (максимум не ограничен) и `incomplete` (неизвестный переход).

В сводной таблице отдельно показаны все участки и только внешние (`outermost
(added delay)`): для оценки добавочной задержки прерываний следует использовать
строку внешних участков. Пути к исходникам показываются относительно каталога
проекта (или текущего каталога), если файл находится внутри него. `F_CPU`
берётся из последнего эффективного `-DF_CPU=...` в настройках
`sclang.extraCompilerFlags` и `compilerFlags` манифеста; если его нет,
используется 16 МГц.

Функции-векторы прерываний подписываются именем вектора из AVR-LibC, например
`__vector_16 (TIMER0_OVF_vect)`. Имена берутся из заголовков выбранного МК; если
их не удалось получить, подпись не добавляется.

Ограничения: анализ выполняется по ассемблеру до компоновки (релаксация
переходов линкером не учитывается), такты считаются по классической таблице
AVR8 (ATmega328P/328PB; для AVRxt/XMEGA возможны отличия), а тела вызываемых
функций не раскрываются. Вложенность определяется внутри функции; вызовы в
другие функции не считаются вложенностью.

## Форматирование

Расширение использует команду `sclang-format` из тулчейна. Она основана на
clang-format 23.1.8, но корректно сохраняет операторы StainlessC `:=`, `@`,
`@=`, `@op=`, `@critical` и методы структур.

- Для файлов `.sclang`/`.scl` зарегистрирован провайдер форматирования:
  работает стандартное **Format Document** (`Shift+Option+F` на macOS,
  `Shift+Alt+F` на Windows/Linux), **Format on Save** (настройка VS Code
  `editor.formatOnSave`) и пункт контекстного меню.
- Команда **StainlessC: Format Document** в палитре команд форматирует
  текущий `.sclang`/`.scl`/`.c`/`.cpp` файл через `sclang-format` даже в том
  случае, когда стандартный форматтер для C/C++ не настроен. Она назначена на
  `Ctrl+Alt+F` (`Control+Option+F` на macOS).
- Стиль берётся из проектного `.clang-format` / `_clang-format` (поиск идёт
  от каталога файла вверх) или из стиля по умолчанию в тулчейне
  `share/sclang-format/.clang-format`.
- Ошибки форматирования выводятся в канал **StainlessC**. Если команда
  `sclang-format` не найдена, проверьте `sclang.toolchainPath` и обновите
  тулчейн.

Форматирование доступно в Windows-тулчейне 0.9.6 из этого репозитория и в
macOS-тулчейне из [StainlessCmac](https://github.com/JobsonAndrew/StainlessCmac).
Для него в `bin` должна быть команда `sclang-format`.

## Прошивка контроллера

**StainlessC: Build and Flash** (`Ctrl+Alt+U`) собирает свежий HEX для
текущего файла или проекта (даже если настройка `sclang.generateHex` выключена)
и запускает AVRDUDE. Команда доступна через кнопку `⚡` в заголовке `.sclang`,
кнопку **Flash** в строке состояния, контекстное меню и палитру команд.

**StainlessC: Flash HEX** (`Ctrl+Alt+Shift+U`) прошивает уже существующий HEX без
повторной сборки.
Если сборка не удалась или HEX не обновился, **Build and Flash** не будет
прошивать старый файл.

При первом запуске расширение попросит выбрать программатор и сохранит выбор
в настройке `sclang.programmer`. Повторно выбрать программатор можно командой
**StainlessC: Select Programmer**. Для последовательных программаторов
потребуется порт (например, `/dev/cu.usbserial-0001` на macOS или `COM3` на Windows); он сохраняется в
`sclang.programmerPort`. Скорость для последовательных программаторов можно
задать в `sclang.baudRate`.

Примеры:

- USBasp: `sclang.programmer = usbasp`, порт не нужен;
- Arduino as ISP или загрузчик Arduino: `sclang.programmer = arduino`,
  `sclang.programmerPort = /dev/cu.usbserial-0001` (macOS) или `COM3` (Windows), при необходимости
  `sclang.baudRate = 115200`;
- AVRISP mkII: `sclang.programmer = avrispmkII`.

Расширение вызывает AVRDUDE с параметрами:

```text
-p <part> -c <programmer> [-P <port>] [-b <baud>] -U flash:w:<hex>:i
```

Имя `<part>` выводится из `sclang.mcu` (например,
`atmega328pb` → `m328pb`); переопределить его можно настройкой
`sclang.avrdudePart`. Дополнительные аргументы AVRDUDE (например, `-B 8`)
передаются через `sclang.avrdudeExtraArgs`. Если рядом с `avrdude`
найден `avrdude.conf`, расширение передаёт его через `-C`. На macOS порт можно найти командой `ls /dev/cu.*`.

## Языковой сервер (LSP)

Языковой сервер запускается автоматически при открытии файла `.sclang` или
`.scl`. Он индексирует исходники проекта (по `sclang.project.json`) или
файлы каталога открытого документа и использует настоящий компилятор StainlessC
для диагностики.

- **Диагностика.** `avr-gcc -fsyntax-only` запускается с МК, оптимизацией,
  `includeDirectories` и флагами из манифеста или настроек. Ошибки и
  предупреждения попадают в **Problems**. Диагностика пересчитывается после
  изменения документа с небольшой задержкой.
- **Дополнение.** После `self->`, `CFG.` или `CFG->` предлагаются поля и
  методы соответствующей структуры. В обычном контексте доступны глобальные
  переменные, функции, макросы, имена структур и ключевые слова.
- **Hover и переход к определению.** Работают для полей, методов (включая
  вызовы `self->method()`), функций, глобальных переменных, макросов и типов.
- **Символы.** `Ctrl+Shift+O` показывает структуры, поля, методы, функции,
  глобальные переменные и макросы текущего файла. Поиск символов по проекту
  доступен через `Ctrl+T`.
- Сервер не требует настройки: он берёт путь к тулчейну из
  `sclang.toolchainPath`. Если тулчейн не найден, навигация и дополнение
  продолжают работать по данным индексации, а диагностика отключается.

## Отладка

> Для запуска отладки и симулятора рабочая папка должна быть доверенной
> (**Workspace Trust**). В Restricted Mode VS Code блокирует debug-сессии,
> даже если компиляция и прошивка работают. Если команда сообщает, что
> workspace не доверен, нажмите **Manage Workspace Trust** и доверьте папку
> (или выполните команду **Workspaces: Manage Workspace Trust**).

Для быстрого запуска нажмите `Ctrl+Alt+D` или выполните **StainlessC: Run in
AVR-GDB Simulator**. Команда сначала собирает отладочный ELF текущего файла
или проекта, затем запускает сессию AVR-GDB с `target simulator`.

### Отладочная сборка

Выполните **StainlessC: Build Debug File**. Команда:

- для одиночного файла собирает
  `build/<имя>-debug.elf` с флагами `-O0 -g -gdwarf-4`;
- если файл входит в проект с `sclang.project.json`, собирает отладочный ELF
  проекта: `<outputDirectory>/<outputName>-debug.elf`.

Для сборки используется тот же тулчейн и те же настройки, что и для обычной
сборки; уровень оптимизации для отладочной сборки принудительно равен `-O0`,
а HEX и BIN не создаются.

### Конфигурация запуска

В VS Code откройте **Run and Debug** → **create a launch.json file** →
**StainlessC AVR-GDB**. Расширение предлагает два шаблона:

```json
{
  "type": "sclang",
  "request": "launch",
  "name": "StainlessC: AVR-GDB Simulator",
  "program": "${fileDirname}/build/${fileBasenameNoExtension}-debug.elf",
  "target": "simulator",
  "stopAtEntry": true
}
```

```json
{
  "type": "sclang",
  "request": "launch",
  "name": "StainlessC: AVR-GDB Remote",
  "program": "${workspaceFolder}/build/msphoenix-debug.elf",
  "target": "remote",
  "remote": "localhost:1234",
  "stopAtEntry": true
}
```

Если поле `program` не указано, расширение подставит отладочный ELF текущего
файла (или проекта). Для проекта укажите путь к `<outputName>-debug.elf`.

Дополнительные поля: `gdbPath` — путь к `avr-gdb` (`avr-gdb.exe` на Windows); `load` — загружать ли
ELF в цель (по умолчанию `true` для симулятора и `false` для remote);
`additionalGdbCommands` — массив дополнительных MI-команд.

В тулчейне 0.9.6 используется AVR-GDB 17.2 (с поддержкой симулятора).
Отладочная сборка создаёт `-gdwarf-4`, поэтому совместима и с новым GDB, и
со старым GDB 7.8 из Atmel Studio/Microchip XC8 (при условии, что в
`libgcc.a` нет DWARF5-отладочной информации — в тулчейне из установщика это
уже сделано). Если нужен внешний GDB, укажите его в `sclang.gdbPath`.

### Возможности отладчика

- точки останова и условные точки останова;
- `continue`, `pause`, `next`, `step in`, `step out`;
- стек вызовов, локальные переменные и вычисление выражений (Watch, Hover,
  Debug Console). Поля структур доступны через выражения вида
  `counter.value` или `CFG.css_pos`;
- встроенный симулятор GDB и удалённые цели через `target remote`.

Ограничения: симулятор GDB моделирует ядро AVR, но не периферию (таймеры,
USART, АЦП, прерывания), поэтому прошивку с активной периферией лучше
отлаживать на реальном железе или через удалённый GDB-сервер. В области
**Variables** локальные переменные показываются как простые значения; поля
структур смотрите через Watch/Evaluate.

## Настройки

| Настройка | По умолчанию | Описание |
|---|---|---|
| `sclang.toolchainPath` | `""` → `~/sclang-toolchain` (macOS) / `C:\sclang-toolchain` (Windows) | Корень StainlessC AVR-тулчейна. Поддерживается `~`. |
| `sclang.msys2BinPath` | `C:\msys64\usr\bin` | Каталог DLL/runtime MSYS2 для Windows; на macOS игнорируется. |
| `sclang.mcu` | `atmega328pb` | Микроконтроллер для `-mmcu=`. |
| `sclang.optimization` | `-Os` | Уровень оптимизации. |
| `sclang.extraCompilerFlags` | `[]` | Дополнительные флаги, например `-DF_CPU=16000000UL`. |
| `sclang.outputDirectory` | `build` | Каталог результатов. Относительный путь считается от каталога исходника (или каталога манифеста для проекта); поддерживаются `${workspaceFolder}` и `${fileDirname}`. |
| `sclang.generateHex` | `true` | Создавать ли Intel HEX вместе с ELF. |
| `sclang.generateBin` | `true` | Создавать ли сырой бинарный файл `.bin` вместе с ELF/HEX. |
| `sclang.generateLss` | `true` | Создавать ли листинг `.lss` с дизассемблированием ELF. |
| `sclang.projectFile` | `sclang.project.json` | Имя манифеста многопроектной сборки. |
| `sclang.programmer` | `""` | Программатор AVRDUDE (`-c`), например `usbasp` или `arduino`. Пусто — выбор при первом запуске. |
| `sclang.programmerPort` | `""` | Последовательный порт программатора, например `/dev/cu.usbserial-0001` (macOS) или `COM3` (Windows). Для USB-программаторов оставьте пустым. |
| `sclang.baudRate` | `""` | Скорость (`-b`) для последовательных программаторов. Пусто — значение AVRDUDE по умолчанию. |
| `sclang.avrdudePath` | `""` | Путь к `avrdude` (`avrdude.exe` на Windows). Пусто — поиск в `bin` тулчейна и `PATH`. |
| `sclang.avrdudePart` | `""` | Переопределение части AVRDUDE (`-p`). Пусто — вычисляется из `sclang.mcu`. |
| `sclang.avrdudeExtraArgs` | `[]` | Дополнительные аргументы AVRDUDE перед `-U`, например `["-B", "8"]`. |
| `sclang.gdbPath` | `""` | Путь к `avr-gdb` (`avr-gdb.exe` на Windows). Пусто — автоопределение (тулчейн, Atmel Studio/Microchip XC8 на Windows, `PATH`). |

## Заголовки AVR

Заголовки AVR-LibC находятся в `~/sclang-toolchain/avr/include` (macOS) или `C:\sclang-toolchain\avr\include` (Windows). При сборке
с `-mmcu=atmega328pb` доступны `#include <avr/io.h>`, `PORTE`, `USART1` и
другие 328PB-специфичные определения; для ATmega328PB установлены
`crtatmega328pb.o` и `libatmega328pb.a`.

## Ограничения

- **Build Active File** рассчитан на одиночный исходный файл (скетч).
  Для многопроектной сборки используйте **Build Project** и
  `sclang.project.json`.
- Прошивка выполняется через AVRDUDE и требует подключённого программатора
  или загрузчика. Расширение не проверяет наличие программатора заранее:
  ошибки AVRDUDE выводятся в канал **StainlessC**.
- Отладка использует AVR-GDB из тулчейна (или внешний, указанный в
  `sclang.gdbPath`); его симулятор не моделирует периферию AVR. Для отладки
  прошивки на реальном железе нужен внешний GDB-сервер/отладчик.
- Языковой сервер StainlessC не заменяет полноценный IntelliSense C/C++: он
  индексирует StainlessC-структуры, методы, функции, глобальные переменные и
  макросы, но не стандартную библиотеку AVR-LibC. Для файлов `.c` и `.h`
  используется стандартный C/C++-режим с дополнительной StainlessC-подсветкой.

## Лицензия

MIT. В расширении используется модифицированная C-грамматика из встроенного
расширения `cpp` Visual Studio Code; подробности в файле `NOTICE.md`.

Компилятор StainlessC — независимый форк GCC 16.2.0 (GPLv3+ с GCC Runtime
Library Exception), не GNU GCC. Сведения о лицензиях, исходниках и их
предложении — в `THIRD-PARTY-NOTICES.md` в репозитории StainlessC.
