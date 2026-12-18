import assert from 'node:assert/strict';
import test from 'node:test';
import { openCamera, optionalOrientation } from '../camera.js';

function cameraFixture(t, request) {
  const track = new EventTarget();
  let stops = 0;
  track.stop = () => { stops++; };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const video = Object.assign(new EventTarget(), {
    setAttribute() {},
    play: async () => {},
    pause() { this.paused = true; },
    remove() { this.removed = true; },
  });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: request ? () => request(stream) : async () => stream },
  });
  t.after(() => { delete navigator.mediaDevices; delete globalThis.document; });
  globalThis.document = { createElement: () => video };
  return { video, stops: () => stops, track };
}

test('camera waits for a displayed frame while the phone stays still, and releases the stream on exit', async t => {
  const { video, stops, track } = cameraFixture(t);
  const abort = new AbortController();
  const stages = [];
  let ended = 0;
  video.requestVideoFrameCallback = callback => { video.nextFrame = callback; return 1; };
  const opened = openCamera({ prepend() {} }, abort.signal, stage => stages.push(stage), () => { ended++; });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(stages, ['cameraStreamReady']);
  assert.equal(video.playsInline && video.autoplay && video.muted, true);
  video.nextFrame();
  await opened;
  assert.deepEqual(stages, ['cameraStreamReady', 'cameraFirstFrame']);
  track.dispatchEvent(new Event('ended'));
  assert.equal(ended, 1);
  abort.abort();
  assert.equal(stops(), 1);
  assert.equal(video.srcObject, null);
  assert.equal(video.removed, true);
});

test('exiting before permission resolves stops a late camera stream', async t => {
  let grant;
  const { stops } = cameraFixture(t, stream => new Promise(resolve => { grant = () => resolve(stream); }));
  const abort = new AbortController();
  const opened = openCamera({ prepend: () => assert.fail('video attached after exit') }, abort.signal);
  abort.abort();
  grant();
  await assert.rejects(opened, { name: 'AbortError' });
  assert.equal(stops(), 1);
});

test('orientation denial is independent from camera readiness and registers no sensor listener', async t => {
  const browser = new EventTarget();
  let permissionRequests = 0;
  browser.DeviceOrientationEvent = { requestPermission: async () => { permissionRequests++; return 'denied'; } };
  globalThis.window = browser;
  t.after(() => { delete globalThis.window; });
  optionalOrientation(new AbortController().signal, () => assert.fail('unexpected orientation callback'));
  assert.equal(permissionRequests, 1);
  await new Promise(resolve => setImmediate(resolve));
  browser.dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha: 0, beta: 0, gamma: 0 }));
});
