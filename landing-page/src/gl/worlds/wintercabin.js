// Winter Cabin — a log cabin in a clearing of snowy spruce forest on a still,
// snowing winter night, under a low moon drifting in and out of thin cloud.
//   · deep-blue night sky: stars that twinkle between broken altocumulus, a
//     detailed moon whose light on the snow rises and falls as cloud crosses it,
//     a faint corona when the veil is thin;
//   · far ridges fading into blue haze, a forested hill with a spiky treeline,
//     mist lying in the valley and fine snow falling in front of it all;
//   · the clearing: a saddle-notched log cabin (ray-cast, so it sits in true
//     perspective), heavy snow on the roof, icicles, a stone chimney with smoke
//     and embers, amber windows with curtains and frost whose light falls on the
//     snow as trapezoids with the mullions' shadows, a porch lantern, a trodden
//     path of footprints, a fox's single-file track, and long moon shadows of the
//     spruces striping the snow;
//   · a frozen pond reflecting the windows, cabin and trees, with cracks and
//     drifted snow on the ice;
//   · big snow-laden spruces framing the view, boughs bobbing, shedding powder
//     in the gusts; falling snow at three depths and soft flakes on the lens.
//
// World units: metres, camera at eye height EYE looking along +Z; the screen
// point p maps to the ray (p.x, p.y - YH, FOC). The cabin, its shadow and the
// light it throws on the snow are analytic, so every layer agrees on where
// things are.
//
// Every layer is rendered in linear light, tone-mapped and gamma-encoded on
// its own, so the full scene is exactly the back-to-front "over" composite of
// the isolated layers shown in the exploded view. All motion is periodic in
// one TP-second loop.

// Spruces around the clearing: [X, Z, height, seed] in metres, nearest first.
// Their screen footprints never change (parallax shifts the whole layer), so
// they are worked out here once and baked into the shader as constants.
const TREES = [
  [12.6, 19, 2.6, 0.77], [-5.6, 24, 3.4, 0.52], [-8.4, 30, 4.8, 0.21],
  [23, 36, 15, 0.89], [14, 38, 16, 0.19], [19, 44, 19, 0.41],
  [-26, 46, 18, 0.71], [11, 47, 13, 0.67], [-17, 48, 12, 0.29],
  [-9, 52, 15, 0.13], [26, 52, 17, 0.33], [16.5, 55, 12, 0.07],
  [-21, 58, 16, 0.47], [-13.5, 60, 17, 0.37], [-6.5, 66, 13, 0.61],
  [-4, 72, 9, 0.55], [-11, 75, 14, 0.83],
]
const f4 = (v) => v.toFixed(5)
const vec4s = (rows) => rows.map((r) => `vec4(${r.map(f4).join(', ')})`).join(',\n  ')
// screen apex x, apex y, crown height, crown half-width (FOC 1.2, YH 0.42, EYE 1.7)
const TREE_SCREEN = TREES.map(([x, z, h]) => {
  const ay = 0.42 + (1.2 * (h - 1.7)) / z
  const by = 0.42 - (1.2 * 1.7) / z
  return [(1.2 * x) / z, ay, (ay - by) * 1.02, (1.2 * 0.2 * h) / z]
})

