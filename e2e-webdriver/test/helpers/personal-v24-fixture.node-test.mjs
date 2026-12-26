// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createPersonalFixture, md5Of } from './personal-v24-fixture.js';

test('fixture owns exact fresh ordinary files and never recursively deletes unexpected files', () => {
  const fixture = createPersonalFixture();
  const unknown = path.join(fixture.root, 'unexpected-created-by-test.txt');
  try {
    assert.equal(md5Of(fs.readFileSync(fixture.alpha)), '900150983cd24fb0d6963f7d28e17f72');
    assert.equal(md5Of(fs.readFileSync(fixture.empty)), 'd41d8cd98f00b204e9800998ecf8427e');
    assert.throws(() => fixture.createFile('../escape.txt', 'not written'));
    assert.throws(() => fixture.overwriteFile('not-owned.txt', 'not written'));
    fixture.overwriteFile(path.join('left', 'ABC-中文.txt'), 'abcd');
    assert.equal(fs.readFileSync(fixture.alpha, 'utf8'), 'abcd');
    fs.writeFileSync(unknown, 'preserve this synthetic unexpected file', { flag: 'wx' });
    assert.throws(() => fixture.cleanup());
    assert.equal(fs.readFileSync(unknown, 'utf8'), 'preserve this synthetic unexpected file');
  }
  finally {
    // Remove only this unit test's own unexpected file and root when empty.
    if (fs.existsSync(unknown)) fs.unlinkSync(unknown);
    if (fs.existsSync(fixture.root)) fs.rmdirSync(fixture.root);
  }
});
