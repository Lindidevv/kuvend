import { AGENTS, AGENT_SHORT, type AgentId } from "./api";

// The wall: a painted rooftop terrace above an old town, the room Kuvend lives in. The four paintings
// (morning, afternoon, evening, night) are drawn by one WebGL shader that keeps them alive: the camera
// breathes, clouds billow, cloud shadows cross the valley, plants sway, windows and stars flicker. The
// three agents are the three lanterns on the wall; the working one burns brighter and a hand-over sends a
// spark from one lantern to the next. Without WebGL the paintings simply stand still. Plain DOM, not React:
// it is one long-lived layer behind the app, and components talk to it through `scene`.

export const TODS = ["morning", "afternoon", "evening", "night"] as const;
export type Tod = (typeof TODS)[number];

const IMG: Record<Tod, string> = { morning: "/scene/morning.jpg?v=1", afternoon: "/scene/afternoon.jpg?v=1", evening: "/scene/evening.jpg?v=1", night: "/scene/night.jpg?v=1" };
const COLOR: Record<AgentId, string> = { claude: "#f2a54a", codex: "#6db6ff", opencode: "#b9a2ff" };
// Where each lantern's flame sits in the painting (fractions of width and height).
const LANTERN: Record<AgentId, [number, number]> = { claude: [0.237, 0.768], codex: [0.3985, 0.768], opencode: [0.6395, 0.768] };
const ASPECT = 1344 / 768;
const FX = 0.44;
const FY = 0.62;
// Hours of the real clock mapped onto the four paintings; dawn borrows the evening and golden ones.
const CLOCK: [number, number][] = [[0, 3], [4, 3], [5.5, 2], [6.3, 1], [7.5, 0], [11, 0], [14, 1], [17, 1.3], [19, 2], [21, 3], [24, 3]];

export function clockHour(d = new Date()) {
  const h = d.getHours() + d.getMinutes() / 60;
  for (let i = 1; i < CLOCK.length; i++) {
    const [h0, p0] = CLOCK[i - 1];
    const [h1, p1] = CLOCK[i];
    if (h <= h1) return p0 + ((p1 - p0) * (h - h0)) / (h1 - h0);
  }
  return 3;
}

type Status = { picked: AgentId | null; working: AgentId | null; owner: AgentId | null; dim: boolean; labels: boolean };
type Listener = (s: { hour: number; tod: Tod; live: boolean }) => void;

const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const KEY = "kuvend.hour";

const status: Status = { picked: null, working: null, owner: null, dim: false, labels: true };
let hour = 3;
let shown = 3;
let live = true;
let tod: Tod = "night";
const listeners = new Set<Listener>();
let mounted: { refresh: () => void; spark: (a: AgentId, b: AgentId) => void } | null = null;

function readSaved() {
  try {
    const v = localStorage.getItem(KEY);
    const n = v === null || v === "live" ? NaN : Number.parseFloat(v);
    if (Number.isFinite(n) && n >= 0 && n <= 3) {
      live = false;
      return n;
    }
  } catch {
    /* storage can be off */
  }
  live = true;
  return clockHour();
}
hour = shown = readSaved();
tod = TODS[Math.round(hour)];

const emit = () => listeners.forEach((l) => l({ hour, tod, live }));

