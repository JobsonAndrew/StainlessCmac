'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vsctm = require('vscode-textmate');
const oniguruma = require('vscode-oniguruma');
const compiler = require('../src/compiler');
const project = require('../src/project');
const model = require('../server/sclangModel');
const { SourceIndex } = require('../server/workspaceIndex');
const { parseResults } = require('../src/mi');
const avrdude = require('../src/avrdude');
const formatter = require('../src/formatter');
const projectTemplate = require('../src/projectTemplate');
const MCUS = require('../src/mcus');
const blockingReport = require('../src/blockingReport');
const runBlockingReportTests = require('./blockingReport.test');

const extensionRoot = path.resolve(__dirname, '..');

function testCompilerHelpers() {
    const workDir = process.platform === 'win32'
        ? 'C:\\work'
        : path.join(os.tmpdir(), 'sclang-work');
    const workFile = path.join(workDir, 'main.c');
    const sample = [
        `${workFile}:12:5: error: expected ';' before '}' token`,
        `${workFile}:20:4: warning: unused variable 'x' [-Wunused-variable]`,
        `${workFile}:3:2: note: declared here`,
        'In file included from main.c:1:',
        'main.c:5:2: fatal error: avr/io.h: No such file or directory'
    ].join('\n');

    const diagnostics = compiler.parseDiagnostics(sample, workDir);
    assert.strictEqual(diagnostics.length, 4);
    assert.strictEqual(diagnostics[0].severity, 'error');
    assert.strictEqual(diagnostics[0].line, 12);
    assert.strictEqual(diagnostics[0].column, 5);
    assert.strictEqual(diagnostics[1].severity, 'warning');
    assert.strictEqual(diagnostics[2].severity, 'note');
    assert.strictEqual(diagnostics[3].severity, 'error');
    assert.strictEqual(diagnostics[3].line, 5);
    assert.ok(path.isAbsolute(diagnostics[0].file));
    assert.ok(diagnostics[0].file.endsWith(path.join('work', 'main.c')));

    assert.strictEqual(compiler.expandHome(''), '');
    assert.strictEqual(compiler.expandHome('~'), os.homedir());
    assert.strictEqual(compiler.expandHome('~/sclang-toolchain'), path.join(os.homedir(), 'sclang-toolchain'));
    assert.strictEqual(compiler.resolveToolchainPath(''), compiler.defaultToolchainPath());
    assert.strictEqual(compiler.resolveToolchainPath('~/custom-toolchain'), path.join(os.homedir(), 'custom-toolchain'));
    assert.strictEqual(compiler.resolveToolchainPath('/opt/sclang-toolchain'), '/opt/sclang-toolchain');
    if (process.platform === 'win32') {
        assert.strictEqual(compiler.defaultToolchainPath(), 'C:\\sclang-toolchain');
    } else {
        assert.strictEqual(compiler.defaultToolchainPath(), path.join(os.homedir(), 'sclang-toolchain'));
    }

    const sourceDir = path.join(os.tmpdir(), 'sclang-work');
    const workspaceDir = path.join(os.tmpdir(), 'sclang-project');
    assert.strictEqual(
        compiler.resolveOutputDirectory('build', sourceDir, workspaceDir),
        path.join(sourceDir, 'build')
    );
    assert.strictEqual(
        compiler.resolveOutputDirectory('${workspaceFolder}/out', sourceDir, workspaceDir),
        path.join(workspaceDir, 'out')
    );
    assert.strictEqual(
        compiler.resolveOutputDirectory('${fileDirname}/out', sourceDir, workspaceDir),
        path.join(sourceDir, 'out')
    );

    const outputs = compiler.getOutputPaths(
        path.join(sourceDir, 'main.scl'),
        '${workspaceFolder}/build',
        workspaceDir
    );
    assert.strictEqual(outputs.elfPath, path.join(workspaceDir, 'build', 'main.elf'));
    assert.strictEqual(outputs.hexPath, path.join(workspaceDir, 'build', 'main.hex'));
    assert.strictEqual(outputs.binPath, path.join(workspaceDir, 'build', 'main.bin'));
    assert.strictEqual(outputs.lssPath, path.join(workspaceDir, 'build', 'main.lss'));

    assert.deepStrictEqual(
        compiler.buildObjcopyArguments('ihex', 'app.elf', 'app.hex'),
        ['-O', 'ihex', 'app.elf', 'app.hex']
    );
    assert.deepStrictEqual(
        compiler.buildObjdumpArguments('app.elf'),
        ['-h', '-S', 'app.elf']
    );
    assert.deepStrictEqual(
        compiler.buildObjcopyArguments('binary', 'app.elf', 'app.bin'),
        ['-O', 'binary', 'app.elf', 'app.bin']
    );

    const args = compiler.buildCompilerArguments({
        mcu: 'atmega328pb',
        optimization: '-Os',
        extraFlags: ['-DF_CPU=16000000UL'],
        outputPath: 'main.elf',
        sourcePath: 'main.scl'
    });
    assert.ok(args.includes('-x'));
    assert.ok(args.includes('c'));
    assert.ok(args.includes('-mmcu=atmega328pb'));
    assert.ok(args.includes('-Os'));
    assert.ok(args.includes('-fsclang'));
    assert.ok(args.includes('-DF_CPU=16000000UL'));
    assert.strictEqual(args[args.length - 1], 'main.scl');

    const projectCompileArgs = compiler.buildProjectCompileArguments({
        mcu: 'atmega328pb',
        optimization: '-Os',
        extraFlags: ['-DFOO=1'],
        includeDirectories: ['C:\\proj\\include', 'C:\\proj\\src'],
        outputPath: 'build\\obj\\main.o',
        sourcePath: 'C:\\proj\\src\\main.scl'
    });
    assert.ok(projectCompileArgs.includes('-c'));
    assert.ok(projectCompileArgs.includes('-IC:\\proj\\include'));
    assert.ok(projectCompileArgs.includes('-IC:\\proj\\src'));
    assert.ok(projectCompileArgs.includes('-DFOO=1'));
    assert.strictEqual(projectCompileArgs[projectCompileArgs.length - 1], 'build\\obj\\main.o');
    assert.ok(projectCompileArgs.includes('C:\\proj\\src\\main.scl'));

    const assemblyArgs = compiler.buildAssemblyArguments({
        mcu: 'atmega328pb',
        optimization: '-Os',
        extraFlags: ['-DF_CPU=16000000UL', '-g1'],
        includeDirectories: ['C:\\proj\\include'],
        outputPath: 'build\\report.s',
        sourcePath: 'C:\\proj\\src\\main.scl'
    });
    assert.ok(assemblyArgs.includes('-S'));
    assert.ok(assemblyArgs.includes('-fsclang'));
    assert.ok(assemblyArgs.includes('-IC:\\proj\\include'));
    assert.ok(assemblyArgs.includes('-DF_CPU=16000000UL'));
    assert.strictEqual(assemblyArgs[assemblyArgs.length - 1], 'build\\report.s');
    assert.ok(assemblyArgs.includes('C:\\proj\\src\\main.scl'));

    const linkArgs = compiler.buildProjectLinkArguments({
        mcu: 'atmega328pb',
        optimization: '-Os',
        extraFlags: ['-mrelax', '-Wl,--gc-sections'],
        objectPaths: ['build\\obj\\a.o', 'build\\obj\\b.o'],
        outputPath: 'build\\firmware.elf'
    });
    assert.ok(!linkArgs.includes('-x'));
    assert.ok(linkArgs.includes('-mrelax'));
    assert.ok(linkArgs.includes('-Wl,--gc-sections'));
    assert.ok(linkArgs.includes('build\\obj\\a.o'));
    assert.ok(linkArgs.includes('build\\obj\\b.o'));
    assert.strictEqual(linkArgs[linkArgs.length - 1], 'build\\firmware.elf');
    assert.ok(MCUS.length > 300);
    assert.ok(MCUS.includes('atmega328pb'));

    const vectorMacros = compiler.parseAvrVectorMacros([
        '#define TIMER0_OVF_vect _VECTOR(16)',
        '#define TIMER0_OVF_vect_num 16',
        '#define SPI0_STC_vect_num 17',
        '#define USART0_RX_vect _VECTOR(18)',
        '#define USART0_RX_vect_num 18'
    ].join('\n'));
    assert.deepStrictEqual(vectorMacros, {
        16: 'TIMER0_OVF_vect',
        17: 'SPI0_STC_vect',
        18: 'USART0_RX_vect'
    });

    const checkArgs = compiler.buildSyntaxCheckArguments({
        mcu: 'atmega328pb',
        optimization: '-Os',
        extraFlags: ['-DFOO=1'],
        includeDirectories: ['C:\\proj\\include'],
        sourcePath: 'C:\\proj\\src\\main.scl'
    });
    assert.ok(checkArgs.includes('-fsyntax-only'));
    assert.ok(checkArgs.includes('-fsclang'));
    assert.ok(checkArgs.includes('-IC:\\proj\\include'));
    assert.ok(checkArgs.includes('-DFOO=1'));
    assert.strictEqual(checkArgs[checkArgs.length - 1], 'C:\\proj\\src\\main.scl');
}

