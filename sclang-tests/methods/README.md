# Тесты методов StainlessC

Проверяют контекстный указатель `self` и возможные конфликты имени в
StainlessC-методах. Запуск из терминала macOS/Linux (bash) или MSYS2 Bash:

```bash
bash sclang-tests/methods/run-tests.sh
```

Скрипт использует `avr-gcc` из `PATH`, а если его нет — ищет компилятор в
`$HOME/sclang-toolchain/bin` (macOS/Linux), `${SCLANG_TOOLCHAIN:-...}/bin`,
`/c/sclang-toolchain/bin` и `/c/avrgc-build/install/bin` (Windows/MSYS2).
Другой компилятор можно указать переменной `AVR_GCC`.

Проверяется:

- методы, обращающиеся к полям через `self->`;
- поле структуры с именем `self` (`self->self`);
- обычный C-идентификатор `self` вне методов;
- ошибка при явном параметре метода с именем `self`;
- ошибка при локальной переменной `self` внутри метода;
- конфликт с глобальной функцией `self` при вызове её из метода;
- отказ от старого имени приёмника `this`.
