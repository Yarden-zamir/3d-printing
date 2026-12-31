// Lazy entry point. A single WebGL context draws into the existing, independently
// framed canvases. Only public display copies are understood by this module.
import {
  BufferAttribute,
  BufferGeometry,
  DepthTexture,
  HalfFloatType,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { decodePart } from './codec.js';

const loaded = new Map();
async function decodeGeometry(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const data = new Uint8Array(await new Response(stream).arrayBuffer());
  await MeshoptDecoder.ready;
  const part = decodePart(data, MeshoptDecoder);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(part.positions, 3));
  geometry.setIndex(new BufferAttribute(part.indices, 1));
  return geometry;
}

// Keep decoded parts only while visible or recently used. The compressed cache
// is keyed by the content hash, so a later release cannot reuse a stale design.
function acquire(hash, bytes) {
  let record = loaded.get(hash);
  if (!record) {
    record = { users: 0, ready: decodeGeometry(bytes) };
    loaded.set(hash, record);
    record.ready.catch(() => {
      if (loaded.get(hash) === record) loaded.delete(hash);
    });
  }
  record.users++;
  return record;
}
function release(parts) {
  for (const part of parts) part.users--;
  for (const [hash, part] of loaded) {
    if (loaded.size <= 6) break;
    if (!part.users) {
      loaded.delete(hash);
      part.ready.then((g) => g.dispose()).catch(() => {});
    }
  }
}

// Mirror the two lights, relief shadows and ambient occlusion of tools/orbit.py.
// Read the visible surface in screen pixels, so both sides and all openings work.
const vertexShader = `
varying vec2 coord;
void main() { coord=uv; gl_Position=vec4(position.xy,0.,1.); }
`;
const shade = `
varying vec2 coord;
uniform sampler2D surface;
uniform vec2 resolution;
uniform float light;
float relief(vec2 offset, float center) {
  vec2 target=coord+vec2(offset.x,-offset.y)/resolution;
  if(any(lessThan(target,vec2(0.)))||any(greaterThan(target,vec2(1.))))return -10000.;
  return (center - texture2D(surface, target).r)*resolution.y;
}
void main(){
  float d=texture2D(surface,coord).r;
  if(d>=1.){ gl_FragColor=vec4(0.);return; }
  float scale=resolution.y/630.;
  vec2 slope=0.5*(clamp(vec2(relief(vec2(1,0),d),relief(vec2(0,1),d)),-2.,2.)
    -clamp(vec2(relief(vec2(-1,0),d),relief(vec2(0,-1),d)),-2.,2.));
  vec3 n=normalize(vec3(slope,1.));
  float l=max(0.,dot(n,vec3(.66,.58,.49)));
  float r=max(0.,dot(n,vec3(-.76,.45,.43)));
  float occlusion=0.;
  float distances[4]=float[4](1.,3.,7.,14.);
  for(int i=0;i<4;i++){
    float t=floor(distances[i]*scale+1.);
    vec4 neighbors=vec4(relief(vec2(t,0),d),relief(vec2(-t,0),d),
      relief(vec2(0,t),d),relief(vec2(0,-t),d));
    occlusion+=dot(clamp(neighbors*(2./t),0.,1.),vec4(1.));
  }
  float ambient=(.96-.11*(1.-coord.y)-.04*coord.x)*max(.44,1.-occlusion*.047);
  float base=.51+.21*max(0.,-n.y+.2*n.z)+.17*n.z;
  vec2 levels=(base+vec2(1.19*l+.18*r,1.16*r+.18*l))*ambient;
  vec2 shadow=vec2(0.);
  float steps[6]=float[6](1.,2.,4.,6.,9.,13.);
  for(int i=0;i<6;i++){
    float t=max(1.,floor(steps[i]*scale)),x=floor(t*1.16);
    vec2 blockers=vec2(relief(vec2(-x,-t),d),relief(vec2(x,-t),d));
    shadow=max(shadow,min(vec2(1.),(blockers-t*.54)/(.55*scale+t*.23)));
  }
  levels*=1.-.46*shadow;
  float value=mix(levels.x,levels.y,light)*143./255.;
  gl_FragColor=vec4(value,value,value,1.);
}`;
const paint = `
varying vec2 coord;
uniform sampler2D lightMapPreview;
uniform sampler2D areaMap;
uniform int count[4];
uniform vec3 colors[16];
void main(){
  vec4 sampleColor=texture2D(lightMapPreview,coord);
  if(sampleColor.a<.5){gl_FragColor=vec4(0.);return;}
  vec4 mean=textureLod(lightMapPreview,vec2(.5),14.);
  float gain=clamp(pow(142.*mean.a/max(.001,255.*mean.r),.74),.75,1.95);
  float value=sampleColor.r*gain*255./146.;
  int area=int(round(texelFetch(areaMap,ivec2(gl_FragCoord.xy),0).r*255.));
  float y=(1.-coord.y)*float(count[area]-1);
  int i=area*4+int(floor(y));
  vec3 color=mix(colors[i],colors[min(i+1,area*4+3)],fract(y));
  gl_FragColor=vec4(color*value+max(0.,value-1.03)*120./255.,1.);
}`;