function testModelAndIndex() {
    const sample = [
        'typedef struct Point_t {',
        '    int x;',
        '    volatile uint8_t flags;',
        '    int sum(void);',
        '    void bump(int delta);',
        '} Point_t;',
        '',
        'Point_t points[2];',
        'static const uint8_t mask = 0x0f;',
        'int Point_t::sum(void)',
        '{',
        '    return self->x;',
        '}',
        ''
    ].join('\n');
    const parsed = model.parseSource(sample);
    assert.strictEqual(parsed.structs.length, 1);
    const point = parsed.structs[0];
    assert.strictEqual(point.name, 'Point_t');
    assert.deepStrictEqual(point.fields.map(field => field.name), ['x', 'flags']);
    assert.deepStrictEqual(point.methods.map(method => method.name), ['sum', 'bump']);
    assert.strictEqual(point.methods[0].container, 'Point_t');
    assert.ok(parsed.methods.some(method =>
        method.isDefinition && method.container === 'Point_t' && method.name === 'sum'));
    assert.strictEqual(parsed.globals.find(global => global.name === 'points').baseType, 'Point_t');
    assert.strictEqual(parsed.globals.find(global => global.name === 'mask').baseType, 'uint8_t');

    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sclang-model-'));
    try {
        fs.writeFileSync(path.join(tempRoot, 'point.h'), [
            'typedef struct Point_t {',
            '    int x;',
            '    int sum(void);',
            '} Point_t;',
            ''
        ].join('\n'));
        fs.writeFileSync(path.join(tempRoot, 'point.scl'), [
            'Point_t points;',
            'int Point_t::sum(void)',
            '{',
            '    return self->x;',
            '}',
            ''
        ].join('\n'));
        const index = new SourceIndex(tempRoot, true);
        index.scan();
        const struct = index.resolveStruct('Point_t');
        assert.ok(struct);
        assert.strictEqual(index.findField(struct, 'x').baseType, 'int');
        assert.strictEqual(index.findMethod(struct, 'sum').isDefinition, true);
        assert.strictEqual(index.findGlobal('points').baseType, 'Point_t');
        assert.ok(index.getMethods(struct).has('sum'));
    } finally {
        fs.rmSync(tempRoot, { recursive: true, force: true });
    }
}

