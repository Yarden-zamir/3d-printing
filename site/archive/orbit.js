import { $ } from './forms.js';

const store = 'print-lab-shapes-v1';
const bytesOf = async (response) => {
  if (!response.ok || !response.body) throw Error('Missing preview');
  return new Uint8Array(await response.arrayBuffer());
};
async function fetchShape(hash, retry = false) {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw Error('Invalid preview key');
  const local = document.getElementById('shape-' + hash);
  const path = '/shapes/' + hash + '.bin';
  let cache;
  try {
    if (!local && window.caches) cache = await caches.open(store);
  } catch {
    /* Private browsing can block persistent storage. */
  }
  const cached = !retry && (await cache?.match(path).catch(() => null));
  const bytes = local
    ? Uint8Array.from(atob(local.textContent), (c) => c.charCodeAt(0))
    : await bytesOf(
        cached || (await fetch(path, { credentials: 'omit', signal: AbortSignal.timeout(15000) })),
      );
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  if (Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, '0')).join('') !== hash) {
    if (cached) {
      await cache.delete(path).catch(() => {});
      return fetchShape(hash, true);
    }
    throw Error('Unexpected preview version');
  }
  if (cache && !cached) cache.put(path, new Response(bytes)).catch(() => {});
  return bytes;
}
const recentShapes = new Map();
export function shapeBytes(hash) {
  if (recentShapes.has(hash)) return recentShapes.get(hash);
  const pending = fetchShape(hash);
  recentShapes.set(hash, pending);
  if (recentShapes.size > 8) recentShapes.delete(recentShapes.keys().next().value);
  pending.catch(() => {
    if (recentShapes.get(hash) === pending) recentShapes.delete(hash);
  });
  return pending;
}

// A single opening image near the viewport. Gesture or detail view starts 3D.

const sheets = new Map();
const shown = new Map();
const visible = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      entry.target.classList.toggle('in-view', entry.isIntersecting);
      const view = shown.get(entry.target);
      if (entry.isIntersecting) view?.start();
      else view?.suspend();
    }
  },
  { rootMargin: '180px 0px' },
);
const limit = (n, min, max) => Math.min(max, Math.max(min, n));
function loadSheet({ id, areas }, kind) {
  const key = id + '-' + kind;
  if (sheets.has(key)) {
    const value = sheets.get(key);
    sheets.delete(key);
    sheets.set(key, value);
    return value;
  }
  async function decode(name) {
    const img = new Image();
    const packed = document.getElementById('sheet-' + name);
    img.src = packed ? 'data:image/webp;base64,' + packed.textContent : '/orbit/' + name + '.webp';
    await img.decode();
    return img;
  }
  const promise = Promise.all([decode(key), areas && decode(key + '-mask')])
    .catch((error) => {
      if (sheets.get(key) === promise) sheets.delete(key);
      throw error;
    });
  sheets.set(key, promise);
  if (sheets.size > 2) sheets.delete(sheets.keys().next().value);
  return promise;
}
// Hovering a card is the first hint that someone may turn it. Fetch and compile the renderer, not a model.
let viewerLoad;
function loadViewer() {
  viewerLoad ||= Promise.resolve(window.PrintLab3D || import('./viewer.js')).catch((error) => {
    viewerLoad = undefined;
    throw error;
  });
  return viewerLoad;
}
function warmViewer() {
  if (!window.openWorkshopMesh && window.WebGL2RenderingContext)
    loadViewer()
      .then((viewer) => viewer.warm?.())
      .catch(() => {});
}
const rgb = (hex) => [1, 3, 5].map((x) => parseInt(hex.slice(x, x + 2), 16));
// tools/orbit.py renders a larger copy of spin[2] for the opening pose.
const spinSteps = 64,
  coverCell = 2;
