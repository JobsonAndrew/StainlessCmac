# Тесты атомарных операторов StainlessC

Тесты требуют StainlessC-тулчейн для AVR (GCC с включёнными атомарными
операторами). Запуск из терминала macOS/Linux (bash) или MSYS2 Bash:

```bash
bash sclang-tests/atomic/run-tests.sh
```

Скрипт использует `avr-gcc` из `PATH`, а если его нет — ищет компилятор в
`$HOME/sclang-toolchain/bin` (macOS/Linux), `${SCLANG_TOOLCHAIN:-...}/bin`,
`/c/sclang-toolchain/bin` и `/c/avrgc-build/install/bin` (Windows/MSYS2).
Другой компилятор можно указать переменной `AVR_GCC`.

Проверяется:

- сборка `ok.scl` и `critical.scl`;
- наличие последовательностей сохранения/восстановления `SREG`;
- вычисление RHS до запрета прерываний;
- ошибки для неподходящих типов, bit-field, не-lvalue и меток/`case`
  внутри `@critical`;
- предупреждение `-Wsclang-atomic-size` и его отключение
  `-Wno-sclang-atomic-size`;
- отказ от нового синтаксиса при `-fno-sclang`.