function testAvrdudeHelpers() {
    assert.strictEqual(avrdude.avrdudePartForMcu('atmega328pb'), 'm328pb');
    assert.strictEqual(avrdude.avrdudePartForMcu('atmega2560'), 'm2560');
    assert.strictEqual(avrdude.avrdudePartForMcu('attiny85'), 't85');

    const args = avrdude.buildAvrdudeArguments({
        programmer: 'arduino',
        port: 'COM3',
        baudRate: '115200',
        mcu: 'atmega328pb',
        hexPath: 'C:\\proj\\build\\app.hex'
    });
    assert.deepStrictEqual(args, [
        '-p', 'm328pb',
        '-c', 'arduino',
        '-P', 'COM3',
        '-b', '115200',
        '-U', 'flash:w:C:\\proj\\build\\app.hex:i'
    ]);

    const overrideArgs = avrdude.buildAvrdudeArguments({
        programmer: 'usbasp',
        mcu: 'atmega328pb',
        part: 'm328p',
        hexPath: 'C:\\proj\\build\\app.hex',
        extraArgs: ['-B', '8']
    });
    assert.deepStrictEqual(overrideArgs, [
        '-p', 'm328p',
        '-c', 'usbasp',
        '-B', '8',
        '-U', 'flash:w:C:\\proj\\build\\app.hex:i'
    ]);
    assert.ok(avrdude.PROGRAMMERS.some(programmer => programmer.value === 'usbasp'));
    assert.ok(avrdude.SERIAL_PROGRAMMERS.has('arduino'));
    assert.strictEqual(avrdude.SERIAL_PROGRAMMERS.has('usbasp'), false);

    const tempToolchain = fs.mkdtempSync(path.join(os.tmpdir(), 'sclang-avrdude-'));
    try {
        fs.mkdirSync(path.join(tempToolchain, 'bin'));
        const executableName = process.platform === 'win32' ? 'avrdude.exe' : 'avrdude';
        const executablePath = path.join(tempToolchain, 'bin', executableName);
        fs.writeFileSync(executablePath, '');
        assert.strictEqual(avrdude.findAvrdudePath('', tempToolchain, {}), executablePath);
        assert.strictEqual(
            avrdude.findAvrdudePath('C:\\custom\\avrdude.exe', tempToolchain, {}),
            'C:\\custom\\avrdude.exe'
        );
    } finally {
        fs.rmSync(tempToolchain, { recursive: true, force: true });
    }
}

