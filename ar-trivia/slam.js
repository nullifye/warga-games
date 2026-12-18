// The MIT engine build omits world tracking. Load the distributed SLAM binary on demand.
const engineURL = 'https://cdn.jsdelivr.net/npm/@8thwall/engine-binary@1.0.0/dist/xr.js';
let loading;

function loadEngine() {
  if (window.XR8?.XrController) return Promise.resolve(window.XR8);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = engineURL;
    script.crossOrigin = 'anonymous';
    script.dataset.preloadChunks = 'slam';
    function finish(error) {
      clearTimeout(timeout);
      window.removeEventListener('xrloaded', ready);
      if (error) {
        loading = undefined;
        script.remove();
        reject(error);
      } else resolve(window.XR8);
    }
    const ready = () => finish();
    const failed = () => finish(new Error('Engine 8th Wall tidak dapat dimuatkan.'));
    const timeout = setTimeout(failed, 18000);
    window.addEventListener('xrloaded', ready, { once: true });
    script.onerror = failed;
    document.head.append(script);
  });
  return loading;
}

export function startSlam(stage, onFrame, onError, onStage) {
  const canvas = document.createElement('canvas');
  stage.prepend(canvas);
  let stopped = false;
  let engine;
  let modules;
  let stream;
  const sizeCanvas = () => {
    const ratio = Math.min(devicePixelRatio, 1.5);
    canvas.width = Math.max(1, Math.round(stage.clientWidth * ratio));
    canvas.height = Math.max(1, Math.round(stage.clientHeight * ratio));
  };
  sizeCanvas();
  const resize = new ResizeObserver(sizeCanvas);
  resize.observe(stage);

  const orientation = event => {
    if ([event.alpha, event.beta, event.gamma].every(Number.isFinite)) {
      onStage('slamOrientation');
      window.removeEventListener('deviceorientation', orientation);
    }
  };
  window.addEventListener('deviceorientation', orientation);
  const fail = error => {
    if (!stopped) onError(error instanceof Error ? error : new Error('Sesi SLAM terhenti.'));
  };
  loadEngine().then(xr => {
    if (stopped) return;
    onStage('engineReady');
    const allowedDevices = xr.XrConfig.device().MOBILE;
    if (!xr.XrDevice.isDeviceBrowserCompatible({ allowedDevices })) {
      throw new Error('Pelayar atau peranti ini tidak menyokong SLAM 8th Wall.');
    }
    engine = xr;
    xr.XrController.configure({ scale: 'absolute', disableWorldTracking: false, imageTargets: [] });
    modules = [
      xr.GlTextureRenderer.pipelineModule(),
      xr.XrController.pipelineModule(),
      {
        name: 'jejak-world',
        onStart: () => {
          if (stopped) return;
          // Tetapkan pose awal untuk integrasi Three.js tersuai; SLAM mengemas kini pose selepas ini.
          xr.XrController.updateCameraProjectionMatrix({
            origin: { x: 0, y: 1.35, z: 0 },
            facing: { x: 0, y: 0, z: 0, w: 1 },
          });
        },
        onUpdate: ({ processCpuResult }) => {
          if (stopped) return;
          const reality = processCpuResult?.reality;
          if (reality) {
            onStage('slamFrame');
            if (reality.trackingReason === 'INITIALIZING') onStage('slamInitializing');
            if (reality.trackingStatus === 'NORMAL') onStage('slamNormal');
          }
          onFrame(reality);
        },
        onCameraStatusChange: ({ status, stream: feed }) => {
          if (feed && stopped) feed.getTracks().forEach(track => track.stop());
          else if (feed) stream = feed;
          if (!stopped && status === 'hasVideo') onStage('cameraActive');
          if (status === 'failed') fail(new Error('Kamera 8th Wall gagal dibuka. Semak izin kamera Safari.'));
        },
        onException: fail,
      },
    ];
    xr.addCameraPipelineModules(modules);
    return xr.run({ canvas, allowedDevices, glContextConfig: { alpha: false }, cameraConfig: { direction: xr.XrConfig.camera().BACK } });
  }).catch(fail);

  return () => {
    if (stopped) return;
    stopped = true;
    try { engine?.stop(); } catch { /* Startup may have stopped the engine already. */ }
    stream?.getTracks().forEach(track => track.stop());
    window.removeEventListener('deviceorientation', orientation);
    resize.disconnect();
    canvas.remove();
    for (const module of modules ?? []) {
      try { engine.removeCameraPipelineModule(module.name); } catch { /* Module was not installed. */ }
    }
  };
}