const opening = { yaw: (coverCell * 360) / spinSteps, pitch: -5 };
function sheetCell(yaw, pitch, precise, atCover) {
  const a = ((yaw % 360) + 360) % 360;
  const row = Math.round(pitch / 25);
  const side = Math.round(a / 90) % 4;
  if (Math.abs(pitch) >= 84) return ['inspect', pitch > 0 ? 4 : 5, 3, 2];
  if (row) return ['orbit', (row < 0 ? row + 3 : row + 2) * 24 + (Math.round(a / 15) % 24), 12, 12];
  if (precise && pitch === 0 && Math.abs(a - Math.round(a / 90) * 90) < 3.75)
    return ['inspect', [0, 2, 1, 3][side], 3, 2];
  const cell = Math.round((a * spinSteps) / 360) % spinSteps;
  if ((precise || atCover) && cell === coverCell) return ['cover', 0, 1, 1];
  return ['spin', cell, 8, 8];
}

// Read pixels back from a canvas made for it, never from the visible one.
const scratch = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
// Red and blue contain images lit from opposite sides. Mix their brightness with the selected paint.
function paintFrame(canvas, [image, mask], [, n, cols, rows], state, compact) {
  const w = image.naturalWidth / cols,
    h = image.naturalHeight / rows;
  const scale = compact ? Math.min(1, 420 / h) : 1;
  const width = Math.round(w * scale),
    height = Math.round(h * scale);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  if (scratch.canvas.width !== width || scratch.canvas.height !== height) {
    scratch.canvas.width = width;
    scratch.canvas.height = height;
  }
  const ctx = scratch;
  ctx.imageSmoothingQuality = compact ? 'high' : 'low';
  const read = (sheet) => {
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(sheet, (n % cols) * w, Math.floor(n / cols) * h, w, h, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height);
  };
  const picture = read(image);
  const weights = mask && read(mask).data;
  const px = picture.data,
    lights = state.light;
  // Keep the apparent filament color stable as the broad face turns away from the key light.
  // Sample opaque pixels only. Leave some falloff so the edges still read as curved.
  let count = 0,
    sum = 0;
  for (let i = 0; i < px.length; i += 16) {
    if (px[i + 3] < 200) continue;
    sum += px[i] * (1 - lights) + px[i + 2] * lights;
    count++;
  }
  const gain = sum ? limit(((142 * count) / sum) ** 0.74, 0.75, 1.95) : 1;
  for (let y = 0; y < height; y++) {
    const row = state.palettes.map((colors) => {
      if (colors.length === 1) return colors[0];
      const d = (y / height) * (colors.length - 1);
      const a = colors[Math.floor(d)], b = colors[Math.ceil(d)];
      return a.map((v, j) => v + (b[j] - v) * (d % 1));
    });
    const [r, g, blue] = row[0];
    for (let i = 4 * width * y, end = i + width * 4; i < end; i += 4) {
      if (!px[i + 3]) continue;
      const brightness = ((px[i] * (1 - lights) + px[i + 2] * lights) * gain) / 146;
      const glint = Math.max(0, brightness - 1.03) * 120;
      let red = r, green = g, b = blue;
      // A lossless mask records antialiased coverage of each non-base area.
      for (let k = 1; k < row.length; k++) {
        const f = weights[i + k - 1] / 255;
        red += (row[k][0] - r) * f;
        green += (row[k][1] - g) * f;
        b += (row[k][2] - blue) * f;
      }
      px[i] = red * brightness + glint;
      px[i + 1] = green * brightness + glint;
      px[i + 2] = b * brightness + glint;
    }
  }
  canvas.getContext('2d').putImageData(picture, 0, 0);
}

