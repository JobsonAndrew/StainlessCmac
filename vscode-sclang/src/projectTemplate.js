'use strict';

const DEFAULT_MCU = 'atmega328pb';
const DEFAULT_FCPU = '16000000UL';
const DEFAULT_SOURCE_EXTENSION = '.sclang';
const MAIN_FILE_NAME = `main${DEFAULT_SOURCE_EXTENSION}`;

function sanitizeOutputName(name) {
    const cleaned = String(name || '').trim()
        .replace(/[^A-Za-z0-9_.-]+/g, '_')
        .replace(/^[_.-]+|[_.-]+$/g, '');
    return cleaned || 'project';
}

function createManifest(options) {
    const {
        name,
        mcu = DEFAULT_MCU,
        fcpu = DEFAULT_FCPU
    } = options || {};
    return JSON.stringify({
        name: String(name || 'project'),
        mcu,
        sources: [`src/*${DEFAULT_SOURCE_EXTENSION}`],
        includeDirectories: ['src'],
        compilerFlags: [
            '-std=gnu23',
            '-funsigned-char',
            '-funsigned-bitfields',
            '-fpack-struct',
            '-fshort-enums',
            '-fno-strict-aliasing',
            '-DNDEBUG',
            `-DF_CPU=${fcpu}`,
            '-ffunction-sections',
            '-fdata-sections'
        ],
        linkerFlags: ['-mrelax', '-Wl,--gc-sections'],
        outputDirectory: 'build',
        outputName: sanitizeOutputName(name),
        generateHex: true,
        generateBin: true,
        generateLss: true
    }, null, 2) + '\n';
}

function createMainSource() {
    return `#include <avr/io.h>
#include <util/delay.h>

typedef struct Blink_t {
    volatile uint8_t *port;
    volatile uint8_t *ddr;
    uint8_t mask;

    void init(void);
    void toggle(void);
} Blink_t;

void Blink_t::init(void)
{
    *self->ddr |= self->mask;
}

void Blink_t::toggle(void)
{
    *self->port ^= self->mask;
}

int main(void)
{
    Blink_t led = { &PORTB, &DDRB, _BV(PB0) };

    led.init();

    for (;;) {
        led.toggle();
        _delay_ms(500);
    }
}
`;
}

function createEmptyMainSource() {
    return `#include <avr/io.h>
#include <stdint.h>

int main(void)
{
    return 0;
}
`;
}

function createReadme(options) {
    const {
        name,
        mcu = DEFAULT_MCU,
        fcpu = DEFAULT_FCPU
    } = options || {};
    return [
        `# ${name}`,
        '',
        `AVR8 StainlessC project for \`${mcu}\` (F_CPU = \`${fcpu}\`).`,
        '',
        '## Build',
        '',
        '- Open this folder in VS Code.',
        '- Run **StainlessC: Build Project** (`Ctrl+Alt+Shift+B`) or click **Project** in the status bar.',
        '- Run **StainlessC: Rebuild Firmware** (`Ctrl+Alt+R`) for a clean rebuild.',
        '- The output is written to `build/` (`.elf`, `.hex`, `.bin` and `.lss`).',
        '',
        '## Flash',
        '',
        '- Connect a programmer (USBasp, Arduino as ISP, AVRISP mkII, ...).',
        '- Run **StainlessC: Build and Flash** (`Ctrl+Alt+U`) or **StainlessC: Flash HEX** (`Ctrl+Alt+Shift+U`).',
        '- Choose the programmer on first use. For a serial bootloader, also set the port',
        '  (for example `/dev/cu.usbserial-0001` on macOS or `COM3` on Windows) and the',
        '  baud rate (for example `115200`).',
        '',
        '## Debug',
        '',
        '1. Press `Ctrl+Alt+D` (**StainlessC: Run in AVR-GDB Simulator**), or run',
        '   **StainlessC: Build Debug File** and start a `sclang` launch configuration.',
        '2. Use the AVR-GDB simulator or a remote GDB server.',
        '',
        'The MCU and clock frequency are configured in `sclang.project.json`.',
        'If the board runs at another frequency, change `-DF_CPU=...` there.',
        ''
    ].join('\n');
}

function createGitignore() {
    return 'build/\n';
}

module.exports = {
    DEFAULT_MCU,
    DEFAULT_FCPU,
    DEFAULT_SOURCE_EXTENSION,
    MAIN_FILE_NAME,
    sanitizeOutputName,
    createManifest,
    createMainSource,
    createEmptyMainSource,
    createReadme,
    createGitignore
};
