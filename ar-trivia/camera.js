function firstFrame(video, signal) {
  return new Promise((resolve, reject) => {
    let frame;
    const cleanup = () => {
      signal.removeEventListener('abort', abort);
      video.removeEventListener('loadeddata', loaded);
      video.removeEventListener('error', failed);
      if (frame !== undefined) video.cancelVideoFrameCallback?.(frame);
    };
    const ready = () => { cleanup(); resolve(); };
    const failed = () => { cleanup(); reject(new Error('Video kamera tidak dapat dimainkan.')); };
    const abort = () => { cleanup(); reject(signal.reason); };
    const loaded = () => {
      if (video.readyState >= 2 && video.videoWidth > 0) ready();
    };
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    video.addEventListener('error', failed, { once: true });
    if (video.requestVideoFrameCallback) {
      frame = video.requestVideoFrameCallback(() => { frame = undefined; ready(); });
    } else {
      video.addEventListener('loadeddata', loaded);
      loaded();
    }
  });
}

export async function openCamera(stage, signal, onStage, onEnded) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  const tracks = stream.getTracks();
  const stopTracks = () => tracks.forEach(track => track.stop());
  if (signal.aborted) {
    stopTracks();
    throw signal.reason;
  }
  const video = document.createElement('video');
  video.autoplay = video.muted = video.playsInline = true;
  video.setAttribute('aria-hidden', 'true');
  const close = () => {
    stopTracks();
    video.pause();
    video.srcObject = null;
    video.remove();
  };
  signal.addEventListener('abort', close, { once: true });
  for (const track of stream.getVideoTracks()) track.addEventListener('ended', onEnded, { signal });
  video.srcObject = stream;
  stage.prepend(video);
  onStage('cameraStreamReady');
  await Promise.all([firstFrame(video, signal), video.play()]);
  onStage('cameraFirstFrame');
}

export function optionalOrientation(signal, onOrientation) {
  const sensor = window.DeviceOrientationEvent;
  if (!sensor) return;
  // Safari memerlukan panggilan ini terus dalam tindakan tap. Kamera diteruskan walaupun ditolak.
  try {
    const permission = sensor.requestPermission?.() ?? 'granted';
    Promise.resolve(permission).then(result => {
      if (signal.aborted || result !== 'granted') return;
      window.addEventListener('deviceorientation', event => {
        if (![event.alpha, event.beta, event.gamma].every(Number.isFinite)) return;
        onOrientation(event, screen.orientation?.angle ?? window.orientation ?? 0);
      }, { signal });
    }).catch(() => {});
  } catch {
    // Seretan sudah tersedia.
  }
}
