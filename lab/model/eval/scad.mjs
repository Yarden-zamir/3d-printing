import { createOpenSCAD } from 'openscad-wasm-prebuilt';
import { readFileSync, writeFileSync } from 'node:fs';

const src = readFileSync(process.argv[2], 'utf8');
for (const part of process.argv.slice(3)) {
  try {
    const scad = (await createOpenSCAD({ printErr: console.error })).getInstance();
    scad.FS.writeFile('/src.scad', src);
    const exit = scad.callMain(['/src.scad', '--backend=Manifold', '--export-format=binstl',
      '-D', 'part=' + JSON.stringify(part), '-o', 'out.stl']);
    if (exit) throw Error('OpenSCAD: ' + exit);
    writeFileSync(part + '.stl', scad.FS.readFile('/out.stl'));
  } catch(e) { console.error(part,e.message); }
}