function testProjectTemplate() {
    assert.strictEqual(projectTemplate.sanitizeOutputName('My Project!'), 'My_Project');
    assert.strictEqual(projectTemplate.sanitizeOutputName('???'), 'project');
    assert.strictEqual(projectTemplate.DEFAULT_SOURCE_EXTENSION, '.sclang');
    assert.strictEqual(projectTemplate.MAIN_FILE_NAME, 'main.sclang');

    const manifest = JSON.parse(projectTemplate.createManifest({
        name: 'My Project',
        mcu: 'atmega328pb'
    }));
    assert.strictEqual(manifest.name, 'My Project');
    assert.strictEqual(manifest.mcu, 'atmega328pb');
    assert.strictEqual(manifest.outputName, 'My_Project');
    assert.deepStrictEqual(manifest.sources, ['src/*.sclang']);
    assert.deepStrictEqual(manifest.includeDirectories, ['src']);
    assert.ok(manifest.compilerFlags.includes('-DF_CPU=16000000UL'));
    assert.strictEqual(manifest.generateHex, true);
    assert.strictEqual(manifest.generateBin, true);
    assert.strictEqual(manifest.generateLss, true);

    const source = projectTemplate.createMainSource();
    assert.ok(source.includes('Blink_t::init'));
    assert.ok(source.includes('Blink_t::toggle'));
    assert.ok(source.includes('self->port'));
    assert.ok(source.includes('_delay_ms(500)'));
    assert.strictEqual(
        projectTemplate.createEmptyMainSource(),
        '#include <avr/io.h>\n' +
        '#include <stdint.h>\n' +
        '\n' +
        'int main(void)\n' +
        '{\n' +
        '    return 0;\n' +
        '}\n'
    );
    const readme = projectTemplate.createReadme({ name: 'My Project' });
    assert.ok(readme.includes('Build Project'));
    assert.ok(readme.includes('.bin'));
    assert.ok(readme.includes('Run in AVR-GDB Simulator'));
    assert.strictEqual(projectTemplate.createGitignore(), 'build/\n');
}

function testExtensionManifest() {
    const manifest = JSON.parse(
        fs.readFileSync(path.join(extensionRoot, 'package.json'), 'utf8')
    );
    const language = manifest.contributes.languages.find(item => item.id === 'sclang');
    assert.ok(language, 'the sclang language contribution must exist');
    assert.deepStrictEqual(language.extensions, ['.sclang', '.scl']);
    const settings = manifest.contributes.configuration.properties;
    assert.strictEqual(settings['sclang.generateLss'].default, true);
    assert.ok(manifest.activationEvents.includes('onCommand:sclang.createEmptyProject'));
    const emptyProjectCommand = manifest.contributes.commands.find(
        item => item.command === 'sclang.createEmptyProject'
    );
    assert.ok(emptyProjectCommand, 'Create Empty Project command must be contributed');
    assert.strictEqual(emptyProjectCommand.title, 'Create Empty Project');
    assert.ok(manifest.activationEvents.includes('onCommand:sclang.blockingReport'));
    const blockingReportCommand = manifest.contributes.commands.find(
        item => item.command === 'sclang.blockingReport'
    );
    assert.ok(blockingReportCommand, 'Blocking Report command must be contributed');
    assert.strictEqual(blockingReportCommand.title, 'Blocking Report');
    const rebuildCommand = manifest.contributes.commands.find(
        item => item.command === 'sclang.rebuild'
    );
    assert.ok(rebuildCommand, 'Rebuild command must be contributed');
    assert.ok(rebuildCommand.icon, 'Rebuild command must have a toolbar icon');
    const cleanCommand = manifest.contributes.commands.find(
        item => item.command === 'sclang.clean'
    );
    assert.ok(cleanCommand, 'Clear Build Output command must be contributed');
    assert.strictEqual(cleanCommand.title, 'Clear Build Output');
    assert.ok(cleanCommand.icon, 'Clear Build Output command must have a toolbar icon');
    for (const menu of ['editor/title', 'editor/context', 'explorer/context']) {
        assert.ok(
            manifest.contributes.menus[menu].some(item => item.command === 'sclang.rebuild'),
            `rebuild must be available in the ${menu} menu`
        );
        assert.ok(
            manifest.contributes.menus[menu].some(item => item.command === 'sclang.clean'),
            `clear build output must be available in the ${menu} menu`
        );
    }
}

