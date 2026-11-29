// Put the side modules into the in-memory FS before main() runs, so dlopen
// compiles them synchronously (the engine's case, no emscripten_dlopen).
Module.preRun = Module.preRun || [];
Module.preRun.push(function () {
  var files = Module.sideModules || ['libclient.so', 'libserver.so', 'libfx.so'];
  if (typeof process === 'object' && typeof require === 'function') {
    var fs = require('fs'), path = require('path');
    files.forEach(function (f) { FS.writeFile('/' + f, fs.readFileSync(path.join(__dirname, f))); });
    return;
  }
  files.forEach(function (f) {
    addRunDependency('side:' + f);
    fetch(f).then(function (r) { return r.arrayBuffer(); }).then(function (b) {
      FS.writeFile('/' + f, new Uint8Array(b));
      removeRunDependency('side:' + f);
    });
  });
});
