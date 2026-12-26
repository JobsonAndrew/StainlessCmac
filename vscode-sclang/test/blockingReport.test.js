'use strict';

const assert = require('assert');
const blockingReport = require('../src/blockingReport');

const DEFAULT_FCPU = blockingReport.DEFAULT_FCPU;

function analyze(assembly, options) {
    return blockingReport.analyzeBlockingFiles(
        [{ file: 'test.sclang', text: assembly }],
        options || {
            fCpuInfo: {
                hz: DEFAULT_FCPU,
                source: 'default',
                flag: undefined
            }
        }
    );
}

function format(analysis) {
    return blockingReport.formatBlockingReport(analysis, {
        prefix: '[StainlessC]'
    });
}

function testFcpu() {
    assert.deepStrictEqual(blockingReport.extractFcpu([]), {
        hz: DEFAULT_FCPU,
        source: 'default',
        flag: undefined
    });

    const fromManifest = blockingReport.extractFcpu([
        { value: '-DF_CPU=8000000UL', source: 'sclang.project.json' }
    ]);
    assert.strictEqual(fromManifest.hz, 8000000);
    assert.strictEqual(fromManifest.source, 'sclang.project.json');
    assert.strictEqual(fromManifest.flag, '-DF_CPU=8000000UL');

    const separated = blockingReport.extractFcpu([
        { value: '-D', source: 'sclang.extraCompilerFlags' },
        { value: 'F_CPU=20000000', source: 'sclang.extraCompilerFlags' }
    ]);
    assert.strictEqual(separated.hz, 20000000);
    assert.strictEqual(separated.flag, '-D F_CPU=20000000');

    const lastWins = blockingReport.extractFcpu([
        { value: '-DF_CPU=8000000UL', source: 'settings' },
        { value: '-DF_CPU=4000000UL', source: 'manifest' }
    ]);
    assert.strictEqual(lastWins.hz, 4000000);
    assert.strictEqual(lastWins.source, 'manifest');

    const parenthesized = blockingReport.extractFcpu([
        { value: '-DF_CPU=(16000000UL)', source: 'settings' }
    ]);
    assert.strictEqual(parenthesized.hz, 16000000);
}

function testSimpleRegion() {
    const assembly = `
        .file 1 "test.sclang"
        .type simple_fn, @function
simple_fn:
        .loc 1 10 1
        in r24,__SREG__
        cli
        ldi r24, 0
        sts global, r24
        out __SREG__, r24
        ret
.size simple_fn, .-simple_fn
`;
    const analysis = analyze(assembly);
    assert.strictEqual(analysis.regions.length, 1);
    const region = analysis.regions[0];
    assert.strictEqual(region.functionName, 'simple_fn');
    assert.strictEqual(region.ordinal, 1);
    assert.strictEqual(region.outermost, true);
    assert.strictEqual(region.minBytes, 12);
    assert.strictEqual(region.maxBytes, 12);
    assert.strictEqual(region.minCycles, 4);
    assert.strictEqual(region.maxCycles, 4);
    assert.strictEqual(region.location.file, 'test.sclang');
    assert.strictEqual(region.location.line, 10);
    assert.deepStrictEqual(region.calls, []);
    assert.strictEqual(region.loop, false);
    assert.strictEqual(region.incomplete, false);
    assert.strictEqual(analysis.summary.all.minBytes, 12);
    assert.strictEqual(analysis.summary.all.maxBytes, 12);
    assert.strictEqual(analysis.summary.outermost.minCycles, 4);
}

function testBranchingRegion() {
    const assembly = `
        .file 1 "test.sclang"
        .type branch_fn, @function
branch_fn:
        .loc 1 20 1
        in r25,__SREG__
        cli
        cpi r24, 0
        breq .L2
        sts global, r24
        out __SREG__, r25
        ret
.L2:
        out __SREG__, r25
        ret
.size branch_fn, .-branch_fn
`;
    const analysis = analyze(assembly);
    assert.strictEqual(analysis.regions.length, 1);
    const region = analysis.regions[0];
    assert.strictEqual(region.minBytes, 10);
    assert.strictEqual(region.maxBytes, 14);
    assert.strictEqual(region.minCycles, 4);
    assert.strictEqual(region.maxCycles, 5);
    assert.strictEqual(region.loop, false);
    assert.strictEqual(region.incomplete, false);
    assert.strictEqual(analysis.summary.all.minBytes, 10);
    assert.strictEqual(analysis.summary.all.maxBytes, 14);
    assert.strictEqual(analysis.summary.all.maxCycles, 5);
}

function testLoopAndNumericLabel() {
    const assembly = `
        .file 1 "test.sclang"
        .type loop_fn, @function
loop_fn:
        .loc 1 30 1
        in r24,__SREG__
        cli
1:
        dec r24
        brne 1b
        out __SREG__, r24
        ret
.size loop_fn, .-loop_fn
`;
    const analysis = analyze(assembly);
    const region = analysis.regions[0];
    assert.strictEqual(region.loop, true);
    assert.strictEqual(region.minBytes, 10);
    assert.strictEqual(region.maxBytes, Infinity);
    assert.strictEqual(region.minCycles, 3);
    assert.strictEqual(region.maxCycles, Infinity);
    assert.strictEqual(region.incomplete, false);

    const lines = format(analysis);
    assert.ok(lines.some(line => line.includes('loop') && line.includes('unbounded')));
}

