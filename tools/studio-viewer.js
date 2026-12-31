// Included only in .local/Studio/index.html. Neither this loader nor the mesh packs enter dist/.
(() => {
  let cache;
  const waiting = new Map();
  window.workshopMesh = (id, data) => waiting.get(id)?.(data);
  function read(id) {
    if (cache?.id === id) return cache.promise;
    if (!/^[a-z0-9-]+$/.test(id)) throw Error('Invalid private model name');
    const promise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      waiting.set(id, resolve);
      script.src = './models/' + id + '.js';
      script.onload = () => {
        waiting.delete(id);
        script.remove();
      };
      script.onerror = () => {
        waiting.delete(id);
        script.remove();
        reject(Error('Missing local model'));
      };
      document.head.append(script);
    }).then(async (data) => {
      const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const buffer = await new Response(
        new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip')),
      ).arrayBuffer();
      const [count, triangles] = new Uint32Array(buffer, 0, 2);
      const position = new Float32Array(buffer, 8, count * 3);
      const indices = new Uint32Array(buffer, 8 + count * 12, triangles * 3);
      const counts = new Uint32Array(buffer, 8 + count * 12 + triangles * 12);
      const half = [0, 0, 0];
      for (let i = 0; i < position.length; i++) half[i % 3] = Math.max(half[i % 3], Math.abs(position[i]));
      const diameter = 2 * Math.hypot(...half);
      for (let i = 0; i < position.length; i++) position[i] /= diameter;
      return { position, indices, counts: counts.length ? counts : [triangles], portrait: half[0] < half[1] * 0.6 };
    });
    cache = { id, promise };
    return promise;
  }
  const vertex = `#version 300 es
    layout(location=0) in vec3 p;
    uniform vec2 turn, scale, pan;
    out vec3 point;
    out float heightRatio;
    void main(){
      vec2 c=cos(turn), s=sin(turn);
      vec3 q=vec3(c.x*p.x+s.x*p.z,p.y,-s.x*p.x+c.x*p.z);
      point=vec3(q.x,q.y*c.y-q.z*s.y,q.y*s.y+q.z*c.y);
      heightRatio=clamp(.5-p.y,0.,1.);
      gl_Position=vec4(point.xy*scale+pan,-point.z*1.85,1.);
    }`;
  const fragment = `#version 300 es
    precision highp float;
    in vec3 point;
    in float heightRatio;
    uniform float direction;
    uniform vec3 color[4];
    uniform int count;
    out vec4 outColor;
    void main(){
      vec3 normal=normalize(cross(dFdx(point),dFdy(point)));
      vec3 key=normalize(vec3(mix(-1.,1.,direction),.72,.48));
      vec3 fill=normalize(vec3(-key.x,-.35,.28));
      float diff=max(dot(normal,key),0.);
      float rim=max(dot(normal,fill),0.);
      float spec=pow(max(dot(normal,normalize(key+vec3(0,0,1))),0.),20.);
      float amount=.43+.89*diff+.36*rim+.13*normal.z+.18*normal.y;
      float blend=heightRatio*float(count-1);
      int i=int(floor(blend));
      vec3 paint=mix(color[i],color[min(i+1,3)],fract(blend));
      outColor=vec4(paint*amount+vec3(.16*spec+.26*max(0.,amount-1.05)),1.);
    }`;
  window.openWorkshopMesh = async (id, canvas) => {
    const data = await read(id);
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw Error('WebGL unavailable');
    const program = gl.createProgram();
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const at = (key) => gl.getUniformLocation(program, key);
    const uniforms = Object.fromEntries(
      ['scale', 'turn', 'pan', 'direction', 'color', 'count'].map((key) => [key, at(key)]),
    );
    for (const [target, values] of [
      [gl.ARRAY_BUFFER, data.position],
      [gl.ELEMENT_ARRAY_BUFFER, data.indices],
    ]) {
      gl.bindBuffer(target, gl.createBuffer());
      gl.bufferData(target, values, gl.STATIC_DRAW);
    }
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    canvas.classList.add('true-mesh');
    let state,
      closed = false;
    function draw(next) {
      if (closed || !canvas.isConnected) return;
      state = next;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr)),
        h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (w !== canvas.width || h !== canvas.height) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const f = 1.93 * Math.min(h, w / (data.portrait ? 0.6 : 1)) * state.zoom;
      gl.uniform2f(uniforms.scale, f / w, f / h);
      gl.uniform2f(uniforms.pan, (2 * state.x * dpr) / w, (-2 * state.y * dpr) / h);
      gl.uniform2f(uniforms.turn, (state.yaw * Math.PI) / 180, (state.pitch * Math.PI) / 180);
      gl.uniform1f(uniforms.direction, state.light);
      if (data.counts.length !== state.palettes.length) throw Error('Stale private color areas');
      let offset = 0;
      state.palettes.forEach((palette, i) => {
        const cols = palette.slice(0, 4);
        gl.uniform1i(uniforms.count, cols.length);
        while (cols.length < 4) cols.push(cols.at(-1));
        gl.uniform3fv(uniforms.color, new Float32Array(cols.flat().map((v) => v / 255)));
        gl.drawElements(gl.TRIANGLES, data.counts[i] * 3, gl.UNSIGNED_INT, offset);
        offset += data.counts[i] * 12;
      });
    }
    const watcher = new ResizeObserver(() => {
      if (state) draw(state);
    });
    watcher.observe(canvas);
    return {
      draw,
      close() {
        closed = true;
        watcher.disconnect();
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      },
    };
  };
})();
