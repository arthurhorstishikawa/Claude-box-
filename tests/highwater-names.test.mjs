import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

/**
 * The game is plain JavaScript, so nothing else would notice a name that does not exist until a player reached that line.
 * Two crashes hid that way: a harbour in a far settlement, and a day touched in the weather book.
 */
it('Highwater: every name used in the game exists', () => {
  const dir = join(import.meta.dirname, '../public/highwater/js'),
    files = readdirSync(dir)
      .filter(f => f.endsWith('.js'))
      .map(f => join(dir, f));
  const program = ts.createProgram(files, {
    allowJs: true,
    checkJs: true,
    noEmit: true,
    strict: false,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ['lib.es2023.d.ts', 'lib.dom.d.ts'],
    types: [],
  });
  // 2304 and 2552: no such name. 2305: no such export. 2454: used before it is given a value.
  const bad = files
    .flatMap(f => program.getSemanticDiagnostics(program.getSourceFile(f)))
    .filter(d => [2304, 2305, 2552, 2454].includes(d.code))
    .map(d => `${d.file.fileName.split('/').pop()}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`)
    .filter(s => !/'THREE'|WorkerGlobalScope/.test(s));
  expect(bad).toEqual([]);
}, 60000);
