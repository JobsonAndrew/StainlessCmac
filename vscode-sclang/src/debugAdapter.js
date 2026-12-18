'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const compiler = require('./compiler');
const {
    DebugSession,
    InitializedEvent,
    TerminatedEvent,
    StoppedEvent,
    OutputEvent,
    Thread,
    StackFrame,
    Source,
    Scope,
    Breakpoint,
    ExitedEvent
} = require('@vscode/debugadapter');
const { MiClient } = require('./mi');

function quoteMi(value) {
    return '"' + String(value)
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\n/g, '\\n') + '"';
}

function gdbPath(filePath) {
    return String(filePath).replace(/\\/g, '/');
}

function normalizeGdbPath(filePath) {
    if (!filePath) {
        return filePath;
    }
    let value = String(filePath).replace(/\\/g, '/');
    const msysDrive = /^\/([A-Za-z])\/(.*)$/.exec(value);
    if (msysDrive) {
        value = `${msysDrive[1].toUpperCase()}:/${msysDrive[2]}`;
    }
    return path.normalize(value);
}

function findGdbPath() {
    const candidates = [];
    if (process.env.SCLANG_GDB_PATH) {
        candidates.push(process.env.SCLANG_GDB_PATH);
    }
    if (process.platform === 'win32') {
        candidates.push(
            'C:\\sclang-toolchain\\bin\\avr-gdb.exe',
            'C:\\Program Files (x86)\\Atmel\\Studio\\7.0\\toolchain\\avr8\\avr8-gnu-toolchain\\bin\\avr-gdb.exe',
            'C:\\Program Files\\Atmel\\Studio\\7.0\\toolchain\\avr8\\avr8-gnu-toolchain\\bin\\avr-gdb.exe',
            'C:\\Program Files\\Microchip\\xc8\\v2.36\\avr\\bin\\avr-gdb.exe'
        );
    } else {
        candidates.push(
            path.join(compiler.defaultToolchainPath(), 'bin', 'avr-gdb'),
            path.join(os.homedir(), 'sclang-toolchain', 'bin', 'avr-gdb'),
            '/opt/homebrew/bin/avr-gdb',
            '/usr/local/bin/avr-gdb'
        );
    }
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return candidate;
        }
    }
    const executableNames = process.platform === 'win32'
        ? ['avr-gdb.exe', 'avr-gdb']
        : ['avr-gdb'];
    for (const directory of String(process.env.PATH || '').split(path.delimiter)) {
        for (const name of executableNames) {
            const candidate = path.join(directory, name);
            if (fs.existsSync(candidate)) {
                return candidate;
            }
        }
    }
    return undefined;
}

class SclangDebugSession extends DebugSession {
    constructor() {
        super();
        this.setDebuggerLinesStartAt1(true);
        this.setDebuggerColumnsStartAt1(true);

        this._mi = new MiClient();
        this._framesById = new Map();
        this._variableReferences = new Map();
        this._nextVariableReference = 1;
        this._breakpointsBySource = new Map();
        this._started = false;
        this._terminated = false;

        this._mi.on('async', record => this.onMiAsync(record));
        this._mi.on('console', text => {
            this.sendEvent(new OutputEvent(text, 'console'));
        });
        this._mi.on('log', text => {
            this.sendEvent(new OutputEvent(text, 'console'));
        });
        this._mi.on('stderr', text => {
            this.sendEvent(new OutputEvent(text, 'stderr'));
        });
        this._mi.on('error', error => {
            this.sendEvent(new OutputEvent(`AVR-GDB error: ${error.message}\n`, 'stderr'));
        });
        this._mi.on('exit', () => {
            if (!this._terminated) {
                this._terminated = true;
                this.sendEvent(new TerminatedEvent());
            }
        });
    }

    fail(response, message) {
        response.success = false;
        response.message = message;
        this.sendResponse(response);
    }

    initializeRequest(response, args) {
        response.body = response.body || {};
        response.body.supportsConfigurationDoneRequest = true;
        response.body.supportsConditionalBreakpoints = true;
        response.body.supportsEvaluateForHovers = true;
        response.body.supportsTerminateRequest = true;
        this.sendResponse(response);
        this.sendEvent(new InitializedEvent());
    }

