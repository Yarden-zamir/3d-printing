import { $ } from './forms.js';

// Three contact sheets per object. Decode one only after a gesture, never on a grid render.
const sheets = new Map();
const shown = new WeakMap();
const visible = new IntersectionObserver((entries) => {
  for (const entry of entries) entry.target.classList.toggle('in-view', entry.isIntersecting);
});
const limit = (n, min, max) => Math.min(max, Math.max(min, n));
function loadSheet(id, kind) {
  const key = id + '-' + kind;
  if (sheets.has(key)) {
    const value = sheets.get(key);
    sheets.delete(key);
    sheets.set(key, value);
    return value;
  }
  const img = new Image();
  const packed = document.getElementById('sheet-' + key);
  img.src = packed ? 'data:image/webp;base64,' + packed.textContent : '/orbit/' + key + '.webp';
  const promise = img
    .decode()
    .then(() => img)
    .catch((error) => {
      if (sheets.get(key) === promise) sheets.delete(key);
      throw error;
    });
  sheets.set(key, promise);
  if (sheets.size > 2) sheets.delete(sheets.keys().next().value);
  return promise;
}
const rgb = (hex) => [1, 3, 5].map((x) => parseInt(hex.slice(x, x + 2), 16));
function sourceTone(image) {
  if (!image?.naturalWidth) return [219, 78, 52];
  const sample = document.createElement('canvas');
  sample.width = sample.height = 24;
  const ctx = sample.getContext('2d');
  ctx.drawImage(image, 0, 0, 24, 24);
  const data = ctx.getImageData(0, 0, 24, 24).data,
    colors = [[], [], []];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] >= 200) for (let j = 0; j < 3; j++) colors[j].push(data[i + j]);
  }
  return colors.map((v) => v.sort((a, b) => a - b)[v.length >> 1] ?? 110);
}
function sheetCell(yaw, pitch, precise) {
  const a = ((yaw % 360) + 360) % 360;
  const row = Math.round(pitch / 25);
  const side = Math.round(a / 90) % 4;
  if (Math.abs(pitch) >= 84) return ['inspect', pitch > 0 ? 4 : 5, 3, 2];
  if (row) return ['orbit', (row < 0 ? row + 3 : row + 2) * 24 + (Math.round(a / 15) % 24), 12, 12];
  if (precise && Math.abs(a - Math.round(a / 90) * 90) < 3.75) return ['inspect', [0, 2, 1, 3][side], 3, 2];
  return ['spin', Math.round(a / 7.5) % 48, 8, 6];
}

// Red and blue contain images lit from opposite sides. Mix their brightness with the selected paint.
function paintFrame(canvas, image, [, n, cols, rows], state, compact) {
  const w = image.naturalWidth / cols,
    h = image.naturalHeight / rows;
  const scale = compact ? Math.min(1, 300 / h) : 1;
  const width = Math.round(w * scale),
    height = Math.round(h * scale);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(image, (n % cols) * w, Math.floor(n / cols) * h, w, h, 0, 0, width, height);
  const picture = ctx.getImageData(0, 0, width, height);
  const px = picture.data,
    lights = state.light,
    colors = state.colors;
  for (let y = 0; y < height; y++) {
    const d = (y / height) * (colors.length - 1);
    const a = colors[Math.floor(d)],
      b = colors[Math.ceil(d)],
      t = d % 1;
    const r = a[0] + (b[0] - a[0]) * t,
      g = a[1] + (b[1] - a[1]) * t,
      blue = a[2] + (b[2] - a[2]) * t;
    for (let i = 4 * width * y, end = i + width * 4; i < end; i += 4) {
      if (!px[i + 3]) continue;
      const brightness = (px[i] * (1 - lights) + px[i + 2] * lights) / 164;
      const glint = Math.max(0, brightness - 1.03) * 120;
      px[i] = r * brightness + glint;
      px[i + 1] = g * brightness + glint;
      px[i + 2] = blue * brightness + glint;
    }
  }
  ctx.putImageData(picture, 0, 0);
}