function camera(surface, model, state, stopPlaying, previous) {
  const { id } = model;
  const pose = $('.model-pose', surface);
  let canvas = previous || document.createElement('canvas');
  if (previous) surface.classList.add('view-ready');
  canvas.className = 'orbit-frame';
  canvas.setAttribute('aria-hidden', 'true');
  const compact = surface.classList.contains('art');
  let version = 0,
    queued,
    last = '',
    engine,
    disposed = false;
  let privateMode =
    surface.classList.contains('orbit-surface') && typeof window.openWorkshopMesh === 'function';
  const active = () => !disposed && surface.isConnected;
  let attempt = 0,
    startRequested = false,
    loading = false,
    preview,
    resize,
    slow;
  let displayedYaw = state.yaw,
    catchingUp = false;
  // After waiting for bytes, advance only when a frame was actually drawn.
  function painted(yaw) {
    displayedYaw = yaw;
    if (catchingUp && yaw !== state.yaw) schedule();
    else catchingUp = false;
  }
  function suspend() {
    if (!preview && !loading && !startRequested) return;
    attempt++;
    surface.classList.remove('awaiting-frame');
    clearTimeout(slow);
    loading = false;
    preview?.close();
    preview = undefined;
    resize?.disconnect();
    startRequested = false;
  }
  function fallback() {
    clearTimeout(slow);
    preview?.close();
    preview = undefined;
    resize?.disconnect();
    loading = false;
    last = '';
    surface.classList.add('mesh-fallback');
    surface.classList.remove('awaiting-frame');
    schedule();
  }
  async function prepare() {
    if (startRequested || privateMode || !active()) return;
    const current = ++attempt;
    startRequested = true;
    loading = true;
    try {
      if (!window.WebGL2RenderingContext || !window.DecompressionStream) throw Error('3D unavailable');
      // Slow connections can still rotate with the image sheets while 3D loads.
      slow = setTimeout(() => {
        loading = false;
        if (active()) schedule();
      }, 220);
      const [viewer, bytes] = await Promise.all([
        loadViewer(),
        Promise.all(model.parts.map(shapeBytes)),
      ]);
      if (!active() || current !== attempt) return;
      const next = await viewer.openPreview(model, bytes, canvas, compact, fallback);
      if (!active() || current !== attempt) {
        next.close();
        return;
      }
      clearTimeout(slow);
      preview = next;
      loading = false;
      resize = new ResizeObserver(schedule);
      resize.observe(pose);
      schedule();
    } catch {
      if (active() && current === attempt) fallback();
    }
  }
  async function render() {
    queued = undefined;
    if (!active()) return;
    if (!canvas.isConnected) pose.append(canvas);
    pose.classList.toggle('in-use', state.playing || state.zoom !== 1);
    if (privateMode) {
      try {
        engine ||= window.openWorkshopMesh(id, canvas);
        const mesh = await engine;
        if (!active()) return;
        mesh.draw(state);
        pose.classList.toggle('straight', state.straight);
        surface.dataset.frame = 'mesh';
        surface.classList.add('view-ready');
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
    const gap = state.yaw - displayedYaw;
    if (loading && Math.abs(gap) > 12) catchingUp = true;
    if (state.straight) catchingUp = false;
    const yaw = catchingUp && Math.abs(gap) > 12 ? displayedYaw + Math.sign(gap) * 12 : state.yaw;
    if (preview) {
      last = '';
      try {
        version++;
        pose.classList.toggle('straight', state.straight);
        preview.draw({ ...state, yaw });
        painted(yaw);
        surface.classList.remove('awaiting-frame', 'frame-missing', 'mesh-fallback');
        surface.classList.add('view-ready');
        surface.dataset.frame = 'three';
        return;
      } catch {
        fallback();
        return;
      }
    }
    let frame = sheetCell(yaw, state.pitch, !state.playing, surface.dataset.frame === 'cover-0');
    // Retain the last visible image until the renderer can draw the requested pose.
    // Do not also download a whole image sheet while geometry is in flight.
    if (loading && frame[0] !== 'cover') {
      if (surface.classList.contains('view-ready')) {
        surface.classList.add('awaiting-frame');
        return;
      }
      frame = ['cover', 0, 1, 1];
    }
    const stamp = [frame[0], frame[1], ...state.palettes, state.light, state.straight].join(':');
    if (last === stamp) {
      if (surface.dataset.frame === frame[0] + '-' + frame[1]) {
        catchingUp = false;
        surface.classList.remove('awaiting-frame');
      }
      return;
    }
    last = stamp;
    const token = ++version;
    surface.classList.add('awaiting-frame');
    surface.classList.remove('frame-missing');
    try {
      let sheet;
      try {
        // Cards draw at 420 pixels, so they load a half-size copy of the cover.
        sheet = await loadSheet(model, compact && frame[0] === 'cover' ? 'card' : frame[0]);
      } catch (error) {
        // A missing high-resolution cover still has an identical pose on the spin sheet.
        if (frame[0] !== 'cover' || !active() || version !== token) throw error;
        sheet = await loadSheet(model, 'spin');
        frame = ['spin', coverCell, 8, 8];
      }
      if (!active() || version !== token) return;
      paintFrame(canvas, sheet, frame, state, compact);
      if (frame[0] !== 'cover' || !loading) painted(yaw);
      pose.classList.toggle('straight', state.straight);
      surface.dataset.frame = frame[0] + '-' + frame[1];
      surface.classList.add('view-ready');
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
    clearTimeout(slow);
    version++;
    if (engine) engine.then((m) => m.close()).catch(() => {});
    resize?.disconnect();
    preview?.close();
    if (pose.contains(canvas)) canvas.remove();
  }
  return { schedule, dispose, prepare, suspend };
}

const initialView = () => ({ ...opening, straight: false, zoom: 1, x: 0, y: 0, light: 0.18, playing: false });
function setPaint(model, state, item) {
  // A catalog swatch or old link replaces the main color, not the accents.
  const choices = item?.items || [item];
  state.palettes = (model.areas || [{ paints: [model.tone] }]).map(({ paints }, i) =>
    (choices[i]?.paints.length ? choices[i].paints : paints).map(rgb),
  );
}
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function gestures(surface, state, draw, full, pause, reset) {
  const points = new Map();
  let moved = false,
    strayed = false,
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
      moved = strayed = false;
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
    if (!moved && flat && Math.abs(dy) > Math.abs(dx)) {
      // Leave the model still, but do not treat the release as a click.
      strayed = true;
      return;
    }
    moved = true;
    surface.classList.add('dragging');
    if (points.size === 2 || (full && e.shiftKey)) {
      if (points.size === 2) {
        const spread = distance(...points.values());
        if (lastSpan > 1) zoom(spread / lastSpan);
        lastSpan = spread;
      }
      // Pan in screen coordinates, even when the model is displayed diagonally.
      const matrix = new DOMMatrixReadOnly(getComputedStyle($('.model-pose', surface)).transform).inverse();
      const delta = matrix.transformPoint({ x: dx, y: dy, w: 0 });
      state.x = limit(state.x + delta.x, -surface.clientWidth * 0.8, surface.clientWidth * 0.8);
      state.y = limit(state.y + delta.y, -surface.clientHeight * 0.8, surface.clientHeight * 0.8);
      draw();
    } else turn(dx, flat ? 0 : dy);
    start = now;
  });
  const finish = (e) => {
    if (!points.delete(e.pointerId)) return;
    if (moved || strayed) suppressUntil = performance.now() + 550;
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

// A click after a swipe opens the same side. Direct links still start at the gallery angle.
let openedCard;
export function bindSpins(container, byId) {
  visible.disconnect();
  for (const [s, view] of shown) {
    if (!s.isConnected) {
      view.dispose();
      shown.delete(s);
    }
  }
  for (const s of document.querySelectorAll('[data-spin]')) visible.observe(s);
  for (const surface of container.querySelectorAll('[data-spin]')) {
    if (shown.has(surface)) continue;
    const state = initialView();
    const model = byId.get(surface.dataset.spin);
    setPaint(model, state);
    const view = camera(surface, model, state);
    // Warm up on press. Touch waits for horizontal intent to keep page scrolling cheap.
    surface.addEventListener('pointerdown', (event) => {
      if (event.button === 0 && event.pointerType !== 'touch') view.prepare();
    });
    surface.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'mouse') warmViewer();
    });
    gestures(
      surface,
      state,
      () => {
        surface.classList.add('show-model');
        view.prepare();
        view.schedule();
      },
      false,
      () => {},
    );
    const link = surface.closest('a');
    // Native link dragging starts on the anchor, outside a nested preview's event path.
    if (link) link.draggable = false;
    link?.addEventListener('click', (event) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const canvas = $('canvas', surface);
      openedCard = {
        id: surface.dataset.spin,
        yaw: state.yaw,
        featured: surface.classList.contains('stage'),
        canvas,
        roll: canvas && getComputedStyle(canvas).rotate,
      };
    });
    let repaint = false;
    shown.set(surface, {
      start() {
        if (repaint || !surface.classList.contains('view-ready')) view.schedule();
        repaint = false;
      },
      suspend: view.suspend,
      dispose: view.dispose,
      paint(item) {
        setPaint(model, state, item);
        repaint = !surface.classList.contains('in-view');
        if (!repaint) view.schedule();
      },
    });
  }
}

