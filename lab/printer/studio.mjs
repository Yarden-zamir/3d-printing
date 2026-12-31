import childProcess from 'node:child_process';
import { win32 } from 'node:path';
import { fileURLToPath } from 'node:url';

const helper = fileURLToPath(new URL('./studio.ps1', import.meta.url));
const refusals = new Map([
  ['request', 'Invalid Studio request'],
  ['process', 'Need one running Bambu Studio in this session'],
  ['signature', 'Studio signature or publisher could not be verified'],
  ['window', 'Need one visible, ready Bambu Studio main window without dialogs'],
  ['binding', 'Studio does not expose a unique Task Sent row with this printer, title and subtask_id'],
  ['control', 'Studio does not expose a unique, enabled, non-toggle task button'],
  ['changed', 'Studio target changed during validation'],
  ['unavailable', 'Studio UI Automation unavailable'],
]);

function refused(message) {
  return Object.assign(new Error(message), { code: 'STUDIO_REFUSED' });
}

function label(text) {
  return typeof text === 'string' && text.length > 0 && text === text.trim() &&
    !/[\p{Cc}\p{Cs}…]|\.\.\./u.test(text) && text !== 'N/A';
}

// Calling this function is the explicit Studio route, never an automatic retry.
// Approval and pre/post MQTT observations belong to the caller.
export async function studio(action, { value, title, job, printer = 'Carl' } = {}) {
  if (action === 'light') throw refused('Studio Lamp is a toggle; no safe on/off control');
  if (action === 'speed') throw refused('Studio speed levels use a custom, unbound popup');
  if (action === 'ams') throw refused('Studio Retry is not uniquely bound to this AMS operation');
  if (!['pause', 'resume', 'stop'].includes(action) || value != null)
    throw refused('Unsupported Studio action or value');
  if (!label(printer) || !label(title) || typeof job !== 'string' || !/^[1-9][0-9]{0,18}$/.test(job))
    throw refused('Need exact printer, title and nonzero cloud subtask_id');
  if (process.platform !== 'win32' || !process.env.SystemRoot)
    throw refused('Studio UI Automation requires Windows');
  if (!process.env.LAB_STUDIO_PUBLISHER?.trim())
    throw refused('Set LAB_STUDIO_PUBLISHER to the trusted Authenticode signer subject');

  const shell = win32.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const request = { button: action[0].toUpperCase() + action.slice(1), printer, title, job };
  // No shell interpolation, printer data in argv, output reflection or retries.
  const result = await new Promise(resolve => {
    let inputFailed = false;
    const child = childProcess.execFile(shell, ['-NoProfile', '-NonInteractive', '-Mta', '-File', helper],
      { windowsHide: true, timeout: 10000, maxBuffer: 1024 },
      (error, stdout) => resolve(error || inputFailed ? 'unknown' : stdout.trim()));
    child.stdin.on('error', () => { inputFailed = true; });
    child.stdin.end(JSON.stringify(request));
  }).catch(() => 'unknown');
  if (result === 'invoked') return { invoked: true };
  if (refusals.has(result)) throw refused(refusals.get(result));
  throw Object.assign(new Error('Studio delivery unknown; check fresh printer state before any further action'),
    { code: 'STUDIO_UNKNOWN' });
}