function camera(surface, id, state, stopPlaying) {
  const base = $('img', surface);
  let canvas = document.createElement('canvas');
  canvas.className = 'orbit-frame';
  canvas.setAttribute('aria-hidden', 'true');
  const compact = surface.classList.contains('art');
  let version = 0,
    queued,
    last = '',
    engine,
    disposed = false;
  let privateMode = !compact && typeof window.openWorkshopMesh === 'function';
  const active = () => !disposed && surface.isConnected;
  async function render() {
    queued = undefined;
    if (!active()) return;
    if (!state.colors) state.colors = [sourceTone(base)];
    if (!canvas.isConnected) surface.append(canvas);
    if (privateMode) {
      if (!engine) engine = window.openWorkshopMesh(id, canvas);
      try {
        const mesh = await engine;
        if (!active()) return;
        mesh.draw(state);
        surface.dataset.frame = 'mesh';
        surface.classList.add('turned');
        return;
      } catch {
        privateMode = false;
        const replacement = canvas.cloneNode();
        replacement.classList.remove('true-mesh');
        canvas.replaceWith(replacement);
        canvas = replacement;
        surface.classList.add('mesh-fallback');
      }
    }
    canvas.style.transform = `translate(${state.x}px, ${state.y}px) scale(${state.zoom})`;
    const frame = sheetCell(state.yaw, state.pitch, !compact && !state.playing);
    const stamp = [frame[0], frame[1], state.colors, state.light].join(':');
    if (last === stamp) return;
    last = stamp;
    const token = ++version;
    surface.classList.add('awaiting-frame');
    try {
      const sheet = await loadSheet(id, frame[0]);
      if (!active() || version !== token) return;
      paintFrame(canvas, sheet, frame, state, compact);
      surface.dataset.frame = frame[0] + '-' + frame[1];
      surface.classList.add('turned');
      surface.classList.remove('frame-missing');
    } catch {
      if (version === token) {
        stopPlaying?.();
        cancelAnimationFrame(queued);
        queued = undefined;
        last = '';
        surface.classList.add('frame-missing');
      }
    } finally {
      if (version === token) surface.classList.remove('awaiting-frame');
    }
  }
  function schedule() {
    if (queued === undefined && active()) queued = requestAnimationFrame(render);
  }
  function dispose() {
    disposed = true;
    cancelAnimationFrame(queued);
    version++;
    if (engine) engine.then((m) => m.close()).catch(() => {});
    canvas.remove();
  }
  return { schedule, dispose };
}

