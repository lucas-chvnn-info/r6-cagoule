import test from 'node:test';
import assert from 'node:assert/strict';
import { cadrer, formatVideo } from '../ui/film3d.js';

test('film : la 3D remplit l’image sans être déformée', () => {
  assert.deepEqual(cadrer(1600, 900, 1280, 720), [0, 0, 1600, 900]);
  const [x, y, l, h] = cadrer(2560, 1080, 1920, 1080);
  assert.deepEqual([x, y, l, h], [320, 0, 1920, 1080]);
  const [, y2, l2, h2] = cadrer(1000, 1000, 1920, 1080);
  assert.ok(Math.abs(l2 / h2 - 16 / 9) < 1e-9 && y2 > 0);
});
test('film : MP4 si possible, sinon WebM, sinon rien', () => {
  assert.match(formatVideo(() => true), /mp4/);
  assert.match(formatVideo((t) => t.includes('webm')), /webm/);
  assert.equal(formatVideo(() => false), null);
});
test('film sonore : un format qui porte aussi le son', () => {
  assert.match(formatVideo(() => true, true), /mp4.*mp4a/);
  assert.match(formatVideo((t) => t.includes('webm'), true), /opus/);
  assert.equal(formatVideo(() => false, true), null);
});