function testDebugProtocolHelpers() {
    const mi = parseResults(
        'stack=[frame={level="0",addr="0x100",func="main",args=[],file="C:\\\\proj\\\\main.scl",line="19"}],' +
        'thread-id="1",stopped-threads="all"'
    );
    assert.strictEqual(mi.stack.length, 1);
    assert.strictEqual(mi.stack[0].func, 'main');
    assert.strictEqual(mi.stack[0].file, 'C:\\proj\\main.scl');
    assert.strictEqual(mi['thread-id'], '1');
    assert.strictEqual(mi['stopped-threads'], 'all');
}

function testProjectHelpers() {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sclang-project-'));
    try {
        const srcDir = path.join(tempRoot, 'src');
        fs.mkdirSync(path.join(srcDir, 'sub'), { recursive: true });
        fs.writeFileSync(path.join(srcDir, 'main.scl'), '');
        fs.writeFileSync(path.join(srcDir, 'sub', 'extra.scl'), '');
        fs.writeFileSync(path.join(tempRoot, 'sclang.project.json'), JSON.stringify({
            name: 'testproject',
            sources: ['src/**/*.scl'],
            includeDirectories: ['src'],
            compilerFlags: ['-DFOO=1', '-DBAR'],
            linkerFlags: ['-mrelax'],
            outputName: 'firmware'
        }));

        assert.ok(project.matchesPattern('src/main.scl', 'src/*.scl'));
        assert.ok(!project.matchesPattern('src/sub/extra.scl', 'src/*.scl'));
        assert.ok(project.matchesPattern('src/main.scl', 'src/**/*.scl'));
        assert.ok(project.matchesPattern('src/sub/extra.scl', 'src/**/*.scl'));

        const found = project.findProjectFile(srcDir, 'sclang.project.json', tempRoot);
        assert.strictEqual(found, path.resolve(tempRoot, 'sclang.project.json'));
        assert.strictEqual(
            project.findProjectFile(path.join(srcDir, 'sub'), undefined, tempRoot),
            path.resolve(tempRoot, 'sclang.project.json')
        );
        assert.strictEqual(
            project.findProjectFile(tempRoot, 'missing.json', tempRoot),
            undefined
        );

        const manifest = project.loadManifest(found);
        assert.strictEqual(manifest.name, 'testproject');
        assert.strictEqual(manifest.outputName, 'firmware');
        assert.deepStrictEqual(manifest.compilerFlags, ['-DFOO=1', '-DBAR']);
        assert.deepStrictEqual(manifest.linkerFlags, ['-mrelax']);

        const sources = project.expandSources(manifest.directory, manifest.sources);
        assert.strictEqual(sources.length, 2);
        assert.ok(sources.some(file => file.endsWith(path.join('src', 'main.scl'))));
        assert.ok(sources.some(file => file.endsWith(path.join('src', 'sub', 'extra.scl'))));
        assert.throws(
            () => project.expandSources(manifest.directory, ['src/*.c']),
            /No source files match/
        );
        assert.throws(
            () => project.normalizeManifest({}, path.join(tempRoot, 'sclang.project.json')),
            /non-empty "sources"/
        );
        const binaryManifest = project.normalizeManifest(
            {
                sources: ['src/*.scl'],
                generateHex: false,
                generateBin: true,
                generateLss: true
            },
            path.join(tempRoot, 'sclang.project.json')
        );
        assert.strictEqual(binaryManifest.generateHex, false);
        assert.strictEqual(binaryManifest.generateBin, true);
        assert.strictEqual(binaryManifest.generateLss, true);
        assert.throws(
            () => project.normalizeManifest(
                { sources: ['src/*.scl'], generateBin: 'yes' },
                path.join(tempRoot, 'sclang.project.json')
            ),
            /"generateBin" must be a boolean/
        );
        assert.throws(
            () => project.normalizeManifest(
                { sources: ['src/*.scl'], generateLss: 'yes' },
                path.join(tempRoot, 'sclang.project.json')
            ),
            /"generateLss" must be a boolean/
        );
        assert.strictEqual(
            project.getObjectRelativePath(
                manifest.directory,
                path.join(srcDir, 'sub', 'extra.scl')
            ),
            'src/sub/extra.o'
        );
    } finally {
        fs.rmSync(tempRoot, { recursive: true, force: true });
    }
}

