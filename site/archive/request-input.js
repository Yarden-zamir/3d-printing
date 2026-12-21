// Only documented embed hosts receive a frame. Plain links stay private until the visitor opens one.
const platforms = new Map([
  ['makerworld.com', 'MakerWorld'],
  ['printables.com', 'Printables'],
  ['thingiverse.com', 'Thingiverse'],
  ['sketchfab.com', 'Sketchfab'],
  ['tinkercad.com', 'Tinkercad'],
  ['thangs.com', 'Thangs'],
  ['cults3d.com', 'Cults3D'],
  ['myminifactory.com', 'MyMiniFactory'],
  ['pinshape.com', 'Pinshape'],
  ['3dwarehouse.sketchup.com', '3D Warehouse'],
  ['onshape.com', 'Onshape'],
  ['grabcad.com', 'GrabCAD'],
]);
export function parseModelLink(raw) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 1200) return null;
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    !url.hostname.includes('.') ||
    url.href.length > 1200
  )
    return null;
  const host = url.hostname.replace(/^www\./, '');
  const path = url.pathname,
    name = platforms.get(host) || url.hostname;
  let embed = '',
    title = '';
  if (!url.port && host === 'sketchfab.com') {
    const match = path.match(
      /^\/(?:3d-models|models)\/(?:[^/]+-)?([a-f0-9]{32}|[a-zA-Z0-9]{27})(?:\/embed)?\/?$/i,
    );
    if (match) embed = 'https://sketchfab.com/models/' + match[1] + '/embed';
  } else if (!url.port && host === 'tinkercad.com') {
    const match = path.match(/^\/(?:things|embed)\/([A-Za-z0-9]{11})(?:-[^/]+)?\/?$/);
    if (match) embed = 'https://www.tinkercad.com/embed/' + match[1];
  } else if (!url.port && host === 'printables.com') {
    const match = path.match(/^\/(?:[a-z]{2}\/)?(?:model|embed)\/(\d+)(?:-[^/]+)?(?:\/[^/]*)?\/?$/);
    if (match) embed = 'https://www.printables.com/embed/' + match[1];
  }
  if (platforms.has(host)) {
    const part =
      path
        .split('/')
        .filter(Boolean)
        .find((s) => /^\d+-./.test(s)) ||
      path.split('/').filter(Boolean).at(-1) ||
      '';
    try {
      title = decodeURIComponent(part)
        .replace(/^\d+-/, '')
        .replace(/-[\da-f]{32}$/i, '')
        .replace(/[-_]+/g, ' ');
    } catch {
      /* Display the original URL below. */
    }
  }
  return { href: url.href, name, title, embed };
}

export function renderModelLink(root, link) {
  root.replaceChildren();
  if (!link) return;
  const box = document.createElement('div');
  box.className = 'model-link';
  const copy = document.createElement('div');
  const label = document.createElement('b');
  label.textContent = link.name;
  const url = document.createElement('a');
  url.href = link.href;
  url.target = '_blank';
  url.rel = 'noopener noreferrer';
  url.textContent = (link.title || new URL(link.href).hostname) + ' ↗';
  url.title = link.href;
  copy.append(label, url);
  box.append(copy);
  if (link.embed) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'link';
    button.textContent = 'Load preview';
    button.setAttribute('aria-expanded', 'false');
    button.onclick = () => {
      if (root.querySelector('iframe')) {
        root.querySelector('iframe').remove();
        button.textContent = 'Load preview';
        button.setAttribute('aria-expanded', 'false');
        return;
      }
      const frame = document.createElement('iframe');
      frame.title = link.name + ' model preview';
      frame.sandbox = 'allow-scripts allow-same-origin allow-popups';
      frame.referrerPolicy = 'no-referrer';
      frame.allow = 'fullscreen';
      frame.src = link.embed;
      frame.className = 'model-embed';
      root.append(frame);
      button.textContent = 'Close preview';
      button.setAttribute('aria-expanded', 'true');
    };
    box.append(button);
  }
  root.append(box);
}

// Keep the displayed attachment and the name Kitshn saves identical. Never truncate an extension.
export function storedFilename(name) {
  return name.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '');
}
export function fileProblem(file, limits) {
  if (!file.size) return 'This file is empty.';
  if (file.size > limits.perFileBytes)
    return 'This file is over ' + limits.perFileBytes / (1024 * 1024) + ' MiB.';
  if (!file.name || /[\u0000-\u001f/\\\u202a-\u202e\u2066-\u2069]/.test(file.name))
    return 'Use a shorter, plain filename.';
  const name = storedFilename(file.name);
  if (name.length > 128) return 'Shorten the filename to 128 characters including its extension.';
  if (/(^|\.)gcode\.3mf$/i.test(name))
    return 'Attach the model before slicing, without printer instructions.';
  if (!limits.formats.includes(name.split('.').pop().toLowerCase()) || !name.includes('.'))
    return 'Choose a supported 3D model file.';
  return '';
}
