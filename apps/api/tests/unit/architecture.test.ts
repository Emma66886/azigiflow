import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../../src');
const MODULES = join(SRC, 'modules');
const IMPORT = /from\s+['"](\.{1,2}\/[^'"]+)['"]/g;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return path.endsWith('.ts') ? [path] : [];
  });
}

function importsOf(file: string) {
  return [...readFileSync(file, 'utf8').matchAll(IMPORT)].map((match) =>
    resolve(dirname(file), match[1]!),
  );
}

const moduleOf = (path: string) => {
  const rel = relative(MODULES, path);
  return rel.startsWith('..') ? null : rel.split(sep)[0]!;
};

describe('module boundaries', () => {
  it('modules only reach into other modules through their public index', () => {
    const offences: string[] = [];
    for (const file of sourceFiles(MODULES)) {
      const owner = moduleOf(file);
      for (const target of importsOf(file)) {
        const targetModule = moduleOf(target);
        if (!targetModule || targetModule === owner) continue;
        if (relative(join(MODULES, targetModule), target) !== 'index.js') {
          offences.push(`${relative(SRC, file)} -> ${relative(SRC, target)}`);
        }
      }
    }
    expect(offences).toEqual([]);
  });

  it('infrastructure and shared code never depend on modules', () => {
    const offences = ['infrastructure', 'shared'].flatMap((layer) =>
      sourceFiles(join(SRC, layer)).flatMap((file) =>
        importsOf(file)
          .filter((target) => moduleOf(target) !== null)
          .map((target) => `${relative(SRC, file)} -> ${relative(SRC, target)}`),
      ),
    );
    expect(offences).toEqual([]);
  });
});