async function loadGrammar() {
    const wasmPath = require.resolve('vscode-oniguruma/release/onig.wasm');
    const wasm = fs.readFileSync(wasmPath).buffer;
    await oniguruma.loadWASM(wasm);
    const onigLib = Promise.resolve({
        createOnigScanner(patterns) {
            return new oniguruma.OnigScanner(patterns);
        },
        createOnigString(text) {
            return new oniguruma.OnigString(text);
        }
    });
    const grammarPath = path.join(extensionRoot, 'syntaxes', 'sclang.tmLanguage.json');
    const injectionPath = path.join(
        extensionRoot,
        'syntaxes',
        'sclang.injection.tmLanguage.json'
    );
    const registry = new vsctm.Registry({
        onigLib,
        loadGrammar: async scopeName => {
            if (scopeName === 'source.sclang') {
                return vsctm.parseRawGrammar(fs.readFileSync(grammarPath, 'utf8'), grammarPath);
            }
            if (scopeName === 'source.sclang.injection') {
                return vsctm.parseRawGrammar(
                    fs.readFileSync(injectionPath, 'utf8'),
                    injectionPath
                );
            }
            return null;
        },
        getInjections: scopeName =>
            scopeName === 'source.sclang' ? ['source.sclang.injection'] : undefined
    });
    return registry.loadGrammar('source.sclang');
}

function assertTokenHasScope(tokens, text, scopeSuffix, message) {
    assert.ok(
        tokens.some(token =>
            token.text === text &&
            token.scopes.some(scope => scope.endsWith(scopeSuffix))
        ),
        message
    );
}

async function testAtomicHighlighting() {
    const grammar = await loadGrammar();

    assertTokenHasScope(
        tokenTexts(grammar, '  x := y;'),
        ':=',
        'keyword.operator.assignment.atomic.sclang',
        ':= should be highlighted as an atomic assignment operator'
    );
    assertTokenHasScope(
        tokenTexts(grammar, '  v @= x;'),
        '@=',
        'keyword.operator.assignment.atomic.sclang',
        '@= should be highlighted as an atomic assignment operator'
    );
    assertTokenHasScope(
        tokenTexts(grammar, '  x @+= y;'),
        '@+=',
        'keyword.operator.assignment.atomic.sclang',
        '@+= should be highlighted as an atomic read-modify-write operator'
    );
    assertTokenHasScope(
        tokenTexts(grammar, '  return @source;'),
        '@',
        'keyword.operator.atomic.load.sclang',
        'prefix @ should be highlighted as an atomic load operator'
    );
    assertTokenHasScope(
        tokenTexts(grammar, '  @critical {'),
        '@critical',
        'keyword.control.critical.sclang',
        '@critical should be highlighted as a critical section keyword'
    );
    assertTokenHasScope(
        tokenTexts(grammar, '  @critical'),
        '@critical',
        'keyword.control.critical.sclang',
        '@critical should be highlighted even when { is on the next line'
    );
}

async function testNestedSelfHighlighting() {
    const grammar = await loadGrammar();
    const lines = [
        'int Point::sum(void)',
        '{',
        '    return self->x + self->y;',
        '}'
    ];
    let state = vsctm.INITIAL;
    let foundSelf = false;
    for (const line of lines) {
        const result = grammar.tokenizeLine(line, state);
        state = result.ruleStack;
        for (const token of result.tokens) {
            if (line.slice(token.startIndex, token.endIndex) === 'self') {
                foundSelf = true;
                assert.ok(
                    token.scopes.some(scope => scope.endsWith('variable.language.self.sclang')),
                    'self inside a function body must be highlighted'
                );
            }
        }
    }
    assert.ok(foundSelf, 'the nested test must contain self');
}

function tokenTexts(grammar, line) {
    const result = grammar.tokenizeLine(line, vsctm.INITIAL);
    return result.tokens.map(token => ({
        text: line.slice(token.startIndex, token.endIndex),
        scopes: token.scopes
    }));
}

