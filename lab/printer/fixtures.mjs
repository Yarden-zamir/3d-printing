import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { openStore } from '../store.mjs';

export function fresh(t) {
  const home = mkdtempSync(join(tmpdir(), 'lab-diagnose-'));
  const store = openStore(home);
  t.after(() => { store.close(); rmSync(home, { recursive: true }); });
  return store;
}

// Small uncompressed ZIPs exercise the real slice reader without shipping private slices.
export function zip(store, plates) {
  const local = [], index = [];
  let offset = 0;
  for (const [filename, text] of plates) {
    const name = Buffer.from(filename), bytes = Buffer.from(text);
    const h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50); h.writeUInt16LE(20, 4);
    h.writeUInt32LE(crc32(bytes), 14); h.writeUInt32LE(bytes.length, 18); h.writeUInt32LE(bytes.length, 22);
    h.writeUInt16LE(name.length, 26);
    c.writeUInt32LE(0x02014b50); c.writeUInt16LE(20, 4); h.copy(c, 6, 4); c.writeUInt32LE(offset, 42);
    local.push(h, name, bytes); index.push(c, name);
    offset += h.length + name.length + bytes.length;
  }
  const end = Buffer.alloc(22), directory = Buffer.concat(index);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(plates.length, 8); end.writeUInt16LE(plates.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  const path = join(store.home, 'test.gcode.3mf');
  writeFileSync(path, Buffer.concat([...local, directory, end]));
  return path;
}
