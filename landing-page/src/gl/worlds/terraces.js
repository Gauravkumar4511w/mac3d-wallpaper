// Misty Terraces — hand-built rice terraces in a mountain valley at sunrise, a
// few days after planting. An original composite of the flooded terrace
// country of the Asian highlands (no one place):
//   · a pastel sunrise: peach and pale gold at the horizon, rose and lavender
//     higher, pink-lit altocumulus overhead, the sun just clear of the far
//     ridge, a skein of birds crossing far off;
//   · ridge after ridge of forested hills paling into the haze, river-valley
//     mist pooled between them, banks that drift and slowly breathe, soft rays;
//   · terraced mountains: hundreds of contour terraces, each a sliver of mirror
//     between dark-green bunds, catching gold, rose and blue from the sky;
//     forest caps the summits;
//   · a wooded knoll with stilt houses under thatch, a thread of cooking smoke,
//     a bamboo stand and old trees;
//   · the near terraces: rows of young rice standing in the water, grassy bunds
//     with dew, cat's-paws of breeze shimmering across the mirrors, a farmer in
//     a conical hat walking a bund now and then, egrets flying past and one
//     coming in to wade.
//
// The terraced mountain is a heightfield (crest line, concave aprons, spurs and
// gullies, foothills) ray-marched over a noise-free upper envelope first, then
// with clearance-scaled steps, bisection and a secant step; the farther ridges
// are analytic crests with closed-form faces; the knoll is a paraboloid and the
// near spur a quadratic slope, both hit in closed form. Terrace edges are the
// contours of each hillside (plus line irregularity and uneven spacing); a 1-D
// ray-versus-staircase test in the local slope frame decides tread, riser, bund
// lip or occluded strip in the right proportions for the view angle, and each
// step is box-filtered over the pixel footprint (crisp at 8K, no moire at card
// size). The paddies mirror a cheap analytic sky (clouds only up close); nothing
// is re-rendered for reflections. Young rice clumps are found by walking the rows
// the view ray (or its mirror) crosses near the water point, so each clump and
// its reflection is exact.
//
// Every layer is rendered in linear light, tone-mapped and gamma-encoded on its
// own, so the full scene is exactly the back-to-front "over" composite of the
// isolated layers shown in the exploded view. Time: TM = u_time mod 600 s; every
// oscillator and drift is quantised to that loop.

