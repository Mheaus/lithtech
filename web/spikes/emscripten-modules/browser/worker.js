const q = new URLSearchParams(location.search);
const dir = q.get('dir'), mode = q.get('mode') || 'same', order = q.get('order') || 'forward';
const post = (line) => postMessage({ line });
const base = '/out/' + dir + '/';
const origFetch = fetch;
self.fetch = (u, o) => origFetch(typeof u === 'string' && !u.startsWith('/') ? base + u : u, o);
self.Module = {
  arguments: [mode, order],
  locateFile: (p) => base + p,
  print: post, printErr: post,
  onExit: (c) => { post('exit ' + c); postMessage({ done: true }); },
  onAbort: (r) => { post('abort ' + r); postMessage({ done: true }); },
};
try { importScripts(base + 'main.js'); } catch (e) { post('importScripts failed: ' + e); postMessage({ done: true }); }
