onmessage = async (e) => {
  const r = {};
  try {
    const gl = e.data.canvas.getContext('webgl2');
    r.webgl2 = !!gl;
    if (gl) {
      r.renderer = gl.getParameter(gl.RENDERER);
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) r.unmasked = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      r.s3tc = !!gl.getExtension('WEBGL_compressed_texture_s3tc');
      r.extensions = gl.getSupportedExtensions().length;
    }
  } catch (err) { r.glError = String(err); }
  try {
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle('smoke.bin', { create: true });
    const h = await fh.createSyncAccessHandle();
    h.write(new Uint8Array([1, 2, 3]), { at: 0 }); h.flush();
    r.syncHandle = h.getSize();
    try { await fh.createSyncAccessHandle(); r.secondHandle = 'allowed'; } catch (err) { r.secondHandle = err.name; }
    h.close();
  } catch (err) { r.syncError = String(err); }
  r.fileReaderSync = typeof FileReaderSync;
  postMessage(r);
};