    async launchRequest(response, args) {
        this._config = args || {};
        const programArgument = this._config.program;
        if (!programArgument) {
            this.fail(response, 'StainlessC debug: не задан program (путь к ELF).');
            return;
        }
        const program = path.resolve(
            this._config.cwd ? String(this._config.cwd) : process.cwd(),
            String(programArgument)
        );
        if (!fs.existsSync(program)) {
            this.fail(response, `StainlessC debug: ELF не найден: ${program}`);
            return;
        }
        const gdbPathValue = this._config.gdbPath || findGdbPath();
        if (!gdbPathValue) {
            this.fail(
                response,
                'StainlessC debug: avr-gdb не найден. Укажите sclang.gdbPath или gdbPath в launch.json.'
            );
            return;
        }
        const target = this._config.target || 'simulator';
        if (target !== 'simulator' && target !== 'remote') {
            this.fail(response, `StainlessC debug: неизвестный target "${target}" (simulator|remote).`);
            return;
        }
        const remote = this._config.remote || this._config.remoteAddress;
        if (target === 'remote' && !remote) {
            this.fail(response, 'StainlessC debug: для target=remote нужен remote (host:port).');
            return;
        }
        const loadProgram = this._config.load !== undefined
            ? Boolean(this._config.load)
            : target === 'simulator';

        this._program = program;
        this._gdbPath = gdbPathValue;
        this._target = target;
        this._remote = remote;
        this._stopAtEntry = this._config.stopAtEntry !== false;
        this._gdbCwd = this._config.cwd ? path.resolve(String(this._config.cwd))
            : path.dirname(program);

        this._mi.start(
            gdbPathValue,
            ['--interpreter=mi2', '--quiet', '--nx'],
            { cwd: this._gdbCwd, env: process.env }
        );

        try {
            await this._mi.sendChecked('-gdb-set pagination off');
            await this._mi.sendChecked('-gdb-set confirm off');
            try {
                await this._mi.sendChecked('-gdb-set mi-async on');
            } catch (error) {
                // Older GDB builds may not have mi-async; synchronous MI still works
                // for run/step operations.
            }
            await this._mi.sendChecked(
                `-file-exec-and-symbols ${quoteMi(gdbPath(program))}`
            );
            if (this._config.args) {
                await this._mi.sendChecked(`-exec-arguments ${this._config.args}`);
            }
            if (target === 'simulator') {
                await this._mi.sendChecked('-target-select sim');
            } else {
                await this._mi.sendChecked(`-target-select remote ${quoteMi(remote)}`);
            }
            if (loadProgram) {
                await this._mi.sendChecked('-target-download');
            }
            if (Array.isArray(this._config.additionalGdbCommands)) {
                for (const command of this._config.additionalGdbCommands) {
                    await this._mi.sendChecked(String(command));
                }
            }
        } catch (error) {
            this._mi.kill();
            this.fail(response, `StainlessC debug: ${error.message}`);
            return;
        }

        this.sendResponse(response);
    }

    async startTarget() {
        if (this._started) {
            return;
        }
        this._started = true;
        try {
            if (this._stopAtEntry) {
                try {
                    await this._mi.sendChecked('-break-insert -t main');
                } catch (error) {
                    this.sendEvent(new OutputEvent(
                        `StainlessC debug: не удалось поставить точку входа main: ${error.message}\n`,
                        'console'
                    ));
                }
            }
            await this._mi.sendChecked('-exec-run');
        } catch (error) {
            this.sendEvent(new OutputEvent(`StainlessC debug: ${error.message}\n`, 'stderr'));
            this._terminated = true;
            this.sendEvent(new TerminatedEvent());
        }
    }

    configurationDoneRequest(response, args) {
        this.sendResponse(response);
        this.startTarget().catch(error => {
            this.sendEvent(new OutputEvent(`StainlessC debug: ${error.message}\n`, 'stderr'));
        });
    }