function testCalls() {
    const assembly = `
        .file 1 "test.sclang"
        .type call_fn, @function
call_fn:
        .loc 1 40 1
        in r24,__SREG__
        cli
        rcall helper
        out __SREG__, r24
        ret
.size call_fn, .-call_fn
`;
    const analysis = analyze(assembly);
    const region = analysis.regions[0];
    assert.deepStrictEqual(region.calls, ['helper']);
    assert.strictEqual(region.minBytes, 8);
    assert.strictEqual(region.maxBytes, 8);
    assert.strictEqual(region.minCycles, 4);
    assert.strictEqual(region.maxCycles, 4);
    assert.strictEqual(region.incomplete, false);

    const lines = format(analysis);
    assert.ok(lines.some(line => line.includes('calls: helper')));
    assert.ok(lines.some(line => line.includes('called function bodies are not included')));
}

function testNestedRegions() {
    const assembly = `
        .file 1 "test.sclang"
        .type nested_fn, @function
nested_fn:
        .loc 1 50 1
        in r18,__SREG__
        cli
        in r24,__SREG__
        cli
        sts global, r24
        out __SREG__, r24
        out __SREG__, r18
        ret
.size nested_fn, .-nested_fn
`;
    const analysis = analyze(assembly);
    assert.strictEqual(analysis.regions.length, 2);
    const outer = analysis.regions[0];
    const inner = analysis.regions[1];
    assert.strictEqual(outer.outermost, true);
    assert.strictEqual(inner.outermost, false);
    assert.strictEqual(outer.startIndex, 0);
    assert.strictEqual(inner.startIndex, 2);
    assert.ok(outer.nestedStarts.includes(2));
    assert.strictEqual(outer.minBytes, 16);
    assert.strictEqual(outer.minCycles, 6);
    assert.strictEqual(inner.minBytes, 10);
    assert.strictEqual(inner.minCycles, 3);
    assert.strictEqual(analysis.summary.all.minBytes, 10);
    assert.strictEqual(analysis.summary.all.maxBytes, 16);
    assert.strictEqual(analysis.summary.outermost.minBytes, 16);
    assert.strictEqual(analysis.summary.outermost.minCycles, 6);

    const lines = format(analysis);
    assert.ok(lines.some(line => line.includes('nested_fn') && /\bouter\b/.test(line)));
    assert.ok(lines.some(line => line.includes('nested_fn') && /\bnested\b/.test(line)));
}

function testSkipInstruction() {
    const assembly = `
        .file 1 "test.sclang"
        .type skip_fn, @function
skip_fn:
        .loc 1 60 1
        in r24,__SREG__
        cli
        sbrc r24, 0
        sts global, r24
        out __SREG__, r24
        ret
.size skip_fn, .-skip_fn
`;
    const analysis = analyze(assembly);
    const region = analysis.regions[0];
    assert.strictEqual(region.minBytes, 8);
    assert.strictEqual(region.maxBytes, 12);
    assert.strictEqual(region.minCycles, 4);
    assert.strictEqual(region.maxCycles, 4);
    assert.strictEqual(region.incomplete, false);
}

function testReportFormatting() {
    const assembly = `
        .file 1 "test.sclang"
        .type format_fn, @function
format_fn:
        .loc 1 70 1
        in r24,__SREG__
        cli
        out __SREG__, r24
        ret
.size format_fn, .-format_fn
`;
    const fCpuInfo = blockingReport.extractFcpu([
        { value: '-DF_CPU=8000000UL', source: 'sclang.project.json' }
    ]);
    const analysis = analyze(assembly, { fCpuInfo });
    const lines = blockingReport.formatBlockingReport(analysis, {
        target: 'atmega328pb, -Os',
        label: 'test.sclang',
        prefix: '[StainlessC]'
    });
    assert.strictEqual(lines[0], '[StainlessC] Blocking report');
    assert.ok(lines.some(line => line === '[StainlessC] Target: atmega328pb, -Os'));
    assert.ok(lines.some(line => line === '[StainlessC] Input: test.sclang'));
    assert.ok(lines.some(line =>
        line.includes('F_CPU: 8000000 Hz (from sclang.project.json: -DF_CPU=8000000UL)')
    ));
    assert.ok(lines.some(line =>
        line.includes('test.sclang:70') &&
        line.includes('format_fn') &&
        line.includes('outer') &&
        line.includes('125 ns')
    ));
    assert.ok(lines.some(line => line.includes('Size, B') && line.includes('Delay, cycles')));
    assert.ok(lines.some(line => line.includes('outermost (added delay)')));
}

function testVectorAnnotation() {
    const assembly = `
        .file 1 "test.sclang"
        .type __vector_16, @function
__vector_16:
        .loc 1 80 1
        in r24,__SREG__
        cli
        out __SREG__, r24
        ret
.size __vector_16, .-__vector_16
`;
    const analysis = analyze(assembly);
    const lines = blockingReport.formatBlockingReport(analysis, {
        prefix: '[StainlessC]',
        vectorNames: { 16: 'TIMER0_OVF_vect' }
    });
    assert.ok(lines.some(line => line.includes('__vector_16 (TIMER0_OVF_vect)')));
}

function testNoRegions() {
    const assembly = `
        .file 1 "test.sclang"
        .type empty_fn, @function
empty_fn:
        ldi r24, 0
        ret
.size empty_fn, .-empty_fn
`;
    const analysis = analyze(assembly);
    assert.strictEqual(analysis.regions.length, 0);
    assert.strictEqual(analysis.summary.all, undefined);
    const lines = format(analysis);
    assert.ok(lines.some(line => line === '[StainlessC] No blocking regions found.'));
}

module.exports = function runBlockingReportTests() {
    testFcpu();
    testSimpleRegion();
    testBranchingRegion();
    testLoopAndNumericLabel();
    testCalls();
    testNestedRegions();
    testSkipInstruction();
    testReportFormatting();
    testVectorAnnotation();
    testNoRegions();
};
