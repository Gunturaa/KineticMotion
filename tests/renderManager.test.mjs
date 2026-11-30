import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { getExportDimensionsForConfig, RenderManager } from '../render-server/renderManager.mjs';

test('getExportDimensionsForConfig respects user resolution and aspect ratio', () => {
  assert.deepEqual(getExportDimensionsForConfig('9:16', '720p'), { width: 720, height: 1280 });
  assert.deepEqual(getExportDimensionsForConfig('9:16', '1080p'), { width: 1080, height: 1920 });
  assert.deepEqual(getExportDimensionsForConfig('16:9', '720p'), { width: 1280, height: 720 });
  assert.deepEqual(getExportDimensionsForConfig('1:1', '1080p'), { width: 1080, height: 1080 });
});

test('RenderManager signs and verifies scoped job tokens and blocks path traversal', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kinetic-test-'));
  process.env.RENDER_DATA_DIR = tmpDir;

  const mgr = new RenderManager({ getInternalOrigin: () => 'http://127.0.0.1:3000' });
  const job = mgr.createJob(
    {
      settings: {
        title: 'Test',
        artist: 'Artist',
        aspectRatio: '9:16',
        exportConfig: { resolution: '720p', fps: 30, format: 'mp4' },
      },
      lyrics: [{ id: '1', time: 0.2, text: 'Hello world' }],
      layers: [{ id: 'bg-1', name: 'BG', type: 'background', visible: true, opacity: 1, x: 0, y: 0, scale: 1, rotation: 0, beatReact: false }],
      clipStart: 0,
      clipEnd: 5,
      duration: 5,
    },
    '127.0.0.1'
  );

  assert.equal(mgr.verifyJobToken(job.id, job.uploadToken), true);
  assert.equal(mgr.verifyJobToken('other_job', job.uploadToken), false);
  assert.equal(mgr.verifyJobToken(job.id, `${job.uploadToken}tamper`), false);

  // Path traversal attempt should resolve safely inside assetsDir (basename stripped) or be rejected
  const resolved = mgr.resolveJobAssetPath(job, '../../etc/passwd');
  assert.ok(resolved);
  assert.ok(resolved.startsWith(path.resolve(job.assetsDir) + path.sep));
  assert.equal(path.basename(resolved), 'passwd');

  // Duration above 180s should be rejected
  assert.throws(() => {
    mgr.validateProjectPayload({
      settings: { aspectRatio: '9:16', exportConfig: { resolution: '1080p', fps: 60, format: 'mp4' } },
      lyrics: [],
      layers: [],
      clipStart: 0,
      clipEnd: 240,
      duration: 240,
    });
  }, /Durasi maksimal/);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