const initialView = () => ({ yaw: 0, pitch: 0, zoom: 1, x: 0, y: 0, light: 0.18, playing: false });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function gestures(surface, state, draw, full, pause, reset) {
  const points = new Map();
  let moved = false,
    start,
    lastSpan,
    suppressUntil = 0;
  function position() {
    const [a, b] = points.values();
    if (!b) return a;
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  function updatePinch() {
    const [a, b] = points.values();
    lastSpan = b ? distance(a, b) : 0;
    start = position();
  }
  function rotate(degrees) {
    // The pole views have only one angle. Step onto the nearest ring when turning sideways.
    if (degrees && Math.abs(state.pitch) >= 84) state.pitch = Math.sign(state.pitch) * 75;
    state.yaw += degrees;
  }
  function turn(x, y) {
    if (full) state.pitch = limit(state.pitch - (y * 170) / surface.clientHeight, -90, 90);
    rotate((x * 260) / Math.max(145, surface.clientWidth));
    draw();
  }
  function zoom(factor) {
    state.zoom = limit(state.zoom * factor, 0.72, 4.5);
    if (state.zoom <= 1) state.x = state.y = 0;
    draw();
  }
  surface.addEventListener('dragstart', (e) => e.preventDefault());
  surface.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || (!full && !e.isPrimary) || points.size >= 2) return;
    pause();
    if (!points.size) {
      moved = false;
      suppressUntil = 0;
    }
    points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    surface.setPointerCapture(e.pointerId);
    updatePinch();
    if (points.size === 2) moved = true;
  });
  surface.addEventListener('pointermove', (e) => {
    if (!points.has(e.pointerId)) return;
    points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = position();
    const dx = now.x - start.x,
      dy = now.y - start.y;
    if (!moved && Math.hypot(dx, dy) < 6) return;
    const flat = !full || (e.pointerType === 'touch' && !surface.classList.contains('free-orbit'));
    if (!moved && flat && Math.abs(dy) > Math.abs(dx)) return;
    moved = true;
    surface.classList.add('dragging');
    if (points.size === 2 || (full && e.shiftKey)) {
      if (points.size === 2) {
        const spread = distance(...points.values());
        if (lastSpan > 1) zoom(spread / lastSpan);
        lastSpan = spread;
      }
      state.x = limit(state.x + dx, -surface.clientWidth * 0.8, surface.clientWidth * 0.8);
      state.y = limit(state.y + dy, -surface.clientHeight * 0.8, surface.clientHeight * 0.8);
      draw();
    } else turn(dx, flat ? 0 : dy);
    start = now;
  });
  const finish = (e) => {
    if (!points.delete(e.pointerId)) return;
    if (moved) suppressUntil = performance.now() + 550;
    if (points.size) updatePinch();
    else surface.classList.remove('dragging');
  };
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
    surface.addEventListener(event, finish);
  surface.addEventListener(
    'click',
    (e) => {
      if (e.detail && performance.now() < suppressUntil) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true,
  );
  surface.addEventListener(
    'wheel',
    (e) => {
      const x = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
      const horizontal = x && (e.shiftKey || Math.abs(x) > Math.abs(e.deltaY));
      if (!horizontal && !(full && (e.ctrlKey || surface.classList.contains('free-orbit')))) return;
      if (!full && e.ctrlKey) return;
      if (e.cancelable) e.preventDefault();
      pause();
      if (horizontal) turn(-x * (e.deltaMode === 1 ? 13 : 1), 0);
      else zoom(Math.exp(-e.deltaY * 0.003));
    },
    { passive: false },
  );
  (surface.closest('a') || surface).addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const key = e.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-', '0'].includes(key)) return;
    if (!full && !key.match(/Left|Right|0/)) return;
    e.preventDefault();
    if (key === '0' && reset) return reset();
    pause();
    if (key === '0') Object.assign(state, initialView());
    if (key === '+' || key === '=') zoom(1.25);
    if (key === '-') zoom(0.8);
    if (key === 'ArrowLeft') rotate(-15);
    if (key === 'ArrowRight') rotate(15);
    if (key === 'ArrowUp') state.pitch = limit(state.pitch + 25, -90, 90);
    if (key === 'ArrowDown') state.pitch = limit(state.pitch - 25, -90, 90);
    draw();
  });
  return zoom;
}

export function bindSpins(container) {
  visible.disconnect();
  for (const s of document.querySelectorAll('[data-spin]')) visible.observe(s);
  for (const surface of container.querySelectorAll('[data-spin]')) {
    if (shown.has(surface)) continue;
    const state = initialView();
    let view;
    const start = () => {
      view ||= camera(surface, surface.dataset.spin, state);
      view.schedule();
    };
    gestures(surface, state, start, false, () => {});
    shown.set(surface, (item) => {
      state.colors = item.paints.length ? item.paints.map(rgb) : undefined;
      view?.schedule();
    });
  }
}

export function spinColor(surface, item) {
  shown.get(surface)?.(item);
}