export default {
  id: 'wintercabin',
  name: 'Winter Cabin',
  tag: 'Snowfall at night',
  accent: '#ffb057',
  accent2: '#6f9cff',
  ink: '#9a5512',
  glow: '#ffd9a6',
  light: false,
  clockColor: '#f2f6ff',
  stillTime: 158, // the moon glowing through thin cloud, smoke rising, a fox trotting up to the lit cabin
  sky: 'linear-gradient(180deg,#1a2136 0%,#212a43 9%,#3b4661 18%,#34415d 27%,#344260 36%,#3b4664 45%,#504d5a 54%,#616071 63%,#6c7b9f 72%,#798dac 81%,#8fa1bc 90%,#54678e 100%)',
  // back -> front; index = u_layer value
  layers: [
    { name: 'Moonlit sky', depth: 0 },
    { name: 'Far ridges', depth: 0.1 },
    { name: 'Mist & far snow', depth: 0.2 },
    { name: 'Cabin & clearing', depth: 0.45 },
    { name: 'Frozen pond', depth: 0.6 },
    { name: 'Snowy spruces', depth: 0.85 },
    { name: 'Falling snow', depth: 1.0 },
    { name: 'Snowdrift', depth: 1.2 },
    { name: 'Lens snow', depth: 1.35 },
  ],
  clockAfter: 2,
  frag: /* glsl */ `
#define TAU 6.2831853
#define TP 600.0
#define PK 0.030
#define YH 0.42
#define FOC 1.2
#define EYE 1.7
#define NT 17

float TM;    // u_time folded into the loop; oscillators are quantised to it
float PX;    // one pixel in screen units (height-relative)
float VIG;
int ZI;      // a zero the compiler cannot see: keeps loops as loops
float MOONL; // moonlight getting through the cloud (0..1)
float GUST;  // gust strength now
float GXD;   // gust drift (loops)
float FIRE;  // firelight flicker
float LANT;  // lantern flicker
vec3 LM;     // unit vector towards the moon (world)
vec2 WSP[5]; // screen positions of the windows and the lantern (for lit snowflakes)

const vec2 MOONP = vec2(-0.43, 0.775);
const float MR = 0.026;
const vec3 MOONC = vec3(0.50, 0.64, 1.00);
const vec3 SKYC = vec3(0.088, 0.135, 0.290);
const vec3 FIREC = vec3(1.00, 0.30, 0.070);
const vec3 LANTC = vec3(1.00, 0.46, 0.15);
const vec3 HZC = vec3(0.050, 0.072, 0.130);
const vec3 SNOWA = vec3(0.86, 0.90, 0.97);
const mat2 RF = mat2(0.80, 0.60, -0.60, 0.80);

// spruces around the clearing: (X, Z, height, seed), nearest first
const vec4 MT[NT] = vec4[NT](
  ${vec4s(TREES)});
// ... and where each one stands on screen: apex x, apex y, crown height, crown half-width
const vec4 MTS[NT] = vec4[NT](
  ${vec4s(TREE_SCREEN)});

float sat(float x) { return clamp(x, 0.0, 1.0); }
float sq(float x) { return x * x; }
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 h22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
vec4 h42(vec2 p) { vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099)); p4 += dot(p4, p4.wzxy + 33.33); return fract((p4.xxyz + p4.yzzw) * p4.zywx); }

// seamless oscillator: frequency snapped to the TP loop
float wavt(float f, float ph, float t) { return sin(TAU * fract(floor(f * TP + 0.5) / TP * t) + ph); }
float wav(float f, float ph) { return wavt(f, ph, TM); }

float g1(float x) {
  float i = floor(x), f = fract(x);
  float u = f * f * (3.0 - 2.0 * f);
  return 2.0 * mix((h11(i) * 2.0 - 1.0) * f, (h11(i + 1.0) * 2.0 - 1.0) * (f - 1.0), u);
}
float n1(float x) { float i = floor(x), f = fract(x); return mix(h11(i), h11(i + 1.0), f * f * (3.0 - 2.0 * f)); }
// value noise periodic in x (for anything advected in time)
float n1p(float x, float per) { float i = floor(x), f = fract(x); return mix(h11(mod(i, per)), h11(mod(i + 1.0, per)), f * f * (3.0 - 2.0 * f)); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h12(i), h12(i + vec2(1.0, 0.0)), u.x), mix(h12(i + vec2(0.0, 1.0)), h12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float gq(vec2 i, vec2 f) { return dot(h22(i) * 2.0 - 1.0, f); }
float gn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(gq(i, f), gq(i + vec2(1.0, 0.0), f - vec2(1.0, 0.0)), u.x),
             mix(gq(i + vec2(0.0, 1.0), f - vec2(0.0, 1.0)), gq(i + 1.0, f - 1.0), u.x), u.y);
}
float gnP(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = mod(i.x, per), b = mod(i.x + 1.0, per);
  return mix(mix(gq(vec2(a, i.y), f), gq(vec2(b, i.y), f - vec2(1.0, 0.0)), u.x),
             mix(gq(vec2(a, i.y + 1.0), f - vec2(0.0, 1.0)), gq(vec2(b, i.y + 1.0), f - 1.0), u.x), u.y);
}
vec4 over(vec4 b, vec4 f) { return f + b * (1.0 - f.a); }

float fbmPa(vec2 s, float per, float oct, float a) {
  float v = 0.0;
  for (int i = 0; i < 7; i++) {
    float w = sat(oct - float(i));
    if (w <= 0.0) break;
    v += w * a * gnP(s, per);
    s = s * 2.0 + vec2(0.0, 5.7);
    per *= 2.0; a *= 0.5;
  }
  return v;
}
float fbmP(vec2 s, float per, float oct) { return fbmPa(s, per, oct, 0.5); }
// value noise with its gradient, and an fbm of it (value in [0,1], gradient)
vec3 vnd(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  float a = h12(i), b = h12(i + vec2(1.0, 0.0)), c = h12(i + vec2(0.0, 1.0)), d = h12(i + vec2(1.0, 1.0));
  float k1 = b - a, k2 = c - a, k4 = a - b - c + d;
  return vec3(a + k1 * u.x + k2 * u.y + k4 * u.x * u.y, du * vec2(k1 + k4 * u.y, k2 + k4 * u.x));
}
vec3 fbmd(vec2 p, float oct) {
  float v = 0.0, a = 0.5;
  vec2 g = vec2(0.0);
  mat2 A = mat2(1.0);
  for (int i = 0; i < 4; i++) {
    float w = sat(oct - float(i));
    if (w <= 0.0) break;
    vec3 n = vnd(p);
    v += w * a * (n.x - 0.5);
    g += w * a * (transpose(A) * n.yz);
    p = RF * p * 2.03 + vec2(3.1, 1.7);
    A = 2.03 * RF * A;
    a *= 0.5;
  }
  return vec3(0.5 + v, g);
}
// value-noise fbm in [0,1]; filtered octaves keep the mean
float fbm(vec2 p, float oct) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 7; i++) {
    float w = sat(oct - float(i));
    if (w <= 0.0) break;
    v += w * a * (vn(p) - 0.5);
    p = RF * p * 2.03 + vec2(3.1, 1.7);
    a *= 0.5;
  }
  return 0.5 + v;
}
float ridgeP(float x, float oct) {
  float h = 0.0, a = 0.5, f = 1.0;
  for (int i = 0; i < 9; i++) {
    float w = sat(oct - float(i));
    if (w <= 0.0) break;
    float n = 1.0 - abs(g1(x * f + float(i) * 3.71));
    h += w * a * n * n;
    f *= 2.07; a *= 0.48;
  }
  return h;
}

// gusts: a few a loop (centre s, strength), quick to rise and slow to die away
const vec2 GU[7] = vec2[7](vec2(38.0, 0.80), vec2(122.0, 0.60), vec2(196.0, 1.0), vec2(262.0, 0.70),
                           vec2(343.0, 0.90), vec2(430.0, 0.65), vec2(521.0, 0.85));
float gustAt(float t) {
  float g = 0.0;
  for (int i = 0; i < 7; i++) {
    float d = mod(t - GU[i].x + 0.5 * TP, TP) - 0.5 * TP;
    g += GU[i].y * exp(-sq(d / (d < 0.0 ? 1.8 : 5.0)));
  }
  return g;
}
// the gust now, and how far the gusts have pushed things (minus the mean, so it loops)
void gusts(float t, out float g, out float dr) {
  g = 0.0;
  float s = 0.0;
  for (int i = 0; i < 7; i++) {
    float d = mod(t - GU[i].x + 0.5 * TP, TP) - 0.5 * TP;
    g += GU[i].y * exp(-sq(d / (d < 0.0 ? 1.8 : 5.0)));
    s += GU[i].y * smoothstep(GU[i].x - 2.5, GU[i].x + 10.0, t);
  }
  dr = s - 5.5 * t / TP;
}

vec3 camRay(vec2 q) { return normalize(vec3(q.x, q.y - YH, FOC)); }
vec2 proj(vec3 w) { return vec2(FOC * w.x / w.z, YH + FOC * (w.y - EYE) / w.z); }

// ---------------------------------------------------------------- sky
vec3 skyCol(vec2 p) {
  float h = p.y - YH;
  vec3 c = mix(vec3(0.060, 0.086, 0.150), vec3(0.020, 0.034, 0.078), smoothstep(-0.02, 0.28, h));
  c = mix(c, vec3(0.005, 0.009, 0.026), smoothstep(0.20, 0.62, h));
  float dm = length(p - MOONP);
  c += vec3(0.32, 0.40, 0.58) * (0.10 * exp(-dm * dm / 0.005) + 0.040 * exp(-dm / 0.15) + 0.012 * exp(-dm / 0.5)) * (0.35 + 0.65 * MOONL);
  return c;
}
// the cloud deck: squeezed towards the horizon, drifting left with the wind
#define CPER 16.0
float cloudDen(vec2 p, float oct) {
  float h = max(p.y - YH + 0.07, 0.02);
  float z = 0.34 / h;
  vec2 s = vec2(p.x * z * 1.25 + TM * (CPER / TP), z * 2.6);
  float big = 0.5 * gnP(s * 0.5 + vec2(0.0, 3.3), CPER * 0.5);
  float cov = 0.05 - 0.20 * big - 0.06 * smoothstep(0.85, 1.0, p.y);
  float fade = smoothstep(YH - 0.01, YH + 0.08, p.y);
  float n = fbmP(s, CPER, max(min(oct, 3.0), 1.0));
  if (oct > 3.0) {
    // the finer octaves can only nudge it: skip them where the answer is already clear
    if (n < cov - 0.08) return 0.0;
    if (n > cov + 0.30) return fade;
    n += fbmPa(s * 8.0 + vec2(0.0, 39.9), CPER * 8.0, oct - 3.0, 0.0625);
  }
  return smoothstep(cov, cov + 0.22, n) * fade;
}
float starField(vec2 p, out vec3 tint) {
  float acc = 0.0;
  tint = vec3(0.0);
  for (int k = 0; k < 2; k++) {
    float fk = float(k);
    float cs = k == 0 ? 0.040 : 0.0105;
    vec2 g = p / cs + fk * 17.3;
    vec2 ci = floor(g), cf = fract(g);
    vec4 h = h42(ci + fk * 31.0);
    if (h.z > (k == 0 ? 0.42 : 0.70)) continue;
    vec2 sp = 0.15 + 0.7 * h.xy;
    float d = length(cf - sp) * cs;
    float mag = (k == 0 ? 1.0 : 0.15 + 0.30 * step(0.80, h.y)) * (0.25 + 0.75 * h.w * h.w);
    float rad = k == 0 ? 0.00075 : 0.00055;
    float sig = max(rad, 0.55 * PX);
    float tw = 0.65 + 0.35 * wav(0.6 + 2.6 * h.x, h.y * TAU);
    float s = mag * sq(rad / sig) * exp(-d * d / (sig * sig)) * tw;
    if (k == 0) s += mag * 0.10 * exp(-d / 0.004) * tw * smoothstep(0.012, 0.004, d);
    acc += s;
    tint += s * mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.86, 0.66), h.y);
  }
  return acc;
}
vec3 moonSurf(vec2 l) {
  float z = sqrt(max(1.0 - dot(l, l), 0.0));
  vec2 uv = vec2(atan(l.x, z), asin(clamp(l.y, -1.0, 1.0)));
  float oct = clamp(log2(MR / (6.0 * PX)) + 2.0, 2.0, 6.0);
  float m = fbm(uv * 1.6 + vec2(2.0, 5.0), oct);
  float mar = smoothstep(0.49, 0.60, m + 0.10 * (vn(uv * 0.8 + 7.0) - 0.5));
  float alb = mix(0.98, 0.56, mar) * (0.88 + 0.24 * fbm(uv * 9.0 + 3.0, oct - 1.0));
  // craters: bright rims, darker floors
  vec2 cg = uv * 7.0;
  vec2 ci = floor(cg), cf = fract(cg);
  vec4 h = h42(ci + 11.0);
  if (h.z < 0.5) {
    float r = 0.18 + 0.2 * h.w;
    float d = length(cf - (0.3 + 0.4 * h.xy)) / r;
    alb *= 1.0 - 0.18 * smoothstep(1.0, 0.6, d) + 0.22 * smoothstep(0.75, 1.0, d) * smoothstep(1.2, 1.0, d);
  }
  // a young bright-rayed crater in the southern highlands
  vec2 ty = uv - vec2(-0.12, -0.78);
  float tl = length(ty);
  alb += 0.30 * exp(-tl * tl / 0.0025) + 0.06 * exp(-tl / 0.30) * (0.5 + 0.5 * sin(atan(ty.y, ty.x) * 11.0));
  float limb = 0.74 + 0.26 * pow(z, 0.45);
  return vec3(1.0, 0.975, 0.93) * alb * limb;
}
vec4 skyLin(vec2 p) {
  vec3 c = skyCol(p);
  float dm = length(p - MOONP);
  float oct = clamp(log2(0.5 / (8.0 * PX)), 2.0, 5.5);
  float den = cloudDen(p, oct);
  vec3 st;
  float sv = smoothstep(YH + 0.01, YH + 0.22, p.y) * (1.0 - exp(-dm / 0.07));
  starField(p, st);
  c += st * 2.4 * sv * (1.0 - den);
  if (dm < MR * 1.3) {
    vec2 l = (p - MOONP) / MR;
    float cov = sat((1.0 - length(l)) * MR / PX + 0.5);
    c = mix(c, moonSurf(l) * 1.05, cov);
  }
  // cloud: dark where it's thick and away from the moon, glowing silver near it
  float fwd = exp(-dm / 0.065) * 1.8 + exp(-dm / 0.22) * 0.45 + 0.05;
  vec3 cc = vec3(0.022, 0.030, 0.052) * (1.0 + 0.6 * smoothstep(0.75, 0.45, p.y)) + vec3(0.62, 0.70, 0.86) * fwd * (1.15 - 0.55 * den);
  c = mix(c, cc, den * 0.93);
  // corona: thin cloud over the moon diffracts a faint coloured ring
  float th = den * (1.0 - den) * 4.0;
  float rr = dm / MR;
  c += th * exp(-dm / 0.05) * (vec3(0.30, 0.22, 0.10) * smoothstep(1.4, 2.2, rr) * smoothstep(3.4, 2.4, rr) + vec3(0.10, 0.16, 0.30) * smoothstep(2.8, 3.6, rr) * smoothstep(5.5, 4.0, rr)) * 0.6;
  return vec4(c, 1.0);
}

// ---------------------------------------------------------------- far ridges
float mtnH(float x, float oct) {
  return 0.455 + 0.060 * exp(-sq((x + 0.08) / 0.22)) + 0.050 * exp(-sq((x - 0.46) / 0.17)) + 0.045 * exp(-sq((x + 0.58) / 0.16))
       + 0.030 * exp(-sq((x - 0.85) / 0.15)) + 0.034 * (ridgeP(x * 4.2 + 1.3, oct) - 0.45);
}
float hillH(float x) {
  return 0.432 + 0.020 * exp(-sq((x + 0.30) / 0.30)) + 0.016 * exp(-sq((x - 0.30) / 0.22)) + 0.010 * g1(x * 3.1 + 2.0) + 0.004 * g1(x * 9.0 + 5.0);
}
// a treeline of small spruce silhouettes along y = base
float treeline(float x, float cw, float hmin, float hmax, float seed) {
  float best = 0.0;
  float ci = floor(x / cw);
  for (int j = -1; j <= 1; j++) {
    float c = ci + float(j);
    vec4 h = h42(vec2(c, seed));
    float xc = (c + 0.2 + 0.6 * h.x) * cw;
    float ht = mix(hmin, hmax, h.y * h.y);
    float dx = abs(x - xc) / (ht * (0.30 + 0.10 * h.z));
    float saw = fract(dx * 6.0 + h.w * 3.0);
    best = max(best, ht * (1.0 - dx - 0.06 * saw));
  }
  return best;
}
vec4 farLin(vec2 p) {
  vec2 q = p + u_par * (0.10 * PK);
  if (q.y > 0.60 || q.y < 0.38) return vec4(0.0);
  vec4 acc = vec4(0.0);
  // forested hill, nearer
  float tl = treeline(q.x, 0.0042, 0.003, 0.012, 3.0);
  float hh = hillH(q.x) + tl;
  float ah = sat((hh - q.y) / PX + 0.5);
  if (ah > 0.0) {
    float dep = hh - q.y;
    float sn = smoothstep(0.55, 0.75, vn(vec2(q.x * 240.0, q.y * 520.0))) * smoothstep(0.0, 0.006, dep - tl * 0.5);
    float pat = vn(vec2(q.x * 60.0, q.y * 140.0));
    vec3 c = mix(vec3(0.010, 0.015, 0.024), vec3(0.06, 0.08, 0.13), sn * 0.6 + 0.15 * pat);
    c += vec3(0.30, 0.38, 0.55) * 0.05 * exp(-abs(q.x - MOONP.x) / 0.3) * smoothstep(0.004, 0.0, dep);
    c = mix(c, HZC * 1.05, 0.45 + 0.25 * smoothstep(0.012, 0.0, q.y - 0.425));
    acc = vec4(c, 1.0) * ah;
    if (ah > 0.999) return acc;
  }
  // mountains, far
  float oct = clamp(log2(0.5 / (4.2 * PX)), 3.0, 9.0);
  float H = mtnH(q.x, oct);
  float am = sat((H - q.y) / PX + 0.5);
  if (am > 0.0) {
    float e = 0.003;
    float s = clamp((mtnH(q.x + e, 4.0) - mtnH(q.x - e, 4.0)) / (2.0 * e), -1.2, 1.2);
    float dep = H - q.y;
    // snowfields broken by rock ribs that follow the fall line a little; forest at the foot
    vec2 mp = vec2((q.x + dep * s * 0.45) * 55.0, q.y * 85.0);
    float mo2 = clamp(log2(0.5 / (85.0 * PX)) + 1.0, 1.0, 4.0);
    float rib = fbm(mp, mo2) + 0.25 * (fbm(mp * vec2(2.5, 1.0) + 7.0, mo2 - 1.0) - 0.5);
    float snow = smoothstep(0.60, 0.42, rib);
    float frs = smoothstep(0.022, 0.004, q.y - 0.446 - 0.012 * vn(vec2(q.x * 30.0, 1.0)));
    vec3 c = mix(vec3(0.034, 0.044, 0.070), vec3(0.085, 0.108, 0.168), snow * (1.0 - 0.8 * frs));
    c *= 0.92 + 0.16 * smoothstep(-0.5, 0.5, -s) * smoothstep(0.0, 0.02, dep);
    // crests catch the moon behind them
    float rimL = exp(-dep / 0.0025) * (0.4 + 0.6 * sat(-s * 0.8 + 0.5)) * exp(-abs(q.x - MOONP.x) / 0.45);
    c += MOONC * 0.18 * rimL * MOONL;
    c = mix(c, HZC * 1.12, 0.55 + 0.2 * smoothstep(0.03, 0.0, q.y - 0.44));
    acc = over(vec4(c, 1.0) * am, acc);
  }
  return acc;
}

// ---------------------------------------------------------------- falling snow
// one sheet of flakes; cells repeat every 64 cells and every offset is a whole
// number of periods per loop, so the snowfall loops seamlessly
vec3 flakeLight(vec2 q) {
  vec3 c = vec3(0.30, 0.37, 0.52) + MOONC * 0.55 * exp(-length(q - MOONP) / 0.30) * MOONL;
  for (int i = 0; i < 5; i++) {
    float d2 = dot(q - WSP[i], q - WSP[i]);
    c += (i == 4 ? LANTC * LANT * 1.6 : FIREC * FIRE * 1.2) * exp(-d2 / (i == 4 ? 0.0016 : 0.0030));
  }
  return c;
}
vec4 flakeSheet(vec2 q, float cs, float r, float soft, float dens, float seed, float fallK, float driftK, float gk, float op, float streak) {
  vec2 off = vec2(TM * (64.0 * cs * driftK / TP) + GXD * gk, TM * (64.0 * cs * fallK / TP));
  vec2 g = (q + off) / cs;
  vec2 ci = floor(g), cf = fract(g);
  vec4 h = h42(mod(ci, 64.0) + seed);
  if (h.z > dens) return vec4(0.0);
  vec2 c = 0.5 + (h.xy - 0.5) * 0.44 + vec2(0.13 * wav(0.11 + 0.21 * h.w, h.x * TAU), 0.0);
  vec2 d = (cf - c) * cs;
  d *= vec2(1.0 / (1.0 + streak * GUST), 0.78 * (1.0 + 0.25 * streak * GUST));
  float rr = r * (0.55 + 0.9 * h.w);
  float re = max(rr, 0.65 * PX);
  float sig = max(soft, 0.6 * PX);
  float a = smoothstep(re + sig, re - sig * 0.5, length(d)) * sq(rr / re) * op * (0.55 + 0.45 * h.y);
  return vec4(a);
}

// ---------------------------------------------------------------- mist and far snow
vec4 mistLin(vec2 p) {
  vec2 q = p + u_par * (0.20 * PK);
  vec4 acc = vec4(0.0);
  float sw = 0.016 * wav(1.0 / 37.0, 0.0);
  vec2 qs = GUST > 0.01 ? q + GUST * 0.004 * vec2(wav(0.21, q.y * 40.0), wav(0.17, q.x * 30.0)) : q;
  // fine snow far away, falling in front of the hills
  vec4 fs = flakeSheet(qs, 0.0135, 0.00078, 0.0002, 0.62, 3.0, 5.0, 1.0, 0.27, 0.75, 0.5);
  if (fs.a > 0.0) acc = vec4(flakeLight(q) * 0.85, 1.0) * fs.a;
  // mist lying along the valley below the hills
  if (q.y > 0.38 && q.y < 0.50) {
    float yb = 0.432 + 0.005 * sin(q.x * 5.0 + 1.0) + sw * 0.15;
    float env = exp(-sq((q.y - yb) / 0.020)) * (0.65 + 0.35 * smoothstep(0.6, 0.0, abs(q.x - 0.05)));
    env += 0.45 * exp(-sq((q.y - 0.462 - 0.01 * sin(q.x * 3.0 + 2.0)) / 0.010));
    if (env > 0.02) {
      float n = fbmP(vec2(q.x * 6.0 + TM * (12.0 / TP), q.y * 26.0), 12.0, 3.0) + 0.5;
      float n2 = fbmP(vec2(q.x * 3.0 - TM * (6.0 / TP), q.y * 13.0 + 3.0), 6.0, 2.0) + 0.5;
      float d = sat((n * 0.6 + n2 * 0.5) * env - 0.22) * 0.8;
      vec3 col = HZC * 1.5 + MOONC * 0.06 * exp(-abs(q.x - MOONP.x) / 0.35) * MOONL;
      acc = over(vec4(col, 1.0) * d, acc);
    }
  }
  return acc;
}

// ---------------------------------------------------------------- spruce
// A snow-laden spruce drawn in screen space. l: point relative to the apex
// (y up); H: crown height; W: crown half-width at its base; N: bough tiers
// (roughly); rs: +1 if the moon is to the right of the tree. Each tier has a
// long and a short drooping side bough and a bough pointing at the viewer; snow
// sits on them in clumps, with gaps where the dark needles show through.
// Returns premultiplied linear colour.
vec4 spruce(vec2 l, float H, float W, float N, float sd, float rs, vec3 amb, float mo, float sw) {
  float t = -l.y / H;
  if (t < -0.02 || t > 1.1) return vec4(0.0);
  float tc = clamp(t, 0.0, 1.0);
  l.x -= sw * H * 0.02 * sq(1.0 - tc);
  float envW = W * (0.03 + pow(tc, 0.85));
  float ax = abs(l.x);
  if (ax > envW * 1.34 + 2.0 * PX) return vec4(0.0);
  N = floor(N + 4.0 * h11(sd * 13.7));
  float sp = 1.0 / N;
  float ts = sp * H;               // tier spacing (screen)
  float spx = ts / PX;             // ... in pixels
  float det = smoothstep(2.0, 8.0, spx);
  float fine = smoothstep(10.0, 40.0, spx);
  float side = l.x < 0.0 ? -1.0 : 1.0;
  float rimS = side * rs > 0.0 ? 1.0 : 0.3;
  vec3 ndl = vec3(0.022, 0.034, 0.032) * (amb * 1.2 + MOONC * mo * 0.10);
  float rimK = min(spx / 1.6, 10.0);
  vec2 lt = l / ts;
  vec4 acc = vec4(0.0);
  float kf = floor(t * N);
  // front to back: upper tiers hang in front of lower ones
  for (int j = ZI; j < 3; j++) {
    float k = kf - 1.0 + float(j);
    if (k < 0.0 || k > N - 1.0) continue;
    vec4 hk = h42(vec2(k + 0.5, sd * 113.0 + 7.0));
    float ta = (k + 0.40 + 0.30 * hk.x) * sp;
    float vt = (t - ta) / sp;
    if (vt < -0.9 || vt > 1.9) continue;
    float reach = W * pow(ta + 0.75 * sp, 0.85);
    float load = 0.24 + 0.26 * hk.y;
    float bob = 0.05 * wav(0.19 + 0.17 * hk.z, hk.w * TAU) + 0.16 * GUST * wav(0.9 + 0.4 * hk.x, hk.y * TAU);
    vec4 b = vec4(0.0);
    // a bough pointing at the viewer (in front)
    if (hk.z < 0.8) {
      float xf = (hk.w - 0.5) * 0.57 * reach;
      float wf = reach * (0.18 + 0.14 * hk.z);
      float e = (l.x - xf) / wf;
      float e2 = e * e;
      if (abs(e) < 1.0 && vt > 0.26 + 0.26 * e2 + bob * 0.5 - load - 0.2 && vt < 1.0) {
        float xr = l.x / ts + 31.0;
        float fr = det > 0.0 ? det * (0.08 * n1(xr * 9.0 + k * 3.0) + 0.04 * n1(xr * 27.0 + k)) : 0.0;
        float vtop = 0.26 + 0.26 * e2 + bob * 0.5;
        float vbot = 0.70 + 0.14 * hk.y - 0.18 * e2 + fr * (1.0 - e2) + bob * 0.5;
        float cl = 0.45 + 0.8 * n1(xr * 2.7 + k * 3.3);
        float ls = (load + 0.10) * (1.0 - e2) * sat(cl - 0.2);
        float vst = min(vtop - ls, vtop - 0.01);
        float g = 0.55 * abs(e) * ts / wf;
        float k2 = spx * inversesqrt(1.0 + g * g);
        float cov = sat((vt - vst) * k2 + 0.5) * sat((vbot - vt) * k2 + 0.5);
        if (cov > 0.0) {
          float vsb = vtop + 0.05 + 0.08 * det * n1(xr * 11.0 + k) + 0.04 * fine * n1(xr * 33.0);
          float sn = sat((vsb - vt) * k2 + 0.5) * smoothstep(0.01, 0.06, ls);
          float v01 = sat((vt - vst) / max(vsb - vst, 0.05));
          float gr = 1.0 + fine * 0.14 * (vn(lt * vec2(23.0, 31.0) + 7.0) - 0.5);
          vec3 sl = amb * (0.95 - 0.5 * v01) + MOONC * mo * 0.25 * (1.0 - v01);
          sl += MOONC * mo * 0.8 * (0.5 + 0.5 * sat(e * rs)) * exp(-max(vt - vst, 0.0) * rimK);
          vec3 nc = ndl * (0.50 + 0.40 * vn(vec2(xr * 6.0, vt * 9.0)) + 0.25 * fine * (vn(vec2(xr * 23.0, vt * 30.0)) - 0.5));
          b = vec4(mix(nc, SNOWA * sl * gr, sn), 1.0) * cov;
        }
      }
    }
    // side boughs on this side: a long one, and a shorter one a little lower behind it
    for (int m = 0; m < 2; m++) {
      if (b.a > 0.999) break;
      float fm = float(m);
      float hs = h11(k * 3.17 + side * 1.71 + sd * 53.0 + fm * 9.3);
      float hs2 = h11(k * 5.31 + side * 2.9 + sd * 17.0 + fm * 4.1);
      float len = reach * (m == 0 ? 0.92 + 0.36 * hs : 0.55 + 0.30 * hs);
      float s = ax / len;
      if (s >= 1.0) continue;
      float vt2 = vt - fm * (0.30 + 0.25 * hs2);
      float dr = 0.50 + 0.42 * hs2;
      float ex = 1.35 + 0.6 * hs;
      float vc = dr * pow(s, ex) - 0.10 * smoothstep(0.75, 1.0, s) * hs + bob * s * s;
      if (vt2 < vc - 0.13 - load * 1.6 - 0.08 || vt2 > vc + 0.90) continue;
      float taper = sqrt(sat((1.0 - s) / 0.22));
      float xr = ax / ts + fm * 17.0 + side * 5.0;
      float fr = det > 0.0 ? det * (0.10 * n1(xr * 7.0 + k * 13.0) + 0.05 * n1(xr * 19.0 + k * 5.0) + 0.035 * n1(xr * 53.0 + k)) : 0.0;
      float vtop = vc - 0.13 * taper;
      float vbot = vc + (0.34 * (1.0 - 0.45 * s) + 0.30 * sq(1.0 - s) + fr) * taper;
      // snow lies in clumps along the bough
      float cl = 0.30 + 0.85 * n1(xr * 1.9 + k * 7.7) + (det > 0.0 ? 0.35 * det * n1(xr * 5.3 + k * 3.1) : 0.0);
      float ls = load * smoothstep(0.0, 0.18, s) * smoothstep(1.02, 0.50, s) * sat(cl - 0.25) * 1.25;
      if (det > 0.0) ls += det * 0.05 * (n1(xr * 13.0 + k) - 0.5) * smoothstep(0.02, 0.08, ls);
      float vst = min(vtop - ls, vtop - 0.01);
      float g = dr * ex * pow(max(s, 0.01), ex - 1.0) * ts / len;
      float k2 = spx * inversesqrt(1.0 + g * g);
      float cov = sat((vt2 - vst) * k2 + 0.5) * sat((vbot - vt2) * k2 + 0.5);
      if (cov <= 0.0) continue;
      // the ragged line where snow gives way to needles
      float vsb = vtop + 0.04 + (det > 0.0 ? 0.10 * det * n1(xr * 8.3 + k * 2.0) : 0.0) + (fine > 0.0 ? 0.05 * fine * n1(xr * 29.0) : 0.0);
      float sn = sat((vsb - vt2) * k2 + 0.5) * smoothstep(0.01, 0.06, ls);
      vec3 col = vec3(0.0);
      if (sn > 0.0) {
        float v01 = sat((vt2 - vst) / max(vsb - vst, 0.05));
        float gr = fine > 0.0 ? 1.0 + fine * 0.14 * (vn(lt * vec2(23.0, 31.0) + fm * 3.0) - 0.5) : 1.0;
        vec3 sl = amb * (0.88 - 0.48 * v01) * (0.50 + 0.50 * s) + MOONC * mo * 0.22 * (1.0 - v01) * (0.4 + 0.6 * rimS);
        sl += MOONC * mo * 1.3 * rimS * exp(-max(vt2 - vst, 0.0) * rimK);
        col = SNOWA * sl * gr * (1.0 - 0.22 * fm) * sn;
      }
      if (sn < 1.0) {
        float tx = 0.50 + 0.40 * vn(vec2(xr * 6.0, vt2 * 9.0)) + (fine > 0.0 ? 0.25 * fine * (vn(vec2(xr * 23.0, vt2 * 30.0)) - 0.5) : 0.0);
        col += (ndl * tx + MOONC * mo * 0.04 * rimS * exp(-max(vbot - vt2, 0.0) * rimK * 0.6)) * (1.0 - sn);
      }
      b += (1.0 - b.a) * vec4(col, 1.0) * cov;
    }
    acc += (1.0 - acc.a) * b;
    if (acc.a > 0.999) return acc;
  }
  // the dense dark core of the crown, behind everything
  float inr = envW * 0.60;
  float ca = sat((inr - ax) / PX + 0.5) * sat(t * H / PX + 0.5) * sat((1.03 - t) * H / PX + 0.5);
  if (ca > 0.0) {
    float coreTex = 0.42 + 0.30 * vn(lt * vec2(5.0, 2.5)) + 0.18 * fine * vn(lt * vec2(31.0, 9.0));
    acc += (1.0 - acc.a) * vec4(ndl * coreTex, 1.0) * ca;
  }
  return acc;
}

// ---------------------------------------------------------------- the cabin
// local frame: x along the ridge, z across (front wall at z = -CD), y up
const vec3 CC = vec3(6.4, 0.0, 25.0);
const float CYC = 0.8660254;
const float CYS = -0.5;
#define CL 3.5
#define CD 2.5
#define CHW 2.7
#define CHR 4.9
#define RSL 0.88
#define OVE 0.62
#define OVR 0.45
#define RTH 0.16
#define STH 0.42
#define LOGD 0.27
#define LR 0.145
// openings: centre (along the wall), centre height, half width, half height
const vec4 WIN_A = vec4(-2.15, 1.42, 0.46, 0.50);
const vec4 WIN_B = vec4(-0.25, 1.42, 0.56, 0.50);
const vec4 DOOR = vec4(1.85, 1.03, 0.47, 1.03);
const vec4 WIN_G = vec4(-1.55, 1.42, 0.36, 0.44);   // on the gable (x = -CL), along z
const vec3 LANTP = vec3(2.66, 1.92, -2.80);         // the lantern (local)

vec3 toLoc(vec3 w) { vec3 d = w - CC; return vec3(CYC * d.x - CYS * d.z, d.y, CYS * d.x + CYC * d.z); }
vec3 dirLoc(vec3 v) { return vec3(CYC * v.x - CYS * v.z, v.y, CYS * v.x + CYC * v.z); }
vec3 toWld(vec3 l) { return vec3(CYC * l.x + CYS * l.z, l.y, -CYS * l.x + CYC * l.z) + CC; }
vec3 dirWld(vec3 l) { return vec3(CYC * l.x + CYS * l.z, l.y, -CYS * l.x + CYC * l.z); }

// one half-space n.x <= d of a convex solid
void slab(vec3 ro, vec3 rd, vec3 n, float d, inout float tN, inout float tF, inout vec3 nN) {
  float den = dot(n, rd), dist = d - dot(n, ro);
  if (abs(den) < 1e-7) { if (dist < 0.0) tF = -1.0; return; }
  float t = dist / den;
  if (den < 0.0) { if (t > tN) { tN = t; nN = n; } } else tF = min(tF, t);
}
// the log ends sticking out at a saddle-notched corner
void cornerLogs(vec3 ro, vec3 rd, float cx, float cz, inout float tB, inout float id, inout vec3 nn) {
  float sx = sign(cx), sz = sign(cz);
  float a2 = dot(rd.xz, rd.xz);
  float ts = dot(vec2(cx, cz) - ro.xz, rd.xz) / a2;
  vec2 cp = ro.xz + rd.xz * ts - vec2(cx, cz);
  if (dot(cp, cp) > 0.6) return;
  float i0 = floor((ro.y + rd.y * ts) / LOGD);
  for (int j = 0; j < 3; j++) {
    float i = i0 - 1.0 + float(j);
    if (i < 1.0 || i > 9.0) continue;
    float yc = (i + 0.5) * LOGD;
    float E = 0.24 + 0.10 * h11(i * 3.7 + cx * 1.3 + cz * 7.1);
    bool xl = mod(i, 2.0) < 0.5;
    vec2 o = xl ? vec2(ro.y - yc, ro.z - cz) : vec2(ro.y - yc, ro.x - cx);
    vec2 d = xl ? rd.yz : rd.yx;
    float a0 = xl ? ro.x : ro.z, ad = xl ? rd.x : rd.z, ac = xl ? cx : cz;
    float sg = xl ? sx : sz;
    float A = dot(d, d), B = dot(o, d), C = dot(o, o) - LR * LR;
    float disc = B * B - A * C;
    if (disc < 0.0) continue;
    float t0 = (-B - sqrt(disc)) / A;
    float u = (a0 + ad * t0 - ac) * sg;
    if (t0 > 0.0 && t0 < tB && u > 0.0 && u < E) {
      tB = t0; id = 10.0;
      vec2 nc = (o + d * t0) / LR;
      nn = xl ? vec3(0.0, nc.x, nc.y) : vec3(nc.y, nc.x, 0.0);
    }
    float tc = (ac + sg * E - a0) / ad;
    vec2 pc = o + d * tc;
    if (tc > 0.0 && tc < tB && dot(pc, pc) < LR * LR) {
      tB = tc; id = 11.0;
      nn = xl ? vec3(sx, 0.0, 0.0) : vec3(0.0, 0.0, sz);
    }
  }
}
// nearest opaque surface of the cabin along a local ray. ids: 1 front wall, 2 gable,
// 4 roof snow, 5 eave edge, 6 soffit, 7 rake edge, 8 chimney stone, 9 chimney snow,
// 10 log end (side), 11 log end (sawn face)
float castCabin(vec3 ro, vec3 rd, out float id, out vec3 nn, bool logs) {
  float tB = 1e9;
  id = 0.0; nn = vec3(0.0, 1.0, 0.0);
  float tN = -1e9, tF = 1e9; vec3 n = vec3(0.0);
  slab(ro, rd, vec3(1.0, 0.0, 0.0), CL, tN, tF, n);
  slab(ro, rd, vec3(-1.0, 0.0, 0.0), CL, tN, tF, n);
  slab(ro, rd, vec3(0.0, 0.0, 1.0), CD, tN, tF, n);
  slab(ro, rd, vec3(0.0, 0.0, -1.0), CD, tN, tF, n);
  slab(ro, rd, vec3(0.0, -1.0, 0.0), 0.0, tN, tF, n);
  slab(ro, rd, vec3(0.0, 1.0, RSL), CHR, tN, tF, n);
  slab(ro, rd, vec3(0.0, 1.0, -RSL), CHR, tN, tF, n);
  if (tN < tF && tN > 0.0) { tB = tN; nn = n; id = abs(n.x) > 0.5 ? 2.0 : 1.0; }
  float RT = CHR + RTH + STH;
  for (int hf = 0; hf < 2; hf++) {
    float sg = hf == 0 ? -1.0 : 1.0;   // front half (z < 0), back half
    tN = -1e9; tF = 1e9; n = vec3(0.0);
    slab(ro, rd, vec3(0.0, 1.0, sg * RSL), RT, tN, tF, n);
    slab(ro, rd, vec3(0.0, -1.0, -sg * RSL), -CHR, tN, tF, n);
    slab(ro, rd, vec3(0.0, 0.0, sg), CD + OVE, tN, tF, n);
    slab(ro, rd, vec3(0.0, 0.0, -sg), 0.0, tN, tF, n);
    slab(ro, rd, vec3(1.0, 0.0, 0.0), CL + OVR, tN, tF, n);
    slab(ro, rd, vec3(-1.0, 0.0, 0.0), CL + OVR, tN, tF, n);
    if (tN < tF && tN > 0.0 && tN < tB) {
      tB = tN; nn = n;
      id = n.y > 0.5 ? 4.0 : (n.y < -0.5 ? 6.0 : (abs(n.x) > 0.5 ? 7.0 : (n.z * sg > 0.5 ? 5.0 : 4.0)));
    }
  }
  // stone chimney on the left gable, with a snow cap
  tN = -1e9; tF = 1e9; n = vec3(0.0);
  slab(ro, rd, vec3(1.0, 0.0, 0.0), -CL + 0.02, tN, tF, n);
  slab(ro, rd, vec3(-1.0, 0.0, 0.0), CL + 0.64, tN, tF, n);
  slab(ro, rd, vec3(0.0, 0.0, 1.0), 0.58, tN, tF, n);
  slab(ro, rd, vec3(0.0, 0.0, -1.0), 0.58, tN, tF, n);
  slab(ro, rd, vec3(0.0, -1.0, 0.0), 0.0, tN, tF, n);
  slab(ro, rd, vec3(0.0, 1.0, 0.0), CHR + 1.25, tN, tF, n);
  if (tN < tF && tN > 0.0 && tN < tB) { tB = tN; nn = n; id = n.y > 0.5 ? 9.0 : 8.0; }
  tN = -1e9; tF = 1e9; n = vec3(0.0);
  slab(ro, rd, vec3(1.0, 0.0, 0.0), -CL - 0.02, tN, tF, n);
  slab(ro, rd, vec3(-1.0, 0.0, 0.0), CL + 0.60, tN, tF, n);
  slab(ro, rd, vec3(0.0, 0.0, 1.0), 0.54, tN, tF, n);
  slab(ro, rd, vec3(0.0, 0.0, -1.0), 0.54, tN, tF, n);
  slab(ro, rd, vec3(0.0, -1.0, 0.0), -(CHR + 1.2), tN, tF, n);
  slab(ro, rd, vec3(0.0, 1.0, 0.0), CHR + 1.45, tN, tF, n);
  if (tN < tF && tN > 0.0 && tN < tB) { tB = tN; nn = n; id = 9.0; }
  // firewood stacked against the front wall, right of the door
  tN = -1e9; tF = 1e9; n = vec3(0.0);
  slab(ro, rd, vec3(1.0, 0.0, 0.0), 3.30, tN, tF, n);
  slab(ro, rd, vec3(-1.0, 0.0, 0.0), -2.42, tN, tF, n);
  slab(ro, rd, vec3(0.0, 0.0, 1.0), -CD, tN, tF, n);
  slab(ro, rd, vec3(0.0, 0.0, -1.0), CD + 0.42, tN, tF, n);
  slab(ro, rd, vec3(0.0, -1.0, 0.0), 0.0, tN, tF, n);
  slab(ro, rd, vec3(0.0, 1.0, 0.0), 1.12, tN, tF, n);
  if (tN < tF && tN > 0.0 && tN < tB) { tB = tN; nn = n; id = 12.0; }
  if (logs) {
    cornerLogs(ro, rd, -CL, -CD, tB, id, nn);
    cornerLogs(ro, rd, CL, -CD, tB, id, nn);
    cornerLogs(ro, rd, -CL, CD, tB, id, nn);
  }
  return tB;
}
bool cabinOcc(vec3 ro, vec3 rd) {
  float tN = -1e9, tF = 1e9; vec3 n = vec3(0.0);
  slab(ro, rd, vec3(1.0, 0.0, 0.0), CL + OVR, tN, tF, n);
  slab(ro, rd, vec3(-1.0, 0.0, 0.0), CL + 0.64, tN, tF, n);
  slab(ro, rd, vec3(0.0, 0.0, 1.0), CD + OVE, tN, tF, n);
  slab(ro, rd, vec3(0.0, 0.0, -1.0), CD + OVE, tN, tF, n);
  slab(ro, rd, vec3(0.0, -1.0, 0.0), 0.0, tN, tF, n);
  slab(ro, rd, vec3(0.0, 1.0, RSL), CHR + RTH + STH, tN, tF, n);
  slab(ro, rd, vec3(0.0, 1.0, -RSL), CHR + RTH + STH, tN, tF, n);
  return tN < tF && tF > 0.0;
}

float bankH(float u, bool front) {
  float b = 0.36 + 0.10 * sin(u * 1.7 + (front ? 1.0 : 4.0)) + 0.05 * sin(u * 4.3 + 2.0) + 0.02 * sin(u * 11.0);
  if (front) b = mix(b, 0.06, smoothstep(0.75, 0.45, abs(u - DOOR.x)));
  return b;
}
vec3 cabLight(vec3 lp, vec3 n, float ao) {
  vec3 nw = dirWld(n);
  vec3 L = SKYC * (0.40 + 0.40 * nw.y) * ao;
  L += vec3(0.090, 0.115, 0.175) * (0.5 - 0.5 * nw.y) * ao * (0.5 + 0.5 * MOONL);
  L += MOONC * MOONL * max(dot(nw, LM), 0.0) * 1.1;
  vec3 dl = LANTP - lp;
  float d2 = dot(dl, dl);
  L += LANTC * LANT * 0.55 * max(dot(n, dl) * inversesqrt(d2) * 0.8 + 0.2, 0.0) / (d2 + 0.05);
  return L;
}
// the warm room seen through a window: firelight, a beam, curtains tied back
vec3 roomCol(vec2 uv, float seed) {
  float fx = seed - 0.5;
  float fire = exp(-sq((uv.x - fx) / 0.95) - sq((uv.y + 1.15) / 1.15));
  float fl = FIRE + 0.10 * wav(0.37 + 0.3 * seed, uv.x * 1.8 + seed * 7.0) * (1.0 - fire * 0.5);
  vec3 c = vec3(1.0, 0.29, 0.065) * (0.50 + 1.65 * fire) * fl;
  c *= 1.0 - 0.55 * smoothstep(0.78, 0.86, uv.y);
  float sh = smoothstep(0.02, -0.02, abs(uv.x + 0.15 - seed * 0.3) - 0.22) * smoothstep(0.1, 0.05, uv.y - 0.15) * smoothstep(-0.15, -0.1, uv.y - 0.15 + 0.0);
  c *= 1.0 - 0.18 * sh;
  float ce = abs(uv.x) - (0.66 - 0.16 * sq(uv.y + 0.2));
  float cur = smoothstep(-0.04, 0.04, ce + 0.05 * sin(uv.y * 7.0 + seed * 5.0));
  float fold = 0.62 + 0.38 * sin(uv.x * 40.0 + 2.0 * sin(uv.y * 3.0 + seed));
  c = mix(c, vec3(0.80, 0.13, 0.035) * fl * fold * (0.55 + 0.45 * fire + 0.3), cur);
  return c;
}
// a window opening: casing, muntins, glass with frost, snow on the sill
vec3 windowCol(vec2 w, vec4 W, float fp, float seed, float nx, float ny, vec3 lp, vec3 n, out bool hit) {
  vec2 d = w - W.xy;
  vec2 e = W.zw - abs(d);
  hit = min(e.x, e.y) > -0.09;
  if (!hit) return vec3(0.0);
  float aa = max(fp, 0.004);
  // trim around the opening
  vec3 trim = vec3(0.50, 0.47, 0.42) * cabLight(lp, n, 0.9);
  float inGlass = sat(min(e.x, e.y) / aa + 0.5);
  vec2 uv = d / W.zw;
  vec3 room = roomCol(uv, seed);
  // muntins
  vec2 pc = (d + W.zw) / (2.0 * W.zw) * vec2(nx, ny);
  vec2 pm = abs(fract(pc + 0.5) - 0.5) * 2.0 * W.zw / vec2(nx, ny);
  float bar = sat((0.020 - min(pm.x, pm.y)) / aa + 0.5) * step(0.03, min(e.x, e.y));
  // frost feathering in from the pane corners
  vec2 pf = fract(pc);
  float cd = length(min(pf, 1.0 - pf) * 2.0 * W.zw / vec2(nx, ny));
  float fr = smoothstep(0.11, 0.0, cd + 0.05 * (vn(w * 90.0) - 0.5)) * (0.5 + 0.5 * vn(w * 300.0));
  vec3 glass = room * (1.0 - 0.15 * smoothstep(0.08, 0.0, min(e.x, e.y)));
  glass = mix(glass, vec3(1.0, 0.55, 0.30) * FIRE * 0.9, fr * 0.55);
  glass = mix(glass, vec3(0.16, 0.06, 0.025) * FIRE + trim * 0.3, bar);
  // the recess casts a shadow along the top and the left
  glass *= 1.0 - 0.35 * smoothstep(0.06, 0.0, e.y) * step(0.0, d.y);
  vec3 c = mix(trim * (1.0 + 0.6 * FIRE * smoothstep(0.03, 0.0, -min(e.x, e.y)) * vec3(1.0, 0.55, 0.3)), glass, inGlass);
  // snow on the sill
  float sill = W.y - W.w;
  float sm = sat((sill + 0.03 + 0.05 * (0.6 + 0.4 * sin(d.x * 9.0 + seed * 7.0)) * smoothstep(W.z + 0.08, W.z - 0.1, abs(d.x)) - w.y) / aa + 0.5) * sat((w.y - sill + 0.10) / aa + 0.5) * sat((W.z + 0.09 - abs(d.x)) / aa + 0.5);
  vec3 snow = SNOWA * cabLight(lp, vec3(0.0, 0.6, -0.8), 0.9) * (1.0 + 0.5 * FIRE * vec3(1.0, 0.5, 0.25) * smoothstep(sill - 0.06, sill + 0.06, w.y));
  return mix(c, snow, sm);
}
vec3 shadeLogs(vec3 lp, vec3 n, float fp, bool front) {
  float u = front ? lp.x : lp.z;
  float y = lp.y;
  bool hit;
  if (front) {
    vec3 w = windowCol(vec2(u, y), WIN_A, fp, 0.25, 2.0, 2.0, lp, n, hit);
    if (hit) return w;
    w = windowCol(vec2(u, y), WIN_B, fp, 0.80, 3.0, 2.0, lp, n, hit);
    if (hit) return w;
    // the door: vertical planks, a small four-pane window, the latch catching the lantern
    vec2 d = vec2(u, y) - DOOR.xy;
    vec2 e = DOOR.zw - abs(d);
    if (min(e.x, e.y) > -0.08) {
      float aa = max(fp, 0.004);
      vec3 trim = vec3(0.50, 0.47, 0.42) * cabLight(lp, n, 0.9);
      float pl = fract((d.x + DOOR.z) / 0.157);
      float pg = sat((min(pl, 1.0 - pl) * 0.157 - 0.006) / aa + 0.5);
      vec3 wood = mix(vec3(0.10, 0.060, 0.035), vec3(0.13, 0.080, 0.045), h11(floor((d.x + DOOR.z) / 0.157) + 3.0));
      wood *= 0.75 + 0.4 * vn(vec2(d.x * 30.0, d.y * 2.0)) * pg;
      float brace = sat((0.05 - abs(d.y - 0.62)) / aa + 0.5) + sat((0.05 - abs(d.y + 0.62)) / aa + 0.5);
      wood *= 1.0 + 0.25 * brace;
      vec3 c = wood * cabLight(lp, n, 0.85);
      vec2 dw = vec2(u, y) - vec2(DOOR.x, 1.56);
      vec2 ew = vec2(0.27, 0.21) - abs(dw);
      if (min(ew.x, ew.y) > 0.0) {
        float bar = sat((0.016 - min(abs(dw.x), abs(dw.y))) / aa + 0.5);
        c = mix(roomCol(dw / vec2(0.27, 0.21), 0.55) * 0.85, vec3(0.12, 0.05, 0.02) * FIRE, bar);
      }
      float latch = smoothstep(0.035 + aa, 0.035 - aa, length(vec2(u, y) - vec2(DOOR.x - 0.34, 1.02)));
      c = mix(c, vec3(0.9, 0.55, 0.25) * LANT * 1.4, latch);
      return mix(trim, c, sat(min(e.x, e.y) / aa + 0.5));
    }
  } else {
    vec3 w = windowCol(vec2(u, y), WIN_G, fp, 0.40, 2.0, 2.0, lp, n, hit);
    if (hit) return w;
  }
  float aa = max(fp, 0.003);
  float v = y / LOGD;
  float ci = floor(v), fv = fract(v);
  vec4 hc = h42(vec2(ci, front ? 1.0 : 2.0));
  float ny = (fv - 0.5) * 1.8;
  vec3 nl = normalize(n * sqrt(max(1.0 - ny * ny * 0.55, 0.1)) + vec3(0.0, ny * 0.8, 0.0));
  float ch = 1.0 - sat((min(fv, 1.0 - fv) * LOGD - 0.017) / aa + 0.5);
  float gd = smoothstep(0.08, 0.01, fp);
  float gr = vn(vec2(u * 2.2 + hc.x * 40.0, fv * 9.0)) * 0.6 + gd * 0.4 * vn(vec2(u * 9.0 + hc.z * 30.0, fv * 30.0));
  vec3 alb = mix(vec3(0.20, 0.135, 0.085), vec3(0.13, 0.090, 0.060), hc.y) * (0.70 + 0.55 * gr);
  float ck = gd * smoothstep(0.012 + aa, 0.0, abs(fv - 0.56 - 0.12 * sin(u * 0.9 + ci * 2.0)) * LOGD) * step(0.55, vn(vec2(u * 0.7, ci * 3.1)));
  alb *= 1.0 - 0.6 * ck;
  alb = mix(alb, vec3(0.34, 0.32, 0.29), ch);
  float ao = 1.0 - 0.45 * (1.0 - ch) * sq(abs(fv - 0.5) * 2.0);
  vec3 c = alb * cabLight(lp, nl, ao);
  // purlin ends under the rake
  if (!front && y > CHW) {
    vec2 pz = vec2(abs(lp.z) - 1.45, y - (CHR - RSL * 1.45 - 0.17));
    float pr = length(pz);
    float pm = sat((0.13 - pr) / aa + 0.5);
    vec3 eg = vec3(0.30, 0.22, 0.14) * (0.8 + 0.25 * sin(pr * 260.0)) * cabLight(lp, n, 1.0);
    c = mix(c, eg, pm);
  }
  // snow drifted against the wall
  float bk = bankH(u, front);
  float bm = sat((bk - y) / aa + 0.5);
  if (bm > 0.0) {
    float tp = sat((bk - y) / 0.12);
    vec3 sc = SNOWA * cabLight(lp, normalize(n * (0.6 * tp + 0.1) + vec3(0.0, 1.0 - 0.6 * tp, 0.0)), 1.0);
    c = mix(c, sc, bm);
  }
  return c;
}
vec3 shadeCabin(float id, vec3 lp, vec3 n, float fp) {
  float aa = max(fp, 0.003);
  if (id < 2.5) return shadeLogs(lp, n, fp, id < 1.5);
  if (id < 4.5) {
    // snow on the roof: soft lumps, a rounded cornice at the eave, moonlight grazing the ridge
    float dz = CD + OVE - abs(lp.z);
    float dx = CL + OVR - abs(lp.x);
    float lump = fbm(vec2(lp.x * 1.3, lp.z * 2.0) + 4.0, clamp(log2(0.3 / aa), 1.0, 5.0)) - 0.5;
    vec3 nr = normalize(n + vec3(lump * 0.4, 0.0, lump * 0.3) + vec3(0.0, 0.0, -0.9) * smoothstep(0.35, 0.0, dz) + vec3(-sign(lp.x) * 0.9, 0.0, 0.0) * smoothstep(0.3, 0.0, dx));
    vec3 c = SNOWA * cabLight(lp, nr, 0.9 - 0.15 * smoothstep(0.35, 0.0, dz));
    c += MOONC * MOONL * (0.9 * exp(-abs(lp.z) / 0.10) + 0.15 * exp(-abs(lp.z) / 0.5));
    return c;
  }
  if (id < 5.5 || id > 6.5 && id < 7.5) {
    // eave and rake edges: snow over a dark fascia board
    float under = CHR - RSL * abs(lp.z);
    float f = (lp.y - under) / (RTH + STH);
    float bd = RTH / (RTH + STH);
    float m = sat((f - bd) * (RTH + STH) / aa + 0.5);
    vec3 board = vec3(0.24, 0.16, 0.10) * (0.8 + 0.3 * vn(vec2(lp.x + lp.z, lp.y) * vec2(3.0, 40.0))) * cabLight(lp, n, 0.85);
    float r = sat((f - bd) / (1.0 - bd));
    vec3 sn = SNOWA * cabLight(lp, normalize(n + vec3(0.0, 1.6 * r * r, 0.0)), 0.95);
    return mix(board, sn, m);
  }
  if (id < 6.5) {
    // soffit: rafter tails, a little warm light from the windows below
    float rf = fract(lp.x / 0.62);
    float rm = sat((min(rf, 1.0 - rf) * 0.62 - 0.05) / aa + 0.5);
    vec3 c = vec3(0.10, 0.07, 0.045) * (0.6 + 0.4 * rm) * cabLight(lp, n, 0.5);
    c += vec3(0.06, 0.02, 0.005) * FIRE * smoothstep(1.5, 0.0, abs(lp.x + 1.2)) * (0.6 + 0.4 * rm);
    return c;
  }
  if (id < 8.5) {
    // fieldstone chimney: uneven courses of rounded stones, a slab crown
    float u = abs(n.z) > 0.5 ? lp.x : lp.z;
    float y = lp.y;
    float ry = y / 0.20 + 0.30 * n1(u * 1.7 + 3.0);
    float ri = floor(ry), fy = fract(ry);
    float rh = 0.20;
    float swd = 0.24 + 0.14 * h11(ri * 2.3 + 1.0);
    float rx = (u + h11(ri) * 0.9) / swd;
    float si = floor(rx), fx = fract(rx);
    vec4 hs = h42(vec2(si, ri) + 5.0);
    vec2 ed = vec2(min(fx, 1.0 - fx) * swd, min(fy, 1.0 - fy) * rh);
    float rnd = 0.05 + 0.035 * hs.x;
    float sdf = rnd - length(max(rnd - ed, 0.0)) - 0.011 - 0.010 * vn(vec2(u, y) * 30.0 + hs.xy * 9.0);
    float st = sat(sdf / aa + 0.5);
    vec3 alb = mix(vec3(0.30, 0.29, 0.27), vec3(0.33, 0.26, 0.19), hs.y);
    alb = mix(alb, vec3(0.22, 0.24, 0.28), step(0.72, hs.z)) * (0.55 + 0.55 * hs.w);
    alb *= 0.80 + 0.35 * vn(vec2(u, y) * 16.0 + hs.zw * 7.0) + 0.15 * smoothstep(0.03, 0.006, fp) * (vn(vec2(u, y) * 70.0) - 0.5);
    vec2 gb = vec2(fx - 0.5, fy - 0.5) * 2.0;
    vec3 ns = normalize(n + (abs(n.z) > 0.5 ? vec3(gb.x, gb.y, 0.0) : vec3(0.0, gb.y, gb.x)) * 0.45 * smoothstep(0.0, 0.06, sdf));
    vec3 c = mix(vec3(0.055, 0.052, 0.050), alb, st) * cabLight(lp, ns, 0.75 + 0.25 * st);
    // a flat capstone at the top
    float crown = smoothstep(CHR + 1.08 - aa, CHR + 1.08 + aa, y);
    c = mix(c, vec3(0.26, 0.25, 0.24) * cabLight(lp, n, 1.0) * (0.85 + 0.15 * vn(vec2(u * 9.0, y * 40.0))), crown);
    c *= 1.0 - 0.5 * smoothstep(0.05, 0.0, abs(y - CHR - 1.06)) * (1.0 - crown);
    float lip = st * smoothstep(0.80, 0.95, fy) * step(0.45, hs.w) * step(y, CHR + 1.0);
    c = mix(c, SNOWA * cabLight(lp, vec3(0.0, 1.0, 0.0), 1.0), lip);
    float bm = sat((bankH(u, false) + 0.1 - y) / aa + 0.5);
    c = mix(c, SNOWA * cabLight(lp, n, 1.0), bm);
    return c;
  }
  if (id < 9.5) {
    vec3 c = SNOWA * cabLight(lp, normalize(n + vec3(0.0, 0.5, 0.0)), 1.0);
    return c + MOONC * MOONL * 0.5 * smoothstep(CHR + 1.3, CHR + 1.45, lp.y);
  }
  if (id > 11.5) {
    // the woodpile: split log ends packed in rows, snow on top
    vec3 c;
    if (n.y > 0.5) return SNOWA * cabLight(lp, vec3(0.0, 1.0, 0.0), 1.0);
    vec2 w = abs(n.z) > 0.5 ? vec2(lp.x, lp.y) : vec2(lp.z, lp.y);
    vec2 g = w / vec2(0.15, 0.13);
    g.x += 0.5 * mod(floor(g.y), 2.0);
    vec2 ci = floor(g), cf = fract(g) - 0.5;
    vec4 h = h42(ci + 3.0);
    float r = length(cf * vec2(0.15, 0.13)) / (0.062 + 0.012 * h.x);
    float m = sat((1.0 - r) * 0.065 / aa + 0.5);
    vec3 eg = mix(vec3(0.34, 0.25, 0.16), vec3(0.26, 0.19, 0.12), h.y) * (0.85 + 0.15 * sin(r * 22.0 + h.z * 6.0));
    c = mix(vec3(0.03, 0.025, 0.02), eg, m) * cabLight(lp, n, 0.8);
    float sc = smoothstep(0.25, 0.42, cf.y) * m * step(0.4, h.w);
    c = mix(c, SNOWA * cabLight(lp, vec3(0.0, 1.0, 0.0), 1.0), sc * 0.8);
    float top = sat((lp.y - 1.04) / aa + 0.5);
    c = mix(c, SNOWA * cabLight(lp, normalize(n + vec3(0.0, 1.5, 0.0)), 1.0), top);
    return c;
  }
  // log ends
  float i = floor(lp.y / LOGD);
  float yc = (i + 0.5) * LOGD;
  bool sawn = id > 10.5;
  vec3 c;
  if (sawn) {
    vec2 rc = abs(n.x) > 0.5 ? vec2(lp.y - yc, lp.z - sign(lp.z) * CD) : vec2(lp.y - yc, lp.x - sign(lp.x) * CL);
    float r = length(rc) / LR;
    float rings = 0.8 + 0.2 * sin(r * 34.0 + 3.0 * vn(rc * 40.0));
    float crack = smoothstep(0.05, 0.0, abs(fract(atan(rc.y, rc.x) / TAU * 3.0 + h11(i) ) - 0.5) - 0.47) * step(0.3, r);
    c = vec3(0.30, 0.225, 0.15) * rings * (1.0 - 0.5 * crack) * (0.75 + 0.25 * smoothstep(1.0, 0.85, r)) * cabLight(lp, n, 1.0);
  } else {
    float gr = vn(vec2((abs(n.x) > 0.5 ? lp.z : lp.x) * 12.0, lp.y * 60.0));
    c = vec3(0.18, 0.12, 0.08) * (0.7 + 0.5 * gr) * cabLight(lp, n, 0.9);
    float cap = smoothstep(0.45, 0.75, n.y);
    c = mix(c, SNOWA * cabLight(lp, vec3(0.0, 1.0, 0.0), 1.0), cap);
  }
  float bm = sat((bankH(abs(n.z) > 0.5 || !sawn ? lp.x : lp.z, true) + 0.04 - lp.y) / aa + 0.5);
  return mix(c, SNOWA * cabLight(lp, vec3(0.0, 1.0, 0.0), 1.0), bm);
}
// icicles and the snow cornice curling over the eave, drawn over the cabin
vec4 eaveFringe(vec3 ro, vec3 rd, float tMax, float fpk) {
  float zp = -(CD + OVE) - 0.05;
  float t = (zp - ro.z) / rd.z;
  if (t <= 0.0 || t > tMax) return vec4(0.0);
  vec3 h = ro + rd * t;
  if (abs(h.x) > CL + OVR + 0.02) return vec4(0.0);
  float yb = CHR - RSL * (CD + OVE);
  if (h.y > yb + RTH + 0.1 || h.y < yb - 0.75) return vec4(0.0);
  float aa = max(t * fpk, 0.002);
  float ex = sat((CL + OVR - abs(h.x)) / aa + 0.5);
  // drooping cornice
  float cb = yb + RTH * 0.4 - (0.07 + 0.05 * g1(h.x * 2.3 + 1.0) + 0.025 * g1(h.x * 7.0)) * smoothstep(0.0, 0.4, CL + OVR - abs(h.x));
  float cm = sat((h.y - cb) / aa + 0.5) * ex;
  vec4 acc = vec4(SNOWA * cabLight(h, vec3(0.0, -0.3, -1.0), 0.9) * (0.75 + 0.25 * sat((h.y - cb) / 0.08)), 1.0) * cm;
  // icicles
  float cw = 0.105;
  float ci = floor(h.x / cw);
  vec4 hh = h42(vec2(ci, 5.0));
  if (hh.y < 0.62) {
    float len = 0.05 + 0.55 * hh.x * hh.x * (1.0 - 0.6 * smoothstep(0.5, 0.0, abs(h.x - DOOR.x) - 0.3));
    float xc = (ci + 0.5 + 0.3 * (hh.z - 0.5)) * cw;
    float top = cb + 0.03;
    float tt = (top - h.y) / len;
    if (tt > 0.0 && tt < 1.0) {
      float wd = 0.024 * (1.0 - tt) * (0.7 + 0.5 * hh.w) + 0.0015;
      float dx = h.x - xc + 0.004 * sin(tt * 9.0 + hh.w * 6.0) * tt;
      float im = sat((wd - abs(dx)) / aa + 0.5) * ex;
      float warm = exp(-sq((h.x - WIN_A.x) / 0.6)) + exp(-sq((h.x - WIN_B.x) / 0.7)) + 0.6 * exp(-sq((h.x - LANTP.x) / 0.4)) * LANT;
      vec3 ic = vec3(0.10, 0.14, 0.22) * (0.6 + 0.8 * sat(1.0 - abs(dx) / wd)) + MOONC * MOONL * 0.25 * smoothstep(0.3, 1.0, abs(dx) / wd) + vec3(0.9, 0.4, 0.12) * FIRE * 0.30 * warm;
      acc = over(acc, vec4(ic, 1.0) * im * 0.92);
    }
  }
  return acc;
}
// the porch lantern (screen-space sprite at its projected position)
vec4 lanternSprite(vec2 q, vec2 c, float s) {
  vec2 l = (q - c) / s;   // s: one metre in screen units
  if (abs(l.x) > 0.5 || l.y > 0.6 || l.y < -0.3) return vec4(0.0);
  float a = PX / s;
  float body = sat((0.055 - abs(l.x) + 0.02 * l.y) / a + 0.5) * sat((0.09 - abs(l.y)) / a + 0.5);
  float cap = sat((0.075 - abs(l.x) - 0.5 * (l.y - 0.10)) / a + 0.5) * sat((l.y - 0.09) / a + 0.5) * sat((0.16 - l.y) / a + 0.5);
  float base = sat((0.07 - abs(l.x)) / a + 0.5) * sat((0.025 - abs(l.y + 0.105)) / a + 0.5);
  float hook = sat((0.012 - abs(l.x)) / a + 0.5) * step(0.15, l.y) * step(l.y, 0.30) + sat((0.012 - abs(l.y - 0.30)) / a + 0.5) * step(-0.02, l.x) * step(l.x, 0.30);
  float fr = sat((0.008 - abs(abs(l.x) - 0.04)) / a + 0.5) * step(abs(l.y), 0.09);
  vec3 glow = LANTC * LANT * (2.4 + 1.6 * exp(-dot(l, l) / 0.002));
  vec4 acc = vec4(glow, 1.0) * body;
  vec3 iron = vec3(0.02, 0.018, 0.016) + LANTC * LANT * 0.05;
  acc = over(acc, vec4(iron, 1.0) * max(max(cap, base), max(hook, fr * body)));
  float snowCap = sat((0.08 - abs(l.x)) / a + 0.5) * sat((l.y - 0.15) / a + 0.5) * sat((0.18 - l.y + 0.02 * sin(l.x * 60.0)) / a + 0.5);
  acc = over(acc, vec4(SNOWA * (SKYC * 0.8 + LANTC * LANT * 0.3), 1.0) * snowCap);
  return acc;
}
// light thrown out of the windows onto the snow (local point on the ground)
vec3 winPool(vec3 g) {
  vec3 acc = vec3(0.0);
  if (g.z < -CD) {
    for (int i = 0; i < 3; i++) {
      vec4 W = i == 0 ? WIN_A : (i == 1 ? WIN_B : vec4(DOOR.x, 1.56, 0.27, 0.21));
      vec3 S = vec3(W.x * 0.85 + (i == 2 ? 0.0 : 0.1), 2.3, -CD + 1.3);
      float tt = (-CD - g.z) / (S.z - g.z);
      vec2 P = mix(g.xy, S.xy, tt);
      vec2 e = W.zw - abs(P - W.xy);
      float soft = 0.04 + 0.06 * (-CD - g.z);
      float m = smoothstep(-soft, soft, min(e.x, e.y));
      float nx = i == 1 ? 3.0 : 2.0;
      vec2 pc = (P - W.xy + W.zw) / (2.0 * W.zw) * vec2(nx, 2.0);
      vec2 pm = abs(fract(pc + 0.5) - 0.5) * 2.0 * W.zw / vec2(nx, 2.0);
      m *= 1.0 - 0.75 * smoothstep(0.02 + soft * 0.5, 0.0, min(pm.x, pm.y)) * step(0.02, min(e.x, e.y));
      vec3 dv = vec3(P, -CD) - g;
      float d2 = dot(dv, dv);
      acc += m * dv.y * inversesqrt(d2) / (d2 + 0.6) * (i == 2 ? 0.6 : 1.0);
    }
  }
  if (g.x < -CL) {
    vec4 W = WIN_G;
    vec3 S = vec3(-CL + 1.3, 2.3, W.x * 0.85);
    float tt = (-CL - g.x) / (S.x - g.x);
    vec2 P = mix(vec2(g.z, g.y), vec2(S.z, S.y), tt);
    vec2 e = W.zw - abs(P - W.xy);
    float soft = 0.04 + 0.06 * (-CL - g.x);
    float m = smoothstep(-soft, soft, min(e.x, e.y));
    vec2 pm = abs(P - W.xy);
    m *= 1.0 - 0.75 * smoothstep(0.02 + soft * 0.5, 0.0, min(pm.x, pm.y));
    vec3 dv = vec3(-CL, P.y, P.x) - g;
    float d2 = dot(dv, dv);
    acc += m * dv.y * inversesqrt(d2) / (d2 + 0.6);
  }
  vec3 c = acc * vec3(1.0, 0.45, 0.13) * FIRE * 10.0;
  vec3 dl = LANTP - g;
  float d2 = dot(dl, dl);
  c += LANTC * LANT * 0.55 * dl.y * inversesqrt(d2) / (d2 + 0.1);
  return c;
}
// the cabin layer's own rays: one ray, two diagonal probes, and 4 sub-pixel samples
// only where the probes disagree (an edge between surfaces)
vec4 cabinAt(vec2 q) {
  vec3 ro = toLoc(vec3(0.0, EYE, 0.0));
  float id0; vec3 n0;
  vec3 rd0 = dirLoc(camRay(q));
  float t0 = castCabin(ro, rd0, id0, n0, true);
  float fpk = PX / FOC;
  float ia, ib; vec3 nn;
  castCabin(ro, dirLoc(camRay(q + vec2(0.5, 0.5) * PX)), ia, nn, true);
  castCabin(ro, dirLoc(camRay(q - vec2(0.5, 0.5) * PX)), ib, nn, true);
  vec4 acc = vec4(0.0);
  if (ia == id0 && ib == id0) {
    if (id0 > 0.0) acc = vec4(shadeCabin(id0, ro + rd0 * t0, n0, t0 * fpk), 1.0);
  } else {
    for (int s = 0; s < 4; s++) {
      vec2 o = (s == 0 ? vec2(0.125, 0.375) : (s == 1 ? vec2(-0.375, 0.125) : (s == 2 ? vec2(0.375, -0.125) : vec2(-0.125, -0.375)))) * PX;
      float ii;
      vec3 rd = dirLoc(camRay(q + o));
      float tt = castCabin(ro, rd, ii, nn, true);
      if (ii > 0.0) acc += 0.25 * vec4(shadeCabin(ii, ro + rd * tt, nn, tt * fpk), 1.0);
    }
  }
  acc = over(acc, eaveFringe(ro, rd0, id0 > 0.0 ? t0 : 1e9, fpk));
  return acc;
}

// ---------------------------------------------------------------- clearing
float crestY(float x) { return YH - FOC * EYE / (88.0 + 14.0 * sin(x * 2.7 + 1.0) + 6.0 * sin(x * 7.3 + 2.0)); }
// moon visibility on the snow: long shadows of the spruces and of the cabin
float moonVis(vec3 G) {
  float lit = 1.0;
  vec2 Lh = normalize(LM.xz);
  float k = LM.y / length(LM.xz);
  for (int i = ZI; i < NT; i++) {
    vec4 T = MT[i];
    vec2 d = T.xy - G.xz;
    float s = dot(d, Lh);
    if (s <= 0.0) continue;
    float y = s * k;
    if (y > T.z) continue;
    float off = abs(d.x * Lh.y - d.y * Lh.x);
    if (off > T.z * 0.21 + 0.10 + 0.010 * s) continue;
    float tt = 1.0 - y / T.z;
    float rad = T.z * 0.21 * pow(tt, 0.85) * (0.85 + 0.15 * sin(tt * 40.0 + T.w * 20.0));
    float pen = (0.10 + 0.010 * s) * (0.3 + 0.7 * sat(tt * 4.0));
    lit *= 1.0 - 0.94 * smoothstep(rad + pen, rad - pen, off) * smoothstep(0.0, 0.06, tt);
  }
  vec3 gl = toLoc(G);
  if (dot(gl.xz, gl.xz) < 900.0) {
    if (cabinOcc(gl + vec3(0.0, 0.02, 0.0), dirLoc(LM))) lit *= 0.06;
  }
  return lit;
}
float pathX(float z) { return z * (0.40 + 0.09 * smoothstep(4.0, 22.0, z) + 0.015 * sin(z * 0.55 + 1.0)) / FOC; }
float foxX(float z) { return -3.6 + (z - 4.0) * 0.36 + 0.30 * sin(z * 0.9 + 1.0); }
float glints(vec2 q, float cs, float dens, float seed) {
  vec2 g = q / cs + seed;
  vec2 ci = floor(g), cf = fract(g);
  vec4 h = h42(ci);
  if (h.z > dens) return 0.0;
  float d = length(cf - (0.2 + 0.6 * h.xy)) * cs;
  float rad = cs * (0.07 + 0.06 * h.w);
  float sig = max(rad, 0.5 * PX);
  float tw = pow(max(wav(0.12 + 0.45 * h.w, h.x * TAU + 9.0 * dot(u_par, h.yz - 0.5)), 0.0), 8.0);
  return tw * sq(rad / sig) * exp(-d * d / (sig * sig));
}
vec4 groundLin(vec2 q) {
  float cr = crestY(q.x);
  float a = sat((cr - q.y) / PX + 0.5);
  if (a <= 0.0) return vec4(0.0);
  float D = max(YH - q.y, 0.004);
  float Z = FOC * EYE / D;
  float X = q.x * Z / FOC;
  vec3 G = vec3(X, 0.0, Z);
  vec3 rd = camRay(q);
  float fl = PX * Z / FOC;
  float fd = fl * Z / EYE;
  float fp = max(fl, fd * 0.5);
  // relief: broad drifts, wind ripples close by
  float oct = clamp(log2(6.0 / fp), 0.0, 3.0);
  vec2 gp = vec2(X, Z);
  vec3 hd = fbmd(gp * vec2(0.10, 0.22) + 3.0, oct);
  vec2 hg = hd.yz * vec2(0.10, 0.22);
  vec3 N = vec3(-hg.x * 0.55, 1.0, -hg.y * 0.55);
  // wind-carved ripples and fine grain near the camera, filtered by the pixel footprint
  float rw = smoothstep(0.12, 0.035, fd);
  if (rw > 0.0) {
    vec2 rq = vec2(X * 0.55 + 0.35 * sin(Z * 0.7 + X * 0.2), Z * 3.0);
    float r0 = 1.0 - abs(gn(rq));
    float r1 = 1.0 - abs(gn(rq + vec2(0.0, 0.075)));
    float am = 0.035 * (0.4 + 0.6 * vn(gp * 0.4 + 9.0));
    N.z -= am * (r1 - r0) / 0.025 * rw;
  }
  float gw = smoothstep(0.03, 0.006, fp);
  float grain = gw > 0.0 ? (fbm(gp * vec2(18.0, 24.0), 1.0 + gw) - 0.5) * gw : 0.0;
  // the trodden path to the door, footprints, and a fox's track
  float alb = 0.95;
  float dp = X - pathX(Z);
  float pw = 0.42;
  float tr = smoothstep(pw + 0.25 + fl, pw - 0.05, abs(dp)) * smoothstep(23.5, 22.0, Z);
  if (tr > 0.0) {
    float sl = -0.35 * sign(dp) * smoothstep(pw + 0.25, pw + 0.05, abs(dp)) * smoothstep(pw - 0.12, pw + 0.05, abs(dp));
    N.x += sl * tr;
    alb = mix(alb, 0.80, tr * smoothstep(pw + 0.05, pw - 0.15, abs(dp)));
    float st = Z / 0.37;
    float si = floor(st);
    float sd = mod(si, 2.0) < 0.5 ? -1.0 : 1.0;
    vec2 fpq = vec2((dp - sd * 0.12 - 0.03 * (h11(si) - 0.5)) / 0.065, (fract(st) - 0.5) * 0.37 / 0.135);
    float pr = length(fpq);
    float pa = fl / 0.065 + fd / 0.135;
    float pm = smoothstep(1.0 + pa, 1.0 - pa, pr) * tr;
    N.z += 0.6 * pm * smoothstep(0.2, 1.0, pr) * sign(fpq.y);
    alb = mix(alb, 0.55, pm * 0.6);
  }
  float dfx = X - foxX(Z);
  if (abs(dfx) < 0.2 && Z > 4.0 && Z < 13.0) {
    float st = Z / 0.31;
    float si = floor(st);
    vec2 fq = vec2((dfx - 0.025 * (mod(si, 2.0) - 0.5)) / 0.032, (fract(st) - 0.5) * 0.31 / 0.04);
    float pa = fl / 0.032 + fd / 0.04;
    float pm = smoothstep(1.0 + pa, 1.0 - pa, length(fq));
    alb = mix(alb, 0.45, pm * 0.75);
  }
  N = normalize(N);
  float vis = moonVis(G);
  vec3 L = SKYC * (0.62 + 0.38 * N.y);
  L += MOONC * MOONL * max(dot(N, LM), 0.0) * vis * 1.7;
  vec3 rr = reflect(rd, N);
  L += MOONC * MOONL * pow(max(dot(rr, LM), 0.0), 10.0) * vis * 0.55;
  vec3 gl = toLoc(G);
  vec3 warm = (gl.z > -CD - 13.0 && gl.x > -CL - 13.0 && gl.x < CL + 8.0 && gl.z < CD) ? winPool(gl) : vec3(0.0);
  L += warm;
  vec3 c = SNOWA * alb * (0.92 + 0.16 * hd.x + 0.14 * grain) * L;
  // sparkle: crystals catching the moon (and the windows)
  float gd = vis * MOONL;
  float sp = glints(q, 0.0050, 0.42, 0.0) * gd;
  sp *= smoothstep(0.392, 0.36, q.y) * (0.5 + 0.5 * smoothstep(0.2, 0.0, q.y) + 0.5);
  c += MOONC * 2.5 * sp;
  float wl = dot(warm, vec3(0.3, 0.5, 0.2));
  if (wl > 0.02) c += vec3(1.0, 0.45, 0.13) * 3.0 * glints(q, 0.0050, 0.35, 3.0) * smoothstep(0.02, 0.25, wl);
  // the crest of the clearing catches the moon behind it
  c += MOONC * MOONL * 0.35 * exp(-(cr - q.y) / 0.0018);
  c = mix(c, HZC, 1.0 - exp(-Z / 230.0));
  return vec4(c, 1.0) * a;
}
// spruce i of the clearing at screen point q
vec4 midTree(int i, vec2 q, float sw) {
  vec4 S = MTS[i];
  vec2 l = q - S.xy;
  float H = S.z, W = S.w;
  if (l.y > PX * 2.0 || l.y < -H * 1.1 || abs(l.x) > W * 1.4) return vec4(0.0);
  vec4 T = MT[i];
  vec2 apex = S.xy;
  float by = apex.y - H / 1.02;
  float mo = MOONL * 1.0;
  vec3 amb = SKYC * 1.05;
  vec4 c = spruce(l, H, W, 14.0, T.w * 97.0, sign(MOONP.x - apex.x), amb, mo, sw);
  // a snow mound at the foot
  vec2 m = (q - vec2(apex.x, by)) / vec2(W * 1.2, W * 0.16);
  float mm = sat((1.0 - length(vec2(m.x, max(m.y, 0.0)))) * W * 0.16 / PX + 0.5) * step(-0.2, m.y);
  c = over(c, vec4(SNOWA * (SKYC * 0.9 + MOONC * MOONL * 0.25 * sat(m.y + 0.5)), 1.0) * mm * step(m.y, 1.0));
  vec3 rgb = c.a > 0.0 ? c.rgb / c.a : vec3(0.0);
  rgb = mix(rgb, HZC, 1.0 - exp(-T.y / 200.0));
  return vec4(rgb, 1.0) * c.a;
}
// the forest going down the slope beyond the clearing: only its tops show
vec4 downslope(vec2 q) {
  float cr = crestY(q.x);
  if (q.y < cr - 0.004 || q.y > cr + 0.06) return vec4(0.0);
  vec4 acc = vec4(0.0);
  for (int r = 0; r < 2; r++) {
    float fr = float(r);
    float cw = r == 0 ? 0.016 : 0.011;
    float ci = floor(q.x / cw + fr * 0.5);
    for (int j = -1; j <= 1; j++) {
      float c = ci + float(j);
      vec4 h = h42(vec2(c, 17.0 + fr * 9.0));
      if (h.w > 0.85) continue;
      float xc = (c - fr * 0.5 + 0.2 + 0.6 * h.x) * cw;
      float top = crestY(xc) + (r == 0 ? 0.012 + 0.040 * h.y * h.y : 0.006 + 0.020 * h.y);
      float H = top - crestY(xc) + 0.02;
      float W = H * (0.24 + 0.06 * h.z);
      vec4 tr = spruce(q - vec2(xc, top), H, W, 8.0, h.z * 51.0 + fr * 3.0, sign(MOONP.x - xc), SKYC * 0.75, MOONL * 0.8, 0.0);
      vec3 rgb = tr.a > 0.0 ? tr.rgb / tr.a : vec3(0.0);
      rgb = mix(rgb, HZC, 0.45 + 0.15 * fr);
      acc = over(acc, vec4(rgb, 1.0) * tr.a);
    }
  }
  return acc;
}
// chimney smoke drifting downwind (left), and the odd ember
vec4 smoke(vec2 q, vec2 s0) {
  vec2 d = q - s0;
  if (d.y < -0.004 || d.y > 0.44 || d.x > 0.14 || d.x < -0.62) return vec4(0.0);
  float h = max(d.y, 0.0);
  float w = 0.006 + 0.17 * h + 0.45 * h * h;
  vec4 acc = vec4(0.0);
  // cheap envelope test before the delayed gust: the plume lies between its calm and fully bent lines
  float x0 = -0.22 * h - 0.9 * h * h;
  bool inPlume = d.x < x0 + 2.0 * w + 0.03 && d.x > x0 - 0.9 * h - 2.0 * w - 0.03;
  float gd = inPlume ? gustAt(TM - h * 30.0) : 0.0;
  float xc = -h * (0.22 + 0.9 * gd) - 0.9 * h * h + 0.016 * sqrt(h) * wav(0.031, h * 9.0) + 0.010 * h * wav(0.083, h * 21.0);
  float u = (d.x - xc) / w;
  if (inPlume && abs(u) < 2.0) {
    // billows carried up the plume (periodic along it, so the loop is seamless)
    float sc = 24.0 / (1.0 + 3.0 * h);
    vec2 s = vec2(h * sc - TM * (32.0 * 3.0 / TP), (d.x - xc) * sc);
    float n = fbmP(s, 32.0, 5.0) + 0.5;
    float n2 = fbmP(s * 0.5 + vec2(0.0, 7.3), 16.0, 2.0) + 0.5;
    float env = sat(1.0 - u * u * 0.30) * exp(-u * u * 0.5);
    float den = env * sat((n * 0.75 + n2 * 0.55) * 1.7 - 0.55 - 0.25 * h / 0.4) * smoothstep(0.0, 0.010, d.y + 0.002) * smoothstep(0.44, 0.15, h);
    float dm = length(q - MOONP);
    vec3 col = vec3(0.055, 0.065, 0.090) + MOONC * MOONL * (0.07 + 0.42 * exp(-dm / 0.35)) * (1.35 - 0.75 * den) + vec3(0.09, 0.035, 0.012) * smoothstep(0.035, 0.0, h);
    acc = vec4(col, 1.0) * den * 0.70;
  }
  // embers rising from the flue
  if (d.y > 0.09 || abs(d.x + 0.02) > 0.07) return acc;
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float per = fk < 0.5 ? 10.0 : (fk < 1.5 ? 12.0 : 15.0);   // divide the loop
    float ph = fract(TM / per + fk * 0.37);
    if (h11(floor(TM / per + fk * 0.37) * 3.1 + fk) > 0.55) continue;
    vec2 ep = vec2(-ph * 0.05 - 0.04 * ph * ph + 0.006 * sin(ph * 17.0 + fk), ph * 0.07);
    float ed = length(d - ep);
    float er = 0.0010;
    float es = max(er, 0.6 * PX);
    float ea = exp(-ed * ed / (es * es)) * sq(er / es) * smoothstep(1.0, 0.4, ph) * (0.6 + 0.4 * wav(3.0 + fk, fk));
    acc = over(acc, vec4(vec3(1.0, 0.45, 0.12) * 3.0, 1.0) * ea);
  }
  return acc;
}
// a fox trotting across the clearing twice a loop, sunk to its hocks in the snow
float sdSeg(vec2 p, vec2 a, vec2 b, float r0, float r1) {
  vec2 pa = p - a, ba = b - a;
  float h = sat(dot(pa, ba) / dot(ba, ba));
  return length(pa - ba * h) - mix(r0, r1, h);
}
float sdEll(vec2 p, vec2 c, vec2 r) { return (length((p - c) / r) - 1.0) * min(r.x, r.y); }
float smin(float a, float b, float k) { float h = sat(0.5 + 0.5 * (b - a) / k); return mix(b, a, h) - k * h * (1.0 - h); }
vec4 fox(vec2 q) {
  float t1 = TM - 140.0, t2 = TM - 380.0;
  float dur = 36.0;
  float ph, dir, Zf;
  if (t1 > 0.0 && t1 < dur) { ph = t1 / dur; dir = 1.0; Zf = 16.5; }
  else if (t2 > 0.0 && t2 < dur) { ph = t2 / dur; dir = -1.0; Zf = 18.5; }
  else return vec4(0.0);
  float Xf = dir * mix(-15.0, 17.0, ph);
  vec2 base = proj(vec3(Xf, 0.0, Zf));
  float sc = FOC / Zf;
  vec2 l = (q - base) / sc;
  l.x *= dir;
  if (abs(l.x) > 0.85 || l.y < -0.05 || l.y > 0.70) return vec4(0.0);
  float a = PX / sc;
  float g = TAU * fract(TM * 2.2);
  float vb = 0.012 * sin(2.0 * g);
  float hd = 0.015 * sin(g + 0.6);
  // far-side legs first (darker), then the body, then the near-side legs
  float dFar = min(sdSeg(l, vec2(0.17, 0.28 + vb), vec2(0.17 + 0.09 * sin(g + 3.14), 0.03 + 0.05 * max(cos(g + 3.14), 0.0)), 0.024, 0.014),
                   sdSeg(l, vec2(-0.20, 0.29 + vb), vec2(-0.20 + 0.09 * sin(g), 0.03 + 0.05 * max(cos(g), 0.0)), 0.030, 0.014));
  float dNear = min(sdSeg(l, vec2(0.20, 0.28 + vb), vec2(0.20 + 0.09 * sin(g), 0.03 + 0.05 * max(cos(g), 0.0)), 0.026, 0.015),
                    sdSeg(l, vec2(-0.17, 0.29 + vb), vec2(-0.17 + 0.09 * sin(g + 3.14), 0.03 + 0.05 * max(cos(g + 3.14), 0.0)), 0.034, 0.015));
  float dB = sdEll(l, vec2(0.0, 0.335 + vb), vec2(0.26, 0.085));
  dB = smin(dB, sdEll(l, vec2(0.19, 0.315 + vb), vec2(0.12, 0.11)), 0.05);
  dB = smin(dB, sdEll(l, vec2(-0.17, 0.33 + vb), vec2(0.12, 0.10)), 0.05);
  dB = smin(dB, sdSeg(l, vec2(0.22, 0.35 + vb), vec2(0.34, 0.45 + vb + hd), 0.065, 0.050), 0.03);
  dB = smin(dB, sdEll(l, vec2(0.37, 0.465 + vb + hd), vec2(0.075, 0.060)), 0.02);
  dB = smin(dB, sdSeg(l, vec2(0.39, 0.455 + vb + hd), vec2(0.505, 0.432 + vb + hd), 0.030, 0.010), 0.02);
  float dEar = min(sdSeg(l, vec2(0.345, 0.50 + vb + hd), vec2(0.330, 0.585 + vb + hd), 0.024, 0.004),
                   sdSeg(l, vec2(0.385, 0.505 + vb + hd), vec2(0.392, 0.590 + vb + hd), 0.024, 0.004));
  float tw = 0.03 * sin(g * 0.5 + 1.0);
  float dT = smin(sdSeg(l, vec2(-0.25, 0.36 + vb), vec2(-0.47, 0.31 + vb + tw), 0.040, 0.085),
                  sdSeg(l, vec2(-0.47, 0.31 + vb + tw), vec2(-0.68, 0.25 + vb + 1.6 * tw), 0.085, 0.030), 0.03);
  float fur = (vn(l * 70.0 + Xf) - 0.5) * 0.014;
  dT += fur * 1.6;
  dB += fur * 0.6;
  float d = min(min(dB, dEar), min(dT, dNear));
  float snowLine = 0.105 + 0.012 * sin(l.x * 37.0 + Xf * 3.0) + 0.006 * sin(l.x * 91.0);
  float buried = sat((l.y - snowLine) / a + 0.5);
  vec3 lt = SKYC * 0.95 + MOONC * MOONL * 0.08;
  vec3 wl = toLoc(vec3(Xf, 0.3, Zf));
  lt += winPool(wl) * 0.4;
  vec4 acc = vec4(0.0);
  float mF = sat(-dFar / a + 0.5) * buried;
  float m = sat(-d / a + 0.5) * buried;
  if (mF + m <= 0.0) return vec4(0.0);
  // colouring: russet coat, white throat and tail tip, dark legs and ear backs
  vec3 alb = vec3(0.26, 0.085, 0.028) * (0.85 + 0.3 * vn(l * 40.0));
  alb = mix(alb, vec3(0.75, 0.72, 0.68), smoothstep(0.02, -0.01, sdEll(l, vec2(0.30, 0.37 + vb), vec2(0.10, 0.07))) * step(l.y, 0.42 + vb + hd));
  alb = mix(alb, vec3(0.80, 0.78, 0.74), smoothstep(-0.56, -0.62, l.x) * step(dT, 0.0));
  alb = mix(alb, vec3(0.04, 0.03, 0.025), sat(-dNear / a + 0.5) * smoothstep(0.24, 0.12, l.y));
  alb = mix(alb, vec3(0.05, 0.03, 0.02), sat(-dEar / a + 0.5) * smoothstep(0.53, 0.57, l.y - vb - hd));
  alb = mix(alb, vec3(0.03, 0.02, 0.02), smoothstep(0.03, 0.0, length(l - vec2(0.505, 0.432 + vb + hd))));
  float rim = exp(max(d, -0.05) * 60.0) * smoothstep(0.30, 0.40, l.y);
  float top = 0.55 + 0.6 * sat((l.y - 0.24) / 0.22);
  vec3 col = alb * lt * top + MOONC * MOONL * 0.22 * rim;
  float eye = smoothstep(0.010, 0.006, length(l - vec2(0.405, 0.475 + vb + hd)));
  col = mix(col, vec3(0.9, 0.7, 0.35) * 0.6, eye * 0.8);
  acc = vec4(vec3(0.03, 0.015, 0.008) * lt * 4.0, 1.0) * mF;
  acc = over(acc, vec4(col, 1.0) * m);
  return acc;
}
vec4 clearingLin(vec2 p) {
  vec2 q = p + u_par * (0.45 * PK);
  vec4 acc = vec4(0.0);
  float sw = 0.4 * wav(1.0 / 23.0, 0.0) + 0.6 * GUST;
  // front to back: the fox, the cabin, its smoke and lantern, the spruces, the snow
  acc = fox(q);
  if (acc.a < 0.999 && q.x > 0.055 && q.x < 0.60 && q.y > 0.295 && q.y < 0.665) acc += (1.0 - acc.a) * cabinAt(q);
  if (acc.a < 0.999) {
    vec3 sc = toWld(vec3(-CL - 0.31, CHR + 1.45, 0.0));
    acc += (1.0 - acc.a) * smoke(q, proj(sc));
  }
  vec3 lw = toWld(LANTP);
  vec2 lc = proj(lw);
  float ls = FOC / lw.z;
  acc = over(acc, lanternSprite(q, lc, ls));
  if (acc.a < 0.999 && q.y > 0.31 && q.y < 0.93) {
    for (int i = ZI; i < NT; i++) {
      acc += (1.0 - acc.a) * midTree(i, q, sw);
      if (acc.a > 0.999) break;
    }
  }
  if (acc.a < 0.999) acc += (1.0 - acc.a) * groundLin(q);
  if (acc.a < 0.999) acc += (1.0 - acc.a) * downslope(q);
  // halos: warm light scattered by the air around the windows and the lantern
  if (acc.a > 0.0 && q.x > -0.05 && q.x < 0.75 && q.y > 0.18 && q.y < 0.62) {
    vec3 hl = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      vec2 dw = q - WSP[i];
      hl += FIREC * FIRE * (0.30 * exp(-dot(dw, dw) / 0.0016) + 0.10 * exp(-dot(dw, dw) / 0.008)) * (i == 3 ? 0.5 : 1.0);
    }
    vec2 dl = q - lc;
    float l2 = dot(dl, dl);
    hl += LANTC * LANT * (0.45 * exp(-l2 / 0.00045) + 0.20 * exp(-l2 / 0.004));
    acc.rgb += hl * acc.a;
  }
  return acc;
}

// ---------------------------------------------------------------- frozen pond
#define PCX 0.3
#define PCZ 11.6
#define PRX 3.2
#define PRZ 2.6
// distance-ish to the nearest cell edge of a Voronoi pattern (ice cracks)
float vorEdge(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y));
      vec2 r = o + h22(i + o) - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
  }
  return sqrt(d2) - sqrt(d1);
}
vec4 pondLin(vec2 p) {
  vec2 q = p + u_par * (0.60 * PK);
  float D = YH - q.y;
  if (D < 0.10 || D > 0.24) return vec4(0.0);
  float Z = FOC * EYE / D;
  float X = q.x * Z / FOC;
  vec2 g = vec2(X - PCX, Z - PCZ);
  float ang = atan(g.y, g.x);
  float rr = length(g / vec2(PRX, PRZ));
  float shore = 1.0 + 0.06 * sin(ang * 3.0 + 1.0) + 0.04 * sin(ang * 5.0 + 2.0) + 0.02 * sin(ang * 11.0);
  float fl = PX * Z / FOC;
  float fd = fl * Z / EYE;
  float pa = fl / PRX + fd / PRZ;
  float m = smoothstep(shore + pa, shore - pa, rr);
  if (m <= 0.0) return vec4(0.0);
  vec3 G = vec3(X, 0.0, Z);
  vec3 rd = camRay(q);
  // frozen ripples bend the reflection a little
  vec2 wn = vec2(gn(vec2(X * 1.3, Z * 2.6)), gn(vec2(X * 1.3, Z * 2.6) + 7.0)) * 0.012;
  vec3 rf = normalize(vec3(rd.x + wn.x, -rd.y, rd.z + wn.y));
  // what the ice reflects: cabin, spruces, far hills, sky
  vec4 refl = vec4(0.0);
  vec3 ro = toLoc(G);
  vec3 rdl = dirLoc(rf);
  float id; vec3 nn;
  float tc = castCabin(ro, rdl, id, nn, false);
  if (id > 0.0) refl = vec4(shadeCabin(id, ro + rdl * tc, nn, 0.02), 1.0);
  for (int i = ZI; i < NT; i++) {
    if (refl.a > 0.999) break;
    vec4 T = MT[i];
    float s = (T.y - G.z) / rf.z;
    if (s <= 0.0) continue;
    vec3 P = G + rf * s;
    vec2 qv = proj(vec3(P.x, P.y, T.y));
    refl += (1.0 - refl.a) * midTree(i, qv, 0.0);
  }
  vec2 qm = vec2(FOC * rf.x / rf.z, YH + FOC * rf.y / rf.z);
  if (refl.a < 0.999) refl += (1.0 - refl.a) * farLin(qm);
  if (refl.a < 0.999) refl += (1.0 - refl.a) * vec4(skyCol(qm) * (1.0 - 0.7 * cloudDen(qm, 2.0)), 1.0);
  // window lights smeared by the ice's sheen
  for (int i = 0; i < 4; i++) {
    vec3 wl = toWld(i == 0 ? vec3(WIN_A.x, WIN_A.y, -CD) : (i == 1 ? vec3(WIN_B.x, WIN_B.y, -CD) : (i == 2 ? vec3(-CL, WIN_G.y, WIN_G.x) : LANTP)));
    vec2 sm = proj(vec3(wl.x, -wl.y, wl.z));
    vec2 dd = (q - sm) / vec2(i == 3 ? 0.006 : 0.016, 0.030);
    refl.rgb += (i == 3 ? LANTC * LANT : FIREC * FIRE) * 0.35 * exp(-dot(dd, dd));
  }
  float cs = -rd.y;
  float F = 0.03 + 0.97 * pow(1.0 - cs, 5.0);
  vec3 ice = vec3(0.006, 0.011, 0.018) + SKYC * 0.08;
  vec3 c = mix(ice, refl.rgb, F * 0.95);
  // cracks: a polygonal network, and finer ones where the ice is close
  float vis = moonVis(G);
  vec3 matte = SNOWA * (SKYC * 0.98 + MOONC * MOONL * LM.y * 1.7 * vis);
  vec2 gw = vec2(X, Z) + 0.25 * vec2(gn(vec2(X, Z) * 0.6), gn(vec2(X, Z) * 0.6 + 5.0));
  float ve = vorEdge(gw * 0.75);
  float ve2 = vorEdge(gw * 2.1 + 3.7);
  float lw = 0.012 + fl * 0.9;
  float crack = smoothstep(lw * 0.75 + fl * 0.75, 0.0, ve / 0.75) + 0.5 * smoothstep(1.0, 0.3, fl / 0.012) * smoothstep(lw * 2.1 * 0.6 + fl * 2.1, 0.0, ve2) ;
  c = mix(c, matte * 0.65, sat(crack) * 0.55);
  // drifted snow on the ice: patches and wind streaks
  float pt = fbm(vec2(X * 0.55, Z * 1.2) + 11.0, 4.0);
  float stk = fbm(vec2(X * 0.25 + Z * 0.35, Z * 2.6 - X * 0.4) + 23.0, 4.0);
  float snow = smoothstep(0.52, 0.66, pt) + 0.6 * smoothstep(0.58, 0.70, stk);
  snow = sat(snow + smoothstep(0.55, 1.0, rr / shore) * 0.9);
  // spindrift skittering across in the gusts
  float sd = fbmP(vec2(X * 0.8 + TM * (24.0 / TP) + GXD * 2.0, Z * 2.5), 24.0, 3.0) + 0.5;
  snow = max(snow, smoothstep(0.55, 0.8, sd) * GUST * 0.8);
  c = mix(c, matte * (0.96 + 0.08 * vn(vec2(X, Z) * 6.0)), snow);
  c += MOONC * 2.5 * glints(q, 0.0055, 0.25, 21.0) * vis * MOONL * snow;
  m *= smoothstep(1.0, 0.80, rr / shore) * 0.6 + 0.4 * smoothstep(1.0, 0.92, rr / shore);
  c = mix(c, HZC, 1.0 - exp(-Z / 230.0));
  return vec4(c, 1.0) * m;
}

// ---------------------------------------------------------------- snowy spruces framing the view
// powder blown off the boughs in a gust, streaming downwind (left) and sagging as it goes
vec4 powder(vec2 l, float H, float W, float seed) {
  if (GUST < 0.03) return vec4(0.0);
  float t = -l.y / H;
  if (t < 0.04 || t > 1.05) return vec4(0.0);
  float env = W * pow(t, 0.85);
  float dw = -env - l.x;   // distance downwind of the crown's edge
  if (l.x > env * 0.8 || dw > 0.30) return vec4(0.0);
  float reach = 0.08 + 0.16 * GUST;
  float mask = dw > 0.0 ? exp(-dw / reach) : 0.55 * smoothstep(env * 0.8, -env * 0.2, l.x);
  if (mask * GUST < 0.02) return vec4(0.0);
  vec2 s = vec2(l.x * 9.0 + TM * (40.0 * 3.0 / TP) + GXD * 9.0, (l.y + 0.6 * max(dw, 0.0) * max(dw, 0.0)) * 26.0 + seed);
  float n = fbmP(s, 40.0, 3.0) + 0.5;
  float tiers = 0.55 + 0.45 * sin((t + 0.6 * max(dw, 0.0)) * 120.0 + seed);
  float d = sat((n - 0.38) * 2.4) * mask * min(GUST, 1.0) * 0.85 * tiers;
  vec3 col = SNOWA * (SKYC * 1.3 + MOONC * MOONL * 0.75);
  return vec4(col, 1.0) * d;
}
vec4 nearLin(vec2 p) {
  vec2 q = p + u_par * (0.85 * PK);
  vec4 acc = vec4(0.0);
  float sw = 0.6 * wav(1.0 / 19.0, 1.0) + 0.4 * wav(1.0 / 7.0, 2.0) * 0.4 + 1.2 * GUST;
  if (q.x < -0.38) {
    vec2 l = q - vec2(-0.74, 1.40);
    acc = spruce(l, 1.46, 0.31, 23.0, 3.7, 1.0, SKYC * 1.1, MOONL * 0.95, sw);
    acc = over(acc, powder(l, 1.46, 0.31, 1.0));
  }
  if (q.x > 0.50) {
    vec2 l = q - vec2(0.85, 1.24);
    vec4 r = spruce(l, 1.28, 0.28, 21.0, 8.3, -1.0, SKYC * 1.1, MOONL * 0.95, sw * 0.8);
    r = over(r, powder(l, 1.28, 0.28, 5.0));
    acc = over(acc, r);
  }
  return acc;
}

// ---------------------------------------------------------------- falling snow
vec4 snowLin(vec2 p) {
  vec2 q = p + u_par * (1.0 * PK);
  vec2 qs = GUST > 0.01 ? q + GUST * 0.012 * vec2(wav(0.23, q.y * 9.0 + q.x * 3.0), wav(0.19, q.x * 7.0)) : q;
  vec4 f = flakeSheet(qs, 0.030, 0.0015, 0.0003, 0.62, 11.0, 9.0, 1.0, 0.6, 0.85, 1.0);
  f = over(f, flakeSheet(qs + vec2(0.57, 0.19), 0.070, 0.0028, 0.0011, 0.40, 37.0, 13.0, 2.0, 0.9, 0.75, 1.4));
  vec4 acc = f.a > 0.0 ? vec4(flakeLight(q), 1.0) * f.a : vec4(0.0);
  // a breath of warm light scattered by the snow in front of the windows
  if (q.x > 0.0 && q.x < 0.75 && q.y > 0.15 && q.y < 0.55) {
    float hz = 0.0;
    for (int i = 0; i < 5; i++) {
      float d2 = dot(q - WSP[i], q - WSP[i]);
      hz += exp(-d2 / (i == 4 ? 0.0012 : 0.0040)) * (i == 4 ? 0.6 : 1.0);
    }
    float ha = min(0.06 * hz, 0.08);
    acc = over(vec4(FIREC * FIRE * 1.6, 1.0) * ha, acc);
  }
  return acc;
}

// ---------------------------------------------------------------- foreground drift
float driftTop(float x) {
  return 0.040 + 0.085 * smoothstep(0.25, 0.85, abs(x + 0.04)) + 0.012 * g1(x * 5.0 + 3.0) + 0.005 * g1(x * 13.0 + 1.0) + 0.0018 * g1(x * 41.0);
}
vec4 driftLin(vec2 p) {
  vec2 q = p + u_par * (1.2 * PK);
  if (q.y > 0.22) return vec4(0.0);
  vec4 acc = vec4(0.0);
  float sw = 0.5 * wav(1.0 / 6.0, 0.3) + 0.5 * wav(1.0 / 11.0, 1.1) + 2.2 * GUST;
  // tufts of dry grass and seed heads poking through the snow
  float cw = 0.045;
  float ci = floor(q.x / cw);
  for (int j = -1; j <= 1; j++) {
    float c = ci + float(j);
    vec4 h = h42(vec2(c, 41.0));
    if (h.w > 0.55) continue;
    float x0 = (c + 0.5 + 0.6 * (h.x - 0.5)) * cw;
    float y0 = driftTop(x0) - 0.012;
    if (q.y < y0 - 0.002 || q.y > y0 + 0.13) continue;
    for (int bl = 0; bl < 5; bl++) {
      float fb = float(bl);
      vec4 hb = h42(vec2(c * 7.0 + fb, 43.0));
      if (fb > 2.0 + 3.0 * h.z) break;
      float ht = (0.025 + 0.085 * hb.y * hb.y) * (0.6 + 0.4 * h.y);
      float tt = (q.y - y0) / ht;
      if (tt < 0.0 || tt > 1.1) continue;
      float lean = (hb.x - 0.5) * 0.9 - 0.12 * sw * (0.5 + 0.5 * hb.z);
      float xb = x0 + (hb.z - 0.5) * 0.006;
      float xc = xb + lean * ht * tt * tt;
      float wd = (0.00055 * (1.0 - 0.7 * tt) + 0.00018) * (0.7 + 0.6 * hb.w);
      float sm = sat((wd - abs(q.x - xc)) / PX + 0.5) * step(tt, 1.0);
      float hd = 0.0;
      if (hb.w < 0.35) {
        vec2 hq = (q - vec2(xb + lean * ht, y0 + ht)) / vec2(0.0012, 0.0040);
        hq = vec2(hq.x - hq.y * lean * 0.35, hq.y);
        hd = sat((1.0 - length(hq)) * 0.0012 / PX + 0.5);
      }
      float m = max(sm, hd);
      if (m <= 0.0) continue;
      vec3 gc = mix(vec3(0.10, 0.08, 0.055), vec3(0.16, 0.13, 0.09), hb.z) * (SKYC * 2.0 + MOONC * MOONL * 0.30) + MOONC * MOONL * 0.05 * hd;
      acc = over(acc, vec4(gc, 1.0) * m * 0.92);
    }
  }
  // the drift itself
  float top = driftTop(q.x);
  float am = sat((top - q.y) / PX + 0.5);
  if (am > 0.0) {
    float dep = top - q.y;
    float r = sat(dep / 0.035);
    float Zf = 3.0 + 4.0 * q.y;
    vec3 G = vec3(q.x * Zf / FOC, 0.0, Zf);
    float vis = moonVis(G);
    // wind-scalloped face: elongated ridges, broad hollows, fine grain
    vec2 sq2 = vec2(q.x * 26.0 + 0.6 * sin(q.y * 90.0), q.y * 150.0 + 2.0 * vn(vec2(q.x * 8.0, 0.0)));
    float s0 = 1.0 - abs(gn(sq2)), s1 = 1.0 - abs(gn(sq2 + vec2(0.0, 0.12)));
    float holl = vn(vec2(q.x * 9.0, q.y * 30.0));
    float grn = vn(q * vec2(900.0, 1300.0)) * smoothstep(1.2, 0.4, PX * 1300.0);
    float rip = 0.5 + (s1 - s0) * 2.5 + 0.3 * (holl - 0.5) + 0.12 * (grn - 0.5);
    vec3 N = normalize(vec3(0.0, 1.0 - 0.75 * r, -0.75 * r) + vec3(0.0, (rip - 0.5) * 0.6, 0.0));
    vec3 L = SKYC * (0.55 + 0.45 * N.y) * (0.8 + 0.2 * rip) + MOONC * MOONL * vis * max(dot(N, LM), 0.0) * 1.6;
    vec3 c = SNOWA * L;
    // backlit crest
    c += MOONC * MOONL * vis * 0.8 * exp(-dep / 0.0022);
    float sp = glints(q, 0.0080, 0.35, 31.0) + glints(q * 1.6 + 0.2, 0.0080, 0.35, 47.0) * 0.6;
    c += MOONC * 3.0 * sp * MOONL * (0.4 + 0.6 * vis);
    acc = over(vec4(c, 1.0) * am, acc);
    // spindrift streaming off the crest in the gusts
    if (GUST > 0.03) {
      float sd = fbmP(vec2(q.x * 14.0 + TM * (48.0 * 4.0 / TP) + GXD * 14.0, q.y * 60.0), 48.0, 4.0) + 0.5;
      float band = exp(-sq((q.y - top - 0.008) / 0.012));
      acc = over(acc, vec4(SNOWA * (SKYC + MOONC * MOONL * 0.4), 1.0) * sat((sd - 0.45) * 2.5) * band * GUST * 0.5);
    }
  } else if (GUST > 0.03 && q.y < top + 0.04) {
    float sd = fbmP(vec2(q.x * 14.0 + TM * (48.0 * 4.0 / TP) + GXD * 14.0, q.y * 60.0), 48.0, 4.0) + 0.5;
    float band = exp(-sq((q.y - top - 0.008) / 0.012));
    acc = over(vec4(SNOWA * (SKYC + MOONC * MOONL * 0.4), 1.0) * sat((sd - 0.45) * 2.5) * band * GUST * 0.5, acc);
  }
  return acc;
}

// ---------------------------------------------------------------- flakes on the lens
vec4 lensLin(vec2 p) {
  vec2 q = p + u_par * (1.35 * PK);
  float cs = 0.24;
  vec2 off = vec2(TM * (16.0 * cs * 1.0 / TP) + GXD * 1.4, TM * (16.0 * cs * 3.0 / TP));
  vec2 g = (q + off) / cs;
  vec2 c = floor(g);
  vec4 h = h42(mod(c, 16.0) + 61.0);
  if (h.z > 0.22) return vec4(0.0);
  float r = 0.022 + 0.030 * h.w;
  vec2 ctr = (c + 0.5 + (h.xy - 0.5) * 0.36) * cs - off + 0.012 * vec2(wav(0.05 + 0.04 * h.w, h.x * TAU), wav(0.04, h.y * TAU));
  float d = length(q - ctr) / r;
  if (d > 1.0) return vec4(0.0);
  float disc = smoothstep(1.0, 0.72, d) * (0.80 + 0.20 * smoothstep(0.45, 0.9, d));
  return vec4(flakeLight(ctr) * 1.1, 1.0) * disc * (0.07 + 0.06 * h.x);
}

// ---------------------------------------------------------------- output
vec3 toDisp(vec3 c) {
  c *= 0.97 * VIG;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}
vec4 finish(vec4 v) {
  if (v.a <= 0.0) return vec4(0.0);
  return vec4(toDisp(v.rgb / v.a) * v.a, v.a);
}
vec4 layerLin(int k, vec2 p) {
  if (k == 0) return skyLin(p);
  if (k == 1) return farLin(p);
  if (k == 2) return mistLin(p);
  if (k == 3) return clearingLin(p);
  if (k == 4) return pondLin(p);
  if (k == 5) return nearLin(p);
  if (k == 6) return snowLin(p);
  if (k == 7) return driftLin(p);
  return lensLin(p);
}

void main() {
  TM = mod(u_time, TP);
  ZI = int(min(u_res.x, 0.0));
  PX = 1.0 / u_res.y;
  vec2 p = (gl_FragCoord.xy - vec2(0.5 * u_res.x, 0.0)) / u_res.y;
  VIG = 1.0 - 0.34 * pow(length((p - vec2(0.0, 0.48)) * vec2(0.62, 1.0)), 2.2);
  gusts(TM, GUST, GXD);
  FIRE = 0.90 + 0.05 * wav(0.29, 0.0) + 0.04 * wav(0.71, 1.3) + 0.10 * (n1p(TM * 5.0, 5.0 * TP) - 0.5) + 0.06 * (n1p(TM * 13.0, 13.0 * TP) - 0.5);
  LANT = 0.93 + 0.04 * wav(0.53, 0.4) + 0.08 * (n1p(TM * 9.0, 9.0 * TP) - 0.5) + 0.05 * (n1p(TM * 23.0, 23.0 * TP) - 0.5);
  LM = normalize(vec3(MOONP.x, MOONP.y - YH, FOC));
  MOONL = 1.0 - 0.72 * cloudDen(MOONP, 0.0);
  WSP[0] = proj(toWld(vec3(WIN_A.x, WIN_A.y, -CD)));
  WSP[1] = proj(toWld(vec3(WIN_B.x, WIN_B.y, -CD)));
  WSP[2] = proj(toWld(vec3(DOOR.x, 1.56, -CD)));
  WSP[3] = proj(toWld(vec3(-CL, WIN_G.y, WIN_G.x)));
  WSP[4] = proj(toWld(LANTP));
  float dith = (h12(gl_FragCoord.xy) + h12(gl_FragCoord.xy + 17.31) - 1.0) / 255.0;
  if (u_layer >= 0.0) {
    vec4 c = finish(layerLin(int(u_layer + 0.5), p));
    fragColor = vec4(c.rgb + dith * c.a, c.a);
    return;
  }
  // front-to-back with early-out once opaque (identical to back-to-front "over")
  vec4 acc = finish(lensLin(p));
  acc += (1.0 - acc.a) * finish(driftLin(p));
  acc += (1.0 - acc.a) * finish(snowLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(nearLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(pondLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(clearingLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(mistLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(farLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(skyLin(p));
  fragColor = vec4(acc.rgb / max(acc.a, 1e-4) + dith, 1.0);
}
`,
}