async function testGrammar() {
    const grammar = await loadGrammar();
    assert.ok(grammar, 'StainlessC grammar must load');

    const selfLine = '    return self->x + self->y;';
    const selfTokens = tokenTexts(grammar, selfLine);
    assert.ok(
        selfTokens.some(token =>
            token.text === 'self' &&
            token.scopes.some(scope => scope.endsWith('variable.language.self.sclang'))
        ),
        'self should be highlighted as variable.language.self.sclang'
    );

    const methodLine = 'int Point::sum(void)';
    const methodTokens = tokenTexts(grammar, methodLine);
    assert.ok(
        methodTokens.some(token =>
            token.text === 'Point' &&
            token.scopes.some(scope => scope.endsWith('entity.name.type.sclang'))
        ),
        'Point in Point::sum should be highlighted as a type'
    );
    assert.ok(
        methodTokens.some(token =>
            token.text === 'sum' &&
            token.scopes.some(scope => scope.endsWith('entity.name.function.sclang'))
        ),
        'sum in Point::sum should be highlighted as a function'
    );
    assert.ok(
        methodTokens.some(token =>
            token.text === '::' &&
            token.scopes.some(scope =>
                scope.endsWith('punctuation.separator.scope-resolution.sclang')
            )
        ),
        ':: should be highlighted as scope resolution'
    );

    const injectionPath = path.join(
        extensionRoot,
        'syntaxes',
        'sclang.injection.tmLanguage.json'
    );
    const injection = JSON.parse(fs.readFileSync(injectionPath, 'utf8'));
    assert.strictEqual(injection.scopeName, 'source.sclang.injection');
    assert.ok(injection.injectionSelector.includes('source.sclang'));
    assert.ok(injection.injectionSelector.includes('source.c'));
    assert.ok(injection.injectionSelector.includes('source.cpp'));
}

function testBuildEnvironment(toolchainPath) {
    const msys2BinPath = process.platform === 'win32'
        ? (process.env.MSYS2_BIN || 'C:\\msys64\\usr\\bin')
        : '';
    return compiler.buildEnvironment(toolchainPath, msys2BinPath);
}

