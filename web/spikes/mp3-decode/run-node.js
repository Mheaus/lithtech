// node run-node.js <mpg123|minimp3> <in.mp3> <out.pcm> <repeats>
const fs = require('fs');
const path = require('path');
const [dec, input, output, repeats] = process.argv.slice(2);
const createDecoder = require(path.resolve(__dirname, 'out/wasm', `decode-${dec}.js`));
createDecoder({ print: (l) => console.log('node ' + l), printErr: console.error }).then((m) => {
  m.FS.writeFile('/in.mp3', fs.readFileSync(input));
  m.callMain([dec, '/in.mp3', '/out.pcm', repeats]);
  fs.writeFileSync(output, m.FS.readFile('/out.pcm'));
});