export function modelInspector(surface, model) {
  const host = surface.closest('.model-panel'),
    image = $('img', surface);
  const state = initialView();
  const baseColor = image
    .decode()
    .then(() => sourceTone(image))
    .catch(() => [220, 75, 52]);
  const isCase = ['oneplus', 'wave', 'pixel'].includes(model.source);
  $('.camera-tools', host).innerHTML = `
    <div class="view-tools">
      <div class="view-row" role="group" aria-label="Preset views">
        <button data-view="0">${isCase ? 'Artwork' : 'Face'}</button><button data-view="180">${isCase ? 'Inside' : 'Back'}</button>
        <button data-view="90">Left</button><button data-view="270">Right</button><button data-view="top">Top</button><button data-view="base">Base</button>
      </div>
      <div class="view-row adjustments"><button data-auto aria-pressed="false">Spin</button>
        <button data-scale="0.8" aria-label="Zoom out">−</button><button data-scale="1.25" aria-label="Zoom in">+</button>
        <button data-home>Reset</button><label>Light <input type="range" min="0" max="100" value="${Math.round(state.light * 100)}"></label>
      </div>
      <p class="sub desktop-instructions">Drag to rotate · Shift + drag to pan · Ctrl + scroll to zoom</p>
      <p class="sub touch-instructions">Swipe sideways to turn. Use free orbit to tilt and pinch.</p>
    </div>`;
  const free = $('[data-free]', host),
    wide = $('[data-wide]', host);
  function freeOrbit(on) {
    surface.classList.toggle('free-orbit', on);
    free.setAttribute('aria-pressed', String(on));
    free.textContent = on ? 'Release orbit' : 'Free orbit';
    $('.touch-instructions', host).textContent = on
      ? 'Drag to tilt or turn. Pinch to zoom. Use two fingers to pan.'
      : 'Swipe sideways to turn. Use free orbit to tilt and pinch.';
  }
  free.onclick = () => {
    freeOrbit(!surface.classList.contains('free-orbit'));
    draw();
  };
  wide.onclick = () => {
    const expanded = host.closest('.detail').classList.toggle('wide-model');
    wide.setAttribute('aria-pressed', String(expanded));
    wide.setAttribute('aria-label', expanded ? 'Normal size' : 'Expand on page');
    wide.title = expanded ? 'Normal size' : 'Expand on page';
    draw();
    host.scrollIntoView({ block: 'nearest' });
  };
  const view = camera(surface, model.id, state, pause);
  const auto = $('[data-auto]', host),
    slider = $('input', host);
  let last = 0,
    raf;
  const draw = () => {
    view.schedule();
    const preset =
      state.pitch === 90
        ? 'top'
        : state.pitch === -90
          ? 'base'
          : state.pitch
            ? ''
            : String(((state.yaw % 360) + 360) % 360);
    for (const button of host.querySelectorAll('[data-view]'))
      button.setAttribute('aria-pressed', String(!state.playing && button.dataset.view === preset));
    slider.value = String(Math.round(state.light * 100));
  };
  function pause() {
    state.playing = false;
    cancelAnimationFrame(raf);
    auto.setAttribute('aria-pressed', 'false');
    auto.textContent = 'Spin';
  }
  const zoom = gestures(surface, state, draw, true, pause, reset);
  for (const b of host.querySelectorAll('[data-view]'))
    b.onclick = () => {
      pause();
      Object.assign(state, {
        yaw: Number(b.dataset.view) || 0,
        pitch: b.dataset.view === 'top' ? 90 : b.dataset.view === 'base' ? -90 : 0,
        x: 0,
        y: 0,
      });
      draw();
    };
  for (const b of host.querySelectorAll('[data-scale]'))
    b.onclick = () => {
      pause();
      zoom(Number(b.dataset.scale));
    };
  slider.oninput = () => {
    state.light = Number(slider.value) / 100;
    draw();
  };
  function reset() {
    pause();
    Object.assign(state, initialView());
    freeOrbit(false);
    draw();
  }
  $('[data-home]', host).onclick = reset;
  function tick(now) {
    if (!state.playing || !surface.isConnected) return;
    state.yaw += Math.min(now - last, 64) * 0.078;
    last = now;
    view.schedule();
    raf = requestAnimationFrame(tick);
  }
  auto.onclick = () => {
    if (state.playing) {
      pause();
      draw();
      return;
    }
    state.playing = true;
    state.pitch = 0;
    auto.setAttribute('aria-pressed', 'true');
    auto.textContent = 'Pause';
    last = performance.now();
    draw();
    raf = requestAnimationFrame(tick);
  };
  const inSight = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting && state.playing) pause();
  });
  inSight.observe(surface);
  host.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    pause();
    freeOrbit(false);
    if (host.closest('.wide-model')) wide.click();
  });
  if (window.openWorkshopMesh) view.schedule();
  let rev = 0;
  return {
    async paint(item) {
      const ticket = ++rev;
      const palette = item.paints.length ? item.paints.map(rgb) : [await baseColor];
      if (ticket !== rev) return;
      state.colors = palette;
      if (surface.classList.contains('turned') || window.openWorkshopMesh) view.schedule();
    },
    dispose() {
      pause();
      inSight.disconnect();
      view.dispose();
    },
  };
}