export const scene = {
  set(next: Partial<Status>) {
    Object.assign(status, next);
    mounted?.refresh();
  },
  spark(from: AgentId, to: AgentId) {
    mounted?.spark(from, to);
  },
  /** A number from 0 (morning) to 3 (night), or "live" to follow the clock. */
  setHour(v: number | "live", instant = false) {
    live = v === "live";
    hour = Math.max(0, Math.min(3, v === "live" ? clockHour() : v));
    if (instant || reduce) shown = hour;
    try {
      localStorage.setItem(KEY, live ? "live" : String(hour));
    } catch {
      /* storage can be off */
    }
    emit();
  },
  get: () => ({ hour, tod, live }),
  subscribe(l: Listener) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

const VS = "attribute vec2 a; varying vec2 v; void main(){ v = vec2(a.x*.5+.5, .5-a.y*.5); gl_Position = vec4(a,0.,1.); }";
const FS = `precision highp float;
varying vec2 v;
uniform sampler2D uA, uB; uniform float uAspA, uAspB, uBox, uMix, uT; uniform vec2 uCam; uniform vec4 uW;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h(i), h(i+vec2(1.,0.)), f.x), mix(h(i+vec2(0.,1.)), h(i+vec2(1.,1.)), f.x), f.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 4; i++){ s += a*n(p); p = p*2.03 + 1.7; a *= .5; } return s; }
vec2 fit(vec2 uv, float asp){ return asp > uBox ? vec2(.5 + (uv.x-.5)*uBox/asp, uv.y) : vec2(uv.x, .5 + (uv.y-.5)*asp/uBox); }
vec3 scene(vec2 uv){ uv = clamp(uv, .001, .999);
  return mix(texture2D(uA, fit(uv, uAspA)).rgb, texture2D(uB, fit(uv, uAspB)).rgb, uMix); }
void main(){
  vec2 uv = v;
  float day = uW.x + uW.y, dark = uW.z + uW.w;
  // depth shaped by hand for this view: sky far, the valley between, the wall near; the old town nearer
  float d = smoothstep(.38, .82, uv.y); d *= d;
  d = max(d, smoothstep(.4, .7, uv.y) * smoothstep(.42, .05, uv.x) * .75);
  uv += uCam * (1. - d);
  float sky = smoothstep(.5, .39, uv.y) * mix(smoothstep(.37, .29, uv.y), 1., smoothstep(.17, .27, uv.x));
  // clouds billow and drift: a slowly scrolling warp that never accumulates, so there are no seams
  float sp = mix(.05, .015, uW.w);
  vec2 q = uv * vec2(2.6, 4.2);
  vec2 warp = vec2(fbm(q + vec2(uT*sp, 0.)), fbm(q + vec2(5.2 + uT*sp*.8, 1.3))) - .5;
  vec2 uvs = uv + sky * (warp * .016 + vec2(sin(uT*.05 + uv.y*6.)*.002, 0.));
  // wind in the lavender, the olive and the town's trees
  vec3 c0 = scene(uvs);
  float veg = clamp((c0.g - max(c0.r, c0.b) * .9) * 14., 0., 1.);
  float lav = clamp((c0.b - c0.g) * 8., 0., 1.) * clamp((c0.r - c0.g) * 8., 0., 1.);
  float band = smoothstep(.56, .66, uv.y) * smoothstep(.805, .775, uv.y);
  float gust = .55 + .45 * sin(uT*.35 + uv.x*1.5);
  float sway = (sin(uT*1.9 + uv.x*11. + uv.y*30.) * .6 + n(vec2(uv.x*14., uT*.9)) - .5) * .0026 * gust;
  vec3 col = scene(uvs + vec2(sway * max(veg, lav) * band * (1. - uv.y*.6), 0.));
  // cloud shadows sliding over the valley by day
  float land = smoothstep(.43, .55, uv.y) * smoothstep(.83, .7, uv.y);
  float cs = smoothstep(.48, .72, fbm(uv * vec2(1.6, 3.4) + vec2(uT*.012, uT*.003)));
  col *= 1. - .2 * cs * land * day;
  col *= 1. + .05 * (1. - cs) * land * day;
  // after dark only small bright points (a window, a star) flicker, never the broad glows
  vec3 L = vec3(.299, .587, .114);
  float lum = dot(col, L);
  float around = (dot(scene(uvs + vec2(.006, 0.)), L) + dot(scene(uvs - vec2(.006, 0.)), L) + dot(scene(uvs + vec2(0., .01)), L) + dot(scene(uvs - vec2(0., .01)), L)) * .25;
  float spot = smoothstep(.05, .16, lum - around);
  float warm = spot * smoothstep(.25, .55, lum) * smoothstep(.06, .22, col.r - col.b) * step(.4, uv.y) * smoothstep(.775, .755, uv.y) * dark;
  vec2 cell = floor(uv * vec2(120., 70.));
  float fl = n(vec2(h(cell) * 40., uT * (.6 + h(cell + 3.) * 1.6)));
  col *= 1. + warm * (fl - .45) * .55;
  float star = smoothstep(.03, .12, lum - around) * sky * uW.w;
  col *= 1. + star * (n(uv * 520. + vec2(uT * 2.1, -uT * 1.3)) - .5) * 1.6;
  // afternoon: soft, slow light from the low sun on the left
  vec2 sd = (uv - vec2(.05, .37)) * vec2(1.75, 1.);
  float rl = length(sd);
  float rays = pow(n(vec2(atan(sd.y, sd.x) * 3.2, uT * .08)), 3.) * smoothstep(1.2, .2, rl) * smoothstep(.02, .3, rl);
  col = mix(col, col * vec3(1.08, 1.02, .94) + vec3(.07, .05, .02), rays * .55 * uW.y);
  // morning: a pale haze over the far hills
  col += vec3(.95, .98, 1.) * .05 * uW.x * smoothstep(.62, .45, uv.y) * smoothstep(.3, .46, uv.y) * fbm(uv * vec2(3., 8.) + vec2(uT * .02, 0.));
  gl_FragColor = vec4(col, 1.);
}`;

const CSS = `
.kv-scene { position: fixed; inset: 0; z-index: -10; overflow: hidden; pointer-events: none; background: #07080c; }
.kv-sky { position: absolute; left: 0; right: 0; top: 0; height: 100%; overflow: hidden; }
.kv-stage { position: absolute; }
.kv-ready .kv-stage { transition: width .8s cubic-bezier(.32,.72,0,1), height .8s cubic-bezier(.32,.72,0,1), left .8s cubic-bezier(.32,.72,0,1), top .8s cubic-bezier(.32,.72,0,1); }
.kv-drift { position: absolute; inset: 0; will-change: transform; }
.kv-paint, .kv-still { position: absolute; inset: 0; width: 100%; height: 100%; }
.kv-still { object-fit: cover; opacity: 0; transition: opacity 2.4s ease; }
.kv-gl .kv-still { display: none; }
.kv-paint { display: none; }
.kv-gl .kv-paint { display: block; }
.kv-scrim { position: absolute; inset: -4%; transition: background 1.2s ease; }
.kv-lamp { transition: opacity .8s ease; }
.kv-scene:not(.kv-shown) .kv-lamp { opacity: 0; }
.kv-lamp { position: absolute; width: 4.2%; height: 9%; transform: translate(-50%, -58%); }
.kv-lamp i { position: absolute; left: 50%; top: 50%; border-radius: 50%; transform: translate(-50%, -50%); mix-blend-mode: screen; transition: opacity .9s ease, width .9s cubic-bezier(.16,1,.3,1), height .9s cubic-bezier(.16,1,.3,1); }
.kv-halo { width: 340%; height: 260%; background: radial-gradient(closest-side, color-mix(in oklab, var(--c) 55%, transparent), color-mix(in oklab, var(--c) 16%, transparent) 45%, transparent 75%); opacity: calc(var(--glow) * .5); }
.kv-core { width: 46%; height: 34%; background: radial-gradient(closest-side, #fff8e8, color-mix(in oklab, var(--c) 80%, white) 40%, transparent 80%); opacity: calc(var(--glow) * .5); animation: kv-flicker 3.2s infinite ease-in-out; animation-delay: var(--d); }
.kv-lamp.picked .kv-halo { opacity: calc(var(--glow) * .85 + .15); width: 420%; height: 320%; }
.kv-lamp.picked .kv-core { opacity: 1; }
.kv-lamp.working .kv-halo { width: 560%; height: 420%; opacity: 1; animation: kv-breathe 1.6s infinite ease-in-out; }
.kv-lamp.working .kv-core { opacity: 1; animation-duration: .9s; }
.kv-lamp.flare .kv-halo { width: 760%; height: 560%; opacity: 1; transition-duration: .25s; }
.kv-lamp.dark i { opacity: 0 !important; transition-duration: 0s; }
.kv-lamp b, .kv-lamp small { position: absolute; left: 50%; transform: translateX(-50%); white-space: nowrap; color: rgb(255 240 220 / .5); text-shadow: 0 -1px 0 rgb(0 0 0 / .6); transition: opacity .6s; }
.kv-lamp b { top: 128%; font: 500 10.5px/1 var(--font-mono); letter-spacing: .18em; text-transform: uppercase; }
.kv-lamp small { top: calc(128% + 16px); font: 400 9.5px/1 var(--font-mono); letter-spacing: .14em; opacity: .8; display: flex; gap: 6px; align-items: center; }
.kv-lamp.working small::before { content: ""; width: 5px; height: 5px; border-radius: 50%; background: var(--c); box-shadow: 0 0 8px var(--c); animation: kv-breathe 1s infinite; }
.kv-lamp.dark b, .kv-lamp.dark small, .kv-dim .kv-lamp b, .kv-dim .kv-lamp small, .kv-quiet .kv-lamp b, .kv-quiet .kv-lamp small { opacity: 0; }
.kv-fx { position: absolute; inset: 0; width: 100%; height: 100%; }
.kv-grain { position: absolute; inset: 0; opacity: .3; mix-blend-mode: overlay;
  background: repeating-linear-gradient(0deg, rgb(0 0 0 / .07) 0 1px, transparent 1px 3px), url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)' opacity='.5'/></svg>"); }
@keyframes kv-flicker { 0%,100% { transform: translate(-50%,-50%) scale(1); } 30% { transform: translate(-50%,-52%) scale(1.08,.94); } 55% { transform: translate(-50%,-49%) scale(.95,1.06); } 80% { transform: translate(-51%,-50%) scale(1.04); } }
@keyframes kv-breathe { 50% { opacity: .72; } }
@media (max-width: 699px) {
  .kv-sky::after { content: ""; position: absolute; inset: auto 0 0 0; height: 22%; background: linear-gradient(transparent, #07080c); }
  .kv-lamp b, .kv-lamp small { display: none; }
}
@media (prefers-reduced-motion: reduce) { .kv-scene *, .kv-scene *::before { animation: none !important; transition-duration: .001ms !important; } }
`;

type Ember = { x: number; y: number; vx: number; vy: number; life: number; c: string; r: number };
type Life = { kind: "bird" | "star"; x: number; y: number; vx: number; vy: number; ph: number; s: number; life: number };

const hexA = (hex: string, a: number) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};

