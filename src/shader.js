// Shaders for pieces of the interface. One hidden WebGL canvas draws them all, and each piece holds a
// plain canvas with a copy, because browsers only allow a few WebGL canvases per page.
let gl, canvas;
const HEAD = '#version 300 es\nprecision highp float;\nout vec4 o;\nuniform vec2 uSize;\n';

export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

const all = []; // one setup function per program, to run again after the graphics are reset
function boot() {
  canvas = document.createElement('canvas');
  gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, powerPreference: 'low-power' });
  if (!gl) return;
  const quad = () => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  };
  quad();
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => { quad(); for (const setUp of all) setUp(); });
}

/** Returns null when WebGL 2 isn't available. `draw` fills a canvas; `set` receives (gl, uniform locations). */
export function shader(frag, uniforms) {
  if (gl === undefined) boot();
  if (!gl) return null;
  let prog, at;
  const setUp = () => {
    prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, '#version 300 es\nin vec2 v; void main(){ gl_Position = vec4(v, 0., 1.); }'], [gl.FRAGMENT_SHADER, HEAD + frag]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); return false; }
      gl.attachShader(prog, s);
    }
    gl.bindAttribLocation(prog, 0, 'v');
    gl.linkProgram(prog);
    at = Object.fromEntries(['uSize', ...uniforms].map((u) => [u, gl.getUniformLocation(prog, u)]));
    return true;
  };
  if (!setUp()) return null;
  all.push(setUp);
  return {
    draw(view, W, H, set) {
      if (gl.isContextLost()) return; // the last picture stays until it is back
      if (canvas.width < W || canvas.height < H) { canvas.width = Math.max(canvas.width, W); canvas.height = Math.max(canvas.height, H); }
      gl.useProgram(prog);
      gl.viewport(0, 0, W, H);
      gl.uniform2f(at.uSize, W, H);
      set(gl, at);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const g = view.getContext('2d');
      g.clearRect(0, 0, W, H);
      g.drawImage(canvas, 0, canvas.height - H, W, H, 0, 0, W, H);
    },
  };
}