    async setBreakPointsRequest(response, args) {
        const sourcePath = args.source && args.source.path;
        if (!sourcePath) {
            response.body = { breakpoints: [] };
            this.sendResponse(response);
            return;
        }
        const previous = this._breakpointsBySource.get(sourcePath) || [];
        for (const gdbNumber of previous) {
            try {
                await this._mi.sendChecked(`-break-delete ${gdbNumber}`);
            } catch (error) {
                // A breakpoint may already be gone after the target exited.
            }
        }

        const newNumbers = [];
        const breakpoints = [];
        for (const requested of args.breakpoints || []) {
            const location = `${gdbPath(sourcePath)}:${requested.line}`;
            const condition = requested.condition
                ? ` -c ${quoteMi(requested.condition)}`
                : '';
            try {
                const result = await this._mi.sendChecked(
                    `-break-insert -f${condition} ${quoteMi(location)}`
                );
                const raw = Array.isArray(result.results.bkpt)
                    ? result.results.bkpt[0]
                    : result.results.bkpt;
                if (!raw) {
                    throw new Error('GDB не вернул номер breakpoint.');
                }
                const gdbNumber = parseInt(raw.number, 10);
                const breakpoint = new Breakpoint(true, requested.line);
                breakpoint.setId(gdbNumber);
                breakpoint.source = { name: path.basename(sourcePath), path: sourcePath };
                breakpoints.push(breakpoint);
                newNumbers.push(gdbNumber);
            } catch (error) {
                const breakpoint = new Breakpoint(false, requested.line);
                breakpoint.message = error.message;
                breakpoints.push(breakpoint);
            }
        }
        this._breakpointsBySource.set(sourcePath, newNumbers);
        response.body = { breakpoints };
        this.sendResponse(response);
    }

    setExceptionBreakPointsRequest(response, args) {
        response.body = {};
        this.sendResponse(response);
    }

    threadsRequest(response, args) {
        response.body = {
            threads: [new Thread(1, 'main')]
        };
        this.sendResponse(response);
    }

    async stackTraceRequest(response, args) {
        try {
            const result = await this._mi.sendChecked('-stack-list-frames');
            const stack = Array.isArray(result.results.stack) ? result.results.stack : [];
            this._framesById.clear();
            const frames = [];
            for (const frame of stack) {
                const level = parseInt(frame.level, 10) || 0;
                const id = level + 1;
                const file = frame.fullname || frame.file;
                let source;
                if (file) {
                    const normalized = normalizeGdbPath(file);
                    source = new Source(path.basename(normalized), normalized);
                }
                const line = parseInt(frame.line, 10) || 0;
                // StainlessC/AVR builds can emit local labels with control
                // characters in their names (for example "L0\x01").  Strip
                // them so the call stack remains readable in the client.
                const rawName = frame.func || (frame.addr ? `0x${frame.addr}` : `frame ${level}`);
                const frameName = rawName.replace(/[\u0000-\u001f\u007f]/g, '').trim() ||
                    `frame ${level}`;
                const stackFrame = new StackFrame(
                    id,
                    frameName,
                    source,
                    line,
                    0
                );
                if (frame.addr) {
                    stackFrame.instructionPointerReference = frame.addr;
                }
                this._framesById.set(id, { level });
                frames.push(stackFrame);
            }
            const start = typeof args.startFrame === 'number' ? args.startFrame : 0;
            const levels = typeof args.levels === 'number' ? args.levels : frames.length;
            response.body = {
                stackFrames: frames.slice(start, start + levels),
                totalFrames: frames.length
            };
            this.sendResponse(response);
        } catch (error) {
            this.fail(response, error.message);
        }
    }

    scopesRequest(response, args) {
        const frame = this._framesById.get(args.frameId) || { level: 0 };
        const reference = this._nextVariableReference++;
        this._variableReferences.set(reference, {
            type: 'scope',
            level: frame.level
        });
        response.body = {
            scopes: [new Scope('Locals', reference, false)]
        };
        this.sendResponse(response);
    }

    async variablesRequest(response, args) {
        const reference = this._variableReferences.get(args.variablesReference);
        if (!reference || reference.type !== 'scope') {
            response.body = { variables: [] };
            this.sendResponse(response);
            return;
        }
        try {
            let result;
            try {
                result = await this._mi.sendChecked(
                    `-stack-list-variables --simple-values --frame ${reference.level}`
                );
            } catch (error) {
                await this._mi.sendChecked(`-stack-select-frame ${reference.level}`);
                result = await this._mi.sendChecked(
                    '-stack-list-variables --simple-values'
                );
            }
            const variables = Array.isArray(result.results.variables)
                ? result.results.variables
                : [];
            response.body = {
                variables: variables.map(variable => {
                    const type = variable.type || '';
                    const value = variable.value !== undefined && variable.value !== null
                        ? String(variable.value)
                        : type;
                    return {
                        name: variable.name,
                        value,
                        type,
                        variablesReference: 0,
                        evaluateName: variable.name
                    };
                })
            };
            this.sendResponse(response);
        } catch (error) {
            this.fail(response, error.message);
        }
    }

