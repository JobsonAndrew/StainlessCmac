'use strict';

const fs = require('fs');
const path = require('path');
const compiler = require('./compiler');

const PROGRAMMERS = [
    { value: 'usbasp', description: 'USBasp (USB)', serial: false },
    { value: 'arduino', description: 'Arduino as ISP / STK500 (serial)', serial: true },
    { value: 'avrispmkII', description: 'AVRISP mkII (USB)', serial: false },
    { value: 'avrisp', description: 'AVRISP / AVRISP mkI (serial)', serial: true },
    { value: 'stk500v2', description: 'STK500v2 (serial)', serial: true },
    { value: 'usbtiny', description: 'USBtinyISP (USB)', serial: false },
    { value: 'buspirate', description: 'Bus Pirate (serial)', serial: true },
    { value: 'atmelice_isp', description: 'Atmel-ICE ISP (USB)', serial: false },
    { value: 'urclock', description: 'Bootloader urclock (serial)', serial: true }
];

const SERIAL_PROGRAMMERS = new Set(
    PROGRAMMERS.filter(programmer => programmer.serial).map(programmer => programmer.value)
);

function avrdudePartForMcu(mcu) {
    const name = String(mcu || '').trim();
    if (!name) {
        return '';
    }
    const lower = name.toLowerCase();
    if (lower.startsWith('atmega')) {
        return `m${lower.slice('atmega'.length)}`;
    }
    if (lower.startsWith('attiny')) {
        return `t${lower.slice('attiny'.length)}`;
    }
    return lower;
}

function getEnvironmentPath(environment) {
    const source = environment || process.env;
    const key = Object.keys(source).find(name => name.toLowerCase() === 'path') || 'PATH';
    return String(source[key] || '');
}

function findAvrdudePath(configuredPath, toolchainPath, environment) {
    const explicit = String(configuredPath || '').trim();
    if (explicit) {
        return explicit;
    }
    const toolchain = compiler.resolveToolchainPath(toolchainPath);
    if (toolchain) {
        const names = process.platform === 'win32'
            ? ['avrdude.exe', 'avrdude']
            : ['avrdude'];
        for (const name of names) {
            for (const candidate of [
                path.join(toolchain, 'bin', name),
                path.join(toolchain, name)
            ]) {
                if (fs.existsSync(candidate)) {
                    return candidate;
                }
            }
        }
    }
    const names = process.platform === 'win32'
        ? ['avrdude.exe', 'avrdude']
        : ['avrdude'];
    for (const directory of getEnvironmentPath(environment).split(path.delimiter)) {
        if (!directory) {
            continue;
        }
        for (const name of names) {
            const candidate = path.join(directory, name);
            if (fs.existsSync(candidate)) {
                return candidate;
            }
        }
    }
    return undefined;
}

function findAvrdudeConfig(avrdudePath) {
    if (!avrdudePath) {
        return undefined;
    }
    const candidate = path.join(path.dirname(avrdudePath), 'avrdude.conf');
    return fs.existsSync(candidate) ? candidate : undefined;
}

function buildAvrdudeArguments(options) {
    const {
        avrdudePath,
        programmer,
        port,
        baudRate,
        mcu,
        part,
        hexPath,
        extraArgs
    } = options || {};
    if (!programmer) {
        throw new Error('AVRDUDE programmer is not specified.');
    }
    if (!hexPath) {
        throw new Error('HEX file path is not specified.');
    }
    const targetPart = String(part || '').trim() || avrdudePartForMcu(mcu);
    if (!targetPart) {
        throw new Error('AVR MCU part is not specified.');
    }

    const args = [];
    const config = findAvrdudeConfig(avrdudePath);
    if (config) {
        args.push('-C', config);
    }
    args.push('-p', targetPart);
    args.push('-c', programmer);
    if (port) {
        args.push('-P', String(port));
    }
    if (baudRate) {
        args.push('-b', String(baudRate));
    }
    if (Array.isArray(extraArgs)) {
        for (const arg of extraArgs) {
            const value = String(arg);
            if (value.trim()) {
                args.push(value);
            }
        }
    }
    args.push('-U', `flash:w:${hexPath}:i`);
    return args;
}

module.exports = {
    PROGRAMMERS,
    SERIAL_PROGRAMMERS,
    avrdudePartForMcu,
    findAvrdudePath,
    findAvrdudeConfig,
    buildAvrdudeArguments
};
