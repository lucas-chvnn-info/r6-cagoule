import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

test("chaque fichier de l'interface se lit sans erreur de syntaxe", () => {
  const dossier = new URL('../ui/', import.meta.url);
  for (const f of readdirSync(dossier).filter((x) => x.endsWith('.js'))) {
    const r = spawnSync(process.execPath, ['--check', '--input-type=module'], { input: readFileSync(new URL(f, dossier)) });
    assert.equal(r.status, 0, `${f} : ${r.stderr}`);
  }
});