export default {
  id: 'terraces',
  name: 'Misty Terraces',
  tag: 'Rice terraces at sunrise',
  accent: '#e8866a',
  accent2: '#8fb0dc',
  ink: '#8c3b2a',
  glow: '#ffdcc4',
  light: true,
  clockColor: '#2b2442',
  stillTime: 470, // farmer on the path, egrets crossing, one wading, the far skein near the sun
  sky: 'linear-gradient(180deg,#c6b4d8 0%,#d2bbd7 11%,#e7c4cd 21%,#f2cfbc 32%,#ebcfbe 37%,#d6bdbd 42%,#cbafae 47%,#8d7370 53%,#866d6b 63%,#786567 68%,#89797e 74%,#645b5d 79%,#4c4745 84%,#5a555f 95%,#4f4d60 100%)',
  // back -> front; index = u_layer value
  layers: [
    { name: 'Sunrise sky', depth: 0 },
    { name: 'Far ridges', depth: 0.08 },
    { name: 'Valley mist', depth: 0.16 },
    { name: 'Terraced ridges', depth: 0.3 },
    { name: 'Terraced mountain', depth: 0.48 },
    { name: 'Drifting mist', depth: 0.6 },
    { name: 'Farmhouse knoll', depth: 0.75 },
    { name: 'Near terraces', depth: 0.95 },
    { name: 'Egrets and rice', depth: 1.2 },
  ],
  clockAfter: 2,
  frag: /* glsl */ `
#define TAU 6.2831853
#define TP 600.0
#define PK 0.030
#define YH 0.56
#define YF -150.0
// near spur: along each view ray Y = -NH1 - NS Z - c(x) Z^2 (metres, camera-relative)
#define NH1 12.0
#define NS 0.08
#define NDH 0.60
#define NWB 0.32
#define NHB 0.17
#define KF -30.0
#define KE -27.0

float TM;   // u_time folded into the 600 s loop
float PX;   // one pixel in scene units (height-relative)
float AA;   // half-width of an anti-aliased edge
float VIG;  // lens vignette (same for every layer)
int ZI;     // a zero the compiler cannot see: keeps loops as loops
vec4 FARM;  // farmer on the path bund: screen x, feet y, depth, walking (0/1)
float FST;  // farmer stride phase
vec4 EGW;   // wading egret: screen x, feet y, depth, airborne amount
vec4 EGP;   // its pose: heading, flap phase, wing spread, neck/legs
void setupActors(vec2 q);   // places the farmer and the egret near pixel q (defined below, called by the near layer)

const vec2 SUN = vec2(0.215, 0.628);
const float SUNR = 0.0105;
const vec3 SUNC = vec3(1.0, 0.70, 0.46);
const vec3 SUNW = vec3(0.2097, 0.0663, 0.9755);
const vec3 AMBU = vec3(0.50, 0.49, 0.64);   // skylight from above
const vec3 AMBB = vec3(0.30, 0.33, 0.50);   // skylight from the western sky behind the viewer
const mat2 RF = mat2(0.80, 0.60, -0.60, 0.80);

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
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h12(i), h12(i + vec2(1.0, 0.0)), u.x), mix(h12(i + vec2(0.0, 1.0)), h12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float vnP(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = mod(i.x, per), b = mod(i.x + 1.0, per);
  return mix(mix(h12(vec2(a, i.y)), h12(vec2(b, i.y)), u.x), mix(h12(vec2(a, i.y + 1.0)), h12(vec2(b, i.y + 1.0)), u.x), u.y);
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
float fbmP(vec2 s, float per, float oct) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 8; i++) {
    float w = sat(oct - float(i));
    if (w <= 0.0) break;
    v += w * a * gnP(s, per);
    s = s * 2.0 + vec2(0.0, 5.7);
    per *= 2.0; a *= 0.5;
  }
  return v;
}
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
  for (int i = 0; i < 10; i++) {
    float w = sat(oct - float(i));
    if (w <= 0.0) break;
    float n = 1.0 - abs(g1(x * f + float(i) * 3.71));
    h += w * a * n * n;
    f *= 2.07; a *= 0.48;
  }
  return h;
}
// gradient noise with analytic derivatives (value, d/dx, d/dy); periodic in x
vec3 gndP(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float i0 = mod(i.x, per), i1 = mod(i.x + 1.0, per);
  vec2 ga = h22(vec2(i0, i.y)) * 2.0 - 1.0;
  vec2 gb = h22(vec2(i1, i.y)) * 2.0 - 1.0;
  vec2 gc = h22(vec2(i0, i.y + 1.0)) * 2.0 - 1.0;
  vec2 gd = h22(vec2(i1, i.y + 1.0)) * 2.0 - 1.0;
  float va = dot(ga, f);
  float vb = dot(gb, f - vec2(1.0, 0.0));
  float vc = dot(gc, f - vec2(0.0, 1.0));
  float vd = dot(gd, f - 1.0);
  float k = va - vb - vc + vd;
  float v = va + u.x * (vb - va) + u.y * (vc - va) + u.x * u.y * k;
  vec2 d = ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd) + du * (u.yx * k + vec2(vb - va, vc - va));
  return vec3(v, d);
}
vec3 gnd(vec2 p) { return gndP(p, 4096.0); }
// value noise in [-1, 1] with analytic derivatives (cheaper than gradient noise)
vec3 vnd(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  float a = h12(i), b = h12(i + vec2(1.0, 0.0)), c = h12(i + vec2(0.0, 1.0)), d = h12(i + 1.0);
  float k = a - b - c + d;
  return 2.0 * vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * (vec2(b - a, c - a) + k * u.yx)) - vec3(1.0, 0.0, 0.0);
}
vec4 over(vec4 b, vec4 f) { return f + b * (1.0 - f.a); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }

// box-filtered indicator of the band [a0, a1) of a periodic phase x, filter width w
float cumI(float x, float a0, float a1) { return floor(x) * (a1 - a0) + clamp(fract(x), a0, a1) - a0; }
float bandW(float x, float w, float a0, float a1) {
  if (a1 <= a0) return 0.0;
  return (cumI(x + 0.5 * w, a0, a1) - cumI(x - 0.5 * w, a0, a1)) / w;
}
// coverage of a thin line (half-width hw) at distance d, pixel footprint fp: sub-pixel lines fade instead of breaking up
float lineC(float d, float hw, float fp) {
  float cw = max(hw, 0.5 * fp);
  return smoothstep(cw + 0.5 * fp, cw - 0.5 * fp, d) * (hw / cw);
}
// distance to a segment
float sdSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * sat(dot(pa, ba) / dot(ba, ba)));
}
// tapered capsule from a (radius ra) to b (radius rb)
float sdTaper(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 pa = p - a, ba = b - a;
  float h = sat(dot(pa, ba) / dot(ba, ba));
  return length(pa - ba * h) - mix(ra, rb, h);
}

// ---------------------------------------------------------------- sky
vec3 skyBase(vec2 p) {
  float e = max(p.y - YH, 0.0);
  vec3 c = mix(vec3(2.05, 0.66, 0.30), vec3(1.72, 0.43, 0.27), smoothstep(0.0, 0.08, e));
  c = mix(c, vec3(1.30, 0.34, 0.38), smoothstep(0.06, 0.16, e));
  c = mix(c, vec3(0.50, 0.31, 0.60), smoothstep(0.13, 0.27, e));
  c = mix(c, vec3(0.25, 0.27, 0.74), smoothstep(0.24, 0.38, e));
  c = mix(c, vec3(0.15, 0.22, 0.68), smoothstep(0.36, 0.60, e));
  vec2 d = p - SUN;
  float r = length(d * vec2(0.55, 1.0));
  float r2 = length(d);
  // the sun's glow: broad gold along the horizon, a white-gold core
  c += vec3(1.0, 0.50, 0.16) * (0.55 * exp(-r * 3.2) + 0.9 * exp(-r2 * 13.0));
  c += vec3(1.0, 0.80, 0.55) * (1.6 * exp(-r2 * 45.0) + 3.5 * exp(-r2 * 140.0));
  return c;
}
// colour of sunlit morning mist and haze seen in direction p (forward scattering toward the sun)
vec3 mistCol(vec2 p) {
  vec2 d = (p - SUN) * vec2(0.55, 1.0);
  float w = exp(-length(d) * 2.6);
  vec3 c = mix(vec3(0.40, 0.42, 0.70), vec3(0.84, 0.50, 0.56), smoothstep(0.0, 0.5, w));
  c = mix(c, vec3(2.0, 0.78, 0.36), smoothstep(0.5, 1.0, w));
  return c + vec3(1.0, 0.75, 0.45) * 1.2 * exp(-length(p - SUN) * 12.0);
}

// soft sun rays: an angular pattern fanning out from the sun, drifting slowly
float rayPat(vec2 q) {
  vec2 d = q - SUN;
  float an = atan(d.y, d.x);
  float r = length(d);
  float fa = PX / max(r, 1e-3);
  float x = an * 11.0 + 0.5 * wav(1.0 / 200.0, 0.0);
  float n = 0.6 * g1(x + 3.0 + 0.4 * wav(1.0 / 150.0, 1.0));
  n += 0.4 * g1(x * 2.3 + 1.0 - 0.5 * wav(1.0 / 120.0, 2.0)) * smoothstep(0.3, 0.1, fa * 25.0);
  return smoothstep(-0.25, 0.65, n);
}
// sunrise clouds on a perspective cloud plane: long violet stratus bands with gold-lit edges
// just above the ridges, faint pink cirrus higher (soft behind the clock), and a field of
// pink-lit altocumulus overhead (it mirrors in the near paddies)
vec4 cloudsAt(vec2 p, float lod) {
  float e = p.y - YH;
  if (e < 0.022) return vec4(0.0);
  float z = 1.0 / e;
  float fz = PX * z * z;
  vec4 acc = vec4(0.0);
  float rs = length((p - SUN) * vec2(0.5, 1.0));
  float sunw = exp(-rs * 3.5);
  float lo = smoothstep(0.024, 0.045, e) * smoothstep(0.17, 0.08, e);
  if (lo > 0.0) {
    vec2 s = vec2(p.x * z * 0.10 - TM * (32.0 / TP), z * 0.55);
    float oct = clamp(log2(0.4 / (fz * 0.55)), 1.0, lod);
    float n = fbmP(s, 32.0, oct);
    float d = smoothstep(-0.06, 0.26, n) * lo * smoothstep(0.012, 0.05, length((p - SUN) * vec2(0.35, 1.0)));
    if (d > 0.0) {
      float n2 = fbmP(s + vec2(0.0, 0.25), 32.0, min(oct, 3.0));
      float lit = sat(0.45 + 3.0 * (n - n2));
      vec3 body = mix(vec3(0.62, 0.36, 0.56), vec3(0.95, 0.42, 0.42), sunw);
      vec3 rim = mix(vec3(1.6, 0.62, 0.50), vec3(3.2, 1.25, 0.50), sunw);
      vec3 c = mix(body, rim, lit * lit * smoothstep(0.3, 0.0, d - 0.25));
      acc = vec4(c, 1.0) * d * 0.55;
    }
  }
  float mid = smoothstep(0.10, 0.16, e) * smoothstep(0.34, 0.22, e);
  if (mid > 0.0) {
    vec2 s = vec2(p.x * z * 0.9 - TM * (24.0 / TP), z * 1.4);
    float oct = clamp(log2(0.4 / (fz * 1.4)), 1.0, min(lod, 5.0));
    float n = fbmP(vec2(s.x, s.y * 3.0), 24.0, oct);
    float d = smoothstep(0.08, 0.32, n) * mid * 0.30;
    if (d > 0.0) acc = over(acc, vec4(mix(vec3(0.85, 0.42, 0.55), vec3(1.4, 0.60, 0.50), sunw), 1.0) * d);
  }
  float hi = smoothstep(0.22, 0.38, e);
  if (hi > 0.0) {
    vec2 s = vec2(p.x * z * 1.5 - TM * (16.0 / TP), z * 3.0);
    float oct = clamp(log2(0.5 / (fz * 3.0)), 1.0, lod);
    vec2 wq = s * 0.5;
    vec2 wp = vec2(gnP(wq, 8.0), 0.35 * sin(wq.x * 1.5708 + wq.y * 2.3));
    vec2 ss = s + wp * 0.9;
    float n = fbmP(ss, 16.0, oct);
    float d = smoothstep(-0.04, 0.20, n + 0.14 * (hi - 1.0)) * hi;
    if (d > 0.0) {
      float n2 = fbmP(ss + vec2(0.0, 0.30), 16.0, min(oct, 2.0));
      float lit = sat(0.55 + (n - n2) * 2.8);
      vec3 c = mix(vec3(0.36, 0.30, 0.58), vec3(1.40, 0.48, 0.52), lit);
      acc = over(acc, vec4(c, 1.0) * d * 0.92);
    }
  }
  return acc;
}
// a far skein of birds crossing right to left every 200 s
float flock(vec2 p) {
  float t = mod(TM, 200.0);
  float u = t / 115.0;
  if (u > 1.0) return 0.0;
  vec2 c = vec2(mix(1.0, -1.05, u), 0.652 + 0.012 * sin(u * 5.0 + 1.0));
  if (abs(p.x - c.x) > 0.11 || abs(p.y - c.y) > 0.05) return 0.0;
  float m = 0.0;
  float S = 0.0034;
  for (int i = ZI; i < 9; i++) {
    float fi = float(i);
    float side = mod(fi, 2.0) * 2.0 - 1.0;
    float rank = floor((fi + 1.0) * 0.5);
    vec2 o = vec2(rank * 0.0105, side * rank * 0.0058 - rank * 0.0012)
           + 0.0018 * vec2(wav(0.031 + 0.007 * fi, fi), wav(0.043 + 0.009 * fi, fi * 2.0));
    vec2 l = (p - c - o) / S;
    if (dot(l, l) > 2.0) continue;
    float fl = wav(2.1 + 0.13 * fi, fi * 1.7);
    float ax = abs(l.x);
    float wy = (0.10 + 0.42 * fl) * ax - 0.30 * ax * ax;
    float th = 0.09 * (1.0 - 0.6 * ax) + 0.025;
    float k = AA / S;
    float wing = smoothstep(th + k, th - k, abs(l.y - wy)) * smoothstep(1.0 + k, 1.0 - k, ax);
    float body = smoothstep(1.0 + 2.0 * k, 1.0 - 2.0 * k, length(vec2(l.x / 0.16, l.y / 0.07)));
    m = max(m, max(wing, body));
  }
  return m;
}
vec4 skyLin(vec2 p) {
  vec3 c = skyBase(p);
  vec4 cl = cloudsAt(p, 6.0);
  c = c * (1.0 - cl.a) + cl.rgb;
  float r = length(p - SUN);
  // faint crepuscular rays fanning out above the far ridge
  if (r < 0.6 && p.y < 0.80) c += vec3(1.0, 0.55, 0.25) * 0.20 * rayPat(p) * exp(-r * 5.0) * smoothstep(0.80, 0.62, p.y);
  float disc = smoothstep(SUNR + AA, SUNR - AA, r);
  c = mix(c, vec3(1.0, 0.93, 0.78) * 28.0 * (0.82 + 0.18 * sqrt(sat(1.0 - sq(r / SUNR)))), disc);
  float b = flock(p);
  c = mix(c, vec3(0.20, 0.16, 0.22) + mistCol(p) * 0.25, b * 0.9);
  return vec4(c, 1.0);
}

// ---------------------------------------------------------------- far ridges
float farTop(int j, float x, float oct) {
  if (j == 0) return 0.601 + 0.010 * sin(x * 2.1 + 0.3) + 0.016 * exp(-sq((x + 0.42) / 0.25)) + 0.016 * (ridgeP(x * 2.6 + 1.3, oct) - 0.42);
  if (j == 1) return 0.579 + 0.016 * exp(-sq((x - 0.50) / 0.30)) + 0.009 * sin(x * 3.3 + 2.0) + 0.020 * (ridgeP(x * 3.4 + 7.7, oct) - 0.42);
  if (j == 2) return 0.556 + 0.020 * exp(-sq((x + 0.62) / 0.25)) + 0.010 * sin(x * 2.7 + 4.0) + 0.022 * (ridgeP(x * 4.6 + 3.3, oct) - 0.42);
  return 0.531 + 0.016 * exp(-sq((x - 0.12) / 0.30)) + 0.009 * sin(x * 3.9 + 1.0) + 0.024 * (ridgeP(x * 6.1 + 9.1, oct) - 0.42);
}
// rounded tree crowns along a skyline: extra height (screen units) for crown size cs
float crownLine(float x, float cs, float sd) {
  float u = x / cs;
  float i = floor(u), f = fract(u);
  float h = 0.0;
  for (int k = -1; k <= 1; k++) {
    float fk = float(k);
    vec2 r = h22(vec2(i + fk, sd));
    float d = f - (fk + 0.5 + (r.x - 0.5) * 0.6);
    float rad = 0.55 + 0.35 * r.y;
    float t = rad * rad - d * d;
    if (t > 0.0) h = max(h, (0.25 + 0.5 * r.y) + sqrt(t) * 0.8);
  }
  return h * cs;
}
vec4 farLin(vec2 p) {
  vec2 q = p + u_par * (0.08 * PK);
  if (q.y > 0.64) return vec4(0.0);
  vec4 acc = vec4(0.0);
  float sunx = exp(-abs(q.x - SUN.x) * 3.0);
  vec3 hz = mistCol(q);
  // nearest ridge first; a ridge entirely below this pixel is skipped
  for (int j = 3; j >= 0; j--) {
    float fj = float(j);
    if (q.y > (j == 0 ? 0.640 : (j == 1 ? 0.618 : (j == 2 ? 0.601 : 0.573)))) continue;
    float oct = clamp(log2(0.45 / ((2.6 + fj * 1.2) * PX)), 2.0, 6.5);
    float top0 = farTop(j, q.x, oct);
    float top = top0 + (j > 0 ? crownLine(q.x, 0.0010 + 0.0006 * fj, fj * 7.0) : 0.0);
    float a = smoothstep(AA, -AA, q.y - top);
    if (a <= 0.0) continue;
    float d = max(top0 - q.y, 0.0);
    // forested spurs running down from the crest
    float sp = vn(vec2(q.x * (40.0 + 20.0 * fj) + d * 18.0, d * 60.0 + fj * 5.0)) * 0.6 + vn(vec2(q.x * 150.0, d * 120.0 + fj)) * 0.4;
    vec3 dark = vec3(0.075, 0.085, 0.15) * (0.85 + 0.3 * sp);
    vec3 c = mix(dark, hz, mix(0.72, 0.30, fj / 3.0));
    // mist pooled in the valley at the foot of each ridge
    c = mix(c, hz * 1.04, smoothstep(0.003, 0.040, d) * mix(0.85, 0.7, fj / 3.0));
    // backlit crest: a thin golden rim, strongest near the sun
    c += vec3(1.0, 0.55, 0.22) * 1.3 * exp(-d / (0.0007 + 0.0003 * fj)) * (0.03 + sunx * sunx) * (1.0 - 0.2 * fj);
    acc += (1.0 - acc.a) * vec4(c, 1.0) * a;
    if (acc.a > 0.995) break;
  }
  return acc;
}

// ---------------------------------------------------------------- valley mist (in front of the far ridges)
vec4 vmistLin(vec2 p) {
  vec2 q = p + u_par * (0.16 * PK);
  if (q.y > 0.56 || q.y < 0.38) return vec4(0.0);
  float dr = TM * (8.0 / TP);
  float br = wav(1.0 / 150.0, 0.7);
  float top = 0.523 + 0.006 * br + 0.020 * fbmP(vec2(q.x * 3.0 - dr, 1.3), 8.0, 4.0) + 0.006 * sin(q.x * 5.0 + 1.0);
  float den = smoothstep(top + 0.004, top - 0.026, q.y);
  if (den <= 0.0 && q.y > top + 0.03) return vec4(0.0);
  float tx = fbmP(vec2(q.x * 7.0 - dr * 2.0, q.y * 30.0), 16.0, 4.0);
  den *= 0.62 + 0.38 * smoothstep(-0.3, 0.3, tx) + 0.08 * br;
  float lit = sat(0.6 + 2.0 * (tx - fbmP(vec2(q.x * 7.0 - dr * 2.0, q.y * 30.0 + 0.5), 16.0, 2.0)));
  float ray = rayPat(q) * exp(-length((q - SUN) * vec2(0.5, 1.0)) * 3.0);
  vec3 c = mistCol(q) * (0.94 + 0.12 * lit + 0.25 * ray);
  return vec4(c, 1.0) * sat(sat(den) * 0.82 + 0.10 * ray);
}

// ---------------------------------------------------------------- terraced mountains
// The mountains across the valley are heightfields (height above the valley floor, m),
// ray-marched with geometric steps and refined by bisection; the farmhouse knoll is a
// paraboloid hit in closed form.
// crest line of the mountain: its distance and height (above the valley floor) at X
float mainZr(float X) { return 700.0 + 80.0 * sin(X * 0.0023 + 1.3) + 40.0 * sin(X * 0.0061 + 0.4); }
float mainHr(float X) {
  float w = sin(X * 0.0062 + 1.7) * 0.6 + sin(X * 0.0137 + 0.4) * 0.4;
  float r = 1.0 - sqrt(w * w + 0.03);
  return 70.0 + 16.0 * sin(X * 0.0029 + 0.9) + 9.0 * sin(X * 0.0071 + 2.2) + 4.0 * sin(X * 0.031 + 1.0) + 26.0 * r * r;
}
float mainT(vec2 W) {
  float X = W.x, Z = W.y;
  float zr = mainZr(X);
  float hr = mainHr(X);
  float u = (Z - zr) / 300.0;
  float pr = u < 0.0 ? 1.0 / (1.0 + 1.5 * u * u) : exp(-2.5 * u * u);
  float t = hr * pr - 160.0 * smoothstep(0.18, 0.55, u);
  // spurs and gullies running down toward the valley
  float r = 1.0 - abs(gn(vec2(X / 90.0, Z / 200.0)) * 1.7);
  t += pr * (1.0 - pr) * 4.0 * 32.0 * (r * r - 0.42);
  // foothills in front
  t += 50.0 * exp(-sq((X + 170.0) / 150.0) - sq((Z - 400.0) / 105.0));
  t += 38.0 * exp(-sq((X - 120.0) / 120.0) - sq((Z - 430.0) / 90.0));
  return t;
}
// an upper bound of the mountain's height at depth z, for any X (cheap, noise-free)
float mainEnv(float z) {
  float u = max(580.0 - z, 0.0) / 300.0;
  float pr = 1.0 / (1.0 + 1.5 * u * u);
  return 118.0 * pr + 24.0 * min(4.0 * pr * (1.0 - pr) + 0.25, 1.0) + 50.0 * exp(-sq((z - 400.0) / 105.0)) + 38.0 * exp(-sq((z - 430.0) / 90.0)) + 2.0;
}
// march the view ray through q over the mountain: (hit depth or -1, min clearance in screen units,
// depth there). The ray first strides over the noise-free envelope; then steps scale with the
// clearance (a Lipschitz bound on the slope), so rays high above the ground stride and rays
// skimming a crest creep; bisection plus a secant step find the crossing.
vec3 marchT(vec2 q) {
  float D = YH - q.y;
  float z1 = min(1010.0, 150.0 / max(D, 1e-3) + 5.0);
  float z = 160.0;
  for (int i = 0; i < 10; i++) {
    float ce = 150.0 - D * z - mainEnv(z);
    if (ce <= 0.5) break;
    z += ce / (D + 1.1);
    if (z >= z1) return vec3(-1.0, 1.0, z1);
  }
  float zp = z, cp = 1e9, minc = 1e9, zm = z;
  for (int i = ZI; i < 48; i++) {
    float c = 150.0 - D * z - mainT(vec2(q.x * z, z));
    if (c < 0.0) {
      float a = zp, b = z, ca = cp, cb = c;
      for (int j = 0; j < 2; j++) {
        float m = 0.5 * (a + b);
        float cm = 150.0 - D * m - mainT(vec2(q.x * m, m));
        if (cm < 0.0) { b = m; cb = cm; } else { a = m; ca = cm; }
      }
      float zh = ca > 1e8 ? b : a + (b - a) * ca / max(ca - cb, 1e-4);
      return vec3(zh, min(minc, 0.0), zm);
    }
    float cs = c / z;
    if (cs < minc) { minc = cs; zm = z; }
    if (z >= z1) break;
    zp = z; cp = c;
    z = min(z + max(c / (D + 0.7), z * 0.035), z1);
  }
  // refine the grazing point (golden section) so skylines stay crisp
  if (minc < 12.0 / zm + 3.0 * AA) {
    float a = zm * 0.95, b = zm * 1.05;
    float m1 = b - 0.618 * (b - a), m2 = a + 0.618 * (b - a);
    float c1 = (150.0 - D * m1 - mainT(vec2(q.x * m1, m1))) / m1;
    float c2 = (150.0 - D * m2 - mainT(vec2(q.x * m2, m2))) / m2;
    for (int j = 0; j < 4; j++) {
      if (c1 < c2) { b = m2; m2 = m1; c2 = c1; m1 = b - 0.618 * (b - a); c1 = (150.0 - D * m1 - mainT(vec2(q.x * m1, m1))) / m1; }
      else { a = m1; m1 = m2; c1 = c2; m2 = a + 0.618 * (b - a); c2 = (150.0 - D * m2 - mainT(vec2(q.x * m2, m2))) / m2; }
    }
    if (c1 < c2) { zm = m1; minc = min(minc, c1); } else { zm = m2; minc = min(minc, c2); }
  }
  return vec3(-1.0, minc, zm);
}
const vec4 MK = vec4(100.0, 165.0, -44.0, 1.0 / 150.0);   // the farmhouse knoll (X, Z, summit Y, 1/R)
// nearest hit of the view ray through q with the knoll: (depth, signed screen distance to its skyline)
vec2 moundHit(vec2 q, vec4 m) {
  float D = YH - q.y;
  float iR = m.w;
  float A = (q.x * q.x + 1.0) * iR;
  float B = -(2.0 * (q.x * m.x + m.y) * iR + D);
  float C = (m.x * m.x + m.y * m.y) * iR - m.z;
  float disc = B * B - 4.0 * A * C;
  float Z = (-B - sqrt(max(disc, 0.0))) / (2.0 * A);
  vec2 gd = vec2(2.0 * B * (-2.0 * m.x * iR) - 4.0 * C * (2.0 * q.x * iR), 2.0 * B);
  return vec2(Z, disc / max(length(gd), 1e-9));
}
// canopy height (m) along a forested skyline: crowns of two sizes, a few emergents
float domeLine(float X, float cw, float sd) {
  float u = X / cw;
  float i = floor(u), f = fract(u);
  float h = 0.0;
  for (int k = -1; k <= 1; k++) {
    vec4 r = h42(vec2(i + float(k), sd));
    float d = f - (float(k) + 0.5 + (r.x - 0.5) * 0.8);
    float rad = 0.40 + 0.45 * r.y;
    float t = rad * rad - d * d;
    if (t > 0.0) h = max(h, (0.25 + 0.75 * r.z * r.z) + sqrt(t) * (0.55 + 0.3 * r.w));
  }
  return h * cw;
}
float crownTopM(float X, float sd, float cw) {
  float h = max(domeLine(X, cw, sd), 0.85 * domeLine(X, cw * 0.55, sd + 13.0));
  return h * (0.75 + 0.5 * n1(X / (cw * 6.0) + sd));
}
// forest canopy: crowded rounded crowns painted top row first (lower crowns are nearer),
// each a lobed dome lit from behind: dark body, skylit top, warm rim toward the sun
vec3 canopyC(vec2 q, float Z, float sd, float cw) {
  float cs = cw / Z;
  vec2 u = q / cs;
  float fpc = PX / cs;
  vec3 lt = AMBB * 1.1 + AMBU * 0.45;
  vec3 avg = vec3(0.022, 0.038, 0.024) * lt;
  if (fpc > 0.7) return avg;
  vec3 col = vec3(0.008, 0.014, 0.012) * lt;
  vec2 ci = floor(u), cf = fract(u);
  for (int j = 1; j >= -1; j--) {
    for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j));
      vec4 h = h42(ci + o + sd);
      vec2 d = cf - (o + 0.5 + (h.xy - 0.5) * 0.7);
      float r = 0.50 + 0.30 * h.z;
      float lob = vn(d * 6.0 / r + h.zw * 30.0);
      float rr = r * (0.88 + 0.24 * lob);
      float dd = length(d);
      float m = smoothstep(rr + fpc, rr - fpc, dd);
      if (m <= 0.0) continue;
      vec2 n = d / r;
      float leaf = fpc < 0.5 ? vn(u * 7.0 + h.zw * 40.0) * smoothstep(0.5, 0.15, fpc) : 0.0;
      float top = sat(0.5 + 0.5 * n.y + 0.35 * (lob - 0.5));
      float rim = smoothstep(0.6, 1.0, dd / rr) * sat(dot(n, vec2(0.35, 0.94)) * 1.4);
      vec3 alb = mix(vec3(0.020, 0.040, 0.024), vec3(0.040, 0.058, 0.026), h.w) * (0.75 + 0.5 * leaf);
      vec3 c = alb * lt * (0.45 + 0.85 * top) + vec3(0.10, 0.075, 0.026) * rim * (0.6 + 0.6 * leaf);
      col = mix(col, c, m);
    }
  }
  return mix(col, avg, smoothstep(0.35, 0.7, fpc));
}
// irregularity of the terrace lines (m) with its gradient (per m)
vec3 contourB(vec2 W, float sc, float amp, float sd) {
  vec2 s = W / sc + sd;
  vec3 n = gnd(s);
  vec3 n2 = vnd(RF * s * 2.1 + 3.7);
  n2.yz = (n2.yz * RF) * 2.1;
  vec3 r = n + 0.25 * n2;
  return vec3(r.x * amp, r.yz * (amp / sc));
}
// cat's-paws: patches of breeze ripple drifting across the paddies (W in m)
float pawF(vec2 W) {
  float d = TM * (32.0 / TP);
  float n = 0.65 * vnP(vec2(W.x / 36.0 - d, W.y / 24.0), 32.0) + 0.35 * vnP(vec2(W.x / 15.0 - 3.0 * d, W.y / 10.0 + 4.1), 96.0);
  float gust = 0.6 + 0.4 * wav(1.0 / 75.0, 0.3);
  return smoothstep(0.58, 0.86, n * (0.86 + 0.24 * gust));
}
// artistic Fresnel for paddy water seen at view depression D
float fresW(float D) {
  float ct = D / sqrt(1.0 + D * D);
  float f = 0.02 + 0.98 * pow(1.0 - ct, 5.0);
  return 0.36 + 0.60 * pow(f, 0.5);
}
// what a paddy mirrors around the mirror point m; sig = spread of reflected directions
// from wind ripples (screen units), tw = glitter twinkle. Distant terraces (lod 0) mirror
// the sky gradient only: their thin slivers cannot carry cloud detail.
vec3 mirrorSky(vec2 m, float sig, float lod, float tw) {
  vec3 c = skyBase(m);
  if (lod > 0.5) {
    vec4 cl = cloudsAt(m, lod) * (1.0 - 0.6 * sat(sig * 10.0));
    c = c * (1.0 - cl.a) + cl.rgb;
  }
  vec2 d = (m - SUN) * vec2(1.0, 0.8);
  float s2 = sig * sig + SUNR * SUNR;
  c += vec3(1.0, 0.86, 0.62) * 18.0 * exp(-dot(d, d) / (2.0 * s2)) * (SUNR * SUNR / s2) * tw;
  return c;
}
// A terraced hillside seen across the valley. Terrace edges are contours of the hillside
// height plus line irregularity; the steps are spaced unevenly. A 1-D ray-vs-staircase test
// in the local slope frame gives the visible share of tread (water), riser and bund for the
// view angle (biased a little toward water, as from a higher vantage), box-filtered over
// the pixel footprint.
//   gr: hillside gradient (dY/dX, dY/dZ), dh: riser (m), wb: bund width (m), forest: canopy share
vec3 terraceCol(vec2 q, float Z, vec2 gr, float dh, float wb, float bsc, float bamp, float sd, float forest, float cwm) {
  if (forest > 0.999) return canopyC(q, Z, sd * 5.0, cwm);
  float D = YH - q.y;
  vec2 W = vec2(q.x * Z, Z);
  float Y = -D * Z;
  vec3 bb = contourB(W, bsc, bamp, sd);
  float F0 = (Y - YF + bb.x) / dh;
  // uneven spacing: a monotone warp of the step index (its slope widens or narrows the steps)
  float wa = F0 * 0.41 + sd * 7.0;
  float wi = floor(wa), wf = fract(wa);
  float h0 = h11(wi), h1 = h11(wi + 1.0);
  float F = F0 + 0.74 * (mix(h0, h1, wf * wf * (3.0 - 2.0 * wf)) - 0.5);
  float dWarp = 1.0 + 0.74 * 0.41 * (h1 - h0) * 6.0 * wf * (1.0 - wf);
  // neighbouring pixels hit the local tangent plane: their phase change is the footprint
  float den0 = Y - gr.x * W.x - gr.y * W.y;
  float Zx = den0 / min(-D - gr.x * (q.x + PX) - gr.y, -1e-3);
  float Zy = den0 / min(-(D - PX) - gr.x * q.x - gr.y, -1e-3);
  vec2 Wx = vec2((q.x + PX) * Zx, Zx), Wy = vec2(q.x * Zy, Zy);
  float dFx = (-D * Zx - Y + dot(bb.yz, Wx - W)) / dh;
  float dFy = (-(D - PX) * Zy - Y + dot(bb.yz, Wy - W)) / dh;
  float fph = clamp((abs(dFx) + abs(dFy)) * dWarp, 1e-4, 8.0);   // steps per pixel
  // band limiting: per-terrace and per-paddy variation fades out first (from ~8 px per step),
  // then the stripes themselves crossfade to their area average (fully below ~2 px per step);
  // the box filter is a little wider than a pixel to tame its side lobes
  float vf = 1.0 - smoothstep(0.12, 0.30, fph);
  float lim = smoothstep(0.24, 0.50, fph);
  float fw = fph * 1.35;
  vec2 G = gr + bb.yz;
  float g = max(length(G), 1e-4);
  vec2 e = G / g;
  float sA = g * (q.x * e.x + e.y);
  float tau = (D + 0.03) / (D + 0.03 + 0.65 * max(sA, 0.0));
  float k = floor(F), ph = F - k;
  vec4 tk = vf > 0.0 ? h42(vec2(k, sd * 1.7 + 0.3)) : vec4(0.5);   // each terrace's own character
  float bwv = mix(1.0, 0.45 + 1.1 * tk.x, vf);            // irregular bund widths
  float hb = dh * 0.30;
  float bT = tau * min((wb * g / dh + 0.06) * bwv, 0.45);
  float bR = min(0.45 * (1.0 + hb / dh) * (1.0 - tau), 0.5 * (tau - bT));
  float bF = (1.0 - tau) * hb / (dh + hb);
  // paddies along each terrace, split by short cross-bunds across the terrace
  float fpm = Z * PX;
  vec4 pv = vec4(0.5);
  float div = 0.0;
  if (vf > 0.0) {
    float sgL = 22.0 + 12.0 * h11(k * 0.73 + sd);
    float ax = smoothstep(0.35, 0.65, abs(e.y) / (abs(e.x) + abs(e.y) + 1e-4));
    float sx = mix(W.y, W.x, ax) / sgL + h11(k * 1.37 + sd) * 7.0;
    pv = h42(vec2(k, floor(sx)) + sd * 3.0);
    div = lineC((0.5 - abs(fract(sx) - 0.5)) * sgL, wb * 0.30, fpm) * step(0.3, pv.z) * vf;
  }
  // water: the sky mirrored, ruffled by cat's-paws
  float paw = pawF(W);
  float sig = 0.002 + 0.03 * paw;
  float tw = mix(1.0, 0.3 + 8.0 * pow(h12(floor(W * 0.6) + floor(TM * 3.0)), 6.0), sat(paw * 3.0 + 0.3) * smoothstep(1.5, 0.4, fpm));
  vec3 sky = mirrorSky(vec2(q.x, YH + D), sig, 0.0, tw);
  float fr = fresW(D);
  vec3 mud = vec3(0.040, 0.036, 0.028) * AMBU;
  vec3 wat = mix(mud, sky, fr);
  // terrace by terrace and paddy by paddy: brightness, planted green, muddy, or not yet flooded;
  // planting runs in broad patches
  float region = smoothstep(0.35, 0.75, vn(W / 170.0 + sd));
  float plant = mix(0.30 + 0.25 * region, smoothstep(0.55 - 0.35 * region, 0.98, pv.x), vf);
  vec3 seedC = vec3(0.06, 0.11, 0.028) * (AMBU * 1.1 + SUNC * 0.35);
  wat *= mix(1.0, (0.80 + 0.30 * pv.w) * (0.84 + 0.32 * tk.y), vf);
  // groups of neighbouring terraces flooded or planted alike: smooth noise along the step index
  // at 3 and 12 terraces, each kept only where it spans enough pixels (so it never aliases);
  // it keeps distant slopes striated along their contours after the single steps blur away
  float g3 = (n1(F / 3.0 + sd * 13.0) - 0.5) * smoothstep(2.5, 6.0, 3.0 / fph);
  float g12 = (n1(F / 12.0 + sd * 29.0) - 0.5) * smoothstep(2.5, 6.0, 12.0 / fph);
  float gv = 0.6 * g3 + 0.8 * g12;
  wat *= 1.0 + 0.75 * gv;
  plant = sat(plant + 0.55 * (n1(F / 5.0 + sd * 7.0) - 0.5) * smoothstep(2.5, 6.0, 5.0 / fph));
  wat = mix(wat, seedC, plant * 0.48);
  wat = mix(wat, mud * 2.2 + sky * 0.16, step(pv.y, 0.07) * 0.55 * vf);
  vec3 dryC = mix(vec3(0.055, 0.075, 0.030), vec3(0.085, 0.070, 0.048), tk.z) * (AMBU * 0.9 + SUNC * 0.4);
  wat = mix(wat, dryC, step(0.93, pv.y) * 0.85 * vf);
  // risers and bunds: grassy earth, backlit; skylight from behind the viewer, sun on side-facing walls
  float sunW = max(-e.x * SUNW.x - e.y * SUNW.z, 0.0);
  vec3 wallL = AMBB * 0.75 + AMBU * 0.2 + SUNC * 2.4 * sunW;
  float wn = mix(0.5, vn(vec2(W.x * 0.3 + k * 3.1, k * 0.37)), vf);
  vec3 wallA = mix(vec3(0.030, 0.050, 0.022), vec3(0.070, 0.054, 0.038), smoothstep(0.55, 0.9, wn) * 0.7);
  vec3 wall = wallA * wallL;
  vec3 topC = vec3(0.045, 0.075, 0.026) * (AMBU * 0.9 + SUNC * 0.5);
  vec3 rimC = vec3(0.075, 0.075, 0.028) * (AMBU * 0.6 + SUNC * 1.4);
  vec3 rwall = mix(wall * 0.85, sky * 0.3, 0.25);
  // the backlit grass along each bund lip catches the low sun
  float lWat = max(tau - bR - bT, 0.0), lWall = max(1.0 - tau - bF, 0.0), lRim = bT * 0.35;
  vec3 avg = wat * lWat + rwall * bR + wall * lWall + topC * (bT + bF - lRim) + rimC * lRim;
  vec3 col = avg;
  if (lim < 1.0) {
    float wTop = bandW(ph, fw, 0.0, bT) + bandW(ph, fw, 1.0 - bF, 1.0);
    float wWat = bandW(ph, fw, bT, tau - bR);
    float wRef = bandW(ph, fw, tau - bR, tau);
    float wWall = max(1.0 - wTop - wWat - wRef, 0.0);
    float wRim = bandW(ph, fw, 0.0, lRim);
    vec3 st = wat * wWat + rwall * wRef + wall * wWall + topC * (wTop - wRim) + rimC * wRim;
    st = mix(st, topC, div * (wWat + wRef));
    col = mix(st, avg, lim);
  }
  if (forest > 0.0) col = mix(col, canopyC(q, Z, sd * 5.0, cwm), forest);
  return col;
}
// the terraced ridges between the mountain and the far hills: three ridge lines, each a crest
// (summits and saddles) with a planar terraced face falling toward the viewer, hit in closed form;
// painted front to back, forest on the crests, mist pooled at their feet
vec4 midLin(vec2 p) {
  vec2 q = p + u_par * (0.30 * PK);
  if (q.y > 0.575 || q.y < 0.36) return vec4(0.0);
  float D = YH - q.y;
  vec4 acc = vec4(0.0);
  for (int i = ZI; i < 3; i++) {
    float fi = float(i);
    float z0 = i == 0 ? 1300.0 : (i == 1 ? 1780.0 : 2350.0);
    float zw = i == 0 ? 110.0 : (i == 1 ? 160.0 : 200.0);
    float h0 = i == 0 ? 50.0 : (i == 1 ? 72.0 : 92.0);
    float sd = 1.0 + 3.0 * fi;
    float X = q.x * z0;
    float zr = z0 + zw * sin(X * 0.0011 + sd) + 0.4 * zw * sin(X * 0.0029 + sd * 2.0);
    X = q.x * zr;
    float oct = clamp(log2(0.4 / (0.0021 * zr * PX)), 3.0, 5.0);
    float hr = h0 + 0.25 * h0 * sin(X * 0.0016 + sd * 3.0) + 0.5 * h0 * (ridgeP(X * 0.0021 + sd * 5.0, oct) - 0.42);
    float yc = YH + (hr - 150.0) / zr;
    float ht = q.y > yc - AA ? crownTopM(X, 60.0 + sd, 8.0) * smoothstep(0.0, 0.3, hr / h0 - 0.75) : 0.0;
    float a = smoothstep(AA, -AA, q.y - yc - ht / zr);
    if (a <= 0.0) continue;
    vec3 col;
    float s = 0.30 + 0.10 * sin(X * 0.004 + sd);
    float w = zr * max(D - (150.0 - hr) / zr, 0.0) / (D + s);
    float Z = zr - w;
    float H = hr - s * w;
    if (q.y > yc) col = canopyC(q, zr, 60.0 + sd, 6.0) * 0.9;
    else {
      float fl = hr - 22.0 - 6.0 * g1(X / 80.0 + sd);
      float forest = smoothstep(fl - 2.0, fl + 2.0, H);
      col = terraceCol(q, Z, vec2(0.0, s), 3.2, 2.2, 150.0, 14.0, 8.3 + sd, forest, 6.0);
    }
    float hz = 1.0 - exp(-Z / 2200.0);
    float low = exp(-max(H, 0.0) / 24.0);
    col = mix(col, mistCol(q), sat(hz + low * 0.85 * (1.0 - hz)));
    acc += (1.0 - acc.a) * vec4(col, 1.0) * a;
    if (acc.a > 0.995) break;
  }
  return acc;
}
vec4 terrainLin(vec2 p) {
  vec2 q = p + u_par * (0.48 * PK);
  if (q.y > 0.53) return vec4(0.0);
  vec3 mh = marchT(q);
  float D = YH - q.y;
  if (mh.x < 0.0) {
    // forest crowns along the skyline: the ray skims the crest within a crown's height
    float Zg = mh.z;
    vec2 Wg = vec2(q.x * Zg, Zg);
    float tc = mainHr(Wg.x);
    float fw = smoothstep(tc - 26.0, tc - 14.0, mainT(Wg));
    float crown = smoothstep(AA, -AA, mh.y - crownTopM(Wg.x, 3.0, 5.0) * max(fw, 0.35) / Zg);
    if (crown <= 0.0) return vec4(0.0);
    vec3 cc = canopyC(q, Zg, 3.0, 3.5) * 0.9;
    return vec4(mix(cc, mistCol(q), 1.0 - exp(-Zg / 5000.0)), 1.0) * crown;
  }
  float Z = mh.x;
  vec2 W = vec2(q.x * Z, Z);
  float t1 = mainT(W);
  vec2 gr = vec2(mainT(W + vec2(2.0, 0.0)) - t1, mainT(W + vec2(0.0, 2.0)) - t1) * 0.5;
  // one Newton step on the local tangent plane makes the hit exact, so the terrace phase
  // does not jump where the march's step sequence changes
  Z -= (150.0 - D * Z - t1) / min(-D - gr.x * q.x - gr.y, -0.02);
  W = vec2(q.x * Z, Z);
  float t0 = 150.0 - D * Z;
  // forest on the crest and down the deepest gullies
  float tc = mainHr(W.x);
  float fl = tc - 20.0 + 6.0 * g1(W.x / 60.0) + 3.0 * g1(W.x / 17.0);
  float forest = smoothstep(fl - 2.0, fl + 2.0, t0);
  float r = 1.0 - abs(gn(vec2(W.x / 90.0, W.y / 200.0)) * 1.7);
  forest = max(forest, smoothstep(0.40, 0.22, r) * smoothstep(6.0, 22.0, t0) * smoothstep(tc * 0.85, tc * 0.45, t0));
  vec3 col = terraceCol(q, Z, gr, 1.5, 0.9, 46.0, 7.0, 1.7, forest, 3.5);
  // aerial perspective and mist lying low in the valley
  float hz = 1.0 - exp(-Z / 5000.0);
  float low = exp(-max(t0, 0.0) / 20.0);
  col = mix(col, mistCol(q), sat(hz + low * 0.8 * (1.0 - hz)));
  return vec4(col, 1.0);
}
// the farmhouse knoll: a small terraced paraboloid hill with a grove on top
vec4 knollGround(vec2 q) {
  if (q.x < 0.05 || q.y < 0.0 || q.y > 0.36) return vec4(0.0);
  vec2 h = moundHit(q, MK);
  float A = (q.x * q.x + 1.0) * MK.w;
  float C = (MK.x * MK.x + MK.y * MK.y) * MK.w - MK.z;
  float Zs = sqrt(C / A);
  float ys = YH - (2.0 * sqrt(A * C) - 2.0 * (q.x * MK.x + MK.y) * MK.w);
  float cov = smoothstep(-AA, AA, h.y);
  float crown = 0.0;
  if (q.y > ys - 2.0 * AA) crown = smoothstep(AA, -AA, q.y - ys - crownTopM(q.x * Zs, 77.0, 4.5) / Zs) * smoothstep(-48.5, -46.0, (ys - YH) * Zs);
  if (cov <= 0.0 && crown <= 0.0) return vec4(0.0);
  vec4 res = vec4(0.0);
  if (cov > 0.0) {
    float Z = h.x;
    vec2 W = vec2(q.x * Z, Z);
    float Y = -(YH - q.y) * Z;
    vec2 gr = vec2(-2.0 * (W.x - MK.x), -2.0 * (W.y - MK.y)) * MK.w;
    // a grove only on the very summit
    float forest = smoothstep(MK.z - 3.2, MK.z - 2.2, Y + 1.0 * g1(W.x * 0.3));
    // trodden yards of earth and grass around the houses, with ragged edges
    float yd = min(min(length(W - vec2(77.0, 157.0)), length(W - vec2(69.0, 150.0)) + 1.5), length(W - vec2(90.0, 170.0)) + 0.5);
    yd += 1.6 * (vn(W * 0.35) - 0.5) + 0.5 * (vn(W * 1.3) - 0.5);
    float yard = smoothstep(6.6 + 0.6 * Z * PX, 6.6 - 0.6 * Z * PX, yd);
    forest *= 1.0 - yard;
    vec3 col = terraceCol(q, Z, gr, 0.9, 0.5, 20.0, 1.6, 4.4, forest, 4.2);
    float gy = vn(W * 0.9) * 0.6 + vn(W * 3.7) * 0.4;
    vec3 yc = mix(vec3(0.040, 0.058, 0.024), vec3(0.080, 0.062, 0.044), smoothstep(0.35, 0.7, gy)) * (AMBU * 0.9 + SUNC * 0.3);
    col = mix(col, yc, yard);
    col = mix(col, mistCol(q), 0.06 + 0.6 * exp(-(Y - YF) / 18.0));
    res = vec4(col, 1.0) * cov;
  }
  if (crown > 0.0) res = over(res, vec4(canopyC(q, Zs, 77.0, 4.2), 1.0) * crown);
  return res;
}

// ---------------------------------------------------------------- drifting mist and rays
vec4 dmistLin(vec2 p) {
  vec2 q = p + u_par * (0.60 * PK);
  if (q.y > 0.50 || q.y < 0.10) return vec4(0.0);
  float dr = TM * (8.0 / TP);
  float br = wav(1.0 / 100.0, 2.1);
  float den = 0.0;
  // fog bank lying in the valley at the foot of the terraced mountain; it breathes slowly
  if (q.y < 0.335) {
    float top = 0.292 + 0.026 * fbmP(vec2(q.x * 2.0 - dr, 0.5), 8.0, 3.0) + 0.008 * br - 0.03 * smoothstep(0.2, 0.8, q.x);
    float d1 = smoothstep(top + 0.008, top - 0.045, q.y);
    if (d1 > 0.0) d1 *= 0.40 + 0.50 * smoothstep(-0.35, 0.35, fbmP(vec2(q.x * 5.0 - dr * 2.0, q.y * 13.0), 16.0, 4.0));
    den = d1;
  }
  // wisps drifting along the terraced slopes, each band at its own pace
  float yb2 = q.y - 0.355 - 0.025 * sin(q.x * 3.0 + 1.0);
  if (abs(yb2) < 0.085) {
    float wy = fbmP(vec2(q.x * 3.2 - dr * 3.0, q.y * 8.0 + 2.0), 24.0, 4.0);
    float d2 = smoothstep(0.05, 0.42, wy) * exp(-sq(yb2 / 0.035)) * (0.42 + 0.18 * wav(1.0 / 60.0, 0.4));
    den = den + d2 - den * d2;
  }
  float yb3 = q.y - 0.43 - 0.02 * sin(q.x * 2.0 + 4.0);
  if (abs(yb3) < 0.07) {
    float wy3 = fbmP(vec2(q.x * 2.4 + dr * 2.0, q.y * 7.0 + 9.0), 16.0, 4.0);
    float d3 = smoothstep(0.10, 0.48, wy3) * exp(-sq(yb3 / 0.028)) * 0.34;
    den = den + d3 - den * d3;
  }
  // sun rays through the mist, fanning down from the sun
  float rdist = length((q - SUN) * vec2(0.6, 1.0));
  float ray = 0.0;
  if (q.y > 0.18) ray = rayPat(q) * exp(-rdist * 2.0) * smoothstep(0.50, 0.30, q.y);
  vec3 c = mistCol(q) * (0.94 + 0.35 * ray);
  float a = sat(den) * (0.85 + 0.25 * ray) + 0.20 * ray * (1.0 - sat(den));
  return vec4(c, 1.0) * sat(a);
}

// ---------------------------------------------------------------- farmhouse knoll
// a stilt house under a tall hipped thatch roof (l in metres, ground at y = 0)
vec4 house(vec2 l, float sz, float fpm, float sd) {
  vec4 acc = vec4(0.0);
  vec2 s = l / sz;
  float f = fpm / sz;
  if (abs(s.x) > 3.0 || s.y < -0.2 || s.y > 6.9) return acc;
  vec3 woodL = AMBB * 0.9 + AMBU * 0.3;
  // stilts and the ladder
  float post = 1e9;
  for (int i = 0; i < 4; i++) {
    float px = i == 0 ? -1.55 : (i == 1 ? 1.55 : (i == 2 ? -0.8 : 0.8));
    post = min(post, abs(s.x - px) - (i < 2 ? 0.11 : 0.085));
  }
  post = max(post, s.y - 2.1);
  float pm = smoothstep(f, -f, post) * step(-0.1, s.y);
  acc = over(acc, vec4(vec3(0.065, 0.048, 0.034) * woodL, 1.0) * pm);
  float rail = min(abs(s.x - 0.30 - 0.20 * s.y) - 0.035, abs(s.x - 0.80 - 0.20 * s.y) - 0.035);
  float rung = max(abs(fract(s.y * 2.6) - 0.5) / 2.6 - 0.022, max(0.30 + 0.20 * s.y - s.x, s.x - 0.80 - 0.20 * s.y));
  float ld = max(min(rail, rung), max(s.y - 2.05, -s.y));
  acc = over(acc, vec4(vec3(0.10, 0.075, 0.05) * woodL, 1.0) * smoothstep(f, -f, ld));
  // the raised room: dark planks
  float box = max(abs(s.x) - 1.75, abs(s.y - 2.62) - 0.58);
  float bm = smoothstep(f, -f, box);
  float plank = smoothstep(0.08, 0.0, abs(fract(s.x * 2.6) - 0.5) - 0.42) * smoothstep(0.6, 0.2, f * 2.6);
  vec3 wc = vec3(0.085, 0.060, 0.042) * (0.85 + 0.25 * vn(s * vec2(3.0, 9.0) + sd)) * (1.0 - 0.35 * plank) * woodL;
  wc *= 1.0 - 0.5 * smoothstep(0.25, 0.0, abs(s.x + 0.6) - 0.28) * step(abs(s.y - 2.55), 0.35);   // a dark doorway
  acc = over(acc, vec4(wc, 1.0) * bm);
  // the roof: tall hipped thatch, ragged eaves, coursed straw
  float y0 = 2.75, y1 = 6.6;
  float t = (s.y - y0) / (y1 - y0);
  float hw = mix(2.75, 0.30, pow(sat(t), 0.85)) + 0.07 * (vn(vec2(s.y * 6.0, sd)) - 0.5);
  float eave = y0 - 0.20 * vn(vec2(s.x * 14.0, sd)) - 0.06 * sin(s.x * 3.0 + sd);
  float rf = max(abs(s.x) - hw, max(eave - s.y, s.y - y1 - 0.05 * vn(vec2(s.x * 20.0, sd))));
  float rm = smoothstep(f, -f, rf);
  if (rm > 0.0) {
    float det = smoothstep(0.5, 0.15, f * 30.0);
    float course = fract((s.y - y0) * 2.4 + 0.18 * vn(vec2(s.x * 2.0, sd)));
    float strand = vn(vec2(s.x * 40.0 + s.y * 4.0, s.y * 2.0 + sd));
    float sh = 0.78 + 0.22 * smoothstep(0.0, 0.7, course) - 0.30 * smoothstep(0.82, 1.0, course) * det;
    sh *= mix(1.0, 0.72 + 0.56 * strand, det);
    vec3 th = vec3(0.30, 0.215, 0.12) * sh * (0.9 + 0.2 * h11(sd));
    // backlit: the sunward edge and the ridge glow; the eave underside is dark
    float rim = smoothstep(0.40, 0.0, hw - s.x) + 0.5 * smoothstep(0.35, 0.0, y1 - s.y) + 0.25 * smoothstep(0.3, 0.0, hw + s.x);
    vec3 c = th * (AMBB * 0.95 + AMBU * 0.35) + th * SUNC * 1.9 * rim;
    c *= mix(0.55, 1.0, smoothstep(eave, eave + 0.5, s.y));
    acc = over(acc, vec4(c, 1.0) * rm);
  }
  return acc;
}
// a broadleaf tree (l in metres, base at 0), backlit: a forked trunk under a crown built
// from leaf clusters, painted top first; each cluster a lobed dome with a warm rim
vec4 tree(vec2 l, float H, float fpm, float sd, float sway) {
  vec4 acc = vec4(0.0);
  if (abs(l.x) > H * 0.72 || l.y < -0.5 || l.y > H * 1.08) return acc;
  vec3 lt = AMBB * 1.1 + AMBU * 0.45;
  float tk = sdTaper(l, vec2(0.0), vec2(0.03 * H * sway, H * 0.42), 0.040 * H, 0.026 * H);
  tk = min(tk, sdTaper(l, vec2(0.0, H * 0.36), vec2(0.20 * H + 0.04 * H * sway, H * 0.66), 0.020 * H, 0.010 * H));
  tk = min(tk, sdTaper(l, vec2(0.0, H * 0.40), vec2(-0.17 * H + 0.04 * H * sway, H * 0.70), 0.018 * H, 0.009 * H));
  tk = min(tk, sdTaper(l, vec2(0.01 * H, H * 0.40), vec2(0.03 * H, H * 0.80), 0.016 * H, 0.008 * H));
  acc = over(acc, vec4(vec3(0.040, 0.032, 0.026) * lt, 1.0) * smoothstep(fpm, -fpm, tk));
  for (int i = ZI; i < 13; i++) {
    float fi = float(i);
    vec4 h = h42(vec2(sd * 3.1, fi));
    // clusters fill a dome; higher ones first so lower (nearer) ones overlap them
    float ang = (fi / 12.0) * 3.14159;
    vec2 c = vec2(cos(ang) * 0.40 * H * (0.75 + 0.35 * h.x), (0.66 + 0.26 * sin(ang) * (0.7 + 0.4 * h.y)) * H);
    c.y -= 0.10 * H * step(6.5, fi) * h.z;
    c.x += sway * H * 0.05 * (c.y / H);
    float r = (0.15 + 0.07 * h.z) * H;
    vec2 d = l - c;
    float dd = length(d);
    float rr = r * (1.0 + 0.10 * sin(d.x / r * 6.0 + h.w * 20.0) * sin(d.y / r * 5.0 + h.x * 30.0));
    float m = smoothstep(rr + fpm, rr - fpm, dd);
    if (m <= 0.0) continue;
    vec2 n = d / r;
    float top = sat(0.55 + 0.6 * n.y);
    float rim = smoothstep(0.55, 1.0, dd / r) * sat(dot(n, vec2(0.45, 0.89)) * 1.4);
    float leaf = vn(l / H * 34.0 + h.zw * 50.0) * smoothstep(0.6, 0.2, fpm / (0.03 * H));
    vec3 alb = mix(vec3(0.020, 0.040, 0.022), vec3(0.036, 0.056, 0.024), h.w) * (0.75 + 0.5 * leaf);
    vec3 c2 = alb * lt * (0.45 + 0.85 * top) + vec3(0.14, 0.10, 0.03) * rim * (0.5 + 0.7 * leaf);
    acc = over(acc, vec4(c2, 1.0) * m);
  }
  return acc;
}
// a bamboo stand: arching culms with feathery leaf sprays, swaying (l in metres)
vec4 bamboo(vec2 l, float fpm, float sd, float sway) {
  vec4 acc = vec4(0.0);
  if (abs(l.x) > 10.0 || l.y < -0.3 || l.y > 15.5) return acc;
  vec3 lt = AMBB * 1.0 + AMBU * 0.4;
  for (int i = ZI; i < 13; i++) {
    float fi = float(i);
    vec4 h = h42(vec2(fi, sd));
    float x0 = (h.x - 0.5) * 2.6;
    float H = 10.0 + 4.5 * h.y;
    float lean = x0 * 0.22 + (h.z - 0.5) * 0.35 + sway * (0.6 + 0.6 * h.w);
    if (l.y > H + 1.5) continue;
    float t = sat(l.y / H);
    float cx = x0 + lean * H * t * t;
    float sl = 2.0 * lean * t;
    float dx = (l.x - cx) / sqrt(1.0 + sl * sl);
    // leaf sprays on the upper culm: drooping lance leaves on two crossed grids
    float reach = 1.8 * sat((t - 0.38) / 0.25) * (1.0 - 0.35 * t);
    if (abs(dx) < reach + 0.4 && t > 0.35) {
      for (int k = 0; k < 2; k++) {
        float sg = k == 0 ? 1.0 : -1.0;
        vec2 lp = rot(sg * 0.9 + sway * 0.4) * (vec2(dx, l.y) + vec2(0.0, fi * 3.7));
        vec2 cs = vec2(0.62, 0.17);
        vec2 ci = floor(lp / cs), cf = fract(lp / cs) - 0.5;
        vec4 hh = h42(ci + fi * 13.0 + float(k) * 7.0);
        float lm = length(vec2(cf.x / 0.48, (cf.y - (hh.x - 0.5) * 0.3) / (0.32 * (1.0 - abs(cf.x) * 1.6))));
        float occ = smoothstep(reach + 1e-3, reach * 0.3, abs(dx)) * step(0.12, hh.y);
        float m = smoothstep(1.0 + fpm / 0.07, 1.0 - fpm / 0.07, lm) * occ;
        if (m > 0.0) {
          vec3 c = vec3(0.045, 0.070, 0.024) * lt * (0.7 + 0.6 * hh.z) + vec3(0.22, 0.22, 0.05) * SUNC * 0.6 * hh.w * hh.w * hh.w;
          acc = over(acc, vec4(c, 1.0) * m * 0.92);
        }
      }
    }
    if (l.y > H) continue;
    float node = smoothstep(0.06, 0.0, abs(fract(l.y / 0.45 + h.w) - 0.5) - 0.46);
    float cm = lineC(abs(dx), 0.075 * (1.0 - 0.65 * t), fpm) * step(0.0, l.y);
    vec3 cc = vec3(0.10, 0.12, 0.05) * lt * (0.8 + 0.4 * smoothstep(-0.06, 0.06, dx)) * (1.0 - 0.3 * node) + vec3(0.2, 0.2, 0.05) * SUNC * 0.5 * smoothstep(0.0, 0.07, dx);
    acc = over(acc, vec4(cc, 1.0) * cm);
  }
  return acc;
}
// cooking smoke seeping through the thatch: rises, bends downwind and thins out
vec4 smoke(vec2 q, vec2 src, float Z) {
  float h = (q.y - src.y) * Z;   // metres above the roof ridge
  if (h < -0.4 || h > 80.0) return vec4(0.0);
  float hh = max(h, 0.0);
  float cx = -0.10 * hh - 0.0042 * hh * hh + 1.2 * sat(hh / 30.0) * sin(hh * 0.11 - TM * TAU / 37.5);
  float w = 0.35 + 0.13 * hh;
  float dx = ((q.x - src.x) * Z - cx) / w;
  if (abs(dx) > 3.0) return vec4(0.0);
  float rise = TM * (64.0 / TP);
  float n = fbmP(vec2(hh / 5.0 - rise, dx * 0.9 + 3.0), 64.0, 4.0);
  float n2 = fbmP(vec2(hh / 11.0 - rise * 0.5, dx * 0.5 + 7.0), 32.0, 3.0);
  float den = exp(-dx * dx * 1.3) * (0.55 + 0.9 * n + 0.5 * n2);
  den *= smoothstep(-0.4, 1.0, h) * (1.0 - smoothstep(25.0, 80.0, hh)) * (0.9 / (1.0 + hh * 0.045));
  den = sat(den);
  vec3 c = mix(mistCol(q), vec3(0.62, 0.64, 0.80), 0.35) * (0.95 + 0.25 * n);
  return vec4(c, 1.0) * den * 0.78;
}
// height of the knoll at (X, Z)
float knollY(vec2 W) { return MK.z - (sq(W.x - MK.x) + sq(W.y - MK.y)) * MK.w; }
vec2 toScr(vec2 W, float Y) { return vec2(W.x / W.y, YH + Y / W.y); }
vec4 knollLin(vec2 p) {
  vec2 q = p + u_par * (0.75 * PK);
  if (q.x < 0.05 || q.y > 0.62 || q.y < 0.0) return vec4(0.0);
  vec4 acc = knollGround(q);
  if (q.x < 0.33) return acc;
  float wind = 0.5 * wav(1.0 / 9.0, 0.0) + 0.3 * wav(1.0 / 4.6, 1.3) + 0.2 * wav(1.0 / 23.0, 2.0);
  // back to front: big tree, the far house, trees, bamboo, the near houses
  vec2 W = vec2(118.0, 176.0);
  vec2 s = toScr(W, knollY(W));
  acc = over(acc, tree((q - s) * W.y, 17.0, PX * W.y, 3.0, wind * 0.6));
  W = vec2(90.0, 170.0);
  s = toScr(W, knollY(W));
  acc = over(acc, house((q - s) * W.y, 1.0, PX * W.y, 1.3));
  W = vec2(108.0, 170.0);
  s = toScr(W, knollY(W));
  acc = over(acc, tree((q - s) * W.y, 9.0, PX * W.y, 11.0, wind * 0.9));
  W = vec2(104.0, 163.0);
  s = toScr(W, knollY(W));
  acc = over(acc, tree((q - s) * W.y, 12.0, PX * W.y, 7.0, wind * 0.8));
  W = vec2(121.0, 160.0);
  s = toScr(W, knollY(W));
  acc = over(acc, tree((q - s) * W.y, 7.5, PX * W.y, 4.0, wind));
  W = vec2(63.0, 158.0);
  s = toScr(W, knollY(W));
  acc = over(acc, bamboo((q - s) * W.y, PX * W.y, 2.0, wind * 0.09 + 0.03 * wav(1.0 / 2.7, 0.4)));
  W = vec2(77.0, 157.0);
  vec2 sA = toScr(W, knollY(W));
  acc = over(acc, house((q - sA) * W.y, 1.1, PX * W.y, 5.7));
  W = vec2(69.0, 150.0);
  s = toScr(W, knollY(W));
  acc = over(acc, house((q - s) * W.y, 0.72, PX * W.y, 9.1));
  // the smoke thread from the near house
  acc = over(acc, smoke(q, sA + vec2(0.0, 1.1 * 6.6 / 157.0), 157.0));
  return acc;
}

// ---------------------------------------------------------------- near terraces
float nearC(float x) { return 0.00112 + 0.0028 * sq(x + 0.14) + 0.00028 * g1(x * 2.7 + 4.0) + 0.00008 * g1(x * 6.3 + 1.0); }
// depth of the near spur along the view ray (x = Z, y = discriminant: < 0 means the ray clears the brow)
vec2 nearHit(vec2 q, float c) {
  float b = YH - q.y - NS;
  float disc = b * b - 4.0 * c * NH1;
  return vec2((b - sqrt(max(disc, 0.0))) / (2.0 * c), disc);
}
// grass along a bund top: coverage at (X along, h above the top), metres
float bundGrass(float X, float h, float fpm, float sd, float wind, float hs) {
  if (h < 0.0 || h > 0.40 * hs) return 0.0;
  float m = 0.0;
  float u = X / (0.045 * hs);
  float ui = floor(u);
  for (int j = -1; j <= 1; j++) {
    float c = ui + float(j);
    vec4 hc = h42(vec2(c, sd));
    float H = (0.06 + 0.32 * hc.x * hc.x * hc.x) * hs;
    float t = h / H;
    if (t > 1.0) continue;
    float lean = (hc.z - 0.5) * 0.6 + wind * (0.5 + hc.w);
    float bx = (c + hc.y) * 0.045 * hs + lean * h * (0.5 + 0.7 * t);
    m = max(m, lineC(abs(X - bx), (0.0045 * (1.0 - 0.85 * t) + 0.0006) * hs, fpm));
  }
  return m;
}
// young rice: rows parallel to the bund, a clump every ~23 cm. The view ray at the water point
// (across = de from the far bund) passes over nearer rows at height D (de_r - de) / aa, and its
// mirror passes under farther ones: clumps and their reflections, front to back.
vec4 seedlings(float X, float de, float L, float D, float aa, float xs, float fpm, float sd, float dens, float wind, vec3 mud, float fr, vec3 wat) {
  vec4 acc = vec4(0.0);
  float rowS = 0.27, r0 = NWB + 0.17, Ht = 0.21;
  float span = Ht * aa / D;
  float rhi = floor((de + span - r0) / rowS), rlo = ceil((de - span - r0) / rowS);
  for (int i = ZI; i < 3; i++) {
    float r = rhi - float(i);
    if (r < rlo || acc.a > 0.995) break;
    if (r < 0.0) break;
    float der = r0 + r * rowS + 0.035 * sin(X * 0.6 + r * 1.7);
    if (der > L + 0.2) continue;
    float hr = D * (der - de) / aa;
    float hh = abs(hr);
    if (hh > Ht) continue;
    float Xr = X + xs * (de - der) / aa;
    float off = h11(r * 1.3 + sd) * 9.0;
    float u = Xr / 0.23 + off;
    float ui = floor(u) - (fract(u) < 0.5 ? 1.0 : 0.0);
    for (int j = 0; j < 2; j++) {
      float cj = ui + float(j);
      vec4 hc = h42(vec2(cj, r + sd * 3.0));
      if (hc.w > dens) continue;
      float bx = (cj + 0.3 + 0.4 * hc.x - off) * 0.23;
      float sway = 0.12 * wind + 0.05 * wav(0.23 + 0.06 * hc.y, hc.z * TAU);
      for (int b = 0; b < 3; b++) {
        float fb = float(b);
        vec2 hb = h22(vec2(cj * 4.0 + fb, r + sd));
        float H = 0.11 + 0.10 * hb.x;
        float t = hh / H;
        if (t > 1.0) continue;
        float lean = (fb - 1.0) * 0.42 + (hb.y - 0.5) * 0.3 + sway;
        float cx = bx + (fb - 1.0) * 0.010 + lean * hh * (0.8 + 0.9 * t);
        float m = lineC(abs(Xr - cx), 0.0055 * (1.0 - 0.75 * t) + 0.0008, fpm);
        if (m <= 0.0) continue;
        vec3 sc = mix(vec3(0.045, 0.085, 0.022), vec3(0.20, 0.31, 0.05), t * (0.7 + 0.3 * hb.y));
        vec3 col = sc * (AMBU * 0.9 + AMBB * 0.3) + sc * SUNC * 1.6 * t * t;
        if (hr < 0.0) col = mix(mud, col * 0.75 + wat * 0.06, fr);
        acc += (1.0 - acc.a) * vec4(col, 1.0) * m;
      }
    }
  }
  return acc;
}
// the farmer: conical straw hat, indigo jacket, rolled trousers, hoe on the shoulder
// (l in metres, feet at 0, facing +x); st = stride phase, mv = walking
vec4 farmer(vec2 l, float fpm, float st, float mv) {
  vec4 acc = vec4(0.0);
  if (abs(l.x) > 1.0 || l.y < -0.1 || l.y > 1.98) return acc;
  vec3 lt = AMBB * 0.9 + AMBU * 0.35;
  vec3 indigo = vec3(0.030, 0.032, 0.055) * lt;
  vec3 skin = vec3(0.15, 0.085, 0.055) * lt;
  float sw = sin(st) * 0.36 * mv;
  vec2 hip = vec2(0.0, 0.93 + 0.025 * abs(cos(st)) * mv);
  // far leg and arm first (darker), then the body, then the near limbs
  for (int i = 0; i < 2; i++) {
    float sg = i == 0 ? -1.0 : 1.0;
    float a = sg * sw;
    vec2 knee = hip + vec2(sin(a), -cos(a)) * 0.47;
    float bk = max(0.0, -sg * sin(st)) * 0.5 * mv;
    vec2 foot = knee + vec2(sin(a - bk), -cos(a - bk)) * 0.46;
    float th = sdTaper(l, hip, knee, 0.085, 0.065);
    float sh = sdTaper(l, knee, foot, 0.05, 0.04);
    float dim = i == 0 ? 0.7 : 1.0;
    acc = over(acc, vec4(skin * dim, 1.0) * smoothstep(fpm, -fpm, sh));
    acc = over(acc, vec4(indigo * dim, 1.0) * smoothstep(fpm, -fpm, th));
    if (i == 0) {
      vec2 sh0 = vec2(0.0, 1.38);
      float aa = -sw * 0.8;
      vec2 el = sh0 + vec2(sin(aa), -cos(aa)) * 0.30;
      vec2 hn = el + vec2(sin(aa + 0.3), -cos(aa + 0.3)) * 0.28;
      float arm = min(sdTaper(l, sh0, el, 0.055, 0.045), sdTaper(l, el, hn, 0.045, 0.04));
      acc = over(acc, vec4(indigo * 0.7, 1.0) * smoothstep(fpm, -fpm, arm));
      // torso
      float tor = sdTaper(l, hip + vec2(0.0, 0.02), vec2(0.03, 1.40), 0.15, 0.17);
      acc = over(acc, vec4(indigo * 1.1, 1.0) * smoothstep(fpm, -fpm, tor));
      float head = length(l - vec2(0.05, 1.50)) - 0.095;
      acc = over(acc, vec4(skin, 1.0) * smoothstep(fpm, -fpm, head));
    }
  }
  // near arm holding the hoe on the shoulder
  vec2 sh1 = vec2(0.02, 1.36);
  vec2 el1 = sh1 + vec2(0.20, -0.16);
  vec2 hn1 = el1 + vec2(0.06, 0.22);
  float arm1 = min(sdTaper(l, sh1, el1, 0.055, 0.045), sdTaper(l, el1, hn1, 0.045, 0.04));
  float hoe = sdSeg(l, vec2(-0.55, 1.18), vec2(0.42, 1.62)) - 0.018;
  float blade = max(sdSeg(l, vec2(-0.55, 1.18), vec2(-0.62, 1.00)) - 0.035, 0.0);
  acc = over(acc, vec4(vec3(0.11, 0.08, 0.05) * lt, 1.0) * smoothstep(fpm, -fpm, min(hoe, blade)));
  acc = over(acc, vec4(indigo, 1.0) * smoothstep(fpm, -fpm, arm1));
  // the conical hat: pale straw, backlit rim on the sunward slope
  float hy = (l.y - 1.52) / 0.36;
  float hat = max(abs(l.x - 0.03) - 0.34 * (1.0 - hy), max(1.50 - l.y, l.y - 1.88));
  float hm = smoothstep(fpm, -fpm, hat);
  if (hm > 0.0) {
    float ring = smoothstep(0.4, 0.0, abs(fract(hy * 7.0) - 0.5) - 0.38) * smoothstep(0.6, 0.2, fpm * 20.0);
    vec3 straw = vec3(0.36, 0.29, 0.17) * (1.0 - 0.15 * ring);
    float rim = smoothstep(0.08, 0.0, 0.34 * (1.0 - hy) - (l.x - 0.03));
    vec3 c = straw * (AMBU * 0.55 + AMBB * 0.35) * (0.7 + 0.4 * hy) + straw * SUNC * 1.6 * rim;
    c *= mix(0.6, 1.0, smoothstep(1.50, 1.56, l.y));
    acc = over(acc, vec4(c, 1.0) * hm);
  }
  return acc;
}
// an egret in flight seen from above and to the side (l in units of half its span, facing +x).
// fl = flap phase, dep = view depression (rad), ld = landing (legs down, wings raised)
vec4 egretFly(vec2 l, float fl, float aal, float dep, float ld) {
  if (dot(l, l) > 1.9) return vec4(0.0);
  vec4 acc = vec4(0.0);
  float th = mix(0.70 * sin(fl) + 0.12, 1.15 + 0.25 * sin(fl), ld);
  float cd = cos(dep), sdp = sin(dep);
  float yf = sin(th) * cd + cos(th) * sdp;
  float yn = sin(th) * cd - cos(th) * sdp;
  vec2 sh = vec2(0.03, 0.02);
  float sweep = -0.20 - 0.10 * cos(th);
  vec2 tf = sh + vec2(sweep, yf * 0.95);
  vec2 tn = sh + vec2(sweep, yn * 0.95);
  vec3 lt = AMBU * 0.95 + AMBB * 0.25;
  vec3 white = vec3(0.86, 0.85, 0.82);
  // far wing (in shade)
  float wf = sdTaper(l, sh + vec2(0.05, 0.0), tf, 0.15, 0.055);
  float mf = smoothstep(aal, -aal, wf);
  acc = over(acc, vec4(white * lt * 0.72 + white * SUNC * 0.5 * smoothstep(-0.05, 0.0, wf), 1.0) * mf);
  // legs: trailing, or reaching down to land
  vec2 lg0 = vec2(-0.20, -0.02);
  vec2 lg1 = mix(vec2(-0.66, -0.04), vec2(-0.12, -0.46), ld);
  float lgd = sdSeg(l, lg0, lg1) - 0.014;
  acc = over(acc, vec4(vec3(0.02) * lt, 1.0) * smoothstep(aal, -aal, lgd));
  // body, neck and head
  float body = length((l - vec2(0.02, 0.0)) / vec2(0.30, 0.075)) - 1.0;
  vec2 hd = mix(vec2(0.32, 0.045), vec2(0.36, 0.16), ld);
  float neck = sdTaper(l, vec2(0.18, 0.02), hd, 0.045, 0.035);
  float head = length(l - hd) - 0.048;
  float bod = min(min(body * 0.075, neck), head);
  float mb = smoothstep(aal, -aal, bod);
  acc = over(acc, vec4(white * lt * (0.85 + 0.25 * smoothstep(-0.05, 0.05, l.y)) + white * SUNC * 0.8 * smoothstep(-0.03, 0.0, bod) , 1.0) * mb);
  float bill = sdTaper(l, hd + vec2(0.03, 0.0), hd + vec2(0.20, -0.02), 0.016, 0.004);
  acc = over(acc, vec4(vec3(0.75, 0.55, 0.12) * lt + SUNC * 0.2, 1.0) * smoothstep(aal, -aal, bill));
  // near wing (lit edge on its leading margin)
  float wn = sdTaper(l, sh + vec2(0.05, 0.0), tn, 0.16, 0.06);
  float mn = smoothstep(aal, -aal, wn);
  acc = over(acc, vec4(white * lt * 0.95 + white * SUNC * 0.9 * smoothstep(-0.05, 0.0, wn), 1.0) * mn);
  return acc;
}
// a great egret wading (l in metres, feet at the water line, facing +x); nk = neck stretch
vec4 egretStand(vec2 l, float fpm, float nk) {
  if (abs(l.x) > 0.6 || l.y < -0.05 || l.y > 1.1) return vec4(0.0);
  vec4 acc = vec4(0.0);
  vec3 lt = AMBU * 0.95 + AMBB * 0.25;
  vec3 white = vec3(0.86, 0.85, 0.82);
  float legs = min(sdSeg(l, vec2(-0.02, 0.0), vec2(0.0, 0.40)), sdSeg(l, vec2(0.05, 0.0), vec2(0.02, 0.40))) - 0.011;
  acc = over(acc, vec4(vec3(0.02) * lt, 1.0) * smoothstep(fpm, -fpm, legs));
  vec2 b = rot(0.38) * (l - vec2(-0.02, 0.50));
  float body = length(b / vec2(0.24, 0.085)) - 1.0;
  vec2 n0 = vec2(0.13, 0.55), n1 = vec2(0.07 + 0.03 * nk, 0.70 + 0.05 * nk), hd = vec2(0.15 + 0.02 * nk, 0.84 + 0.10 * nk);
  float neck = min(sdTaper(l, n0, n1, 0.045, 0.03), sdTaper(l, n1, hd, 0.03, 0.026));
  float head = length(l - hd) - 0.036;
  float d = min(min(body * 0.085, neck), head);
  float m = smoothstep(fpm, -fpm, d);
  acc = over(acc, vec4(white * lt * (0.80 + 0.3 * smoothstep(0.4, 0.7, l.y)) + white * SUNC * 0.9 * smoothstep(-0.025, 0.0, d), 1.0) * m);
  float bill = sdTaper(l, hd + vec2(0.025, -0.005), hd + vec2(0.17, -0.02), 0.014, 0.004);
  acc = over(acc, vec4(vec3(0.75, 0.55, 0.12) * lt + SUNC * 0.2, 1.0) * smoothstep(fpm, -fpm, bill));
  return acc;
}
// the egret coming in to land / wading / leaving, in the near layer (q already shifted)
vec4 egretNear(vec2 q) {
  if (EGW.z <= 0.0) return vec4(0.0);
  float Z = EGW.z;
  if (EGW.w > 0.0) {
    float S = 0.95 / Z;
    vec2 l = (q - EGW.xy) / S;
    l.x *= EGP.x;
    return egretFly(l, EGP.y, AA / S, 0.42, EGP.z);
  }
  vec2 l = (q - EGW.xy) * (Z / 1.25);
  l.x *= EGP.x;
  return egretStand(l, PX * Z / 1.25, EGP.w);
}

vec4 nearLin(vec2 p) {
  vec2 q = p + u_par * (0.95 * PK);
  if (q.y > 0.37) return vec4(0.0);
  setupActors(q);
  vec4 eg = egretNear(q);
  if (q.y > 0.27) return eg;
  float c = nearC(q.x);
  float D = YH - q.y;
  vec2 h = nearHit(q, c);
  float cxd = (nearC(q.x + 0.002) - nearC(q.x - 0.002)) * 250.0;
  float b = D - NS;
  float sdist = h.y / length(vec2(4.0 * NH1 * cxd, 2.0 * b));
  float yb = YH - NS - 2.0 * sqrt(c * NH1);
  float Zbr = sqrt(NH1 / c);
  float wind = 0.5 * wav(1.0 / 7.0, 0.0) + 0.3 * wav(1.0 / 3.3, 1.0) + 0.2 * wav(1.0 / 17.0, 2.0);
  // fringe of grasses and low shrubs along the brow
  float hb = (q.y - yb) * Zbr;
  float fr = 0.0;
  vec3 frc = vec3(0.022, 0.036, 0.020) * (AMBB * 1.1 + AMBU * 0.4);
  if (hb > -0.1 && hb < 2.0) {
    float bush = crownTopM(q.x * Zbr, 3.3, 0.7) * 0.9 * smoothstep(0.55, 0.8, n1(q.x * 9.0 + 2.0));
    float bm = smoothstep(AA, -AA, q.y - yb - bush / Zbr) * step(-0.05, hb);
    fr = max(bm, bundGrass(q.x * Zbr, hb, PX * Zbr, 9.0, wind * 0.4, 2.2));
    // a warm rim only right at the top of the brow's shrubs and grass
    frc += vec3(0.10, 0.075, 0.02) * SUNC * smoothstep(-2.0 * AA, 0.0, q.y - yb - bush / Zbr) * bm;
  }
  float cov = smoothstep(-AA, AA, sdist);
  vec4 res = vec4(0.0);
  if (cov > 0.0) {
    float Z = h.x;
    vec2 W = vec2(q.x * Z, Z);
    float Y = -D * Z;
    vec2 gr = vec2(-cxd * Z, -NS + cxd * W.x - 2.0 * c * Z);
    vec3 bb = contourB(W, 17.0, 1.3, 5.3);
    float F = (Y + bb.x) / NDH;
    float Zx = nearHit(q + vec2(PX, 0.0), nearC(q.x + PX)).x;
    float Zy = nearHit(q + vec2(0.0, PX), c).x;
    float dFx = (-D * Zx - Y + dot(bb.yz, vec2((q.x + PX) * Zx, Zx) - W)) / NDH;
    float dFy = (-(D - PX) * Zy - Y + dot(bb.yz, vec2(q.x * Zy, Zy) - W)) / NDH;
    float fph = clamp(abs(dFx) + abs(dFy), 1e-4, 8.0);
    float rF = max(abs(dFy), 1e-6) / PX;   // phase per screen unit, vertically
    vec2 G = gr + bb.yz;
    float g = max(length(G), 1e-3);
    vec2 e = G / g;
    float aa = max(-(q.x * e.x + e.y), 0.05);
    float k = floor(F), ph = F - k;
    float w = NDH / g;
    float L = max(w * (1.0 - g * aa / D), 0.3);
    float occ = NHB * aa / D;
    bool path0 = abs(k - KF) < 0.5, path1 = abs(k + 1.0 - KF) < 0.5;
    float wb = path0 ? 0.80 : NWB;
    float bTop = max(wb - occ, 0.0) / L, bFace = wb / L, bOcc = min(occ / L, 0.35);
    // band limiting as on the far terraces: a slightly wide box, then the area average below ~2 px per step
    float lim = smoothstep(0.24, 0.50, fph);
    float fw = fph * 1.35;
    float wTop0 = mix(bandW(ph, fw, 0.0, bTop), bTop, lim);
    float wTop1 = mix(bandW(ph, fw, 1.0 - bOcc, 1.0), bOcc, lim);
    float wFace = mix(bandW(ph, fw, bTop, bFace), max(bFace - bTop, 0.0), lim);
    float wWat = max(1.0 - wTop0 - wTop1 - wFace, 0.0);
    float fpm = Z * PX;
    float vf = 1.0 - smoothstep(0.12, 0.30, fph);
    // paddies along the terrace, split by cross-bunds
    float sgL = 26.0 + 10.0 * h11(k * 0.71);
    float sx = (W.x + h11(k * 1.37) * 40.0) / sgL;
    float sid = floor(sx);
    vec4 pv = h42(vec2(k, sid) + 2.7);
    float divd = (0.5 - abs(fract(sx) - 0.5)) * sgL;
    float div = lineC(divd, 0.20, fpm) * step(0.35, pv.z) * vf;
    // bunds: grassy tops (warm where the low sun grazes them), dark wet faces
    float gt = vn(W * vec2(7.0, 5.0) + k * 3.0) * 0.6 + vn(W * vec2(23.0, 17.0)) * 0.4 * smoothstep(1.0, 0.3, fpm * 20.0);
    vec3 top = mix(vec3(0.030, 0.052, 0.020), vec3(0.075, 0.105, 0.034), gt) * (AMBU * 0.95 + SUNC * 0.40);
    vec3 pathC = mix(vec3(0.10, 0.075, 0.055), vec3(0.14, 0.105, 0.075), gt) * (AMBU * 0.95 + SUNC * 0.40);
    vec3 face = mix(vec3(0.055, 0.045, 0.034), vec3(0.05, 0.075, 0.025), smoothstep(0.4, 0.7, gt)) * (AMBB * 0.85 + AMBU * 0.25);
    vec3 top0 = path0 ? mix(top, pathC, smoothstep(0.15, 0.35, ph / max(bTop, 1e-3)) * 0.85) : top;
    vec3 top1 = path1 ? pathC : top;
    // dew on the bund grass, glinting
    vec2 dc = floor(W / 0.11);
    vec4 dh4 = h42(dc + k * 7.0);
    float dewT = pow(max(0.0, wavt(0.35 + 0.4 * dh4.z, dh4.w * TAU, TM)), 10.0);
    vec2 dpos = (fract(W / 0.11) - 0.25 - 0.5 * dh4.xy) * 0.11 / Z * vec2(1.0, D);
    float dew = step(0.985, dh4.x) * dewT * exp(-dot(dpos, dpos) / sq(1.3 * PX)) * vf;
    vec3 dewC = vec3(1.0, 0.86, 0.66) * 9.0;
    vec3 col = top0 * wTop0 + top1 * wTop1 + face * wFace + dewC * dew * (wTop0 + wTop1);
    if (wWat > 0.001) {
      float de = ph * L;
      // wind ripples in the cat's-paws, resolved up close
      float paw = pawF(W);
      float rs = smoothstep(0.7, 0.2, fpm / 0.12);
      vec3 r1 = gndP(vec2(W.x / 0.17 - TM * (1024.0 / TP), W.y / 0.14), 1024.0);
      vec3 r2 = gndP(vec2(W.x / 0.10 - TM * (1536.0 / TP), W.y / 0.085 + 3.0), 1536.0);
      vec2 sl = (r1.yz / vec2(0.17, 0.14) * 0.0055 + r2.yz / vec2(0.10, 0.085) * 0.0025) * (0.03 + 0.97 * paw) * rs;
      float sig = (0.004 + 0.04 * paw) * (1.0 - rs) + 0.002;
      vec3 vd = normalize(vec3(q.x, -D, 1.0));
      vec3 nn = normalize(vec3(-sl.x, 1.0, -sl.y));
      vec3 rr = reflect(vd, nn);
      vec2 m = vec2(rr.x, rr.y) / max(rr.z, 0.08) + vec2(0.0, YH);
      vec3 sky = mirrorSky(m, sig, 4.0, 1.0);
      float frs = fresW(D);
      vec3 mud = vec3(0.055, 0.047, 0.032) * (0.75 + 0.5 * vn(W * 1.7)) * AMBU * 0.9;
      vec3 wat = mix(mud, sky, frs);
      float dens = mix(0.0, 0.94, step(0.12, pv.x)) * mix(0.75, 1.0, pv.y);
      // the bund in the mirror just in front of its face, and grass standing up on the bund beyond
      float hrf = (ph - bFace) / rF * Z;
      if (hrf > 0.0 && hrf < NHB + 0.4) {
        vec3 fref = mix(mud, face * 0.8, frs);
        wat = mix(wat, fref, smoothstep(NHB + fpm, NHB - fpm, hrf));
        float gref = bundGrass(W.x, hrf - NHB, fpm, k * 3.7, wind * 0.35, 1.0);
        wat = mix(wat, mix(mud, top * 0.6, frs), gref);
      }
      float hgs = ((1.0 - bOcc) - ph) / rF * Z;
      vec3 grassC = vec3(0.05, 0.08, 0.025) * (AMBU * 0.9) + vec3(0.30, 0.24, 0.06) * SUNC * 0.7;
      float gup = hgs < 0.4 ? bundGrass(W.x, hgs, fpm, (k + 1.0) * 3.7, wind * 0.35, 1.0) : 0.0;
      // rice clumps and their reflections
      vec4 sdl = vec4(0.0);
      float sfar = smoothstep(0.035, 0.055, fpm);
      if (sfar < 1.0 && dens > 0.0) sdl = seedlings(W.x, de, L, D, aa, q.x, fpm, k * 1.9 + sid, dens, wind, mud, frs, wat) * (1.0 - sfar);
      wat = mix(wat, vec3(0.10, 0.16, 0.035) * (AMBU + SUNC * 0.5), dens * 0.30 * smoothstep(0.025, 0.06, fpm));
      wat = sdl.rgb + wat * (1.0 - sdl.a);
      wat = mix(wat, top, div);
      // reflections of the farmer and the wading egret
      if (FARM.z > 0.0 && path1) {
        vec2 lf = vec2((q.x - FARM.x) * FARM.z, (FARM.y - q.y) * FARM.z - 2.0 * NHB);
        vec4 fm = farmer(lf * vec2(FARM.w > -0.5 ? 1.0 : -1.0, 1.0), fpm, FST, FARM.w);
        wat = mix(wat, mix(mud, fm.rgb / max(fm.a, 1e-3) * 0.8, frs), fm.a);
      }
      if (EGW.z > 0.0 && EGW.w <= 0.0 && abs(k - KE) < 0.5) {
        vec2 le = vec2((q.x - EGW.x) * EGP.x, EGW.y - q.y) * (EGW.z / 1.25);
        vec4 em = egretStand(le, fpm / 1.25, EGP.w);
        wat = mix(wat, mix(mud, em.rgb / max(em.a, 1e-3) * 0.85, frs), em.a);
      }
      wat = mix(wat, grassC, gup);
      col += wat * wWat;
    }
    res = vec4(col, 1.0) * cov;
    // the farmer on the path bund
    if (FARM.z > 0.0) {
      vec2 lf = vec2((q.x - FARM.x) * FARM.z, (q.y - FARM.y) * FARM.z);
      res = over(res, farmer(lf * vec2(FARM.w > -0.5 ? 1.0 : -1.0, 1.0), PX * FARM.z, FST, abs(FARM.w)));
    }
    // a whisper of mist toward the brow
    res.rgb = mix(res.rgb, mistCol(q) * res.a, 0.25 * smoothstep(55.0, 100.0, Z));
  }
  res = over(res, vec4(frc, 1.0) * fr);
  return over(res, eg);
}

// ---------------------------------------------------------------- egrets and foreground rice
vec4 fgLin(vec2 p) {
  vec2 q = p + u_par * (1.2 * PK);
  vec4 acc = vec4(0.0);
  // egrets crossing the valley: a pair (every 150 s) and a single bird the other way (every 200 s)
  for (int i = ZI; i < 3; i++) {
    float fi = float(i);
    bool solo = i == 2;
    float per = solo ? 200.0 : 150.0;
    float t = mod(TM + (solo ? 70.0 : fi * 3.2), per);
    float dur = solo ? 52.0 : 44.0;
    float u = t / dur;
    if (u > 1.0) continue;
    float dir = solo ? -1.0 : 1.0;
    vec2 c = vec2(dir * mix(-1.03, 1.03, u) + (solo ? 0.0 : fi * 0.035), (solo ? 0.425 : 0.338 - 0.016 * fi) + 0.010 * sin(u * 7.0 + fi * 2.0));
    float S = solo ? 0.0105 : 0.0165 - 0.0018 * fi;
    vec2 l = (q - c) / S;
    if (dot(l, l) > 1.9) continue;
    l.x *= dir;
    float fl = TAU * 1.8 * t + fi * 1.3;
    acc = over(acc, egretFly(l, fl, AA / S, 0.38, 0.0));
  }
  // foreground rice: tall soft blades at the lower corners, swaying
  if (q.y < 0.19 && abs(q.x) > 0.40) {
    float wind = 0.5 * wav(1.0 / 6.0, 0.5) + 0.3 * wav(1.0 / 2.9, 2.0) + 0.2 * wav(1.0 / 13.0, 1.0);
    float side = sign(q.x);
    float blur = 0.0028;
    float bw = 0.010;
    float u = q.x / bw;
    float ui = floor(u);
    for (int j = -2; j <= 2; j++) {
      float cj = ui + float(j);
      vec4 h = h42(vec2(cj, 41.0));
      float edge = smoothstep(0.42, 0.75, abs(cj * bw));
      if (h.w > edge * 0.9) continue;
      float H = 0.07 + 0.11 * h.x * edge;
      float bx = (cj + h.y) * bw;
      float t = (q.y + 0.01) / H;
      if (t < 0.0 || t > 1.0) continue;
      float lean = side * (0.15 + 0.35 * h.z) + 0.10 * wind * (0.6 + h.w);
      float cx = bx + lean * H * t * t;
      float hw = 0.0028 * (1.0 - t * 0.8) + 0.0004;
      float m = smoothstep(hw + blur, hw - blur, abs(q.x - cx)) * min(1.0, (hw + 0.3 * AA) / (hw + 0.5 * blur));
      vec3 c = mix(vec3(0.03, 0.05, 0.018), vec3(0.12, 0.17, 0.04), t) * (AMBU * 0.8) + vec3(0.25, 0.25, 0.05) * SUNC * t * t;
      acc = over(acc, vec4(c, 1.0) * m);
    }
  }
  return acc;
}

// ---------------------------------------------------------------- actors (per frame)
void setupActors(vec2 q) {
  // the farmer walks the path bund (contour F = KF of the near spur) every 200 s, pausing midway
  FARM = vec4(0.0, 0.0, -1.0, 0.0);
  float t = mod(TM, 200.0);
  float xs = 0.0, mv = 1.0;
  if (t < 36.0) xs = mix(-0.98, -0.16, t / 36.0);
  else if (t < 49.0) { xs = -0.16; mv = 0.0; }
  else if (t < 95.0) xs = mix(-0.16, 0.98, (t - 49.0) / 46.0);
  else mv = -1.0;
  FST = t * 3.6;
  if (mv > -0.5 && abs(q.x - xs) < 0.07) {
    float c = nearC(xs);
    float Yt = KF * NDH;
    float Z = (-NS + sqrt(max(NS * NS - 4.0 * c * (NH1 + Yt), 0.0))) / (2.0 * c);
    for (int i = 0; i < 2; i++) {
      vec2 W = vec2(xs * Z, Z);
      vec3 bb = contourB(W, 17.0, 1.3, 5.3);
      float f = -NH1 - NS * Z - c * Z * Z + bb.x - Yt;
      float df = -NS - 2.0 * c * Z + bb.y * xs + bb.z;
      Z -= f / df;
    }
    float Y = -NH1 - NS * Z - c * Z * Z;
    FARM = vec4(xs, YH + Y / Z + 0.35 * NHB / Z, Z, mv);
  }
  // the egret: glides in over the brow, lands, wades, leaves (every 300 s)
  EGW = vec4(0.0, 0.0, -1.0, 0.0);
  EGP = vec4(1.0, 0.0, 0.0, 0.0);
  float te = mod(TM + 230.0, 300.0);
  float xs2 = -0.30 + 0.03 * smoothstep(30.0, 110.0, te);
  // where the bird roughly is (landing spot approximated): skip the exact solve far from it
  vec2 L0 = vec2(xs2, 0.11), P0 = L0;
  if (te < 11.0) { float u = te / 11.0, ue = u * u * (3.0 - 2.0 * u); P0 = mix(mix(vec2(0.42, 0.34), vec2(-0.05, 0.30), ue), mix(vec2(-0.05, 0.30), L0, ue), ue); }
  else if (te >= 152.0) { float u = (te - 152.0) / 16.0; P0 = L0 + vec2(-1.1 * u * u - 0.05 * u, 0.30 * u * u + 0.02 * u); }
  if (te < 168.0 && abs(q.x - P0.x) < 0.09 && abs(q.y - P0.y) < 0.11) {
    float c = nearC(xs2);
    float Yt = (KE + 0.18) * NDH;
    float Z = (-NS + sqrt(max(NS * NS - 4.0 * c * (NH1 + Yt), 0.0))) / (2.0 * c);
    for (int i = 0; i < 2; i++) {
      vec2 W = vec2(xs2 * Z, Z);
      vec3 bb = contourB(W, 17.0, 1.3, 5.3);
      float f = -NH1 - NS * Z - c * Z * Z + bb.x - Yt;
      float df = -NS - 2.0 * c * Z + bb.y * xs2 + bb.z;
      Z -= f / df;
    }
    vec2 L = vec2(xs2, YH + (-NH1 - NS * Z - c * Z * Z) / Z);
    if (te < 11.0) {
      // approach: from beyond the brow on the right, descending in a curve
      float u = te / 11.0;
      float ue = u * u * (3.0 - 2.0 * u);
      vec2 S0 = vec2(0.42, 0.34), C1 = vec2(-0.05, 0.30);
      vec2 P = mix(mix(S0, C1, ue), mix(C1, L + vec2(0.0, 0.012), ue), ue);
      EGW = vec4(P, Z * mix(1.6, 1.0, ue), 1.0);
      EGP = vec4(-1.0, TAU * 1.7 * te, smoothstep(0.75, 1.0, u), 0.0);
    } else if (te < 152.0) {
      EGW = vec4(L, Z, 0.0);
      float nk = smoothstep(0.6, 1.0, wav(1.0 / 12.0, 0.0)) - 0.6 * smoothstep(0.85, 1.0, wav(1.0 / 21.0, 1.0));
      EGP = vec4(-1.0 + 2.0 * step(70.0, te) * step(te, 120.0), 0.0, 0.0, nk);
    } else {
      // take-off and away to the left, climbing
      float u = (te - 152.0) / 16.0;
      vec2 P = L + vec2(-1.1 * u * u - 0.05 * u, 0.30 * u * u + 0.02 * u);
      EGW = vec4(P, Z * (1.0 + 0.4 * u), 1.0);
      EGP = vec4(-1.0, TAU * 2.4 * te, 1.0 - smoothstep(0.0, 0.25, u), 0.0);
    }
  }
}

// ---------------------------------------------------------------- output
vec3 toDisp(vec3 c) {
  c *= 0.95 * VIG;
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
  if (k == 2) return vmistLin(p);
  if (k == 3) return midLin(p);
  if (k == 4) return terrainLin(p);
  if (k == 5) return dmistLin(p);
  if (k == 6) return knollLin(p);
  if (k == 7) return nearLin(p);
  return fgLin(p);
}

void main() {
  TM = mod(u_time, TP);
  ZI = int(min(u_res.x, 0.0));
  PX = 1.0 / u_res.y;
  AA = 0.75 * PX;
  vec2 p = (gl_FragCoord.xy - vec2(0.5 * u_res.x, 0.0)) / u_res.y;
  VIG = 1.0 - 0.18 * pow(length((p - vec2(0.0, 0.50)) * vec2(0.62, 1.0)), 2.2);
  float dith = (h12(gl_FragCoord.xy) + h12(gl_FragCoord.xy + 17.31) - 1.0) / 255.0;
  if (u_layer >= 0.0) {
    vec4 c = finish(layerLin(int(u_layer + 0.5), p));
    fragColor = vec4(c.rgb + dith * c.a, c.a);
    return;
  }
  // front-to-back with early-out once opaque (identical to back-to-front "over")
  vec4 acc = finish(fgLin(p));
  acc += (1.0 - acc.a) * finish(nearLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(knollLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(dmistLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(terrainLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(midLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(vmistLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(farLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(skyLin(p));
  fragColor = vec4(acc.rgb / max(acc.a, 1e-4) + dith, 1.0);
}
`,
}