/** Builds the scene inside `root` and runs it until the returned function is called. */
export function mountScene(root: HTMLElement) {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
  root.className = "kv-scene";
  root.innerHTML = `<div class="kv-sky"><div class="kv-stage"><div class="kv-drift"><canvas class="kv-paint"></canvas>${TODS.map((t) => `<img class="kv-still" alt="" decoding="async" src="${IMG[t]}">`).join("")}<div class="kv-scrim"></div>${AGENTS.map((a, i) => `<span class="kv-lamp" data-a="${a}" style="left:${LANTERN[a][0] * 100}%;top:${LANTERN[a][1] * 100}%;--c:${COLOR[a]};--d:${-0.4 - i * 1.1}s"><i class="kv-halo"></i><i class="kv-core"></i><b>${AGENT_SHORT[a]}</b><small></small></span>`).join("")}</div></div></div><canvas class="kv-fx"></canvas><div class="kv-grain"></div>`;
  const sky = root.querySelector<HTMLElement>(".kv-sky")!;
  const stage = root.querySelector<HTMLElement>(".kv-stage")!;
  const drift = root.querySelector<HTMLElement>(".kv-drift")!;
  const scrim = root.querySelector<HTMLElement>(".kv-scrim")!;
  const stills = [...root.querySelectorAll<HTMLImageElement>(".kv-still")];
  const lamps = Object.fromEntries([...root.querySelectorAll<HTMLElement>(".kv-lamp")].map((l) => [l.dataset.a as AgentId, l])) as Record<AgentId, HTMLElement>;
  const fx = root.querySelector<HTMLCanvasElement>(".kv-fx")!;
  const ctx = fx.getContext("2d")!;

  // ---------- framing: keep the lanterns in view, right of the sidebar, above the chat composer ----------
  function layout() {
    const vw = innerWidth;
    const vh = innerHeight;
    const phone = vw < 700;
    let w: number;
    let h: number;
    let left: number;
    let top: number;
    if (phone) {
      // the painting is a header: wide enough that all three lanterns fit, then it fades into the desk
      w = Math.max(vw, vw * 2.1);
      h = w / ASPECT;
      left = Math.min(0, Math.max(vw - w, vw / 2 - FX * w));
      top = 0;
      sky.style.height = `${Math.round(h * 0.95)}px`;
    } else {
      sky.style.height = "100%";
      w = Math.max(vw, vh * ASPECT) * 1.06;
      h = w / ASPECT;
      if (status.dim) {
        const need = 210 / (1 - LANTERN.claude[1]);
        if (need > h) {
          h = need;
          w = h * ASPECT;
        }
      }
      const center = vw / 2;
      left = Math.min(0, Math.max(vw - w, center - FX * w));
      top = status.dim ? vh - h : Math.min(0, Math.max(vh - h, vh * FY - FY * h));
    }
    Object.assign(stage.style, { width: `${w}px`, height: `${h}px`, left: `${left}px`, top: `${top}px` });
  }

  // ---------- the hour: text and light follow the painting as it is shown ----------
  function applyTod(q: number) {
    const t = TODS[Math.round(q)];
    const glow = { morning: 0.55, afternoon: 0.6, evening: 0.9, night: 1 }[t];
    root.style.setProperty("--glow", String(glow));
    // the app is dark glass with light text, so bright skies get a deeper veil
    const k = { morning: 0.5, afternoon: 0.5, evening: 0.3, night: 0.18 }[t];
    scrim.style.background = status.dim
      ? `linear-gradient(180deg, rgb(7 8 12 / ${0.5 + k * 0.4}), rgb(7 8 12 / ${0.42 + k * 0.4}) 55%, rgb(7 8 12 / ${0.3 + k * 0.3}) 80%, rgb(7 8 12 / .7))`
      : `linear-gradient(180deg, rgb(7 8 12 / ${k * 0.55}), rgb(7 8 12 / ${k * 0.35}) 45%, rgb(7 8 12 / ${k * 0.2}) 72%, rgb(7 8 12 / ${0.2 + k * 0.5}))`;
    if (t !== tod) {
      tod = t;
      seedAmbient();
      emit();
    }
  }

  function refresh() {
    root.classList.toggle("kv-dim", status.dim);
    root.classList.toggle("kv-quiet", !status.labels);
    for (const a of AGENTS) {
      const l = lamps[a];
      l.classList.toggle("picked", status.picked === a);
      l.classList.toggle("working", status.working === a);
      l.querySelector("small")!.textContent = status.working === a ? "working" : status.owner === a ? "holds the chat" : status.picked === a ? "ready" : "resting";
    }
    layout();
    applyTod(shown);
  }

  // ---------- the living painting ----------
  const cv = root.querySelector<HTMLCanvasElement>(".kv-paint")!;
  const paint = (() => {
    const gl = cv.getContext("webgl", { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: "low-power" });
    const api = { ok: false, gl: false, draw: (_now: number, _cam: [number, number]) => {} };
    if (!gl) return api;
    const sh = (type: number, src: string) => {
      const o = gl.createShader(type)!;
      gl.shaderSource(o, src);
      gl.compileShader(o);
      if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o) ?? "shader");
      return o;
    };
    const prog = gl.createProgram()!;
    try {
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? "link");
    } catch (err) {
      console.warn("Kuvend: the painting stays still (WebGL)", err);
      return api;
    }
    api.gl = true;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = (k: string) => gl.getUniformLocation(prog, k);
    const u = { A: U("uA"), B: U("uB"), aspA: U("uAspA"), aspB: U("uAspB"), box: U("uBox"), mix: U("uMix"), t: U("uT"), cam: U("uCam"), w: U("uW") };
    gl.uniform1f(u.box, ASPECT);
    const asp = [16 / 9, ASPECT, ASPECT, ASPECT];
    let loaded = 0;
    stills.forEach((img, i) => {
      const up = () => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        asp[i] = img.naturalWidth / img.naturalHeight;
        if (++loaded === TODS.length) {
          api.ok = true;
          root.classList.add("kv-gl", "kv-shown");
        }
      };
      if (img.complete && img.naturalWidth) up();
      else img.addEventListener("load", up, { once: true });
    });
    api.draw = (now, cam) => {
      if (!api.ok) return;
      const dpr = Math.min(1.25, devicePixelRatio || 1);
      const w = Math.round(cv.clientWidth * dpr);
      const hh = Math.round(cv.clientHeight * dpr);
      if (cv.width !== w || cv.height !== hh) {
        cv.width = w;
        cv.height = hh;
        gl.viewport(0, 0, w, hh);
      }
      const base = Math.min(2, Math.floor(shown));
      const f = Math.min(1, Math.max(0, (shown - base - 0.3) / 0.4));
      gl.uniform1i(u.A, base);
      gl.uniform1i(u.B, base + 1);
      gl.uniform1f(u.aspA, asp[base]);
      gl.uniform1f(u.aspB, asp[base + 1]);
      gl.uniform1f(u.mix, f * f * (3 - 2 * f));
      gl.uniform1f(u.t, reduce ? 0 : now / 1000);
      gl.uniform2f(u.cam, cam[0] / Math.max(1, cv.clientWidth), cam[1] / Math.max(1, cv.clientHeight));
      gl.uniform4f(u.w, ...([0, 1, 2, 3].map((i) => Math.max(0, 1 - Math.abs(shown - i))) as [number, number, number, number]));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    return api;
  })();

  // without WebGL the stills are the painting: the lanterns appear once one has loaded
  if (!paint.gl) {
    const show = () => root.classList.add("kv-shown");
    stills.forEach((s) => (s.complete && s.naturalWidth ? show() : s.addEventListener("load", show, { once: true })));
  }

  // ---------- light: motes, embers, the hand-over spark, rare swallows and shooting stars ----------
  let W = 0;
  let H = 0;
  let motes: { x: number; y: number; vx: number; vy: number; ph: number; r: number }[] = [];
  let embers: Ember[] = [];
  let life: Life[] = [];
  let nextLife = performance.now() + 6000;
  let spark: { from: AgentId; to: AgentId; t0: number; trail: { x: number; y: number; life: number; c: string }[] } | null = null;
  function sizeFx() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    W = innerWidth;
    H = innerHeight;
    fx.width = W * dpr;
    fx.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function seedAmbient() {
    const n = reduce ? 0 : tod === "night" ? 22 : tod === "evening" ? 28 : 18;
    const after = tod === "evening" || tod === "night";
    motes = Array.from({ length: n }, () => ({ x: Math.random(), y: after ? 0.62 + Math.random() * 0.2 : 0.2 + Math.random() * 0.6, vx: (Math.random() - 0.5) * 0.00012, vy: (Math.random() - 0.5) * 0.00008, ph: Math.random() * 6.28, r: 0.6 + Math.random() * 1.4 }));
  }
  const point = (a: AgentId) => {
    const r = lamps[a].getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height * 0.45 };
  };
  function burst(a: AgentId, n: number) {
    if (reduce) return;
    const p = point(a);
    for (let i = 0; i < n; i++) embers.push({ x: p.x, y: p.y, vx: (Math.random() - 0.5) * 1.4, vy: -0.4 - Math.random() * 1.6, life: 1, c: COLOR[a], r: 0.8 + Math.random() * 1.6 });
  }
  function flare(a: AgentId) {
    lamps[a].classList.add("flare");
    setTimeout(() => lamps[a].classList.remove("flare"), 420);
    burst(a, 26);
  }

  let px = 0;
  let py = 0;
  let tx = 0;
  let ty = 0;
  const onMove = (e: PointerEvent) => {
    tx = e.clientX / innerWidth - 0.5;
    ty = e.clientY / innerHeight - 0.5;
  };
  let raf = 0;
  let last = 0;
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    // a calm room does not need 60 frames: 30 at home, 20 behind a chat
    if (now - last < (status.dim ? 48 : 31)) return;
    last = now;
    let bx = 0;
    let by = 0;
    if (!reduce) {
      px += (tx - px) * 0.08;
      py += (ty - py) * 0.08;
      bx = px + 0.32 * Math.sin(now / 7300) + 0.12 * Math.sin(now / 3100);
      by = py + 0.2 * Math.sin(now / 9100 + 1);
      drift.style.transform = `translate3d(${-bx * 14}px, ${-by * 8}px, 0) scale(${1.02 + 0.018 * Math.sin(now / 9000)})`;
    }
    // time-lapse: a jump of hours runs the sky through the hours between
    if (Math.abs(hour - shown) > 0.0005) shown += (hour - shown) * 0.07;
    else shown = hour;
    if (!paint.ok) {
      const base = Math.min(2, Math.floor(shown));
      const f = Math.min(1, Math.max(0, (shown - base - 0.3) / 0.4));
      stills.forEach((s, i) => (s.style.opacity = String(i === base ? 1 : i === base + 1 ? f * f * (3 - 2 * f) : 0)));
    }
    paint.draw(now, [-bx * 10, -by * 6]);
    applyTod(shown);

    ctx.clearRect(0, 0, W, H);
    const skyH = sky.offsetHeight;
    const after = tod === "evening" || tod === "night";
    for (const m of motes) {
      m.x += m.vx * 2 + Math.sin(now / 2400 + m.ph) * 0.00014;
      m.y += m.vy * 2 + Math.cos(now / 3100 + m.ph) * 0.0001;
      if (m.x < 0) m.x = 1;
      if (m.x > 1) m.x = 0;
      if (m.y < 0.1) m.y = 0.9;
      if (m.y > 0.95) m.y = 0.15;
      const tw = 0.5 + 0.5 * Math.sin(now / 700 + m.ph * 3);
      const x = m.x * W;
      const y = m.y * skyH;
      if (after) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, 9 * m.r);
        g.addColorStop(0, `rgba(255,226,150,${(status.dim ? 0.3 : 0.55) * tw})`);
        g.addColorStop(1, "rgba(255,226,150,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, 9 * m.r, 0, 6.28);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(255,250,235,${0.3 * tw})`;
        ctx.beginPath();
        ctx.arc(x, y, m.r, 0, 6.28);
        ctx.fill();
      }
    }
    if (!reduce && !status.dim && now > nextLife) {
      nextLife = now + 14000 + Math.random() * 16000;
      if (tod === "morning" || tod === "afternoon") {
        const dir = Math.random() < 0.5 ? 1 : -1;
        const y0 = (0.1 + Math.random() * 0.22) * skyH;
        const n = 3 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) life.push({ kind: "bird", x: dir > 0 ? -30 - i * 38 : W + 30 + i * 38, y: y0 + (Math.random() - 0.5) * 40, vx: dir * (3 + Math.random()), vy: 0, ph: Math.random() * 6, s: 4 + Math.random() * 2.5, life: 1 });
      } else if (tod === "night") {
        life.push({ kind: "star", x: W * (0.35 + Math.random() * 0.55), y: skyH * (0.04 + Math.random() * 0.18), vx: -14 - Math.random() * 6, vy: 5 + Math.random() * 2, ph: 0, s: 0, life: 1 });
      }
    }
    life = life.filter((o) => (o.kind === "bird" ? o.x > -400 && o.x < W + 400 : o.life > 0));
    for (const o of life) {
      if (o.kind === "bird") {
        o.x += o.vx;
        o.y += Math.sin(now / 600 + o.ph) * 0.5;
        const f = Math.sin(now / 85 + o.ph);
        ctx.strokeStyle = tod === "morning" ? "rgba(40,48,60,.6)" : "rgba(70,40,16,.55)";
        ctx.lineWidth = 1.3;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(o.x - o.s, o.y - f * o.s * 0.55);
        ctx.quadraticCurveTo(o.x - o.s * 0.35, o.y - o.s * 0.05, o.x, o.y);
        ctx.quadraticCurveTo(o.x + o.s * 0.35, o.y - o.s * 0.05, o.x + o.s, o.y - f * o.s * 0.55);
        ctx.stroke();
      } else {
        o.x += o.vx;
        o.y += o.vy;
        o.life -= 0.036;
        const g = ctx.createLinearGradient(o.x, o.y, o.x - o.vx * 6, o.y - o.vy * 6);
        g.addColorStop(0, `rgba(255,255,255,${o.life})`);
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.strokeStyle = g;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(o.x, o.y);
        ctx.lineTo(o.x - o.vx * 6, o.y - o.vy * 6);
        ctx.stroke();
      }
    }
    if (status.working && Math.random() < 0.5) {
      const p = point(status.working);
      embers.push({ x: p.x, y: p.y, vx: (Math.random() - 0.5) * 1.4, vy: -0.6 - Math.random() * 2, life: 1, c: COLOR[status.working], r: 0.8 + Math.random() * 1.6 });
    }
    ctx.globalCompositeOperation = "lighter";
    embers = embers.filter((e) => e.life > 0);
    for (const e of embers) {
      e.x += e.vx * 2 + Math.sin((e.y + now / 10) / 30) * 0.6;
      e.y += e.vy * 2;
      e.vy *= 0.985;
      e.life -= 0.024;
      ctx.fillStyle = hexA(e.c, Math.max(0, e.life) * 0.9);
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r * e.life + 0.3, 0, 6.28);
      ctx.fill();
    }
    if (spark) {
      const s = spark;
      const t = Math.min(1, (now - s.t0) / 1500);
      const k = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      const a = point(s.from);
      const b = point(s.to);
      const lift = Math.min(H * 0.5, 200 + Math.abs(b.x - a.x) * 0.6);
      const cx = (a.x + b.x) / 2;
      const cy = Math.min(a.y, b.y) - lift;
      const x = (1 - k) ** 2 * a.x + 2 * (1 - k) * k * cx + k * k * b.x;
      const y = (1 - k) ** 2 * a.y + 2 * (1 - k) * k * cy + k * k * b.y;
      const c = k < 0.5 ? COLOR[s.from] : COLOR[s.to];
      s.trail.push({ x, y, life: 1, c });
      for (const p of s.trail) {
        p.life -= 0.05;
        ctx.fillStyle = hexA(p.c, Math.max(0, p.life) * 0.55);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.6 * p.life + 0.4, 0, 6.28);
        ctx.fill();
      }
      s.trail = s.trail.filter((p) => p.life > 0);
      const g = ctx.createRadialGradient(x, y, 0, x, y, 28);
      g.addColorStop(0, "rgba(255,255,245,1)");
      g.addColorStop(0.25, hexA(c, 0.85));
      g.addColorStop(1, hexA(COLOR[s.to], 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, 28, 0, 6.28);
      ctx.fill();
      if (t >= 1) {
        lamps[s.from].classList.remove("flare");
        flare(s.to);
        spark = null;
      }
    }
    ctx.globalCompositeOperation = "source-over";
  }

  const onResize = () => (sizeFx(), layout());
  const onVis = () => {
    if (document.visibilityState === "visible" && live) scene.setHour("live");
  };
  const clock = setInterval(() => live && scene.setHour("live"), 60_000);
  addEventListener("resize", onResize);
  addEventListener("pointermove", onMove);
  document.addEventListener("visibilitychange", onVis);
  sizeFx();
  seedAmbient();
  refresh();
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add("kv-ready")));
  raf = requestAnimationFrame(frame);

  // the opening: a dark wall, then each lantern catches in turn
  if (!reduce && !sessionStorage.getItem("kuvend.lit")) {
    sessionStorage.setItem("kuvend.lit", "1");
    AGENTS.forEach((a) => lamps[a].classList.add("dark"));
    AGENTS.forEach((a, i) => setTimeout(() => (lamps[a].classList.remove("dark"), flare(a)), 500 + i * 380));
  }

  mounted = {
    refresh,
    spark(from, to) {
      if (from === to) return;
      if (reduce) return flare(to);
      lamps[from].classList.add("flare");
      spark = { from, to, t0: performance.now(), trail: [] };
    },
  };
  return () => {
    cancelAnimationFrame(raf);
    clearInterval(clock);
    removeEventListener("resize", onResize);
    removeEventListener("pointermove", onMove);
    document.removeEventListener("visibilitychange", onVis);
    style.remove();
    mounted = null;
  };
}
