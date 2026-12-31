// One shader for every part. The light follows the studio light of the public site. Inner sides drawn at a cut look
// like a solid face, which is right for a closed mesh; on a mesh with holes the inner side shows as a warning.
import { Color, DoubleSide, ShaderMaterial, Vector2, Vector3 } from 'three';

export const MODE = { plain: 0, overhang: 1, value: 2 };
const vertexShader = `
#include <clipping_planes_pars_vertex>
attribute float amount;
varying vec3 vView; varying vec3 vPlace; varying vec3 vLocal; varying float vAmount;
void main(){
  #include <begin_vertex>
  #include <project_vertex>
  #include <clipping_planes_vertex>
  vView=normalMatrix*normal; vLocal=normal; vPlace=position; vAmount=amount;
}`;
const fragmentShader = `
#include <clipping_planes_pars_fragment>
uniform vec3 color; uniform float opacity; uniform int mode; uniform vec3 up; uniform float bed; uniform float limit; uniform vec2 scale;
uniform float chosen; uniform float clash; uniform float cutting; uniform float open; uniform float xray; uniform float invert;
varying vec3 vView; varying vec3 vPlace; varying vec3 vLocal; varying float vAmount;
vec3 ramp(float t){ // low is bad: red, amber, pale, green
  return t<.33?mix(vec3(.76,.16,.1),vec3(.93,.6,.16),t*3.):t<.66?mix(vec3(.93,.6,.16),vec3(.93,.9,.72),(t-.33)*3.):mix(vec3(.93,.9,.72),vec3(.35,.62,.45),min(1.,(t-.66)*3.));
}
void main(){
  #include <clipping_planes_fragment>
  bool back=!gl_FrontFacing;
  vec3 n=normalize(vView); if(back) n=-n;
  vec3 paint=color;
  if(mode==1){
    vec3 f=normalize(cross(dFdx(vPlace),dFdy(vPlace))); if(dot(f,vLocal)<0.) f=-f;
    float s=dot(f,up), tilt=degrees(asin(clamp(-s,-1.,1.))), high=dot(vPlace,up)-bed;
    paint=vec3(.86,.86,.82);
    if(high<.06&&s<-.95) paint=vec3(.36,.55,.78);
    else if(tilt>limit) paint=mix(vec3(.95,.66,.2),vec3(.78,.13,.08),clamp((tilt-limit)/max(1.,88.-limit),0.,1.));
    else if(tilt>limit-12.) paint=mix(paint,vec3(.96,.84,.55),(tilt-limit+12.)/12.);
  } else if(mode==2){
    float t=clamp((vAmount-scale.x)/(scale.y-scale.x),0.,1.);
    paint=ramp(invert>.5?1.-t:t);
  }
  vec3 result;
  if(back&&cutting>.5){
    float stripe=step(.86,fract((gl_FragCoord.x+gl_FragCoord.y)*.085));
    result=mix(mix(paint,vec3(1.),.24),paint*.55,stripe*.7);
  } else if(back){
    float stripe=step(.5,fract((gl_FragCoord.x-gl_FragCoord.y)*.06));
    result=open>.5?mix(vec3(.75,.12,.3),vec3(.95,.55,.62),stripe):paint*.5;
  } else {
    float l=max(0.,dot(n,vec3(.52,.60,.61))), r=max(0.,dot(n,vec3(-.76,.35,.55)));
    float base=.42+.20*max(0.,n.y)+.12*n.z, rim=pow(1.-max(0.,n.z),3.);
    float value=min(1.06,(base+.50*l+.14*r)*.94);
    float gloss=pow(max(0.,dot(n,normalize(vec3(.34,.5,1.35)))),38.);
    result=paint*value+vec3(gloss*.15)+rim*vec3(.10,.10,.095)*(1.-.4*dot(paint,vec3(.33)));
  }
  result=mix(result,vec3(.914,.278,.133),clash*(.30+.12*n.z));
  result=mix(result,vec3(.99,.72,.28),chosen*.34);
  float alpha=opacity;
  if(xray>.5){ alpha=opacity*(.25+.75*pow(1.-abs(n.z),1.4)); }
  gl_FragColor=vec4(result,alpha);
}`;
export function partMaterial(hex) {
  // Very dark plastics are lifted a little, or no shape would be visible on screen.
  const n = parseInt(/^#[0-9a-f]{6}$/i.test(hex ?? '') ? hex.slice(1) : '9a9d95', 16), color = new Color();
  color.r = (n >> 16) / 255; color.g = ((n >> 8) & 255) / 255; color.b = (n & 255) / 255; // the shader works in display values
  const top = Math.max(color.r, color.g, color.b);
  if (top < 0.3) { const lift = 0.3 - top; color.r += lift; color.g += lift; color.b += lift; }
  return new ShaderMaterial({
    vertexShader, fragmentShader, side: DoubleSide, clipping: true,
    uniforms: {
      color: { value: color }, opacity: { value: 1 }, mode: { value: 0 }, up: { value: new Vector3(0, 0, 1) }, bed: { value: 0 }, limit: { value: 45 }, scale: { value: new Vector2(0, 2) },
      chosen: { value: 0 }, clash: { value: 0 }, cutting: { value: 0 }, open: { value: 0 }, xray: { value: 0 }, invert: { value: 0 },
    },
  });
}
