/* ───────────── tiny WebGL2 helpers ───────────── */
class Prog {
  constructor(gl, vsSrc, fsSrc, name) {
    this.gl = gl; this.name = name || '';
    const mk = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(s);
        const lines = src.split('\n').map((l, i) => (i + 1) + ': ' + l).join('\n');
        throw new Error('Shader compile error in ' + this.name + (type === gl.VERTEX_SHADER ? ' (vs)' : ' (fs)') + '\n' + log + '\n' + lines.split('\n').slice(0, 400).join('\n'));
      }
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vsSrc)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Link error in ' + this.name + ': ' + gl.getProgramInfoLog(p));
    this.p = p; this.u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); let unit = 0;
    for (let i = 0; i < n; i++) {
      const a = gl.getActiveUniform(p, i), nm = a.name.replace(/\[0\]$/, '');
      const o = { loc: gl.getUniformLocation(p, a.name), type: a.type, size: a.size };
      if (a.type === gl.SAMPLER_2D || a.type === gl.INT_SAMPLER_2D) o.unit = unit++;
      this.u[nm] = o;
    }
  }
  use() { this.gl.useProgram(this.p); return this; }
  set(o) {
    const gl = this.gl;
    for (const k in o) {
      const u = this.u[k]; if (!u) continue; const v = o[k];
      switch (u.type) {
        case gl.FLOAT: gl.uniform1f(u.loc, v); break;
        case gl.INT: case gl.BOOL: gl.uniform1i(u.loc, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, v); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
        case gl.INT_VEC2: gl.uniform2iv(u.loc, v); break;
        case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, v); break;
        case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, v); break;
        case gl.SAMPLER_2D: case gl.INT_SAMPLER_2D:
          gl.activeTexture(gl.TEXTURE0 + u.unit); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(u.loc, u.unit); break;
      }
    }
    return this;
  }
}
const GLRES = [];
function freeRes(gl, mark) { while (GLRES.length > mark) { const r = GLRES.pop(); if (r.t) gl.deleteTexture(r.t); if (r.f) gl.deleteFramebuffer(r.f); if (r.b) gl.deleteBuffer(r.b); } }
function mkTex(gl, w, h, kind, data) {
  const t = gl.createTexture(); GLRES.push({ t }); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  if (kind === 'f32') gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, data || null);
  else if (kind === 'i32') gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32I, w, h, 0, gl.RGBA_INTEGER, gl.INT, data || null);
  else if (kind === 'u8') gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data || null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
function mkFBO(gl, texs) {
  const f = gl.createFramebuffer(); GLRES.push({ f }); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  const bufs = [];
  texs.forEach((t, i) => { gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0); bufs.push(gl.COLOR_ATTACHMENT0 + i); });
  gl.drawBuffers(bufs);
  const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('FBO incomplete: 0x' + st.toString(16));
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { f, n: texs.length };
}
function pow2ceil(x) { let p = 1; while (p < x) p <<= 1; return p; }