export function spinColor(surface, item) {
  shown.get(surface)?.paint(item);
}

export function modelInspector(surface, model) {
  const host = surface.closest('.model-panel');
  const state = initialView();
  let previous;
  if (openedCard?.id === model.id) {
    if (!window.openWorkshopMesh) previous = openedCard.canvas;
    if (previous && openedCard.roll && openedCard.roll !== 'none') {
      previous.animate([{ rotate: openedCard.roll }, { rotate: '0deg' }], {
        duration: 220,
        easing: 'ease-out',
      });
    }
    state.yaw = openedCard.yaw;
    surface.classList.toggle('featured', openedCard.featured);
  }
  openedCard = undefined;
  setPaint(model, state);
  const isCase = ['oneplus', 'wave', 'pixel'].includes(model.source);
  $('.camera-tools', host).innerHTML = `
    <div class="view-tools">
      <div class="touch-row"><button type="button" data-free aria-pressed="false">Free orbit</button>
        <p class="sub touch-instructions">Swipe sideways to turn. Use free orbit to tilt and pinch.</p></div>
      <div class="view-row presets" role="group" aria-label="Preset views">
        <button data-view="0">${isCase ? 'Artwork' : 'Face'}</button><button data-view="180">${isCase ? 'Inside' : 'Back'}</button>
        <button data-view="90">Left</button><button data-view="270">Right</button><button data-view="top">Top</button><button data-view="base">Base</button>
      </div>
      <div class="view-row adjustments"><button data-auto aria-pressed="false">Spin</button>
        <button data-scale="0.8" aria-label="Zoom out">−</button><button data-scale="1.25" aria-label="Zoom in">+</button>
        <button data-home>Reset</button><label>Light <input type="range" min="0" max="100" value="${Math.round(state.light * 100)}"></label>
      </div>
      <p class="sub desktop-instructions">Drag to rotate · Shift + drag to pan · Ctrl + scroll to zoom</p>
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
  const view = camera(surface, model, state, pause, previous);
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
        straight: true,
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
    if (!surface.classList.contains('awaiting-frame')) state.yaw += Math.min(now - last, 64) * 0.078;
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
    if (Math.abs(state.pitch) >= 84) state.pitch = Math.sign(state.pitch) * 75;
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
  view.prepare();
  draw();
  return {
    paint(item) {
      setPaint(model, state, item);
      view.schedule();
    },
    palettes: () => state.palettes,
    pause,
    dispose() {
      pause();
      inSight.disconnect();
      view.dispose();
    },
  };
}