function createStudio() {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2', { alpha: true, antialias: false });
  if (!context) throw Error('WebGL unavailable');
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: false });
  const gl = renderer.getContext();
  const scene = new Scene();
  const camera = new OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.5, 1.5);
  camera.position.z = 1;
  // The last mipmap is the average brightness. A small part in a large frame leaves only a few steps of
  // eight bits there, and rounding then brightens the whole part. Use half floats where the GPU draws them.
  const lightType =
    gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
      ? HalfFloatType
      : UnsignedByteType;
  // Cards of different shapes share this renderer. Reallocating buffers whenever the size changes
  // stalls the page, so keep one set per size and let the output canvas only grow.
  const buffers = new Map();
  function buffersFor(width, height) {
    const key = width + 'x' + height;
    let set = buffers.get(key);
    if (set) buffers.delete(key);
    else
      set = {
        depth: new WebGLRenderTarget(width, height, { depthTexture: new DepthTexture(width, height) }),
        lighting: new WebGLRenderTarget(width, height, {
          depthBuffer: false,
          generateMipmaps: true,
          type: lightType,
          minFilter: LinearMipmapLinearFilter,
        }),
      };
    buffers.set(key, set);
    if (buffers.size > 4) {
      const [oldest, old] = buffers.entries().next().value;
      old.depth.depthTexture.dispose();
      old.depth.dispose();
      old.lighting.dispose();
      buffers.delete(oldest);
    }
    return set;
  }
  const colors = Array.from({ length: 16 }, () => new Vector3());
  const resolution = new Vector2();
  const uniforms = {
    surface: { value: null },
    areaMap: { value: null },
    lightMapPreview: { value: null },
    colors: { value: colors },
    count: { value: new Int32Array(4) },
    resolution: { value: resolution },
    light: { value: 0.18 },
  };
  const quad = new PlaneGeometry(2, 2);
  const pass = (fragmentShader) =>
    new Mesh(
      quad,
      new ShaderMaterial({ vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false }),
    );
  const illuminate = pass(shade),
    colorize = pass(paint);
  // The depth pass already writes color. Keep the winning face's area there,
  // independent of the combined surface used for lighting and exposure.
  const materials = Array.from({ length: 4 }, (_, i) => {
    const material = new MeshBasicMaterial();
    material.color.setRGB(i / 255, 0, 0);
    return material;
  });
  const listeners = new Set();
  let failed = false;
  renderer.debug.onShaderError = () => {
    failed = true;
  };
  renderer.domElement.addEventListener('webglcontextlost', () => {
    failed = true;
    for (const notify of listeners) notify();
  });
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    failed = false;
  });
  function draw(parts, canvas, state, thin, compact) {
    if (failed || gl.isContextLost()) throw Error('WebGL unavailable');
    const aspect = thin ? 0.6 : 1;
    const pixels = Math.min(canvas.clientHeight, canvas.clientWidth / aspect);
    // Round up in steps, so zooming or resizing reuses the same buffers.
    const height = Math.max(
      80,
      Math.min(
        compact ? 520 : 1520,
        Math.ceil((pixels * Math.max(1.6, Math.min(devicePixelRatio, 2)) * state.zoom) / 40) * 40,
      ),
    );
    const width = Math.round(height * aspect);
    const { depth, lighting } = buffersFor(width, height);
    const output = renderer.domElement;
    if (output.width < width || output.height < height)
      renderer.setSize(Math.max(output.width, width), Math.max(output.height, height), false);
    renderer.setViewport(0, 0, width, height);
    if (camera.right !== aspect / 2) {
      camera.left = -aspect / 2;
      camera.right = aspect / 2;
      camera.updateProjectionMatrix();
    }
    resolution.set(width, height);
    uniforms.surface.value = depth.depthTexture;
    uniforms.areaMap.value = depth.texture;
    uniforms.lightMapPreview.value = lighting.texture;
    scene.clear();
    for (const part of parts) scene.add(part);
    scene.rotation.set((state.pitch * Math.PI) / 180, (state.yaw * Math.PI) / 180, 0, 'XYZ');
    scene.scale.setScalar(0.965);
    uniforms.light.value = state.light;
    state.palettes.forEach((palette, area) => {
      uniforms.count.value[area] = Math.min(4, palette.length);
      palette.slice(0, 4).forEach((rgb, i) => colors[area * 4 + i].fromArray(rgb).multiplyScalar(1 / 255));
    });
    renderer.setRenderTarget(depth);
    renderer.render(scene, camera);
    renderer.setRenderTarget(lighting);
    renderer.render(illuminate, camera);
    renderer.setRenderTarget(null);
    renderer.render(colorize, camera);
    if (failed || gl.isContextLost()) throw Error('WebGL unavailable');
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d');
    ctx.globalCompositeOperation = 'copy';
    // WebGL draws from the lower left corner of its canvas.
    ctx.drawImage(output, 0, output.height - height, width, height, 0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
  }
  // Compile in the background before the first frame, for the target each pass draws into.
  async function compile() {
    const { depth, lighting } = buffersFor(80, 80);
    const jobs = [
      [depth, new Mesh(quad, materials[0])],
      [lighting, illuminate],
      [null, colorize],
    ].map(([target, mesh]) => {
      renderer.setRenderTarget(target);
      return renderer.compileAsync(mesh, camera);
    });
    renderer.setRenderTarget(null);
    await Promise.all(jobs);
  }
  return { draw, materials, listeners, ready: compile().catch(() => {}) };
}
let studio;
export function warm() {
  studio ||= createStudio();
  return Promise.all([studio.ready, MeshoptDecoder.ready]);
}
export async function openPreview(model, bytes, canvas, compact, lost) {
  warm();
  const records = model.parts.map((h, i) => acquire(h, bytes[i]));
  try {
    await studio.ready;
    const parts = (await Promise.all(records.map((r) => r.ready))).map(
      (g, i) => new Mesh(g, studio.materials[model.areas ? i : 0]),
    );
    studio.listeners.add(lost);
    const thin = model.mm[0] < model.mm[1] * 0.6;
    return {
      draw: (state) => studio.draw(parts, canvas, state, thin, compact),
      close() {
        studio.listeners.delete(lost);
        release(records);
      },
    };
  } catch (error) {
    release(records);
    throw error;
  }
}
