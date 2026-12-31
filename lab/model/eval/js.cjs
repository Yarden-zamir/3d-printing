const { serialize } = require('@jscad/stl-serializer');
const { writeFileSync } = require('node:fs');
const parts = require(process.argv[2]);
for (const name of process.argv.slice(3)) {
  try {
    writeFileSync(name + '.stl', Buffer.concat(serialize({binary:true},parts[name]()).map(x=>Buffer.from(x))));
  } catch(e) { console.error(name,e.message); }
}