    async evaluateRequest(response, args) {
        try {
            if (args.frameId) {
                const frame = this._framesById.get(args.frameId);
                if (frame) {
                    try {
                        await this._mi.sendChecked(`-stack-select-frame ${frame.level}`);
                    } catch (error) {
                        // Ignore frame selection errors and evaluate in the current frame.
                    }
                }
            }
            const result = await this._mi.sendChecked(
                `-data-evaluate-expression ${quoteMi(args.expression)}`
            );
            response.body = {
                result: result.results.value === null || result.results.value === undefined
                    ? ''
                    : String(result.results.value),
                variablesReference: 0
            };
            this.sendResponse(response);
        } catch (error) {
            this.fail(response, error.message);
        }
    }

    async continueRequest(response, args) {
        try {
            await this._mi.sendChecked('-exec-continue');
            this.sendResponse(response);
        } catch (error) {
            this.fail(response, error.message);
        }
    }

    async nextRequest(response, args) {
        try {
            await this._mi.sendChecked('-exec-next');
            this.sendResponse(response);
        } catch (error) {
            this.fail(response, error.message);
        }
    }

    async stepInRequest(response, args) {
        try {
            await this._mi.sendChecked('-exec-step');
            this.sendResponse(response);
        } catch (error) {
            this.fail(response, error.message);
        }
    }

    async stepOutRequest(response, args) {
        try {
            await this._mi.sendChecked('-exec-finish');
            this.sendResponse(response);
        } catch (error) {
            this.fail(response, error.message);
        }
    }

    async pauseRequest(response, args) {
        try {
            await this._mi.sendChecked('-exec-interrupt');
            this.sendResponse(response);
        } catch (error) {
            this.fail(response, error.message);
        }
    }

    async terminateRequest(response, args) {
        try {
            await this._mi.sendChecked('-gdb-exit');
        } catch (error) {
            // The process may exit before acknowledging.
        }
        this._mi.kill();
        this.sendResponse(response);
    }

    async disconnectRequest(response, args) {
        try {
            await this._mi.sendChecked('-gdb-exit');
        } catch (error) {
            // The process may already have exited.
        }
        this._mi.kill();
        this.sendResponse(response);
    }

    onMiAsync(record) {
        if (!record || record.kind !== '*' || record.recordClass !== 'stopped') {
            return;
        }
        const results = record.results || {};
        const reason = results.reason || '';
        if (reason === 'exited' || reason === 'exited-normally') {
            const exitCode = parseInt(results['exit-code'] || '0', 10) || 0;
            this.sendEvent(new ExitedEvent(exitCode));
            this._terminated = true;
            this.sendEvent(new TerminatedEvent());
            return;
        }
        let dapReason = 'pause';
        let text;
        switch (reason) {
            case 'breakpoint-hit':
                dapReason = 'breakpoint';
                text = results.bkptno ? `Breakpoint ${results.bkptno}` : undefined;
                break;
            case 'end-stepping-range':
            case 'function-finished':
                dapReason = 'step';
                break;
            case 'watchpoint-hit':
                dapReason = 'data breakpoint';
                text = results.bkptno ? `Watchpoint ${results.bkptno}` : undefined;
                break;
            case 'signal-received':
                dapReason = results['signal-name'] === 'SIGINT' ? 'pause' : 'exception';
                text = results['signal-name'];
                break;
            default:
                dapReason = 'pause';
                break;
        }
        const threadId = parseInt(results['thread-id'] || '1', 10) || 1;
        const event = new StoppedEvent(dapReason, threadId, text);
        event.body.allThreadsStopped = results['stopped-threads'] === 'all';
        if (results.bkptno) {
            event.body.hitBreakpointIds = [parseInt(results.bkptno, 10)];
        }
        if (text) {
            event.body.text = text;
        }
        this.sendEvent(event);
    }
}

SclangDebugSession.run(SclangDebugSession);
