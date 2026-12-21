// Lazy entry point. A single WebGL context draws into the existing, independently
// framed canvases. Only public display copies are understood by this module.
import {
  BufferAttribute,
  BufferGeometry,
  DepthTexture,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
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
uniform int count;
uniform vec3 colors[4];
void main(){
  vec4 sampleColor=texture2D(lightMapPreview,coord);
  if(sampleColor.a<.5){gl_FragColor=vec4(0.);return;}
  vec4 mean=textureLod(lightMapPreview,vec2(.5),14.);
  float gain=clamp(pow(142.*mean.a/max(.001,255.*mean.r),.74),.75,1.95);
  float value=sampleColor.r*gain*255./146.;
  float y=(1.-coord.y)*float(count-1);
  int i=int(floor(y));
  vec3 color=mix(colors[i],colors[min(i+1,3)],fract(y));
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
  const depth = new WebGLRenderTarget(1, 1, { depthTexture: new DepthTexture(1, 1) });
  const lighting = new WebGLRenderTarget(1, 1, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
  });
  const colors = Array.from({ length: 4 }, () => new Vector3());
  const resolution = new Vector2();
  const uniforms = {
    surface: { value: depth.depthTexture },
    lightMapPreview: { value: lighting.texture },
    colors: { value: colors },
    count: { value: 1 },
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
  const material = new MeshBasicMaterial();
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
    const height = Math.max(
      64,
      Math.min(
        compact ? 512 : 1536,
        Math.round(pixels * Math.max(1.6, Math.min(devicePixelRatio, 2)) * state.zoom),
      ),
    );
    const width = Math.round(height * aspect);
    if (resolution.x !== width || resolution.y !== height) {
      resolution.set(width, height);
      renderer.setSize(width, height, false);
      depth.setSize(width, height);
      lighting.setSize(width, height);
      camera.left = -aspect / 2;
      camera.right = aspect / 2;
      camera.updateProjectionMatrix();
    }
    scene.clear();
    for (const part of parts) scene.add(part);
    scene.rotation.set((state.pitch * Math.PI) / 180, (state.yaw * Math.PI) / 180, 0, 'XYZ');
    scene.scale.setScalar(0.965);
    uniforms.light.value = state.light;
    uniforms.count.value = Math.min(4, state.colors.length);
    state.colors.slice(0, 4).forEach((rgb, i) => colors[i].fromArray(rgb).multiplyScalar(1 / 255));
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
    ctx.drawImage(renderer.domElement, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  }
  return { draw, material, listeners };
}
let studio;
export async function openPreview(model, bytes, canvas, compact, lost) {
  studio ||= createStudio();
  const records = model.parts.map((h, i) => acquire(h, bytes[i]));
  try {
    const parts = (await Promise.all(records.map((r) => r.ready))).map((g) => new Mesh(g, studio.material));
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
