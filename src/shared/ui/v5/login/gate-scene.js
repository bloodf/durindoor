/** Storybook gate: ray-marched 3D doorway with a static CSS fallback. */
import { readBackdropPalette } from '../../login/durinDoorBackdrop.js';

export function gateMotionMode({ reducedMotion = false, hidden = false, paused = false, webgl = true } = {}) {
  return { renderer: webgl ? 'webgl' : 'css', animated: webgl && !reducedMotion && !hidden && !paused };
}

const vertex = 'attribute vec2 position;void main(){gl_Position=vec4(position,0.,1.);}';
const fragment = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 resolution;
uniform float time;
uniform vec3 stone;
uniform vec3 accent;

float box(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.);
}
vec3 leafSpace(vec3 p) {
  float angle = -1.07 - .23*sin(time*.52);
  p -= vec3(.84,-.57,.045);
  p.xz = mat2(cos(angle),-sin(angle),sin(angle),cos(angle)) * p.xz;
  p.x += .815;
  return p;
}
vec2 scene(vec3 p) {
  // A single continuous arch, rounded edge and door pivoting on the right jamb.
  float radius = length(vec2(p.x, max(0.,p.y-.67)));
  float rim = abs(radius-1.055) - .15;
  float thickness = abs(p.z)-.20;
  float jamb = length(max(vec2(rim,thickness),0.)) + min(max(rim,thickness),0.) - .035;
  float leaf = box(leafSpace(p),vec3(.80,1.186,.033))-.015;
  float portal = max(abs(p.z+.25)-.01,radius-.89);
  float d = min(p.y+1.8,min(jamb,min(portal,leaf)));
  return vec2(d, d==jamb ? 1. : d==leaf ? 2. : d==portal ? 3. : 0.);
}
vec3 normal(vec3 p) {
  vec2 e = vec2(.003,0.);
  return normalize(vec3(
    scene(p+e.xyy).x-scene(p-e.xyy).x,
    scene(p+e.yxy).x-scene(p-e.yxy).x,
    scene(p+e.yyx).x-scene(p-e.yyx).x
  ));
}
void main() {
  vec2 uv = (gl_FragCoord.xy-.5*resolution)/resolution.y;
  vec3 camera = vec3(2.12+.14*sin(time*.16),1.48,5.64);
  vec3 forward = normalize(vec3(0.,.045,.2)-camera);
  vec3 right = normalize(cross(forward,vec3(0.,1.,0.)));
  vec3 up = cross(right,forward);
  vec3 ray = normalize(forward + (uv.x*right+uv.y*up)*1.42);
  float travel = 0.;
  vec2 hit = vec2(0.);
  for (int i=0;i<64;i++) {
    hit = scene(camera+ray*travel);
    if (hit.x<.002 || travel>18.) break;
    travel += hit.x*.92;
  }
  float daylight = smoothstep(.2,.8,stone.g);
  vec3 tint = mix(stone,accent,.045);
  vec3 col = mix(tint,stone,smoothstep(-.1,.48,uv.y));
  if (travel<18. && hit.x<.002) {
    vec3 p = camera+ray*travel;
    vec3 n = normal(p);
    vec3 light = normalize(vec3(-3.2,4.8,3.7)-p);
    float diffuse = max(dot(n,light),0.);
    float spec = pow(max(dot(reflect(-light,n),-ray),0.),26.);
    vec3 jade = mix(accent,stone,.12);
    if (hit.y==0.) {
      // Project soft contact shadows onto the floor and fade out the far plane.
      float base = length(vec2(abs(p.x)-1.06,p.z));
      vec3 local = leafSpace(p);
      float leaf = length(vec2(max(abs(local.x)-.82,0.),local.z));
      float contact = .32*exp(-base*3.8)+.23*exp(-leaf*5.);
      float shadow = .20*exp(-dot(p.xz-vec2(.4,-.4),p.xz-vec2(.4,-.4))*.55);
      float glow = exp(-dot(p.xz,p.xz)*.44);
      col = mix(stone,accent,.06+.10*glow)*(1.-contact-shadow)+accent*.12*(1.-daylight)*glow;
      col = mix(col,tint,smoothstep(6.5,14.,travel));
    } else if (hit.y==1.) {
      float radius = length(vec2(p.x,max(0.,p.y-.67)));
      float inset = 1.-smoothstep(.006,.018,abs(radius-1.041));
      col = jade*(.48+.67*diffuse) + spec*vec3(.28);
      col = mix(col,accent*.52,inset*max(n.z,0.));
    } else if (hit.y==2.) {
      vec3 local = leafSpace(p);
      float border = min(.70-abs(local.x),1.06-abs(local.y));
      float inset = 1.-smoothstep(.008,.018,abs(border));
      float knob = 1.-smoothstep(.034,.046,length(local.xy-vec2(-.56,-.07)));
      col = mix(jade,stone,.17)*(.38+.55*diffuse) + spec*.1;
      col = mix(col,jade*.93,.6*inset+.12*smoothstep(0.,.06,border));
      col = mix(col,mix(jade,vec3(1.),.74),knob);
    } else {
      vec2 star = abs(p.xy-vec2(0.,1.036));
      float spark = sqrt(star.x)+sqrt(star.y*.78);
      float glow = .29*exp(-dot(star,star)*4.)*(1.+.14*sin(time*.7));
      col = accent*(.135+glow);
      col = mix(col,mix(accent,vec3(1.),.84),1.-smoothstep(.425,.448,spark));
    }
  }
  gl_FragColor=vec4(col,1.);
}`;

/** Owns buffers, bounded DPR, theme, resize, motion preference and visibility. */
export function startGateScene(canvas, { fallback = false, paused = false, onMode = () => {} } = {}) {
  if (fallback) { onMode('css'); return { destroy() {}, setPaused() {} }; }
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
  if (!gl) { onMode('css'); return { destroy() {}, setPaused() {} }; }
  const shaders = [];
  const compile = (type, source) => {
    const shader = gl.createShader(type); shaders.push(shader);
    gl.shaderSource(shader, source); gl.compileShader(shader);
    return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
  };
  const v = compile(gl.VERTEX_SHADER, vertex), f = compile(gl.FRAGMENT_SHADER, fragment);
  if (!v || !f) { shaders.forEach((shader) => gl.deleteShader(shader)); onMode('css'); return { destroy() {}, setPaused() {} }; }
  const program = gl.createProgram(); gl.attachShader(program, v); gl.attachShader(program, f); gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { shaders.forEach((shader) => gl.deleteShader(shader)); gl.deleteProgram(program); onMode('css'); return { destroy() {}, setPaused() {} }; }
  gl.useProgram(program);
  const buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'position'); gl.enableVertexAttribArray(position); gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  const uniforms = Object.fromEntries(['resolution','time','stone','accent'].map((key) => [key, gl.getUniformLocation(program, key)]));
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  let stopped = false;
  let manuallyPaused = paused;
  let elapsed = 0;
  let last = 0;

  // Layout and theme are stable during the animation. Read both on an
  // actual change, keeping the frame loop limited to the time uniform.
  const draw = (now = 0) => {
    frame = 0;
    if (stopped || document.hidden) return;
    const animated = gateMotionMode({ reducedMotion: motion.matches, paused: manuallyPaused }).animated;
    if (animated) frame = requestAnimationFrame(draw);
    if (now && last && now-last < 32) return;
    if (last && now) elapsed += Math.min(now-last, 100) / 1000;
    last = now;
    gl.uniform1f(uniforms.time, elapsed);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  };
  const refresh = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
    if (stopped || document.hidden) return;
    const bounds = canvas.getBoundingClientRect();
    const area = Math.max(1, bounds.width * bounds.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.25, Math.sqrt(720_000 / area));
    const width = Math.max(1, Math.round(bounds.width * dpr));
    const height = Math.max(1, Math.round(bounds.height * dpr));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    gl.viewport(0, 0, width, height);
    const palette = readBackdropPalette(getComputedStyle(document.documentElement));
    gl.uniform2f(uniforms.resolution, width, height);
    gl.uniform3fv(uniforms.stone, palette.stone);
    gl.uniform3fv(uniforms.accent, palette.glow);
    draw();
  };
  const resize = new ResizeObserver(refresh);
  resize.observe(canvas);
  const theme = new MutationObserver(refresh);
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'data-v5-review'] });
  document.addEventListener('visibilitychange', refresh);
  motion.addEventListener('change', refresh);
  const contextLost = (event) => {
    event.preventDefault();
    destroy();
    onMode('css');
  };
  function destroy() {
    if (stopped) return;
    stopped = true;
    if (frame) cancelAnimationFrame(frame);
    resize.disconnect();
    theme.disconnect();
    document.removeEventListener('visibilitychange', refresh);
    motion.removeEventListener('change', refresh);
    canvas.removeEventListener('webglcontextlost', contextLost);
    gl.deleteBuffer(buffer);
    shaders.forEach((shader) => gl.deleteShader(shader));
    gl.deleteProgram(program);
  }
  canvas.addEventListener('webglcontextlost', contextLost);
  onMode('webgl');
  refresh();
  return { setPaused(value) { manuallyPaused = value; refresh(); }, destroy };
}
