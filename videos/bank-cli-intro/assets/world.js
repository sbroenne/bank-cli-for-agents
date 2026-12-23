/* One swarm of payments for the whole film. Every frame is computed from the time alone. */
(() => {
  const N = 11700;
  const { map, home, money, logo } = window.FILM_SHAPES;
  const at = (scene, line = 0) => window.FILM_TIMING[scene][0] / 30 + (window.FILM_TIMING[scene][2][line] ?? 0);
  const start = (scene) => window.FILM_TIMING[scene][0] / 30;

  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const mix = (a, b, p) => a + (b - a) * p;
  const smooth = (p) => { p = clamp(p); return p * p * p * (p * (p * 6 - 15) + 10); };
  const step = (t, from, length) => smooth((t - from) / length);
  const mod = (a, n) => ((a % n) + n) % n;
  const hash = (i, k) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };
  const R = Array.from({ length: 6 }, (_, k) => Float32Array.from({ length: N }, (_, i) => hash(i + 1, k + 1)));
  const [r0, r1, r2, r3, r4, r5] = R;
  const color = (hex, gain = 1) => { const c = new THREE.Color(hex); return [c.r * gain, c.g * gain, c.b * gain]; };
  const C = {
    deep: color("#0f5f5a"), teal: color("#1c9486"), mint: color("#9df0c9"), glow: color("#bff5da", 1.7),
    white: color("#ffffff"), gold: color("#ff9a2a", 1.22), soft: color("#8fe6bf", 0.8), pale: color("#dff3ee", 0.7), coral: color("#ff6a4d", 1.6), dim: color("#12464a"),
    ink: color("#006c63"), slate: color("#6fa6b3"), sun: color("#ffb25e", 1.25), ember: color("#ff8a4c", 1.1),
  };
  const blend = (a, b, p) => [mix(a[0], b[0], p), mix(a[1], b[1], p), mix(a[2], b[2], p)];

  const T = {
    wall: start("daily") - 0.45, sweep: at("daily", 1), found: at("daily", 1) + 2.35, card: at("daily", 2), ask: at("daily", 3),
    bars: start("savings") - 0.5, trial: at("savings", 1), music: at("savings", 2), price: at("savings", 3), total: at("savings", 4) + 0.2,
    ridge: start("ahead") - 0.55, friday: at("ahead", 1) + 0.35, monday: at("ahead", 1) + 2.1, short: at("ahead", 2) + 0.2,
    sun: start("morning") - 0.35, map: start("bridge") - 0.4, finland: at("bridge", 1), spread: at("bridge", 2),
    flow: start("layer") - 0.5, layer: at("layer", 1), list: at("layer", 2), trust: at("layer", 3),
    ideas: start("ideas") - 0.5, close: start("close") - 0.6,
  };

  /* Each shape writes x, y, z, height, r, g, b, opacity, width-to-height ratio. */
  const put = (o, x, y, z, s, c, a = 1, w = 2) => { o[0] = x; o[1] = y; o[2] = z; o[3] = s; o[4] = c[0]; o[5] = c[1]; o[6] = c[2]; o[7] = a; o[8] = w; };

  const river = (i, t, o) => {
    const travelled = 7 * t + 26 * (1 - Math.exp(-1.1 * t));
    const z = -74 + mod(r0[i] * 90 + travelled, 90);
    const far = clamp((12 - z) / 86);
    const angle = r1[i] * 6.283 + z * 0.018 + t * 0.05;
    const radius = 1.9 + 8.5 * Math.pow(r2[i], 1.5);
    const k = r3[i];
    put(o, Math.cos(angle) * radius * 1.45 + Math.sin(z * 0.055) * 7 * far, Math.sin(angle) * radius + Math.cos(z * 0.047) * 3.4 * far - 1 * far, z,
      0.055 + 0.075 * r4[i], k < 0.56 ? C.deep : k < 0.86 ? C.teal : k < 0.97 ? C.glow : C.gold, clamp((z + 74) / 22) * clamp((14.5 - z) / 4), 2);
  };

  const COLS = 150, ODD = 41 * COLS + 101, oddAt = [(101 - 74.5) * 0.17, (41 - 38.5) * 0.158];
  const sweeps = [[at("daily") + 0.45, 0.95], [at("daily") + 1.6, 0.95], [T.sweep + 0.1, 2.9]];
  const wall = (i, t, o) => {
    const x = (i % COLS - 74.5) * 0.17, y = (Math.floor(i / COLS) - 38.5) * 0.158;
    let light = 0;
    for (const [from, length] of sweeps) { const d = x - mix(-13.5, 14, (t - from) / length); light += d < 0 ? Math.exp(-d * d * 0.55) : Math.exp(-d * d * 9); }
    const quiet = step(t, T.found, 0.8);
    const c = blend(blend(C.deep, C.teal, r1[i] * 0.8), C.glow, clamp(light));
    const z = -0.02 * x * x + Math.sin(x * 0.7 + y * 0.5 + t * 0.8) * 0.14 + light * 0.35;
    put(o, x, y, z, 0.066, blend(c, C.dim, quiet * 0.75), 1, 2);
    if (i === ODD) {
      const hit = clamp((t - T.found) / 0.35);
      put(o, x, y, z + hit * 0.6, 0.066 + 0.1 * hit * (1 + 0.25 * Math.sin((t - T.found) * 7)), blend(c, C.coral, hit), 1, 2);
    }
  };

  const months = Array.from({ length: 12 }, (_, m) => 2.1 + 0.9 * hash(m + 3, 9));
  const parts = [[0.72, T.trial, 0], [1.32, T.music, 0.12], [0.36, T.price, 0.24]];
  const bars = (i, t, o) => {
    const m = i % 12, base = months[m], whole = base + 2.4;
    let h = r1[i] * whole, lift = 0, c = blend(C.deep, C.teal, r2[i]), lit = 0;
    if (h > base) {
      h -= base; let below = base;
      for (const [size, when, gap] of parts) {
        if (h <= size) { lit = step(t, when + m * 0.045, 0.45); lift = below + h + gap * lit; c = blend(c, C.gold, lit); break; }
        h -= size; below += size;
      }
      h = lift || whole;
    }
    const grow = step(t, T.bars + 0.35 + m * 0.05, 1.1);
    put(o, (m - 5.5) * 1.42 + (r3[i] - 0.5) * 0.92, -4.1 + h * grow, (r4[i] - 0.5) * 0.92 + lit * 0.35, 0.05 + lit * 0.014, c, 0.95, 1.7);
  };

  const digits = (i, t, o) => {
    const breathe = Math.sin(t * 1.4 + r2[i] * 6.28) * 0.04;
    put(o, money[i * 2] / 1000, money[i * 2 + 1] / 1000 + 0.45, (r1[i] - 0.5) * 0.7 + breathe, 0.055 + r3[i] * 0.03, blend(C.gold, C.white, r4[i] > 0.9 ? 0.7 : 0), 1, 1.6);
  };

  const FRIDAY = 0.9, MONDAY = 6.1;
  const balance = (x) => {
    let y = 2.45;
    for (const [day, drop] of [[-10.2, 0.16], [-8, 0.12], [-6.1, 0.2], [-3.9, 0.1], [-2, 0.15]]) y += drop - 2 * drop * smooth((x - day) / 0.7 + 0.5) * 0.9;
    return y - 2.75 * smooth((x - FRIDAY) / 1.5 + 0.5) + 4.7 * smooth((x - MONDAY) / 1.5 + 0.5);
  };
  /* Columns are spread evenly along the line itself, so steep parts stay solid. */
  const columns = (() => {
    const steps = 2600, along = [0];
    for (let k = 1; k <= steps; k++) along.push(along[k - 1] + Math.hypot(30 / steps, balance(-15 + 30 * k / steps) - balance(-15 + 30 * (k - 1) / steps)));
    let k = 0; return Array.from({ length: 195 }, (_, n) => { while (along[k] < along[steps] * n / 194 && k < steps) k++; return -15 + 30 * k / steps; });
  })();
  const ridge = (i, t, o) => {
    const row = Math.floor(i / 195), x = columns[i % 195], z = (row - 48) * 0.3;
    const front = mix(-16, -1, step(t, T.ridge + 0.4, 1.9)) + 4.6 * step(t, T.friday - 0.5, 1.1) + 12.5 * step(t, T.monday - 0.45, 1.1);
    const known = clamp((front - x) / 0.9);
    const flat = 1.9 * (1 - known);
    const y = balance(x) * known + flat + Math.sin(z * 1.1 + x * 0.35 + t * 0.9) * 0.09 * (1 + Math.abs(z) * 0.12);
    const under = clamp(-balance(x) * 5) * known, crest = row === 56 ? 1 : 0;
    const pulse = 1 + 0.35 * Math.sin((t - T.short) * 6) * clamp((t - T.short) * 2) * under;
    const c = blend(blend(C.dim, C.teal, known), C.coral, under);
    put(o, x, y - 0.6, z, 0.045 + crest * 0.055 + under * 0.025, crest && !under ? C.glow : c.map((v) => v * pulse), mix(0.25, 1, known) * clamp((z + 16) / 10, 0.1, 1), 1.5);
  };

  const SUN = 6.3;
  const sun = (i, t, o) => {
    const rise = step(t, T.sun - 0.2, 3.9), y0 = mix(-7.2, 0.7, rise);
    if (r0[i] < 0.42) {
      const radius = 5 * Math.sqrt(r1[i]), angle = r2[i] * 6.283 + t * 0.06 * (1.3 - radius / 5);
      const y = y0 + Math.sin(angle) * radius;
      put(o, SUN + Math.cos(angle) * radius, y, -9, 0.115, blend(C.sun, C.ember, clamp(radius / 5 * 0.8 + r3[i] * 0.3)), 0.95 * clamp((y + 1.42) * 6), 1.3);
      return;
    }
    const z = -34 + 45 * Math.pow(r1[i], 0.8), x = (r2[i] - 0.5) * (30 + (11 - z) * 1.1);
    const off = x - SUN * (12.4 - z) / 21.4, shine = Math.exp(-(off * off) / (3 + (11 - z) * 0.5)) * rise;
    put(o, x, -3.2 + Math.sin(x * 0.55 + t * 1.1) * 0.13 + Math.sin(z * 0.8 - t * 1.4) * 0.14, z, 0.075, blend(blend(C.deep, C.teal, r3[i]), C.sun, clamp(shine * 1.15)), 0.9, 2.6);
  };

  const tilt = 0.72, SCALE = 18.5;
  const place = (mx, my, lift = 0) => [mx * SCALE - 0.3, my * SCALE * Math.cos(tilt) + lift * Math.sin(tilt) + 0.2, -my * SCALE * Math.sin(tilt) + lift * Math.cos(tilt)];
  const europe = (i, t, o) => {
    const mx = map[i * 3] / 1e4, my = map[i * 3 + 1] / 1e4, country = map[i * 3 + 2];
    if (country < 0) { const p = place(mx, my); put(o, p[0], p[1], p[2], 0.05, C.dim, 0.55, 1); return; }
    const from = Math.hypot(mx - home[0], my - home[1]);
    const when = country === 8 ? T.finland + 0.35 : T.spread + 0.1 + from * 4.4;
    const lit = step(t, when, 0.5), jump = lit * Math.exp(-Math.max(0, t - when - 0.25) * 1.5);
    const twinkle = lit * Math.pow(Math.max(0, Math.sin(t * 1.7 + r1[i] * 40)), 18);
    const p = place(mx, my, jump * (0.5 + 1.1 * r2[i]) + twinkle * 0.3 + lit * 0.08);
    put(o, p[0], p[1], p[2], 0.068 + lit * 0.012 + twinkle * 0.03, blend(blend(C.deep, C.soft, lit), C.glow, clamp(jump + twinkle)), 1, 1);
  };

  const GATE1 = -3.6, GATE2 = 3.2;
  const flow = (i, t, o) => {
    const x = -15 + mod(r0[i] * 25.5 + t * 2.3, 25.5), bank = Math.floor(r1[i] * 6), lane = Math.floor(r2[i] * 5);
    const joined = smooth((x - GATE1 + 3) / 3.4), tidy = smooth((x - GATE2 + 2.2) / 2.8), into = smooth((x - 7.7) / 2.4);
    const wild = 1 - joined;
    const bankY = (bank - 2.5) * 1.25, streamY = (bank - 2.5) * 0.52, laneY = (lane - 2) * 0.42;
    const y = mix(mix(bankY, streamY, joined), laneY, tidy) * (1 - into * 0.92)
      + (r3[i] - 0.5) * mix(mix(1.7, 0.5, joined), 0.03, tidy) + Math.sin(x * 1.3 + r4[i] * 6 + t) * 0.5 * wild;
    const z = (r5[i] - 0.5) * mix(mix(6, 1.6, joined), 0.12, tidy);
    const cx = mix(x, Math.round(x / 0.3 - t * 2.3 / 0.3) * 0.3 + t * 2.3, tidy);
    const raw = [C.slate, C.teal, C.deep, C.slate, C.teal, C.pale][bank];
    put(o, cx, y + 0.5, z, mix(0.05 + r4[i] * 0.07, 0.085, tidy), blend(blend(raw, C.soft, joined), C.glow, smooth((x - GATE2 - 0.3) / 1.6)), clamp((x + 15) / 3) * (1 - smooth((x - 9.1) / 0.9)) * mix(0.8, 1, tidy), mix(1 + r3[i] * 2, 2.2, tidy));
  };

  const stars = (i, t, o) => {
    const s = t - T.ideas, rush = 5 * s + 16 * step(s, 8, 3.8);
    const z = -78 + mod(r0[i] * 92 + rush, 92), angle = r1[i] * 6.283 + s * 0.04, radius = 2.6 + 23 * Math.sqrt(r2[i]);
    const k = r3[i];
    put(o, Math.cos(angle) * radius * 1.3, Math.sin(angle) * radius, z, 0.05 + r4[i] * 0.07, k < 0.5 ? C.teal : k < 0.85 ? C.mint : k < 0.95 ? C.glow : C.gold, clamp((z + 78) / 30) * clamp((13 - z) / 4), 2);
  };

  const mark = (i, t, o) => put(o, logo[i * 2] / 1000 * 0.76, logo[i * 2 + 1] / 1000 * 0.76 + 2.05, (r1[i] - 0.5) * 0.3 + Math.sin(t * 1.2 + r2[i] * 6.28) * 0.03, 0.034, C.ink, 1, 1.6);

  const shapes = [
    [river, -9, 1], [wall, T.wall, 1.7], [bars, T.bars, 1.7], [digits, T.total - 0.65, 1.25], [ridge, T.ridge, 1.7], [sun, T.sun, 1.9],
    [europe, T.map, 1.9], [flow, T.flow, 1.8], [stars, T.ideas, 1.6], [mark, T.close, 1.9],
  ];

  /* Camera: time, position, what it looks at. */
  const odd = [oddAt[0], oddAt[1], 0];
  const finland = place(home[0] - 0.02, home[1] + 0.03);
  const shots = [
    [0, [0, 0, 12], [0, 0, 0]], [T.wall, [0, 0, 12], [0, 0, 0]], [T.wall + 1.7, [-1.2, -0.4, 12.6], [0, 0, 0]],
    [T.found - 0.1, [0.8, 0.3, 11.6], [0.3, 0.1, 0]], [T.card + 0.35, [odd[0] - 1.1, odd[1] - 0.1, 5.4], [odd[0] - 1.2, odd[1] - 0.15, 0]],
    [T.bars, [odd[0] - 1.05, odd[1], 5.1], [odd[0] - 1.15, odd[1] - 0.15, 0]],
    [T.bars + 1.6, [-3.2, 0.6, 16.8], [-0.1, -0.6, 0]], [T.total - 0.8, [2.4, 0.2, 16.6], [0.1, -0.6, 0]],
    [T.total + 0.55, [0.6, 0.2, 12.4], [0, 0.1, 0]], [T.ridge, [-0.6, 0.3, 11.2], [0, 0.1, 0]],
    [T.ridge + 1.7, [-6, 3.4, 16.5], [-1.6, 0.9, 0]], [T.friday, [-2.2, 2.9, 16.4], [-0.2, 1, 0]], [T.short - 0.4, [2.4, 2.7, 16.2], [1.1, 1, 0]],
    [T.sun, [1.4, 2.4, 15], [1, 0.9, 0]], [T.sun + 2, [0, 0, 12.4], [0, 0.1, 0]], [T.map, [0, 0.2, 11.6], [0, 0.1, 0]],
    [T.map + 1.8, [-0.4, 0.4, 15], [0, 0.4, 0]], [T.finland + 1.1, [finland[0] + 1.6, finland[1] - 0.4, finland[2] + 8.4], [finland[0] + 1.1, finland[1] - 0.5, finland[2]]],
    [T.spread - 0.3, [finland[0] + 1.3, finland[1] - 0.6, finland[2] + 8], [finland[0] + 1.1, finland[1] - 0.6, finland[2]]],
    [T.spread + 2, [0.9, -1.4, 16], [1.1, -0.5, 0]], [T.flow, [1.3, -1.2, 15.4], [1.2, -0.5, 0]],
    [T.flow + 1.8, [-5.4, 1.2, 15.4], [-4.5, 0.4, 0]], [T.layer - 0.1, [-4.6, 1.1, 15.2], [-4, 0.4, 0]],
    [T.layer + 1.5, [2.6, 1, 15.4], [3.3, 0.4, 0]], [T.list + 0.4, [3.4, 1, 15], [3.7, 0.4, 0]], [T.trust - 0.3, [4, 1, 15], [3.9, 0.4, 0]],
    [T.trust + 1.5, [1.2, 1.3, 18.6], [0.9, 0.5, 0]], [T.ideas, [1.1, 1.2, 18], [0.9, 0.5, 0]],
    [T.ideas + 1.5, [0, 0, 12], [0, 0, 0]], [T.close, [0, 0, 12], [0, 0, 0]], [T.close + 1.9, [0, 0, 12.6], [0, 0, 0]], [120, [0, 0, 10.4], [0, 0, 0]],
  ];

  const skies = [
    [0, "#01080c", "#06262b", "#0a3f42"], [T.bars, "#031217", "#0a3338", "#0a3f42"], [T.ridge, "#04141d", "#0d2f3b", "#1a4a50"],
    [T.short, "#04141d", "#102f3c", "#3a4148"], [T.sun + 0.2, "#04161f", "#143845", "#553b40"], [T.sun + 4, "#0b4a58", "#f08e5a", "#ffd08a"],
    [T.map + 0.2, "#0b4350", "#dd8757", "#ffc27a"], [T.map + 1.8, "#021015", "#062a30", "#0b4a4a"], [T.ideas, "#031419", "#0a3d40", "#0d5552"],
    [T.close - 0.2, "#04252a", "#0d5a58", "#1a8076"], [T.close + 0.5, "#4fb39f", "#97e3c6", "#dcfff0"], [T.close + 1.5, "#f4fdf9", "#cff7e4", "#ffffff"], [120, "#f4fdf9", "#cff7e4", "#ffffff"],
  ].map(([t, ...c]) => [t, ...c.map((v) => new THREE.Color(v))]);

  const between = (keys, t) => { let k = 0; while (k < keys.length - 2 && keys[k + 1][0] <= t) k++; return [keys[k], keys[k + 1], smooth((t - keys[k][0]) / (keys[k + 1][0] - keys[k][0]))]; };

  function build() {
    const canvas = document.getElementById("world");
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(1920, 1080, false);
    const scene = new THREE.Scene(), front = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 200);

    const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, uniforms: { top: { value: new THREE.Color() }, low: { value: new THREE.Color() }, glow: { value: new THREE.Color() }, sea: { value: 0 } },
      vertexShader: "varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }",
      fragmentShader: `varying vec2 v; uniform vec3 top, low, glow; uniform float sea;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main(){ vec3 c = mix(low, top, smoothstep(0.0, 0.95, v.y));
          c = mix(c, glow, 0.55 * exp(-pow((v.y - 0.24) * 5.0, 2.0)) * exp(-pow((v.x - 0.5) * 2.1, 2.0)));
          float sx = exp(-pow((v.x - 0.73) * 3.2, 2.0)); c += sea * vec3(0.3, 0.16, 0.02) * sx * exp(-pow((v.y - 0.45) * 3.2, 2.0));
          vec3 water = mix(vec3(0.015, 0.1, 0.13), vec3(0.55, 0.24, 0.1), sx * smoothstep(0.0, 0.42, v.y) * 0.8); c = mix(c, water, sea * smoothstep(0.412, 0.402, v.y));
          gl_FragColor = vec4(c + (h(gl_FragCoord.xy) - 0.5) * 0.006, 1.0); }`,
    }));
    sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);

    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 2, 1, 3]), 1);
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-0.5, 0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 0]), 3));
    const attribute = (name, size) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(N * size), size); a.setUsage(THREE.DynamicDrawUsage); geometry.setAttribute(name, a); return a; };
    const where = attribute("where", 4), tint = attribute("tint", 4), ratio = attribute("ratio", 1);
    geometry.instanceCount = N;
    const swarm = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `attribute vec4 where, tint; attribute float ratio; varying vec2 p; varying vec4 c; varying float w;
        void main(){ vec4 m = modelViewMatrix * vec4(where.xyz, 1.0); m.xy += position.xy * where.w * vec2(ratio, 1.0) * 1.12;
          p = position.xy * 2.24; w = ratio; c = tint; gl_Position = projectionMatrix * m; }`,
      fragmentShader: `varying vec2 p; varying vec4 c; varying float w;
        void main(){ vec2 q = abs(p) * vec2(w, 1.0); float r = mix(1.0, 0.45, clamp(w - 1.0, 0.0, 1.0));
          float d = length(max(q - vec2(w, 1.0) + r, 0.0)) - r; float e = fwidth(d);
          float a = (1.0 - smoothstep(-e, e, d)) * c.a; if (a < 0.004) discard; gl_FragColor = vec4(c.rgb, a); }`,
    }));
    swarm.frustumCulled = false; scene.add(swarm);

    const textured = (w, h, draw, scale = 2) => {
      const c = document.createElement("canvas"); c.width = w * scale; c.height = h * scale;
      const g = c.getContext("2d"); g.scale(scale, scale); g.textBaseline = "alphabetic"; draw(g, w, h);
      const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w / 100, h / 100), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, depthTest: false }));
      mesh.visible = false; front.add(mesh); return mesh;
    };
    const font = (weight, size) => `${weight} ${size}px Inter, sans-serif`;
    const box = (g, x, y, w, h, r, fill) => { g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
    const label = (text, size, fill, weight = 700) => {
      const g = document.createElement("canvas").getContext("2d"); g.font = font(weight, size);
      return textured(Math.ceil(g.measureText(text).width) + 44, Math.ceil(size * 1.6), (g, w, h) => { g.font = font(weight, size); g.fillStyle = fill; g.shadowColor = "rgba(2,20,26,0.95)"; g.shadowBlur = 14; g.textAlign = "center"; g.fillText(text, w / 2, size * 1.03); }, 3);
    };
    const show = (mesh, opacity, x, y, z, size = 1, face = false) => {
      mesh.visible = opacity > 0.003; if (!mesh.visible) return;
      mesh.material.opacity = opacity; mesh.position.set(x, y, z); mesh.scale.setScalar(size);
      if (face) mesh.quaternion.copy(camera.quaternion); else mesh.rotation.set(0, 0, 0);
    };

    const slips = [
      ["Supermarket", "−€23.80"], ["Music", "−€10.99"], ["Electricity", "−€84.00"], ["Coffee", "−€3.40"], ["Rent", "−€900.00"], ["Salary", "+€1,900.00"], ["Train ticket", "−€29.90"],
      ["Gym", "−€34.90"], ["Pharmacy", "−€12.15"], ["Phone", "−€19.99"], ["Insurance", "−€48.20"], ["Bakery", "−€6.70"], ["Refund", "+€45.00"], ["Fuel", "−€61.35"], ["Cinema", "−€27.00"], ["Internet", "−€39.95"],
    ].map(([name, value], k) => [textured(330, 116, (g, w, h) => {
      box(g, 0, 0, w, h, 24, value[0] === "+" ? "#bff5da" : "#f3fffa"); g.fillStyle = "#092a31";
      g.font = font(500, 27); g.fillText(name, 26, 46); g.font = font(700, 40); g.fillText(value, 26, 91);
    }), k]);

    const suspect = textured(560, 300, (g, w, h) => {
      box(g, 0, 0, w, h, 34, "#fff"); box(g, 0, 0, 14, h, [34, 0, 0, 34], "#ff6a4d");
      g.fillStyle = "#b73a20"; g.font = font(600, 25); g.fillText("First payment to this shop", 50, 62);
      g.fillStyle = "#092a31"; g.font = font(700, 96); g.fillText("−€79.00", 44, 165); g.font = font(500, 34); g.fillText("Gadget Outlet 24", 50, 222);
      g.fillStyle = "#52707a"; g.font = font(400, 25); g.fillText("Tuesday", 50, 262);
    }, 3);
    const question = textured(400, 104, (g, w, h) => { box(g, 0, 0, w, h, 52, "#bff5da"); g.fillStyle = "#092a31"; g.font = font(700, 46); g.textAlign = "center"; g.fillText("Was this you?", w / 2, 68); }, 3);
    const monthNames = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"].map((m) => label(m, 34, "#9fd8cb", 600));
    const rent = label("Friday: rent −€900", 46, "#ffffff"), salary = label("Monday: salary +€1,900", 46, "#bff5da"), gap = label("€120 short", 64, "#ff9179", 800), zero = label("€0", 34, "#9fd8cb", 600);
    const zeroLine = new THREE.Mesh(new THREE.BoxGeometry(34, 0.025, 0.025), new THREE.MeshBasicMaterial({ color: "#9fd8cb", transparent: true })); zeroLine.position.set(0, -0.6, 2.4); scene.add(zeroLine);
    const espoo = label("Enable Banking", 54, "#ffffff"), espooSub = label("Espoo, Finland", 34, "#bff5da", 500);

    const gate = (hex) => { const g = new THREE.Mesh(new THREE.TorusGeometry(2.75, 0.055, 16, 120), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(1.6), transparent: true })); g.rotation.y = 1.12; g.scale.y = 1.06; scene.add(g); return g; };
    const gate1 = gate("#ffc45c"), gate2 = gate("#bff5da");
    const names = [label("Your banks", 46, "#d7e8ea"), label("Enable Banking", 46, "#ffd993"), label("Bank CLI for Agents", 46, "#bff5da"), label("Your AI assistant", 46, "#ffffff")];
    const duties = [label("The bridge to your bank", 31, "#ffffff", 500), label("One list, key locked to your computer", 31, "#ffffff", 500), label("Its provider sees what it reads", 31, "#ffd993", 500)];
    const orb = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({
      transparent: true, uniforms: { a: { value: 0 }, t: { value: 0 } },
      vertexShader: "varying vec3 n, e; void main(){ vec4 m = modelViewMatrix * vec4(position, 1.0); n = normalize(normalMatrix * normal); e = normalize(-m.xyz); gl_Position = projectionMatrix * m; }",
      fragmentShader: "varying vec3 n, e; uniform float a, t; void main(){ float f = 1.0 - max(dot(normalize(n), normalize(e)), 0.0); vec3 c = mix(vec3(0.02, 0.2, 0.19), vec3(0.75, 1.7, 1.25), pow(f, 1.7)); c += vec3(0.05, 0.22, 0.16) * (0.5 + 0.5 * sin(n.y * 9.0 - t * 2.4)); gl_FragColor = vec4(c, a); }",
    })); orb.renderOrder = 4; scene.add(orb);
    const prompt = textured(150, 120, (g) => { g.strokeStyle = "#fff"; g.lineWidth = 15; g.lineCap = g.lineJoin = "round"; g.beginPath(); g.moveTo(24, 24); g.lineTo(62, 58); g.lineTo(24, 92); g.moveTo(84, 92); g.lineTo(128, 92); g.stroke(); }, 3);

    const ideas = [
      "Is my new rent correct?", "Did everyone pay me back?", "When does my insurance renew?", "Are we saving enough for the trip?", "What do we spend on takeaway?", "Did I get charged twice?",
      "Which direct debits went up?", "How much did the car cost this year?", "Was my deposit returned?", "What changed since last month?", "Who still owes the club?", "Can I afford a new bike?",
      "Which card do I never use?", "Is my electricity bill normal?", "How much went to fees?", "What did the kids cost in May?", "Did my salary go up?", "What renews in January?",
    ].map((text, k) => [label(text, 52, k % 4 === 1 ? "#ffd993" : k % 3 === 0 ? "#bff5da" : "#ffffff", 600), k]);

    const composer = new THREE.EffectComposer(renderer, new THREE.WebGLRenderTarget(1920, 1080, { type: THREE.HalfFloatType, samples: 4 }));
    composer.addPass(new THREE.RenderPass(scene, camera));
    const bloom = new THREE.UnrealBloomPass(new THREE.Vector2(960, 540), 0.55, 0.55, 0.72); composer.addPass(bloom);
    const readable = new THREE.RenderPass(front, camera); readable.clear = false; composer.addPass(readable);
    composer.addPass(new THREE.OutputPass());

    const a = new Float32Array(9), b = new Float32Array(9);

    return (t) => {
      const [s0, s1, sp] = between(skies, t), u = sky.material.uniforms;
      u.top.value.lerpColors(s0[1], s1[1], sp); u.low.value.lerpColors(s0[2], s1[2], sp); u.glow.value.lerpColors(s0[3], s1[3], sp);

      u.sea.value = step(t, T.sun + 0.3, 1.5) * (1 - step(t, T.map - 0.1, 0.9));
      const [c0, c1, cp] = between(shots, t), v = (k, j) => mix(c0[k][j], c1[k][j], cp);
      camera.position.set(v(1, 0) + Math.sin(t * 0.43) * 0.09, v(1, 1) + Math.cos(t * 0.37) * 0.07, v(1, 2));
      camera.up.set(Math.sin(t * 0.31) * 0.012, 1, 0); camera.lookAt(v(2, 0), v(2, 1), v(2, 2)); camera.updateMatrixWorld();

      let k = 0; while (k < shapes.length - 1 && shapes[k + 1][1] <= t) k++;
      const [now, since, length] = shapes[k], before = k && shapes[k - 1][0], moving = before && t < since + length * 1.7;
      for (let i = 0; i < N; i++) {
        now(i, t, b);
        if (moving) {
          const p = smooth((t - since - r5[i] * length * 0.6) / length);
          if (p < 1) {
            before(i, t, a); const arc = Math.sin(p * Math.PI) * 1.9;
            for (let j = 0; j < 9; j++) b[j] = mix(a[j], b[j], p);
            b[0] += (r1[i] - 0.5) * arc * 1.6; b[1] += (r2[i] - 0.5) * arc * 1.6; b[2] += (r3[i] - 0.35) * arc * 2;
          }
        }
        where.array.set([b[0], b[1], b[2], b[3]], i * 4); tint.array.set([b[4], b[5], b[6], b[7]], i * 4); ratio.array[i] = b[8];
      }
      where.needsUpdate = tint.needsUpdate = ratio.needsUpdate = true;

      const night = 1 - step(t, T.wall + 0.1, 0.8);
      for (const [mesh, n] of slips) {
        const travelled = 6.4 * t + 21 * (1 - Math.exp(-1.1 * t)), z = -58 + mod(n * 4.375 + 4 + travelled, 70);
        const angle = n * 2.399 + 0.6, radius = 2.35 + (n % 3) * 0.75, far = clamp((12 - z) / 70);
        show(mesh, night * (1 - step(t, at("night", 1) - 0.45, 0.5)) * clamp((z + 58) / 18) * clamp((10.6 - z) / 2.6), Math.cos(angle) * radius * 1.65 + Math.sin(z * 0.055) * 6 * far, Math.sin(angle) * radius * (Math.sin(angle) < 0 ? 0.62 : 1) + Math.cos(z * 0.047) * 3 * far, z, 0.85);
        if (mesh.visible) mesh.rotation.set(Math.sin(n + t * 0.5) * 0.16, Math.cos(n * 2 + t * 0.4) * 0.3, Math.sin(n * 3) * 0.12);
      }

      const pop = (from) => { const p = clamp((t - from) / 0.5); return p <= 0 ? 0 : 1 + 2.2 * Math.pow(p - 1, 3) + 1.2 * Math.pow(p - 1, 2); };
      const cardOut = 1 - step(t, T.bars + 0.05, 0.6), cs = pop(T.card - 0.35);
      show(suspect, clamp((t - T.card + 0.35) * 6) * cardOut, odd[0], odd[1] + mix(0, 0.12, cs), 1 + (1 - cardOut) * 1.5, Math.max(0.02, cs * 0.44));
      show(question, clamp((t - T.ask - 0.75) * 7) * cardOut, odd[0] + 0.32, odd[1] - 0.72, 1.25, Math.max(0.02, pop(T.ask + 0.75) * 0.4));

      const barsIn = step(t, T.bars + 1.2, 0.8) * (1 - step(t, T.total - 0.6, 0.4));
      monthNames.forEach((m, n) => show(m, barsIn, (n - 5.5) * 1.42, -4.55, 0.4, 0.95, true));

      const out = 1 - step(t, T.sun - 0.05, 0.5);
      show(rent, step(t, T.friday, 0.35) * out, FRIDAY - 0.9, 2.75, 2.4, 0.86, true);
      show(salary, step(t, T.monday, 0.35) * out, MONDAY + 0.1, 4.7, 2.4, 0.86, true);
      show(gap, step(t, T.short, 0.3) * out, 3.3, 1.75, 0, Math.max(0.02, pop(T.short)), true);
      const line = step(t, T.ridge + 1.2, 0.8) * out; zeroLine.visible = line > 0.01; zeroLine.material.opacity = line * 0.8;
      show(zero, line, -7.2, -0.28, 2.4, 0.9, true);

      const place1 = step(t, T.finland + 0.4, 0.5) * (1 - step(t, T.spread - 0.15, 0.5));
      show(espoo, place1, finland[0] + 3.3, finland[1] + 0.05, finland[2] + 0.4, 0.62, true); show(espooSub, place1, finland[0] + 3.3, finland[1] - 0.45, finland[2] + 0.4, 0.62, true);

      const gone = 1 - step(t, T.ideas + 0.05, 0.6), g1 = step(t, T.flow + 1, 0.9) * gone, g2 = step(t, T.layer - 0.1, 0.9) * gone, g3 = step(t, T.layer + 2.4, 0.8) * gone;
      gate1.visible = g1 > 0.01; gate1.position.set(GATE1, 0.5, 0); gate1.material.opacity = g1; gate1.scale.set(g1, g1 * 1.06, g1);
      gate2.visible = g2 > 0.01; gate2.position.set(GATE2, 0.5, 0); gate2.material.opacity = g2; gate2.scale.set(g2, g2 * 1.06, g2);
      orb.visible = g3 > 0.01; orb.position.set(9.6, 0.5, 0); orb.scale.setScalar(1.35 * Math.max(0.01, g3) * (1 + 0.025 * Math.sin(t * 2.2))); orb.material.uniforms.a.value = g3; orb.material.uniforms.t.value = t;
      const toward = new THREE.Vector3(9.6, 0.5, 0).sub(camera.position).normalize().multiplyScalar(-1.5);
      show(prompt, g3, 9.6 + toward.x, 0.5 + toward.y, toward.z, 0.95, true);
      show(names[0], g1, -9.2, 5.35, 0, 1.05, true); show(names[1], g1, GATE1, 4.0, 0, 1.05, true); show(names[2], g2, GATE2, 4.0, 0, 1.05, true); show(names[3], g3, 9.6, 2.6, 0, 1.05, true);
      show(duties[0], step(t, T.flow + 1.8, 0.5) * gone, GATE1, -3.1, 0, 1.2, true); show(duties[1], step(t, T.list + 0.2, 0.5) * gone, GATE2, -3.1, 0, 1.2, true); show(duties[2], step(t, T.trust + 0.6, 0.5) * gone, 9.6, -1.6, 0, 1.2, true);

      const s = t - T.ideas, fly = step(t, T.ideas + 0.4, 1) * (1 - step(t, T.close, 0.6));
      for (const [mesh, n] of ideas) {
        const z = -80 + mod(n * 5.4 + 5 * s + 26 * step(s, 8, 3.8), 97.2);
        const x = (n % 4 < 2 ? -1 : 1) * (4.3 + (n % 3) * 1.6), y = (n % 2 ? -1 : 1) * (3.1 + (n % 5) * 0.75), seen = new THREE.Vector3(x, y, z).project(camera).y;
        const clear = clamp((Math.abs(seen - 0.08) - 0.36) * 9) * clamp((seen + 0.7) * 12);
        show(mesh, fly * clear * clamp((z + 80) / 35) * clamp((8 - z) / 5), x, y, z, 1.15);
      }

      const light = step(t, T.close + 0.2, 1.1);
      const glow = 1 - step(t, T.close - 0.75, 0.55); bloom.strength = 0.55 * glow; bloom.enabled = glow > 0;
      composer.render();
    };
  }

  window.__hf = window.__hf || {}; window.__hf.buildReady = window.__hf.buildReady || {};
  let draw = null, time = 0;
  window.addEventListener("hf-seek", (e) => { time = e.detail.time; if (draw) draw(time); });
  window.__hf.buildReady["payments-world"] = Promise.all([500, 600, 700, 800].map((w) => document.fonts.load(`${w} 40px Inter`))).then(() => { draw = build(); draw(window.__hfThreeTime ?? time); });
})();