async function testBuildOutputGeneration() {
    const toolchainPath = compiler.resolveToolchainPath('');
    const compilerPath = compiler.findTool(toolchainPath, 'avr-gcc');
    const objcopyPath = compiler.findTool(toolchainPath, 'avr-objcopy');
    const objdumpPath = compiler.findTool(toolchainPath, 'avr-objdump');
    if (!fs.existsSync(compilerPath) || !fs.existsSync(objcopyPath) ||
        !fs.existsSync(objdumpPath)) {
        console.log('Skipping build output generation test: StainlessC toolchain not found.');
        return;
    }

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sclang-build-output-'));
    try {
        const sourcePath = path.join(tempDir, 'main.sclang');
        const elfPath = path.join(tempDir, 'main.elf');
        const hexPath = path.join(tempDir, 'main.hex');
        const binPath = path.join(tempDir, 'main.bin');
        fs.writeFileSync(sourcePath, projectTemplate.createEmptyMainSource());

        const environment = testBuildEnvironment(toolchainPath);
        const compile = await compiler.runProcess(
            compilerPath,
            compiler.buildCompilerArguments({
                mcu: 'atmega328pb',
                optimization: '-Os',
                extraFlags: [],
                outputPath: elfPath,
                sourcePath
            }),
            { cwd: tempDir, env: environment }
        );
        assert.strictEqual(compile.code, 0, compile.stderr);

        for (const [format, outputPath] of [['ihex', hexPath], ['binary', binPath]]) {
            const result = await compiler.runProcess(
                objcopyPath,
                compiler.buildObjcopyArguments(format, elfPath, outputPath),
                { cwd: tempDir, env: environment }
            );
            assert.strictEqual(result.code, 0, result.stderr);
            assert.ok(fs.existsSync(outputPath), `${format} output must exist`);
            assert.ok(fs.statSync(outputPath).size > 0, `${format} output must not be empty`);
        }

        const lssPath = path.join(tempDir, 'main.lss');
        const listing = await compiler.runProcess(
            objdumpPath,
            compiler.buildObjdumpArguments(elfPath),
            { cwd: tempDir, env: environment }
        );
        assert.strictEqual(listing.code, 0, listing.stderr);
        assert.ok(listing.stdout.includes('Disassembly of section'));
        fs.writeFileSync(lssPath, listing.stdout, 'utf8');
        assert.ok(fs.statSync(lssPath).size > 0, 'LSS output must not be empty');
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
}

async function testVectorQuery() {
    const toolchainPath = compiler.resolveToolchainPath('');
    const compilerPath = compiler.findTool(toolchainPath, 'avr-gcc');
    if (!fs.existsSync(compilerPath)) {
        console.log('Skipping vector query test: StainlessC toolchain not found.');
        return;
    }

    const vectors = await compiler.queryAvrVectorNames(compilerPath, 'atmega328p', {
        cwd: process.cwd(),
        env: testBuildEnvironment(toolchainPath)
    });
    assert.strictEqual(vectors[16], 'TIMER0_OVF_vect');
}

async function testBlockingReportIntegration() {
    const toolchainPath = compiler.resolveToolchainPath('');
    const compilerPath = compiler.findTool(toolchainPath, 'avr-gcc');
    if (!fs.existsSync(compilerPath)) {
        console.log('Skipping blocking report integration test: StainlessC toolchain not found.');
        return;
    }

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sclang-blocking-report-'));
    try {
        const sourcePath = path.join(tempDir, 'blocking.sclang');
        const asmPath = path.join(tempDir, 'blocking.s');
        fs.writeFileSync(sourcePath, [
            '#include <stdint.h>',
            '',
            'volatile uint8_t shared;',
            '',
            'uint8_t helper(uint8_t v);',
            '',
            'int main(void)',
            '{',
            '    shared @+= 1;',
            '    @critical {',
            '        shared = 2;',
            '        shared = helper(1);',
            '    }',
            '    return 0;',
            '}',
            ''
        ].join('\n'));

        const result = await compiler.runProcess(
            compilerPath,
            compiler.buildAssemblyArguments({
                mcu: 'atmega328pb',
                optimization: '-Os',
                extraFlags: ['-DF_CPU=16000000UL', '-g1'],
                includeDirectories: [],
                outputPath: asmPath,
                sourcePath
            }),
            { cwd: tempDir, env: testBuildEnvironment(toolchainPath) }
        );
        assert.strictEqual(result.code, 0, result.stderr);

        const text = fs.readFileSync(asmPath, 'utf8');
        const analysis = blockingReport.analyzeBlockingFiles(
            [{ file: sourcePath, text }],
            {
                fCpuInfo: blockingReport.extractFcpu([
                    { value: '-DF_CPU=16000000UL', source: 'test' }
                ])
            }
        );
        assert.ok(analysis.regions.length >= 2);
        assert.ok(analysis.regions.some(region => region.outermost));
        assert.ok(
            analysis.regions.some(region => region.location && region.location.line > 0),
            'debug line information must be mapped to the generated regions'
        );
        assert.ok(
            analysis.regions.some(region => region.calls.includes('helper')),
            'the call inside @critical must be reported'
        );
        assert.ok(
            analysis.regions.every(region => region.minBytes !== undefined && region.minBytes > 0)
        );
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
}

async function testFormatter() {
    const input = 'stdin support for the formatter';
    const echoScript = "process.stdin.on('data', d => process.stdout.write(d));";
    const echo = await compiler.runProcess(process.execPath, ['-e', echoScript], {
        input
    });
    assert.strictEqual(echo.code, 0);
    assert.strictEqual(echo.stdout, input);

    const toolchainPath = compiler.resolveToolchainPath('');
    const formatterPath = compiler.findTool(toolchainPath, 'sclang-format');
    if (!fs.existsSync(formatterPath)) {
        console.log(`Skipping sclang-format integration test: ${formatterPath} not found.`);
        return;
    }

    const source = 'int main(void){int x = 0;x := 1;@critical {x @+= 1;}return x;}\n';
    const result = await formatter.formatText(source, {
        toolchainPath,
        env: testBuildEnvironment(toolchainPath),
        cwd: os.tmpdir()
    });
    assert.ok(result.ok, result.stderr);
    assert.ok(result.text.includes('x := 1;'), 'atomic store must survive formatting');
    assert.ok(result.text.includes('@critical'), '@critical must survive formatting');
    assert.ok(result.text.includes('x @+= 1;'), 'atomic read-modify-write must survive formatting');
    assert.ok(!result.text.includes('SCLANG_FMT_'), 'no formatter placeholders may leak');

    const second = await formatter.formatText(result.text, {
        toolchainPath,
        env: testBuildEnvironment(toolchainPath),
        cwd: os.tmpdir()
    });
    assert.ok(second.ok, second.stderr);
    assert.strictEqual(second.text, result.text);
}

(async () => {
    testCompilerHelpers();
    testProjectHelpers();
    testModelAndIndex();
    testDebugProtocolHelpers();
    testAvrdudeHelpers();
    testProjectTemplate();
    testExtensionManifest();
    runBlockingReportTests();
    await testBuildOutputGeneration();
    await testVectorQuery();
    await testBlockingReportIntegration();
    await testFormatter();
    await testGrammar();
    await testAtomicHighlighting();
    await testNestedSelfHighlighting();
    console.log('All StainlessC VS Code extension tests passed.');
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
