// Blue Tide — a remote beach on a moonless night, the surf alive with
// bioluminescent plankton (dinoflagellates that flash electric blue when the
// water is disturbed). Original scene:
//   · the Milky Way arching up out of the sea, its bulge low over a distant
//     island, split by the Great Rift and dark dust lanes, pink emission knots,
//     a dense star field of mixed colour temperatures that scintillates near
//     the horizon, green/red airglow, thin low cloud and the odd meteor;
//   · a dark headland and sea stacks on the left, surf flaring at their feet;
//   · swell lines rolling in to a curved beach in sets: each crest ignites as
//     it pitches, the curtain and the explosion glow brightest, the whitewater
//     bore fades as it runs in, leaving glowing lace behind it;
//   · now and then a fish darting through the shallows, its V-wake flashing;
//   · the wash sliding up the wet sand in thin glowing sheets and draining
//     back, the wet sand mirroring the stars and the breakers, sparks left in
//     the sand where it touched; dry rippled sand, pebbles, shells and a
//     bleached driftwood log in the foreground.
//
// The beach is a ground plane in perspective (camera CAMH m above the sand,
// focal length = one screen height). Waves live in r, the distance offshore
// of the shoreline, with phase u = t/WT + KW*sqrt(r + CW) + wig(x): crest n is
// where u = n, so crests slow and bunch up as the water shoals. Every wave
// keeps its identity (size, break point, peel) from n mod NB, so the breakers,
// the trailing foam, the wash and the sand sparks all agree with each other.
//
// Every layer is rendered in linear light, tone-mapped and gamma-encoded on
// its own, so the full scene is exactly the back-to-front "over" composite of
// the isolated layers shown in the exploded view. All motion is periodic in
// one master loop (TP seconds), so u_time can grow for days without pops.

export default {
  id: 'bluetide',
  name: 'Blue Tide',
  tag: 'Bioluminescent shore',
  accent: '#2fd2ff',
  accent2: '#7d6bff',
  ink: '#0b6f9e',
  glow: '#9fe9ff',
  light: false,
  clockColor: '#eaf8ff',
  stillTime: 355.9, // a set wave peeling and curling bright on the left, a meteor beside the bulge
  sky: 'linear-gradient(180deg,#0f121e 0%,#151928 15%,#1a2033 32%,#232c3d 42%,#293441 50%,#1f2a38 58%,#234259 66%,#1a3b60 76%,#2a5880 83%,#212a37 92%,#1c202b 100%)',
  // back -> front; index = u_layer value
  layers: [
    { name: 'Milky Way', depth: 0 },
    { name: 'Distant island', depth: 0.08 },
    { name: 'Headland & sea stacks', depth: 0.2 },
    { name: 'Open sea & mist', depth: 0.35 },
    { name: 'Glowing breakers', depth: 0.55 },
    { name: 'Wash & wet sand', depth: 0.8 },
    { name: 'Beach & driftwood', depth: 1.0 },
    { name: 'Sparkles', depth: 1.15 },
  ],
  clockAfter: 3,
  frag: /* glsl */ `
#define TAU 6.2831853
#define TP 600.0
#define PK 0.030
#define YH 0.42
#define CAMH 2.4
#define WT 6.0
#define NB 50.0
#define KW 1.05
#define CW 4.0

float TM;   // u_time folded into the TP loop; oscillators are quantised to it
float PX;   // one pixel in scene units (height-relative)
float AA;   // half-width of an anti-aliased edge
float VIG;  // lens vignette (same for every layer, so layers still composite exactly)
int ZI;     // a zero the compiler cannot see: keeps loops as loops

const vec3 BIO1 = vec3(0.015, 0.30, 1.00);   // deep electric blue
const vec3 BIO2 = vec3(0.20, 0.82, 1.00);    // bright cyan
const vec3 SKYL = vec3(0.020, 0.026, 0.042); // starlight + airglow from the whole sky
const vec2 MWC = vec2(0.36, 0.468);          // galactic bulge, low over the island
const vec2 MWD = vec2(-0.574, 0.819);        // band direction at the bulge
const mat2 RF = mat2(0.80, 0.60, -0.60, 0.80);

float sat(float x) { return clamp(x, 0.0, 1.0); }
float sq(float x) { return x * x; }
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 h22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
vec4 h42(vec2 p) { vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099)); p4 += dot(p4, p4.wzxy + 33.33); return fract((p4.xxyz + p4.yzzw) * p4.zywx); }

// seamless oscillators: frequency snapped to the TP loop
float wavt(float f, float ph, float t) { return sin(TAU * fract(floor(f * TP + 0.5) / TP * t) + ph); }
float wav(float f, float ph) { return wavt(f, ph, TM); }
// phase in cycles (0..1) of an oscillator with frequency f snapped to the loop
float cyc(float f, float ph) { return fract(floor(f * TP + 0.5) / TP * TM + ph); }

float n1(float x) { float i = floor(x), f = fract(x); return mix(h11(i), h11(i + 1.0), f * f * (3.0 - 2.0 * f)); }
float g1(float x) {
  float i = floor(x), f = fract(x);
  float u = f * f * (3.0 - 2.0 * f);
  return 2.0 * mix((h11(i) * 2.0 - 1.0) * f, (h11(i + 1.0) * 2.0 - 1.0) * (f - 1.0), u);
}
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h12(i), h12(i + vec2(1.0, 0.0)), u.x), mix(h12(i + vec2(0.0, 1.0)), h12(i + vec2(1.0, 1.0)), u.x), u.y);
}
// value noise, periodic in x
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
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
vec4 over(vec4 b, vec4 f) { return f + b * (1.0 - f.a); }
// emitted light as a premultiplied layer: alpha tracks the brightest channel, so
// per-layer tone mapping keeps its colour instead of bleaching it to grey
vec4 emis(vec3 c) { return vec4(c, sat(max(c.r, max(c.g, c.b)))); }

// value-noise fbm in [0,1]; missing (filtered) octaves keep the mean
float fbm(vec2 p, float oct) {
  float v = 0.0, a = 0.5;
  for (int i = ZI; i < 8; i++) {
    float w = sat(oct - float(i));
    if (w <= 0.0) break;
    v += w * a * (vn(p) - 0.5);
    p = RF * p * 2.03 + vec2(3.1, 1.7);
    a *= 0.5;
  }
  return 0.5 + v;
}
// periodic-in-x fbm in [0,1]
float fbmP(vec2 p, float per, float oct) {
  float v = 0.0, a = 0.5;
  for (int i = ZI; i < 7; i++) {
    float w = sat(oct - float(i));
    if (w <= 0.0) break;
    v += w * a * (vnP(p, per) - 0.5);
    p = p * 2.0 + vec2(0.0, 5.7);
    per *= 2.0; a *= 0.5;
  }
  return 0.5 + v;
}
float ridgeP(float x, float oct) {
  float h = 0.0, a = 0.5, f = 1.0;
  for (int i = ZI; i < 9; i++) {
    float w = sat(oct - float(i));
    if (w <= 0.0) break;
    float n = 1.0 - abs(g1(x * f + float(i) * 3.71));
    h += w * a * n * n;
    f *= 2.07; a *= 0.48;
  }
  return h;
}
float rid2(vec2 p, float oct) {
  float s = 0.0, a = 0.5;
  for (int i = ZI; i < 6; i++) {
    float w = sat(oct - float(i));
    if (w <= 0.0) break;
    float n = 1.0 - abs(gn(p) * 1.6);
    s += w * a * n * n;
    p = RF * p * 2.1 + vec2(1.7, 9.2);
    a *= 0.56;
  }
  return s;
}
// octaves that resolve features of frequency f (cycles per scene unit) at this pixel size
float octs(float f, float lo, float hi) { return clamp(log2(0.5 / (f * PX)) + 1.0, lo, hi); }

// ---------------------------------------------------------------- sky
vec3 skyBase(vec2 p) {
  float h = max(p.y - YH, 0.0);
  vec3 c = mix(vec3(0.0105, 0.0150, 0.0270), vec3(0.0034, 0.0056, 0.0135), smoothstep(0.0, 0.32, h));
  c = mix(c, vec3(0.0016, 0.0026, 0.0078), smoothstep(0.28, 0.58, h));
  // airglow: green 557 nm band ~10 degrees up, red-orange 630 nm hugging the horizon
  c += vec3(0.0022, 0.0062, 0.0034) * exp(-sq((h - 0.07) / 0.065));
  c += vec3(0.0060, 0.0026, 0.0016) * exp(-h / 0.022);
  return c;
}
vec3 starTint(float r) {
  vec3 c = mix(vec3(1.0, 0.58, 0.34), vec3(1.0, 0.84, 0.66), smoothstep(0.0, 0.16, r));
  c = mix(c, vec3(1.0, 0.97, 0.93), smoothstep(0.16, 0.45, r));
  return mix(c, vec3(0.70, 0.80, 1.0), smoothstep(0.62, 0.95, r));
}
// one star per lucky cell: a pixel-sized Gaussian (crisp at any resolution),
// power-law brightness, scintillation stronger towards the horizon (tw)
vec3 starGrid(vec2 q, float cell, float prob, float F0, float seed, float tw) {
  vec2 g = q / cell + seed;
  vec4 h = h42(floor(g));
  if (h.x > prob) return vec3(0.0);
  vec2 d = (fract(g) - (0.14 + 0.72 * h.yz)) * cell;
  float sig = 0.62 * PX;
  float F = F0 * min(pow(max(h.w, 1e-3), -1.6), 140.0);
  float r2 = dot(d, d);
  float I = F * exp(-r2 / (2.0 * sig * sig));
  // the brightest few get a soft halo, a few pixels wide
  I += F * 0.010 * smoothstep(20.0, 90.0, F / F0) * exp(-sqrt(r2) / (2.4 * PX));
  float k = fract(h.x * 91.7);
  I *= 1.0 + tw * (0.6 * wav(0.6 + 1.6 * k, h.y * TAU) + 0.4 * wav(1.9 + 2.3 * fract(k * 7.3), h.z * TAU));
  return starTint(fract(h.y * 13.1 + h.z * 7.3)) * I;
}
// Milky Way frame: s along the band (up-left from the bulge), n across it; the band arches
vec2 mwUV(vec2 q) {
  vec2 r = q - MWC;
  float s = dot(r, MWD);
  float n = dot(r, vec2(-MWD.y, MWD.x)) - 0.20 * s * s;
  return vec2(s, n);
}
float mwBand(vec2 uv) { return exp(-sq(uv.y / mix(0.15, 0.10, smoothstep(0.0, 0.9, uv.x)))); }
// detail 0..1 drops the fine octaves (used for blurred reflections)
vec3 milkyWay(vec2 q, float detail) {
  vec2 uv = mwUV(q);
  float wid = mix(0.10, 0.066, smoothstep(0.0, 0.9, uv.x));
  float env = exp(-sq(uv.y / (wid * 2.0)));
  if (env < 0.02) return vec3(0.0);
  vec2 wv = vec2(fbm(uv * 4.0 + 3.1, 3.0), fbm(uv * 4.0 + 7.7, 3.0)) - 0.5;
  vec2 u2 = uv + 0.03 * wv;
  float n = u2.y;
  float core = exp(-sq(n / wid));
  float bulge = exp(-(sq(uv.x / 0.14) + sq(n / 0.075)));
  float oA = mix(2.0, octs(14.0, 1.0, 5.0), detail);
  float oB = mix(0.0, octs(90.0, 0.0, 4.0), detail);
  float oC = mix(2.0, octs(18.0, 1.0, 6.0), detail);
  float clouds = fbm(u2 * vec2(9.0, 14.0) + 2.0, oA);
  float fine = oB > 0.0 ? fbm(u2 * vec2(70.0, 90.0) + 5.0, oB) : 0.5;
  float dust = fbm(u2 * vec2(5.0, 16.0) + vec2(9.0, 1.0), oC);
  float dust2 = fbm(u2 * vec2(11.0, 30.0) + vec2(4.0, 6.0), oC - 1.0);
  // the Great Rift: a dark lane running along the band from the bulge, wandering
  float rc = 0.006 + 0.016 * (fbm(vec2(u2.x * 5.0, 3.0), 3.0) - 0.5) + 0.01 * u2.x;
  float rift = exp(-sq((n - rc) / mix(0.012, 0.020, sat(u2.x * 2.0)))) * smoothstep(-0.08, 0.12, u2.x);
  float dark = sat(smoothstep(0.50, 0.72, dust) * 0.8 + rift * (0.55 + 0.6 * smoothstep(0.35, 0.6, dust2)) + 0.5 * smoothstep(0.58, 0.75, dust2) * core);
  float b = env * 0.22 + core * (0.22 + 2.2 * sq(smoothstep(0.30, 0.85, clouds))) + bulge * 2.2;
  b *= 0.45 + 1.1 * smoothstep(0.25, 0.75, fine);
  b *= 1.0 - 0.88 * dark;
  vec3 col = mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.84, 0.62), sat(bulge * 1.3 + core * 0.22));
  // emission nebulae: small pink knots strung along the band near the bulge
  float neb = 0.0;
  for (int i = ZI; i < 3; i++) {
    float fi = float(i);
    vec2 c = vec2(0.02 + 0.13 * fi, -0.012 + 0.02 * sin(fi * 2.3));
    float nd = length((uv - c) / vec2(0.020 + 0.006 * fi, 0.013));
    neb += exp(-nd * nd) * (0.6 + 0.6 * fbm(uv * 60.0 + fi * 7.0, oA)) * (0.8 - 0.2 * fi);
  }
  col = col * b + vec3(1.0, 0.30, 0.42) * neb * 0.55 * (1.0 - 0.6 * dark);
  return col * 0.026;
}
// a shooting star: two independent schedules (40 s and 75 s slots), most slots empty
vec3 meteorS(vec2 q, float slot, float seed) {
  float ns = floor(TM / slot);
  vec4 h = h42(vec2(ns, seed));
  if (h.x > 0.55) return vec3(0.0);
  float dur = 0.55 + 0.6 * h.w;
  float t0 = 2.0 + (slot - 6.0) * h.y;
  float tt = TM - ns * slot - t0;
  if (tt < 0.0 || tt > dur + 2.5) return vec3(0.0);
  vec4 g = h42(vec2(ns, seed + 9.1));
  vec2 A = vec2(-0.70 + 1.4 * g.x, 0.66 + 0.30 * g.y);
  float ang = (g.z > 0.5 ? -0.55 : -2.59) - 0.5 * (g.w - 0.5);
  vec2 dir = vec2(cos(ang), sin(ang));
  float L = 0.14 + 0.18 * h.z;
  vec2 d = q - A;
  float al = dot(d, dir), pe = dot(d, vec2(-dir.y, dir.x));
  if (al < -0.01 || al > L + 0.02 || abs(pe) > 0.01) return vec3(0.0);
  float t = sat(tt / dur);
  float live = step(tt, dur);
  float head = t * L;
  float tail = head - (0.08 + 0.35 * t) * L;
  float along = smoothstep(tail, head, al) * step(al, head);
  float w = 0.55 * PX + 0.00025;
  float fade = sin(3.14159 * t);
  float I = along * along * exp(-pe * pe / (2.0 * w * w)) * fade * 1.6 * live;
  I += exp(-(sq(al - head) + pe * pe) / (2.0 * sq(0.9 * PX + 0.0005))) * fade * 3.5 * live;
  // persistent train: a faint wisp that lingers and spreads after the flash
  float age = max(tt - dur * 0.5, 0.0);
  float tr = smoothstep(L * 0.15, L * 0.6, al) * smoothstep(L * 1.0, L * 0.7, al) * step(al, head + 0.002);
  I += tr * exp(-pe * pe / (2.0 * sq(w + 0.0015 * age))) * exp(-age * 1.6) * 0.18 * smoothstep(0.0, 0.3, age);
  return mix(vec3(0.70, 1.0, 0.80), vec3(1.0, 0.92, 0.80), t) * I;
}
// thin low cloud drifting along the horizon: dark against the stars, faintly airglow-lit
vec4 wisps(vec2 q) {
  if (q.y < YH || q.y > 0.62) return vec4(0.0);
  float dr = mod(u_time, 1200.0) * (2.0 / 1200.0);
  vec2 s = vec2((q.x - dr) * 2.5, q.y * 26.0);
  float oct = octs(40.0, 2.0, 6.0);
  float n = fbmP(s, 5.0, oct);
  float n2 = fbmP(s * vec2(3.0, 1.6) + vec2(0.0, 3.3), 15.0, oct - 1.0);
  float env = exp(-sq((q.y - 0.468) / 0.030)) * (0.55 + 0.45 * smoothstep(-0.2, 0.5, q.x))
            + 0.75 * exp(-sq((q.y - 0.535) / 0.016)) * smoothstep(-0.7, -0.1, q.x) * smoothstep(0.75, 0.25, q.x);
  float d = sat((mix(n, n2, 0.35) * env - 0.20) * 3.2);
  if (d <= 0.0) return vec4(0.0);
  vec3 c = skyBase(q) * (0.55 + 0.5 * sat(n2 - n + 0.5)) + vec3(0.0012, 0.0018, 0.0016);
  return vec4(c, 1.0) * d * 0.88;
}
vec3 skyCol(vec2 q, float detail) {
  vec3 c = skyBase(q);
  float h = max(q.y - YH, 0.0);
  float ext = exp(-0.012 / max(h + 0.004, 0.001));   // extinction near the horizon
  float tw = 0.15 + 0.55 * exp(-h * 9.0);
  float band = mwBand(mwUV(q));
  float dens = 0.35 + 1.5 * band;
  float fa = smoothstep(2.0, 4.5, 0.0045 / PX);    // the faintest grid only once its cells span pixels
  vec3 st = starGrid(q, 0.0045, 0.28 * dens, 0.0032, 0.0, tw) * fa
          + starGrid(q, 0.0092, 0.22 * dens, 0.0050, 17.0, tw)
          + starGrid(q, 0.021, 0.24 * dens, 0.0085, 41.0, tw)
          + starGrid(q, 0.062, 0.32, 0.016, 73.0, tw)
          + starGrid(q, 0.0024, 0.6 * band * band, 0.0055, 91.0, tw) * smoothstep(2.2, 4.5, 0.0024 / PX);
  c += (st * detail + milkyWay(q, detail)) * ext;
  return c;
}
vec4 skyLin(vec2 p) {
  vec3 c = skyCol(p, 1.0);
  c += (meteorS(p, 40.0, 3.7) + meteorS(p, 75.0, 11.3)) * smoothstep(YH, YH + 0.08, p.y);
  vec4 w = wisps(p);
  c = c * (1.0 - w.a) + w.rgb;
  return vec4(c, 1.0);
}

// ---------------------------------------------------------------- distant island
float islandH(float x, float oct) {
  float e = smoothstep(0.10, 0.19, x) * smoothstep(0.68, 0.53, x);
  float h = 0.006 + 0.008 * exp(-sq((x - 0.26) / 0.05)) + 0.015 * exp(-sq((x - 0.42) / 0.055)) + 0.006 * exp(-sq((x - 0.56) / 0.028));
  h += 0.004 * (ridgeP(x * 22.0 + 3.0, oct) - 0.4);
  return YH - 0.012 + e * (h + 0.012);
}
vec4 islandLin(vec2 p) {
  vec2 q = p + u_par * (0.08 * PK);
  if (q.y > YH + 0.035 || q.y < YH - 0.015 || q.x < 0.08 || q.x > 0.72) return vec4(0.0);
  float H = islandH(q.x, octs(22.0, 2.0, 8.0));
  float a = smoothstep(AA, -AA, q.y - H);
  if (a <= 0.0) return vec4(0.0);
  // ~8 km away: a dark forested shape veiled by the airglow-lit air
  vec3 hz = skyBase(vec2(q.x, YH + 0.004));
  float tex = fbm(q * vec2(300.0, 500.0), octs(300.0, 1.0, 4.0));
  vec3 c = hz * (0.42 + 0.16 * tex) + hz * 0.35 * smoothstep(H - 0.006, H, q.y);
  return vec4(c, 1.0) * a;
}

// ---------------------------------------------------------------- headland and sea stacks
const float HB = YH - 0.0069;   // waterline at the foot of the headland (~350 m off)
const float SB = YH - 0.0215;   // waterline at the foot of the stacks (~110 m off)
const vec4 STK[3] = vec4[3](vec4(-0.336, 0.021, 0.098, 0.05), vec4(-0.262, 0.0115, 0.056, -0.10), vec4(-0.213, 0.0075, 0.021, 0.12));

// surf pulse on a rock: a wave hits every ~per seconds, each with its own strength.
// age = seconds since the last hit
float surfPulse(float per, float ph, float seed, out float age) {
  float nf = floor(TP / per + 0.5);
  float k = TM * nf / TP + ph;
  float i = mod(floor(k), nf);
  age = fract(k) * TP / nf;
  float amp = 0.35 + 0.65 * h11(i * 3.17 + seed * 13.0);
  return amp * smoothstep(0.0, 0.35, age) * exp(-age * 0.5);
}
// surf along the foot of the headland: each wave sweeps along it
float headPulse(float x, out float age) {
  return surfPulse(WT * 2.0, -x * 2.5 + 0.3 * n1(x * 30.0), 0.5, age) * (0.4 + 0.6 * n1(x * 45.0 + 3.0));
}
float headTop(float x, float oct) {
  float t = -0.405 - x;
  float body = 0.066 * smoothstep(0.0, 0.014, t) + 0.085 * smoothstep(0.03, 0.20, t) + 0.075 * smoothstep(0.20, 0.46, t);
  body += 0.024 * exp(-sq((x + 0.545) / 0.022)) + 0.010 * exp(-sq((x + 0.468) / 0.010));
  body += 0.014 * (ridgeP(x * 9.0 + 1.3, oct) - 0.4) * smoothstep(0.0, 0.06, t);
  body = max(body, 0.009 * exp(-sq((t - 0.002) / 0.007)));   // fallen blocks at the cliff foot
  return t < -0.02 ? HB - 0.05 : HB + body;
}
// signed distance (screen units) to a sea stack; nx: -1..1 across it, v: 0 at the waterline
float stackSD(vec2 q, vec4 S, float seed, out float nx, out float v) {
  float yt = YH + S.z;
  v = (q.y - SB) / (yt - SB);
  float c = S.x + S.w * S.z * v + 0.0025 * g1(v * 3.0 + seed);
  float w = S.y * (1.0 - 0.22 * v + 0.10 * sin(v * 6.0 + seed)) * (1.0 - 0.30 * exp(-sq((v - 0.08) / 0.06)));
  w += S.y * (0.10 * g1(v * 14.0 + seed * 2.0) + 0.05 * g1(v * 40.0 + seed) + 0.025 * g1(v * 110.0 + seed));
  nx = clamp((q.x - c) / max(w, 1e-4), -1.0, 1.0);
  float top = yt - S.y * 0.5 * nx * nx + S.y * 0.18 * g1(nx * 3.0 + seed) + S.y * 0.06 * g1(nx * 11.0 + seed * 3.0);
  return max(abs(q.x - c) - w, q.y - top);
}
// how much of the far sea (beyond the rocks' waterline) the rocks hide here: used
// by the sea layer so the feet of the rocks stand in front of the distant water
float rockCover(vec2 q) {
  if (q.y > YH + 0.004 || q.y < SB - 0.002 || q.x > -0.19) return 0.0;
  float c = 0.0;
  if (q.y > HB && q.x < -0.39) c = smoothstep(AA, -AA, q.y - headTop(q.x, 3.0));
  for (int i = ZI; i < 3; i++) {
    float nx, v;
    float d = stackSD(q, STK[i], float(i) * 7.3 + 1.0, nx, v);
    c = max(c, smoothstep(AA, -AA, d) * smoothstep(-AA, AA, q.y - SB));
  }
  return c;
}
// rock facets: vertically elongated Voronoi blocks. Returns (cell id hash, crack
// distance F2-F1); the block's tilt comes from the hash
vec2 facets(vec2 p, out vec2 tilt) {
  vec2 i = floor(p), f = fract(p);
  float d1 = 9.0, d2 = 9.0;
  vec2 best = vec2(0.0);
  for (int yy = -1; yy <= 1; yy++) {
    for (int xx = -1; xx <= 1; xx++) {
      vec2 g = vec2(float(xx), float(yy));
      vec2 c = i + g;
      vec2 o = g + 0.2 + 0.6 * h22(c) - f;
      float dd = dot(o, o);
      if (dd < d1) { d2 = d1; d1 = dd; best = c; } else if (dd < d2) { d2 = dd; }
    }
  }
  vec4 h = h42(best + 0.5);
  tilt = h.xy * 2.0 - 1.0;
  return vec2(h.z, sqrt(d2) - sqrt(d1));
}
// basalt, lit by the faint sky from above and by the surf glow from below
vec3 rockShade(vec2 q, vec2 sc, float base, float side, float glowI, float seed) {
  // big blocks, then smaller ones inside them, then fine relief
  vec2 t1, t2;
  vec2 wq = q * sc;
  vec2 wp = vec2(gn(wq * 0.35 + seed), gn(wq * 0.35 + seed + 4.2)) * 0.9 + vec2(gn(wq * 1.1), gn(wq * 1.1 + 2.7)) * 0.25;
  vec2 fa = facets(vec2(wq.x * 0.55, wq.y * 0.22) + wp + seed, t1);
  float o2 = octs(sc.x * 1.4, 0.0, 1.0);
  vec2 fb = o2 > 0.0 ? facets(vec2(wq.x * 1.4, wq.y * 0.75) + wp * 1.6 + seed + 7.0, t2) : vec2(0.5, 1.0);
  if (o2 <= 0.0) t2 = vec2(0.0);
  vec2 rp = vec2(q.x * sc.x, q.y * sc.y) * 2.0 + seed;
  float r0 = rid2(rp, octs(sc.x * 2.0, 0.0, 3.5));
  float pxs = PX * sc.x * 0.55;
  float crack = smoothstep(0.05 + pxs * 2.0, 0.0, fa.y) * sat(1.0 - pxs * 6.0);
  float crack2 = smoothstep(0.06 + PX * sc.x * 3.0, 0.0, fb.y) * o2 * 0.6;
  vec3 N = normalize(vec3(side * 0.8 + 0.35 * t1.x + 0.2 * t2.x, 0.30 + 0.30 * t1.y + 0.15 * t2.y, 1.0));
  float occ = (1.0 - 0.4 * crack) * (1.0 - 0.3 * crack2) * (0.7 + 0.6 * r0);
  float occB = 0.6 + 0.4 * r0;
  float alb = 0.075 * (0.7 + 0.6 * fa.x) * (0.85 + 0.3 * fb.x);
  vec3 c = alb * SKYL * 2.8 * (0.25 + 0.75 * sat(N.y * 0.8 + 0.2)) * occ;
  // airglow and the Milky Way behind the rocks: a faint cool rim on faces turned to the right
  c += alb * vec3(0.010, 0.012, 0.016) * sat(N.x) * occ;
  float up = max(q.y - base, 0.0);
  vec3 bio = mix(BIO1, BIO2, 0.45) * glowI * exp(-up / 0.010) * (0.35 + 0.65 * sat(N.z - 0.2 * N.y)) * occB * (1.0 - 0.6 * crack);
  return c + alb * bio * 2.2 * (0.4 + 0.6 * smoothstep(0.3, 0.7, n1(q.x * 35.0 + seed)));
}
// glowing whitewater thrown up at a rock's foot; x0/w: where and how wide
vec4 rockSpray(vec2 q, float x0, float w, float base, float I, float age, float seed, float hs) {
  float hgt = (0.006 + 0.022 * I) * hs * sat(age / 1.2) * (1.0 + 0.4 * sat(age - 1.0));
  float up = q.y - base;
  if (up < -0.004 || up > hgt * 1.6 + 0.004) return vec4(0.0);
  float dx = (q.x - x0) / (w * (1.15 + 0.5 * sat(age / 2.0)));
  if (abs(dx) > 1.6) return vec4(0.0);
  float n = fbm(vec2(q.x * 500.0, (up - age * 0.004) * 650.0) + seed, octs(650.0, 2.0, 5.0));
  float nb = fbm(vec2(q.x * 120.0 + seed, age * 0.3), 3.0);
  float prof = hgt * (1.0 - dx * dx * 0.45) * (0.45 + 0.9 * nb) * (0.85 + 0.3 * n);
  float d = sat((prof - up) / max(hgt * 0.35, 2.0 * PX)) * smoothstep(1.4, 0.9, abs(dx));
  float lace = smoothstep(0.35, 0.7, n);
  float a = d * (0.35 + 0.55 * lace) * sat(I * 2.5) * exp(-age * 0.25);
  float g = I * (0.7 + 0.8 * lace) * exp(-max(age - 0.6, 0.0) * 0.7);
  vec3 c = mix(BIO1, BIO2, sat(g * 0.8)) * g * 0.9 + vec3(0.004, 0.006, 0.008);
  return vec4(c, 1.0) * a;
}
vec4 rocksLin(vec2 p) {
  vec2 q = p + u_par * (0.20 * PK);
  if (q.x > -0.18 || q.y < SB - 0.01 || q.y > YH + 0.27) return vec4(0.0);
  vec4 acc = vec4(0.0);
  // the headland
  if (q.x < -0.38) {
    float oct = octs(9.0 * 2.0, 2.0, 9.0);
    float top = headTop(q.x, oct);
    float dy = q.y - top;
    if (dy < 0.03) {
      float s = clamp((headTop(q.x + 0.0015, 3.0) - headTop(q.x - 0.0015, 3.0)) / 0.003, -8.0, 8.0);
      float a = smoothstep(AA, -AA, dy / sqrt(1.0 + s * s)) * step(HB - 0.012, q.y);
      if (a > 0.0) {
        float age;
        float I = headPulse(q.x, age);
        vec3 c = rockShade(q, vec2(70.0, 55.0), HB, -0.25 * sat(s * 0.3), I, 0.0);
        // a thin rim where the sky glows past the crest
        c += skyBase(q) * 0.5 * exp(-max(-dy, 0.0) / (1.2 * PX + 0.0006)) * smoothstep(HB + 0.02, HB + 0.06, q.y);
        acc = vec4(c, 1.0) * a;
        acc = over(acc, rockSpray(q, q.x, 0.02, HB, I * smoothstep(0.35, 0.8, n1(q.x * 40.0 + 7.0)), age, 5.0, 0.22));
      }
    }
  }
  // the stacks, back to front
  for (int i = ZI; i < 3; i++) {
    vec4 S = STK[i];
    if (abs(q.x - S.x) > S.y * 3.0 + 0.02) continue;
    float seed = float(i) * 7.3 + 1.0;
    float nx, v;
    float d = stackSD(q, S, seed, nx, v);
    float age;
    float I = surfPulse(WT * (2.0 + float(i)), 0.21 + 0.37 * float(i), float(i), age);
    float a = smoothstep(AA, -AA, d) * step(SB - 0.01, q.y);
    if (a > 0.0) {
      vec3 c = rockShade(q, vec2(110.0, 90.0), SB, nx, I * 1.3, seed);
      c *= 0.65 + 0.35 * sqrt(max(1.0 - nx * nx, 0.0));
      c += skyBase(q) * 0.45 * exp(d / (1.2 * PX + 0.0005)) * smoothstep(SB + 0.01, SB + 0.04, q.y);
      // a wave-cut cave at the foot of the big stack: glows when the surf runs in
      if (i == 0) {
        float cave = smoothstep(0.0025, 0.0, length((q - vec2(S.x + 0.004, SB + 0.004)) / vec2(1.4, 1.0)) - 0.0035);
        c = mix(c, mix(BIO1, BIO2, 0.6) * I * 0.4 + vec3(0.0004, 0.0006, 0.001), cave);
      }
      acc = over(acc, vec4(c, 1.0) * a);
    }
    acc = over(acc, rockSpray(q, S.x, S.y, SB, I, age, seed, 1.0 - 0.25 * float(i)));
  }
  return acc;
}

// ---------------------------------------------------------------- wave model
// shoreline (metres from the camera) and crest wiggle, both per screen column
float shoreZ(float x) { return 11.0 - 2.2 * x + 0.5 * sin(x * 4.3 + 0.8) + 0.25 * sin(x * 11.0 + 2.0); }
float wig(float x) { return 0.16 * sin(x * 2.3 + 0.4) + 0.07 * sin(x * 6.1 + 1.9) + 0.03 * sin(x * 13.0); }
float phaseU(float r, float x) { return TM / WT + KW * sqrt(max(r, 0.0) + CW) + wig(x); }
// per-wave identity: (size, jitter, peel peak, seed). Sets: a 10-wave swell envelope
vec4 waveK(float n) {
  float id = mod(n, NB);
  vec4 h = h42(vec2(id, 7.31));
  float set = 0.5 + 0.5 * sin(TAU * id / 10.0 + 0.6);
  return vec4(clamp(0.34 + 0.58 * set * set + 0.30 * (h.x - 0.5), 0.2, 1.0), h.y, -0.6 + 1.3 * h.z, h.w);
}
// where wave n breaks along column x: big waves break further out; the break
// starts at the peel peak and runs along the crest
float breakR(float n, float x, vec4 k) {
  float id = mod(n, NB);
  float rb = 3.0 + 27.0 * k.x * k.x + 4.0 * (k.y - 0.5) - 8.5 * sqrt(sq(x - k.z) + 0.004) + 3.0 * (n1(x * 6.0 + id * 3.7) - 0.5);
  return max(rb, 1.2);
}
// wave n at column x: rc crest distance offshore, H height, Lf face width,
// b metres run since it broke (< 0: not yet). False once it is ashore.
bool waveAt(float n, float x, out float rc, out float H, out float Lf, out float b, out vec4 k) {
  k = waveK(n);
  float a = (n - TM / WT - wig(x) - 0.12 * (n1(x * 5.0 + k.w * 40.0) - 0.5)) / KW;
  rc = 0.0; H = 0.0; Lf = 1.0; b = -1.0;
  if (a <= 2.01) return false;   // sqrt(CW): reached the shoreline, now part of the wash
  rc = a * a - CW;
  float rb = breakR(n, x, k);
  b = rb - rc;
  float id = mod(n, NB);
  float Hm = 1.0 * k.x * (0.35 + 0.80 * sq(n1(x * 2.6 + id * 5.1)) + 0.20 * n1(x * 9.0 + id * 2.3));
  if (b < 0.0) {
    float g = sat(1.0 - (rc - rb) / 24.0);
    H = Hm * (0.20 + 0.80 * g * g) * sat(rc / 4.0);
    Lf = mix(0.32 * 2.0 * a / KW, 0.6 * H, g * g);
  } else {
    H = Hm * (0.24 + 0.76 * exp(-max(b - 1.8, 0.0) / 3.5)) * sat(rc / 4.0);
    Lf = mix(0.6 * H, 1.1 * H + 0.4 * sat(rc / 2.0), sat(b / 3.0));
  }
  return true;
}
// bioluminescent emission: deep blue when faint, cyan and near-white when bright
vec3 bioCol(float g) { return mix(BIO1, BIO2, sat(g * 0.45)) * g; }
// foam lacework on the water: filaments thicken into solid foam as density fd rises.
// P in metres, fp = metres per pixel
float lace(vec2 P, float fd, float fp) {
  if (fd < 0.02) return 0.0;
  vec2 w = vec2(gn(P * 0.4), gn(P * 0.4 + 7.1));
  vec2 s = P * 1.7 + w * 1.4;
  float aa1 = fp * 3.4;
  float wd = 0.035 + 0.5 * fd * fd;
  float l = smoothstep(wd + aa1, max(wd - aa1, 0.0), abs(gn(s))) * min(1.0, wd / aa1 + 0.15);
  float fo = sat(log2(0.3 / (fp * 4.0)) + 1.0);
  if (fo > 0.0) {
    float aa2 = aa1 * 2.6;
    float l2 = smoothstep(wd * 0.7 + aa2, max(wd * 0.7 - aa2, 0.0), abs(gn(s * 2.6 + 3.3)));
    l = max(l, l2 * 0.75 * fo);
  }
  float pt = smoothstep(0.25, 0.75, vn(P * 0.3) + fd * 0.55);
  float dense = smoothstep(0.6, 1.0, fd);
  if (dense > 0.0) {
    float aah = fp * 9.0;
    float hole = smoothstep(0.30 + aah, 0.30 - aah, abs(gn(P * 6.0 + w * 2.0))) * smoothstep(0.2, 0.6, vn(P * 2.0 + 5.0));
    dense *= 1.0 - 0.75 * hole * sat(1.0 - aah * 2.0);
  }
  return sat(max(l * pt, dense));
}

// ---------------------------------------------------------------- open sea & mist
// silhouette of the rocks (cheap) for their reflections
float rockMask(vec2 q) {
  if (q.x > -0.19 || q.y < SB) return 0.0;
  float c = 0.0;
  if (q.x < -0.39) c = smoothstep(AA, -AA, q.y - headTop(q.x, 3.0));
  for (int i = ZI; i < 3; i++) {
    float nx, v;
    c = max(c, smoothstep(AA, -AA, stackSD(q, STK[i], float(i) * 7.3 + 1.0, nx, v)));
  }
  return c;
}
vec4 seaLin(vec2 p, vec2 pr) {
  vec2 q = p + u_par * (0.35 * PK);
  vec4 acc = vec4(0.0);
  float d = YH - q.y;
  if (d > 0.0) {
    float Z = CAMH / d;
    float X = q.x * Z;
    float r = Z - shoreZ(q.x);
    float fp = PX * Z * Z / CAMH;   // metres per pixel along the ground
    // swell: the same phase field as the breakers, plus a cross-sea and fine chop
    float u = phaseU(r, q.x);
    float amp = 0.035 + 0.05 * smoothstep(90.0, 20.0, r);
    float sl = amp * sin(TAU * u) * (0.7 + 0.3 * n1(X * 0.04 + 2.0));
    sl += 0.018 * sin(X * 0.21 + Z * 0.43 + TAU * cyc(1.0 / 7.7, 0.0));
    float chf = sat(log2(0.6 / (fp * 2.0)));
    vec2 P = vec2(X, Z);
    float drift = TM * (64.0 / TP);
    sl += 0.035 * chf * (vnP(vec2(P.x * 0.5 - drift, P.y * 0.9), 64.0) - 0.5);
    float cth = d / sqrt(1.0 + d * d);
    float F = 0.02 + 0.98 * pow(1.0 - cth, 5.0);
    float yr = YH + d + 2.0 * sl * min(d * 6.0, 1.0);
    vec2 qr = vec2(q.x + 0.004 * sl * 10.0, yr);
    vec3 refl = skyBase(qr) + milkyWay(qr, 0.0) * 0.75;
    // rocks seen in the water: dark shapes, their surf glow streaked below them
    vec2 qm = vec2(pr.x, YH + (YH - pr.y) * 0.97 + 2.0 * sl * 0.5);
    float rm = rockMask(qm);
    refl = mix(refl, refl * 0.2, rm);
    float rmb = qm.y - SB;
    if (rm > 0.0 && rmb < 0.02 && pr.x < -0.19) {
      float age;
      float si = clamp(floor((pr.x + 0.36) / 0.06), 0.0, 2.0);
      float I = pr.x < -0.39 ? headPulse(pr.x, age) : surfPulse(WT * (2.0 + si), 0.21 + 0.37 * si, si, age);
      refl += bioCol(I * 0.5) * exp(-max(rmb, 0.0) / 0.006) * rm;
    }
    vec3 body = vec3(0.0004, 0.0012, 0.0022) + bioCol(0.006) * smoothstep(45.0, 5.0, r);
    vec3 c = mix(body, refl, F);
    // a distant outer reef: thin lines of surf flaring now and then
    float Zr = 150.0 + 25.0 * sin(q.x * 5.0);
    float yrf = YH - CAMH / Zr;
    if (abs(q.y - yrf) < 0.01 && q.x > -0.17 && q.x < 0.2) {
      float age;
      float I = surfPulse(WT * 3.0, q.x * 3.0, 7.0, age) * smoothstep(-0.17, -0.1, q.x) * smoothstep(0.2, 0.08, q.x) * (0.4 + 0.6 * n1(q.x * 60.0));
      float lw = 0.6 * PX + 0.0006;
      c += bioCol(I * 1.2) * exp(-sq((q.y - yrf - 0.0004) / lw)) * exp(-age * 0.6);
      c += bioCol(I * 0.25) * exp(-max(yrf - q.y, 0.0) / 0.004) * step(q.y, yrf) * exp(-age * 0.6);
    }
    float cover = rockCover(pr);
    acc = vec4(c, 1.0) * (1.0 - cover) * smoothstep(-3.0, -1.5, r);
  }
  // sea mist lying along the horizon, thickest by the headland
  float my = q.y - YH;
  float env = exp(-sq((my - 0.003) / 0.011)) * (0.45 + 0.55 * smoothstep(0.0, -0.45, q.x)) + 0.35 * exp(-sq((my - 0.012) / 0.008)) * smoothstep(-0.1, 0.4, q.x);
  if (env > 0.02) {
    float dr = mod(u_time, 1500.0) * (3.0 / 1500.0);
    float oct = octs(80.0, 2.0, 6.0);
    float n = fbmP(vec2((q.x - dr) * 6.0, my * 90.0), 18.0, oct);
    float n2 = fbmP(vec2((q.x - dr * 2.0) * 13.0, my * 160.0 + 4.0), 39.0, oct - 1.0);
    float dens = sat((mix(n, n2, 0.4) * env - 0.26) * 3.0) * 0.6;
    vec3 mc = skyBase(vec2(q.x, YH + 0.012)) * (0.9 + 0.3 * n2);
    acc = over(acc, vec4(mc, 1.0) * dens);
  }
  return acc;
}

// ---------------------------------------------------------------- glowing breakers
// the sky as rough water sees it: no stars, a soft Milky Way
vec3 seaSky(vec2 qr) {
  vec2 uv = mwUV(qr);
  float core = exp(-sq(uv.y / 0.09));
  float bulge = exp(-(sq(uv.x / 0.16) + sq(uv.y / 0.09)));
  vec3 mw = mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.84, 0.62), sat(bulge * 1.3)) * (core * 0.45 + bulge * 1.8) * 0.026;
  return skyBase(qr) + mw;
}
// light emitted up a wave face at height fraction v (0 trough .. 1 crest)
float faceGlow(float v, float lipI, float cur, float white, float boreI, float boom, float fpx) {
  float lw = max(0.07, 1.5 / max(fpx, 1.0));
  float g = lipI * (exp(-sq((1.0 - v) / lw)) + 0.22 * exp(-(1.0 - v) * 4.0));
  float edge = 1.0 - cur * 1.05;
  float inC = smoothstep(edge - 0.04, edge + 0.04, v) * step(0.001, cur) * (1.0 - white);
  g += inC * (0.9 + 1.8 * exp(-sq((v - edge) / 0.07))) * smoothstep(0.0, 0.25, cur);
  g += white * (boreI * (0.55 + 0.6 * v) + boom * 2.2 * (0.5 + 0.5 * v));
  return g;
}
// now and then a fish darts through the shallows and its wake flashes blue.
// (X, Z): ground point in metres; slots of slot seconds, most of them empty
float fishWake(vec2 G, float slot, float seed) {
  float ns = floor(TM / slot);
  vec4 h = h42(vec2(ns, seed));
  if (h.x > 0.6) return 0.0;
  float dur = 2.2 + 1.8 * h.y;
  float tt = TM - ns * slot - 1.0 - (slot - dur - 6.0) * h.z;
  if (tt < 0.0 || tt > dur + 4.0) return 0.0;
  vec4 g = h42(vec2(ns, seed + 5.3));
  float x0 = -0.55 + 1.1 * g.y;
  float Zs0 = shoreZ(x0) + 4.0 + 10.0 * g.x;
  vec2 P0 = vec2(x0 * Zs0, Zs0);
  float ang = (g.z - 0.5) * 0.9 + (g.w > 0.5 ? 0.0 : 3.14159);
  vec2 dir = vec2(cos(ang), sin(ang));
  float head = min(tt, dur) * (2.2 + 1.2 * h.w);
  vec2 d = G - P0;
  float s = dot(d, dir);
  if (s < head - 4.5 || s > head + 0.4) return 0.0;
  float lat = dot(d, vec2(-dir.y, dir.x)) - 0.30 * sin(s * 1.4 + seed) * smoothstep(0.0, 1.0, s);
  float back = max(head - s, 0.0);
  float age = back / 2.5 + max(tt - dur, 0.0);
  float on = smoothstep(head + 0.3, head - 0.1, s) * smoothstep(-0.2, 0.6, s) * exp(-age * 1.1);
  // churned water along the track, and the two arms of the V spreading behind
  float w = 0.10 + 0.10 * back;
  float core = exp(-lat * lat / (w * w)) * (0.5 + 0.8 * vn(vec2(s * 5.0, lat * 12.0)));
  float arm = abs(abs(lat) - 0.33 * back);
  float wa = 0.05 + 0.03 * back;
  float arms = exp(-arm * arm / (wa * wa)) * 0.7 * smoothstep(0.0, 0.6, back) * (0.4 + 0.9 * vn(vec2(s * 9.0, lat * 9.0 + 3.0)));
  return on * (core + arms) * (1.0 + 2.5 * exp(-back * back * 4.0));
}
vec4 breakersLin(vec2 p) {
  vec2 q = p + u_par * (0.55 * PK);
  float d0 = YH - q.y;
  if (d0 < 0.03) return vec4(0.0);
  float Z0 = CAMH / d0;
  float zs = shoreZ(q.x);
  float r0 = Z0 - zs;
  if (r0 < -0.5) return vec4(0.0);
  float fp0 = PX * Z0 * Z0 / CAMH;
  float u0 = phaseU(r0, q.x);
  float n0 = floor(u0);
  vec4 acc = vec4(0.0);
  // 1. glowing lace left on the surface by the last wave that broke here
  {
    vec4 k = waveK(n0);
    float rb = breakR(n0, q.x, k);
    float del = u0 - n0;   // wave periods since its crest passed
    if (r0 < rb && del < 0.9 && r0 > 0.0) {
      float run = rb - r0;
      float id = mod(n0, NB);
      float str = smoothstep(0.0, 2.5, run) * (1.1 * exp(-max(run - 2.2, 0.0) / 6.5) + 0.07) * (0.5 + k.x);
      float fd = sat(1.15 * exp(-del * 2.6) * (0.55 + 0.6 * k.x));
      vec2 P = vec2(q.x * Z0, Z0) + vec2(id * 13.7, del * 1.6);
      float l = lace(P, fd, fp0);
      float gx = 0.45 + 1.1 * n1(q.x * Z0 * 0.22 + id * 3.3);
      float g = str * gx * exp(-del * WT / 1.7) * (0.35 + 0.9 * l);
      float on = smoothstep(0.0, 2.0, run);
      vec3 c = (bioCol(g * 1.2) * l + vec3(0.007, 0.009, 0.013) * l * fd) * on;
      acc = vec4(c, sat(l * fd * 1.1) * on);
    }
    if (r0 > 1.5 && r0 < 26.0) {
      vec2 G = vec2(q.x * Z0, Z0);
      float fw = fishWake(G, 37.5, 2.3) + fishWake(G, 60.0, 8.9);
      if (fw > 0.002) acc = over(acc, emis(bioCol(fw * 1.4)));
    }
  }
  // 2. wave faces and their reflections, far to near: from two crests behind this
  // ground point to the nearest crest that could still rise above the view ray
  float nmin = floor(phaseU(max(0.25 * Z0 - zs, 0.0), q.x)) - 1.0;
  for (int j = ZI; j < 9; j++) {
    float n = n0 + 2.0 - float(j);
    if (n < nmin) break;
    float rc, H, Lf, b;
    vec4 k;
    if (!waveAt(n, q.x, rc, H, Lf, b, k)) continue;
    float Zc = zs + rc;
    float id = mod(n, NB);
    float X = q.x * Zc;
    float tau = b / 2.2;
    float stp = b >= 0.0 ? 1.0 : sq(sat(1.0 + b / 24.0));   // steepness: swell .. about to pitch
    float pre = b < 0.0 ? smoothstep(-6.0, 0.0, b) : 0.0;
    float lipI = b < 0.0 ? 0.30 * pre * pre : (0.3 + 3.0 * smoothstep(0.0, 0.7, tau)) * exp(-max(tau - 0.7, 0.0) * 1.6);
    float boom = b > 0.0 ? exp(-sq((tau - 1.15) / 0.5)) * 0.75 : 0.0;
    float white = b > 0.0 ? smoothstep(0.75, 1.3, tau) : 0.0;
    float boreI = b > 0.0 ? smoothstep(0.7, 1.3, tau) * (1.0 * exp(-max(b - 2.2, 0.0) / 5.0) + 0.05) * sat(rc / 2.0) : 0.0;
    float cur = b > 0.0 ? sat(tau) : 0.0;
    float gx = (0.45 + 1.1 * n1(X * 0.22 + id * 3.3) * (0.6 + 0.4 * n1(X * 0.9 + id * 1.7))) * (0.55 + 0.6 * k.x);
    // whitewater piles up at the explosion; its top is ragged and tumbling
    float Ht = H * (1.0 + 0.25 * boom);
    if (white > 0.0) Ht *= 1.0 + white * (0.28 * (fbm(vec2(X * 1.3, b * 0.7 + id), 3.0) - 0.45) + 0.12 * (vn(vec2(X * 6.0, b * 2.0 + id)) - 0.5));
    float Zb = max(Zc - Lf, 0.6);
    float yC = YH - (CAMH - Ht) / Zc;
    float yB = YH - CAMH / Zb;
    float yR = YH - (CAMH + Ht) / Zc;
    float fpx = (yC - yB) / PX;
    float gTop = (lipI + boom * 2.2 + boreI * white * 0.8) * gx * sat(rc / 1.2);
    // reflection of the glowing face in the water in front of it
    if (q.y < yB && gTop > 0.01) {
      float span = max(yB - yR, PX);
      float vr = (yB - q.y) / span;
      if (vr < 3.0) {
        float rip = sat(0.5 + 1.8 * (vnP(vec2((yB - q.y) / span * 7.0 - TM * (32.0 / TP), X * 1.6 + id), 32.0) - 0.5) + 0.3 * gn(vec2(X * 5.0, (yB - q.y) / span * 16.0 + id)));
        float vv = sat(vr + 0.12 * (rip - 0.5));
        float gr = faceGlow(vv, lipI, cur, white, boreI, boom, fpx) * gx;
        gr *= vr < 1.0 ? 1.0 : exp(-(vr - 1.0) * 1.6);
        float fr = 0.22 * (0.25 + 1.4 * rip * rip);
        acc = over(acc, emis(bioCol(gr * fr)));
      }
    }
    // the face
    if (q.y > yB - AA && q.y < yC + AA + 0.3 * white * (yC - yB)) {
      float v = sat((q.y - yB) / max(yC - yB, 1e-5));
      float hh = v * Ht;
      vec2 F = vec2(X, hh);
      float fpm = fp0 * 0.5 + PX * Zc;   // metres per pixel on the face
      // the face tilts towards us, so it mirrors higher, darker sky (and less of it);
      // streaks of water drawn up the face
      float stf = sat(log2(0.2 / (fpm * 3.0)) + 1.0);
      float streak = 0.5 + stf * (vn(vec2(X * 5.0, hh * 0.8 - b * 0.3)) - 0.5);
      float tanA = mix(0.10, 1.3, stp) * (0.25 + 0.75 * v);
      float dq = max(YH - q.y, 0.0) + tanA;
      float Ff = 0.02 + 0.98 * pow(1.0 - dq / sqrt(1.0 + dq * dq), 5.0);
      vec3 face = mix(vec3(0.0004, 0.0012, 0.0022), seaSky(vec2(q.x, YH + max(YH - q.y, 0.0) + 2.0 * tanA)), Ff) * (0.75 + 0.5 * streak);
      float g = faceGlow(v, lipI, cur, white, boreI, boom, fpx);
      // texture in the falling curtain and the whitewater
      float fo = 0.5;
      if (cur > 0.0) {
        float fsc = sat(log2(0.25 / (fpm * 2.0)) + 1.0);
        // the falling curtain: streaks; the bore: tumbling foam that thins to lace
        float fall = fbm(vec2(X * 5.0 + 0.6 * vn(vec2(hh * 3.0, X)), hh * 0.6 + b * 1.3), 1.0 + 3.0 * fsc) * 0.6 + 0.4 * vn(vec2(X * 15.0, hh * 2.5 + b * 1.8));
        float fdn = sat(1.25 - b / 12.0) * (0.75 + 0.25 * v);
        float lc = lace(vec2(X * 0.8 + id * 3.0, hh * 4.0 - b * 0.7), fdn, fpm * 2.0);
        float roll = fbm(vec2(X * 0.9 + id + 0.3 * gn(vec2(hh * 6.0, X)), hh * 7.0 - b * 1.6), 1.0 + 3.0 * fsc);
        float tum = mix(0.10, 1.0, lc) * (0.35 + 1.1 * smoothstep(0.3, 0.75, roll));
        fo = mix(fall, tum, white);
        g *= mix(0.5 + 0.9 * smoothstep(0.25, 0.8, fall), 0.08 + 1.25 * tum, white);
      }
      vec3 foamGrey = vec3(0.006, 0.008, 0.012) * (0.3 + fo);
      vec3 col = mix(face, foamGrey, white * smoothstep(0.25, 0.6, fo)) + bioCol(g * gx);
      // edges: crisp crest on clean water, soft spray-fringed top on whitewater; the
      // face melts into the water surface at its foot
      float soft = AA + white * 0.18 * (yC - yB) + (1.0 - stp) * 0.45 * (yC - yB);
      float a = smoothstep(yC + soft, yC - soft, q.y) * (b < 0.0 ? smoothstep(75.0, 35.0, rc) : 1.0) * sat(rc / 1.2);
      a *= mix(smoothstep(0.0, 0.35, v), smoothstep(yB - AA, yB + AA, q.y), max(white, cur));
      acc = over(acc, vec4(col, 1.0) * a);
    }
    // glow scattered in the spray and humid air above the crest
    if (q.y > yC - AA && gTop > 0.02) {
      float hs = 0.32 * (yC - yB) + 2.0 * PX;
      float hd = q.y - yC;
      float halo = gTop * 0.28 * exp(-max(hd, 0.0) / hs) * smoothstep(-AA, AA, hd);
      // spray droplets flung above the explosion
      if (boom > 0.05) {
        vec2 sp = vec2(X * 14.0, hd / max(yC - yB, PX) * 9.0 + b * 3.0);
        vec4 sh = h42(floor(sp) + id);
        float dd = length((fract(sp) - 0.2 - 0.6 * sh.xy) * vec2(1.0 / 14.0, max(yC - yB, PX) / 9.0)) / PX;
        halo += boom * gx * step(0.8, sh.z) * exp(-dd * dd * 0.6) * 2.5 * exp(-max(hd, 0.0) / (hs * 2.5));
      }
      acc = over(acc, emis(bioCol(halo)));
    }
  }
  return acc;
}

// pebbles and shells on the ground plane (cell grid in metres)
vec4 pebbles(vec2 P, float fp, float sg) {
  vec4 acc = vec4(0.0);
  for (int k = ZI; k < 2; k++) {
    float cs = k == 0 ? 0.45 : 0.23;
    vec2 g = P / cs + float(k) * 17.0;
    vec4 h = h42(floor(g));
    float isShell = step(0.93, h.w);
    if (h.z > (k == 0 ? 0.20 : 0.12) && isShell < 0.5) continue;
    vec2 cp = (fract(g) - 0.5 - (h.xy - 0.5) * 0.5) * cs;
    float rr = (k == 0 ? 0.028 : 0.014) * (0.5 + h.x);
    vec2 l = rot(h.y * 6.28) * cp / rr;
    l.y *= 1.0 + 0.6 * h.w;
    float dl = length(l);
    float aa = fp / rr * 1.2;
    float m = smoothstep(1.0 + aa, 1.0 - aa, dl);
    if (m <= 0.0) continue;
    vec3 alb;
    float sh;
    if (isShell > 0.5) {
      // cockle: a fan with radial ribs, pale
      float ang = atan(l.y, l.x);
      float rib = 0.75 + 0.25 * sin(ang * 18.0);
      alb = vec3(0.62, 0.56, 0.50) * mix(1.0, rib, sat(1.0 - aa * 3.0));
      sh = 0.6 + 0.4 * sat(-l.y * 0.8 + 0.4) * (0.8 + 0.2 * dl);
    } else {
      alb = mix(vec3(0.10, 0.10, 0.11), vec3(0.32, 0.30, 0.28), h.z * 4.0) * (h.w > 0.85 ? 2.2 : 1.0);
      sh = 0.45 + 0.55 * sat(0.6 - l.y * 0.7) * sqrt(max(1.0 - dl * dl, 0.0));
    }
    vec3 c = alb * (SKYL * 2.0 * sh + bioCol(sg * 0.10) * sat(0.4 - l.y * 0.6));
    c += (SKYL * 0.6 + bioCol(sg * 0.05)) * exp(-dot(l - vec2(0.1, -0.35), l - vec2(0.1, -0.35)) * 14.0) * (isShell > 0.5 ? 0.3 : 1.0);
    acc = over(acc, vec4(c, 1.0) * m);
  }
  return acc;
}
// ---------------------------------------------------------------- wash & wet sand
// run-up of wave n (metres up the beach), with cusps along the shore
float runUp(float n, float X) {
  vec4 k = waveK(n);
  float id = mod(n, NB);
  return (0.7 + 2.5 * k.x) * (0.78 + 0.44 * n1(X * 0.12 + id * 7.7)) + 0.35 * (n1(X * 1.1 + id * 5.3) - 0.5) + 0.12 * (n1(X * 3.7 + id * 2.1) - 0.5);
}
// swash edge (fraction of the run-up) over one wave period: a fast rush up, a
// smooth turn at the top, the backwash draining away
float swEdge(float phi) {
  if (phi < 0.3) { float t = 1.0 - phi / 0.3; return 1.0 - t * t; }
  return 1.0 - smoothstep(0.0, 1.0, (phi - 0.3) / 0.7);
}
float invSS(float y) { return 0.5 - sin(asin(clamp(1.0 - 2.0 * y, -1.0, 1.0)) / 3.0); }
// when the backwash uncovers height up again
float dryTime(float up, float Rc) { return 0.3 + 0.7 * invSS(1.0 - sat(up / Rc)); }
// glow of the swash and shore break at column x (lights the sand)
float shoreGlow1(float x) {
  float ph = phaseU(0.0, x);
  float phi = fract(ph);
  vec4 k = waveK(floor(ph));
  float g = (0.5 + 0.9 * k.x) * exp(-phi * 3.5);
  // the next bore running in: its light hands over to the swash as it lands
  vec4 k2 = waveK(floor(ph) + 1.0);
  g += (0.5 + 0.9 * k2.x) * sq(smoothstep(0.55, 1.0, phi));
  return g;
}
float shoreGlow(float x) { return 0.25 * shoreGlow1(x - 0.06) + 0.5 * shoreGlow1(x) + 0.25 * shoreGlow1(x + 0.06); }
vec3 sandAlb(vec2 P, float fp) {
  float t = fbm(P * 1.3, 3.0);
  float gr = sat(log2(0.004 / fp) + 1.0);
  float grain = gr > 0.0 ? vn(P * 260.0) * 0.6 + vn(P * 610.0) * 0.4 : 0.5;
  vec3 a = mix(vec3(0.30, 0.28, 0.25), vec3(0.38, 0.35, 0.30), t);
  return a * (1.0 + 0.30 * (grain - 0.5) * gr);
}
vec4 washLin(vec2 p) {
  vec2 q = p + u_par * (0.80 * PK);
  float d0 = YH - q.y;
  if (d0 < 0.12) return vec4(0.0);
  float Z0 = CAMH / d0;
  float zs = shoreZ(q.x);
  float r0 = Z0 - zs;
  if (r0 > 1.0 || r0 < -4.6) return vec4(0.0);
  float X0 = q.x * Z0;
  vec2 P = vec2(X0, Z0);
  float fp = PX * Z0 * Z0 / CAMH;
  float up = -r0;
  // the current swash: wave n reached the shoreline phi wave periods ago
  float ph = phaseU(0.0, q.x);
  float ns = floor(ph), phi = ph - ns;
  float Xs = q.x * zs;
  float Rc = runUp(ns, Xs), Rp = runUp(ns - 1.0, Xs);
  vec4 kc = waveK(ns);
  float eNow = swEdge(phi) * Rc;
  float dd = eNow - up;
  float fz = fp * 1.2;
  float cover = smoothstep(-fz, fz, dd);
  float wet = 0.0, rem = 0.0;
  if (up > 0.0 && up < Rc) {
    float pr = dryTime(up, Rc);
    if (phi > pr) { wet = exp(-(phi - pr) * 2.6); rem = exp(-(phi - pr) * 5.0); }
  }
  if (up > 0.0 && up < Rp) wet = max(wet, exp(-(phi + 1.0 - dryTime(up, Rp)) * 2.6));
  wet = max(max(wet, cover), smoothstep(1.6, 0.0, up) * 0.85);
  // sand: smooth swash-zone sand with pits and the faint line of the last high wash
  vec3 alb = sandAlb(P, fp) * mix(1.0, 0.42, wet);
  float mark = exp(-sq((up - Rp * swEdge(0.3) + 0.08 * (n1(X0 * 3.0) - 0.5)) / 0.05)) * (1.0 - cover) * step(0.0, up);
  mark *= smoothstep(0.3, 0.7, n1(X0 * 1.7 + 3.0)) * (0.5 + 0.5 * vn(P * vec2(20.0, 60.0)));
  alb *= 1.0 - 0.30 * mark;
  vec3 c = alb * SKYL * 2.2;
  float sg = shoreGlow(q.x);
  // pebbles and shells lying in the swash zone, darker and glossy when wet
  vec4 pb = pebbles(P + 31.0, fp, sg);
  c = c * (1.0 - pb.a) + pb.rgb * mix(1.0, 0.7, wet);
  // light from the glowing shore break, from the sea side
  c += alb * bioCol(sg * 0.10) / (1.0 + sq(max(up, 0.0) / 2.0));
  // mirror: the wet sand and the swash sheet reflect the sky, the rocks and the glow
  float cth = d0 / sqrt(1.0 + d0 * d0);
  float F = 0.02 + 0.98 * pow(1.0 - cth, 5.0);
  float drift = TM * (64.0 / TP);
  float rp = vnP(vec2(P.x * 3.0 - drift, P.y * 5.0), 64.0) - 0.5;
  float smooth_ = cover;   // a water film is a clean mirror; drying sand blurs it
  vec2 qr = vec2(q.x + rp * 0.004 * (1.0 - 0.6 * smooth_), YH + d0 + rp * mix(0.03, 0.006, smooth_));
  vec3 refl = skyCol(qr, mix(0.0, 1.0, smooth_ * 0.85 + 0.15 * wet));
  float rm = rockMask(vec2(qr.x + u_par.x * (0.2 - 0.8) * PK, qr.y));
  refl = mix(refl, refl * 0.15, rm);
  float rk = (0.25 + 0.75 * smooth_) * wet;
  c = mix(c, refl, F * rk) + refl * F * rk * 0.4;
  // glow of the next wave reflected in the wet beach
  {
    for (int j = ZI; j < 2; j++) {
    float rc, H, Lf, b;
    vec4 k;
    float n = ns + 1.0 + float(j);
    float xj = q.x + 0.036 * (vnP(vec2(P.x * 1.3 - drift, P.y * 7.0), 64.0) - 0.5) + 0.006 * rp;
    if (waveAt(n, xj, rc, H, Lf, b, k)) {
      float Zc = zs + rc;
      float yB = YH - CAMH / max(Zc - Lf, 0.6);
      float yR = YH - (CAMH + H) / Zc;
      float tau = b / 2.2;
      float lipI = b < 0.0 ? 0.3 * sq(smoothstep(-6.0, 0.0, b)) : (0.3 + 3.0 * smoothstep(0.0, 0.7, tau)) * exp(-max(tau - 0.7, 0.0) * 1.6);
      float boreI = b > 0.0 ? smoothstep(0.7, 1.3, tau) * (1.0 * exp(-max(b - 2.2, 0.0) / 5.0) + 0.05) : 0.0;
      float gT = (lipI + boreI * 0.8) * (0.55 + 0.6 * k.x) * smoothstep(0.0, 2.5, rc);
      float span = max(yB - yR, PX);
      float vr = (yB - q.y) / span;
      float gr = gT * exp(-max(vr - 1.0, 0.0) * (0.6 + 0.8 * (1.0 - smooth_))) * step(0.0, vr) * (0.5 + 1.0 * (rp + 0.5));
      c += bioCol(gr * 0.40 * F * 2.0) * wet;
    }
    }
  }
  // the sheet: thin water racing up the sand, its leading edge glowing, turbulent
  // patches in it fading as it slows, lace drawn back down by the backwash
  if (cover > 0.0 || rem > 0.0) {
    float str = 0.45 + 0.9 * kc.x;
    float id = mod(ns, NB);
    vec2 S = vec2(X0, up - eNow * 0.8) + vec2(id * 7.3, 0.0);
    float lead = exp(-max(dd, 0.0) / (0.10 + 0.5 * phi)) * cover;
    float adv = mix(1.0, 0.35, smoothstep(0.18, 0.42, phi));
    float tex = fbm(S * vec2(2.2, 3.0), octs(2.2 / fp * PX, 1.0, 4.0));
    float fd = lead * (0.9 - 0.4 * phi) + cover * 0.25 * (1.0 - phi) + rem * 0.35;
    float l = lace(S * 1.4, sat(fd), fp * 1.4);
    float g = str * (lead * adv * 1.6 * (0.6 + 0.8 * tex) + cover * 0.22 * exp(-phi * 3.0) * smoothstep(0.55, 0.85, tex) + l * 0.30 * exp(-phi * 2.0) * smoothstep(0.35, 0.65, tex));
    g *= 0.55 + 0.9 * n1(X0 * 0.4 + id * 2.1);
    vec3 film = vec3(0.0006, 0.0014, 0.0022);
    c = mix(c, c * 0.75 + film, cover * 0.5);
    c += vec3(0.010, 0.012, 0.016) * l * sat(fd);
    c += bioCol(g);
  }
  float a = smoothstep(1.0, 0.1, r0) * smoothstep(-4.6, -4.2, r0);
  return vec4(c, 1.0) * a;
}

// ---------------------------------------------------------------- beach & driftwood
float bermR(float X) { return 3.6 + 0.5 * n1(X * 0.22 + 4.0) + 0.12 * (fbm(vec2(X * 1.6, 2.0), 3.0) - 0.5); }
// the log: axis endpoints (X, Z) on the sand, radius at each end (m)
const vec4 LOGE = vec4(-3.3, 6.0, -0.55, 7.15);
const vec2 LOGR = vec2(0.16, 0.12);
vec2 proj(vec3 w) { return vec2(w.x / w.z, YH - (CAMH - w.y) / w.z); }
// driftwood: rgb premultiplied, a; also returns the contact-shadow factor for the sand
vec4 driftwood(vec2 q, float sg, out float shadow) {
  shadow = 1.0;
  vec3 A = vec3(LOGE.x, LOGR.x, LOGE.y), B = vec3(LOGE.z, LOGR.y, LOGE.w);
  vec2 sA = proj(A), sB = proj(B);
  vec2 ab = sB - sA;
  float t = dot(q - sA, ab) / dot(ab, ab);
  if (t < -0.15 || t > 1.15) return vec4(0.0);
  float tc = clamp(t, 0.0, 1.0);
  float iz = mix(1.0 / A.z, 1.0 / B.z, tc);
  float Z = 1.0 / iz;
  float tw = (Z - A.z) / (B.z - A.z);
  float L = length(vec2(B.x - A.x, B.z - A.z));
  float al = tw * L;
  float rad = mix(LOGR.x, LOGR.y, tw) * (1.0 + 0.14 * g1(al * 1.3 + 3.0) + 0.05 * g1(al * 5.0));
  float rs = rad * iz;
  vec2 nr = normalize(vec2(-ab.y, ab.x));
  vec2 c0 = mix(sA, sB, tc) + nr * (0.006 * sin(3.14159 * tc) + 0.0015 * sin(11.0 * tc + 1.0));
  float dp = dot(q - c0, nr);
  // jagged broken ends
  float sn = dp / max(rs, 1e-4);
  float endA = 0.004 * g1(sn * 1.5 + 1.0) + 0.002 * g1(sn * 6.0);
  float endB = 1.0 + 0.012 * g1(sn * 2.0 + 7.0) + 0.004 * g1(sn * 9.0);
  float inT = smoothstep(endA - 0.004, endA + 0.004, t) * smoothstep(endB + 0.004, endB - 0.004, t);
  float s = dp / rs;
  // contact shadow on the sand just under and behind the log
  shadow = 1.0 - 0.75 * inT * smoothstep(-1.9, -1.0, s) * smoothstep(0.2, -0.9, s);
  float a = smoothstep(1.0 + AA / rs, 1.0 - AA / rs, abs(s)) * inT;
  // a branch stub standing up off the far end
  vec2 bs = proj(vec3(mix(A.x, B.x, 0.78), rad * 1.6, mix(A.z, B.z, 0.78)));
  vec2 be = bs + vec2(0.014, 0.019);
  vec2 bq = q - bs, bv = be - bs;
  float bt = sat(dot(bq, bv) / dot(bv, bv));
  float bd = length(bq - bv * bt) - mix(0.0065, 0.0025, bt);
  float ba = smoothstep(AA, -AA, bd) * step(0.0, dot(bq, bv));
  if (a <= 0.0 && ba <= 0.0) return vec4(0.0);
  float ss = clamp(s, -1.0, 1.0);
  float cr = sqrt(max(1.0 - ss * ss, 0.0));
  float th = asin(ss);
  // weathered grain running along the log, deep checks, a couple of knots
  float go = octs(40.0 * iz, 1.0, 4.0);
  float warp = 0.5 * gn(vec2(al * 0.6, th * 1.5));
  float grain = 1.0 - abs(gn(vec2(th * 4.0 + warp * 2.0, al * 0.35)) * 2.0);
  float fine = fbm(vec2(al * 30.0, th * 40.0 + warp * 8.0), go);
  float check = smoothstep(0.90, 0.985, grain) * smoothstep(0.35, 0.75, n1(al * 1.7 + th * 3.0));
  vec2 kp = vec2(al - 1.3, th - 0.4) * vec2(1.0, 0.7);
  float knot = exp(-dot(kp, kp) / 0.006) + exp(-dot(vec2(al - 2.2, th + 0.3), vec2(al - 2.2, th + 0.3)) / 0.004);
  vec3 alb = vec3(0.36, 0.34, 0.31) * (0.80 + 0.28 * fine) * (1.0 - 0.6 * check) * (1.0 - 0.5 * sat(knot));
  // shading: sky light on the upper side, glow from the sea catching the far edge
  float nUp = sat(ss * 0.85 + 0.15);
  vec3 col = alb * SKYL * 2.0 * (0.12 + 0.88 * nUp * nUp) * (0.55 + 0.45 * cr);
  col += alb * SKYL * 1.6 * pow(sat(ss), 6.0) * (1.0 - check);   // silvery sheen along the top
  col += alb * bioCol(sg * 0.30) * smoothstep(0.45, 1.0, ss);
  col *= 0.85 + 0.15 * smoothstep(0.0, 0.9, cr);
  // the sawn-off near end: an elliptical face of paler end grain with growth rings and checks
  vec2 eo = q - (sA + nr * 0.0045 * sin(0.0));
  vec2 ax = normalize(ab);
  vec2 el = vec2(dot(eo, ax) / (rs * 0.38), dot(eo, nr) / rs);
  float ed = length(el);
  float endFace = smoothstep(1.0 + 2.0 * AA / rs, 1.0 - 2.0 * AA / rs, ed);
  float rings = 0.5 + 0.5 * sin(ed * 28.0 + 1.5 * gn(el * 3.0));
  float split = smoothstep(0.06, 0.0, abs(el.y * 0.8 + el.x * 0.3 - 0.1 * gn(el * 2.0))) * step(ed, 0.85);
  vec3 ef = vec3(0.48, 0.45, 0.40) * SKYL * 2.3 * (0.75 + 0.25 * rings) * (1.0 - 0.7 * split) * (0.8 + 0.2 * el.y);
  a = max(a, endFace);
  col = mix(col, ef, endFace);
  vec4 o = vec4(col, 1.0) * a;
  if (ba > 0.0) {
    float bw = mix(0.0065, 0.0025, bt);
    float bx = clamp(dot(bq - bv * bt, normalize(vec2(-bv.y, bv.x))) / bw, -1.0, 1.0);
    float bsh = (0.15 + 0.85 * sat(bx * 0.8 + 0.35)) * (0.6 + 0.4 * sqrt(max(1.0 - bx * bx, 0.0)));
    vec3 bc = vec3(0.34, 0.32, 0.30) * (SKYL * 2.0 * bsh * (0.6 + 0.4 * bt) + bioCol(sg * 0.15) * 0.6 * smoothstep(0.2, 1.0, bx));
    o = over(o, vec4(bc, 1.0) * ba);
  }
  return o;
}
vec4 beachLin(vec2 p) {
  vec2 q = p + u_par * (1.0 * PK);
  float d0 = YH - q.y;
  if (d0 < 0.22) return vec4(0.0);
  float Z0 = CAMH / d0;
  float zs = shoreZ(q.x);
  float r0 = Z0 - zs;
  float X0 = q.x * Z0;
  float Rb = bermR(X0);
  float fp = PX * Z0 * Z0 / CAMH;
  float a = smoothstep(-Rb + 0.05 + fp, -Rb - 0.05 - fp, r0);
  float sg = shoreGlow(q.x);
  float shadow;
  vec4 lg = driftwood(q, sg, shadow);
  if (a <= 0.0 && lg.a <= 0.0) return vec4(0.0);
  vec2 P = vec2(X0, Z0);
  // wind ripples: asymmetric ridges wandering across the dry sand
  float rf = sat(log2(0.085 / (fp * 3.0)) + 1.0);
  vec2 rd = normalize(vec2(0.85, 0.52));
  vec2 Pw = P + vec2(gn(P * 0.8), gn(P * 0.8 + 5.0)) * 0.30;
  float lam = 0.085 * (0.8 + 0.4 * vn(P * 0.5));
  float rph = dot(Pw, rd) / lam + gn(P * 2.4) * 0.6;
  float fr = fract(rph);
  float aw = sat(fp / lam * 2.0) + 0.04;
  // gentle stoss side, short steep lee, crests softened by the pixel footprint
  float slope = mix(-2.2, 0.75, smoothstep(0.78 - aw, 0.78 + aw, 1.0 - fr) * smoothstep(-aw, aw, fr));
  slope *= rf * (0.25 + 0.75 * smoothstep(0.3, 0.7, vn(P * 0.9 + 3.0)));
  vec3 alb = sandAlb(P, fp);
  // wrack along the berm: dark weed and shell grit
  float wr = smoothstep(0.55, 0.75, fbm(P * vec2(3.0, 9.0), 4.0)) * exp(-sq((r0 + Rb + 0.25) / 0.25));
  alb = mix(alb, vec3(0.05, 0.05, 0.04), wr * 0.8);
  alb *= 0.9 + 0.1 * smoothstep(-Rb - 0.6, -Rb, r0);   // the berm face, slightly shaded
  // the sky is brightest towards the sea horizon, so faces turned that way are lighter
  float sky = 0.80 + 0.11 * slope;
  float toSea = sat(0.5 + 0.35 * slope);
  vec3 c = alb * SKYL * 2.2 * sky;
  c += alb * bioCol(sg * 0.15) * toSea / (1.0 + sq((Rb + r0 + 0.2) / 2.5));
  c *= shadow;
  vec4 pb = pebbles(P, fp, sg);
  c = c * (1.0 - pb.a) + pb.rgb;
  vec4 o = vec4(c, 1.0) * a;
  return over(o, lg);
}

// ---------------------------------------------------------------- sparkles
// one pixel-sized point of light per lucky cell; returns intensity
float sparkPt(vec2 cell, vec2 g, vec2 csz, float seed, float prob, out vec4 h) {
  h = h42(floor(g) + seed);
  if (h.x > prob) return 0.0;
  vec2 d = (fract(g) - 0.2 - 0.6 * h.yz) * csz / PX;
  return exp(-dot(d, d) / (2.0 * 0.72 * 0.72));
}
vec4 sparkLin(vec2 p) {
  vec3 acc = vec3(0.0);
  // plankton flashing in the water, in drifting patches and sudden bursts
  {
    vec2 q = p + u_par * (0.45 * PK);
    float d0 = YH - q.y;
    if (d0 > 0.006 && d0 < 0.21) {
      float Z0 = CAMH / d0;
      float r0 = Z0 - shoreZ(q.x);
      if (r0 > 0.3) {
        float lz = log(Z0);
        vec2 csz = vec2(0.010, 0.010);
        vec2 g = vec2(q.x, -lz * 0.13) / csz;
        csz.y = 0.010 * d0 / 0.13 * 1.0;
        vec4 h;
        float s = sparkPt(floor(g), g, vec2(0.010, d0 * 0.0769), 3.0, 0.32, h);
        if (s > 0.001) {
          float dr = TM * (30.0 / TP);
          float patchN = vnP(vec2(q.x * 5.0 - dr, lz * 4.0), 30.0);
          float act = smoothstep(0.55, 0.90, patchN) * 1.2 + 0.06;
          // burst events: a few cells of screen light up together
          vec2 bc = floor(vec2(q.x * 6.0, lz * 3.0));
          vec4 bh = h42(bc + 51.0);
          float bur = 0.0;
          {
            float age;
            float I = surfPulse(9.0 + 14.0 * bh.x, bh.y, bh.w, age);
            bur = step(0.55, bh.z) * I * exp(-age * 0.8) * 3.0;
          }
          float f = 0.25 + 0.6 * h.w;
          float pul = pow(sat(wav(f, h.y * TAU)), 24.0);
          float I = s * (pul * act + bur * step(0.5, h.w)) * (0.8 + 1.6 * h.z);
          acc += bioCol(I * 1.6) * smoothstep(0.3, 2.0, r0) * smoothstep(0.006, 0.02, d0);
        }
      }
    }
  }
  // sparks left in the wet sand where the wash touched, fading in a second or two
  {
    vec2 q = p + u_par * (0.80 * PK);
    float d0 = YH - q.y;
    if (d0 > 0.12) {
      float Z0 = CAMH / d0;
      float zs = shoreZ(q.x);
      float up = zs - Z0;
      if (up > -0.3 && up < 4.4) {
        float ph = phaseU(0.0, q.x);
        float ns = floor(ph), phi = ph - ns;
        float X0 = q.x * Z0;
        float Xs = q.x * zs;
        float tot = 0.0;
        for (int k = ZI; k < 2; k++) {
          float cs = k == 0 ? 0.10 : 0.055;
          vec2 g = vec2(X0, Z0) / cs + float(k) * 31.0;
          vec4 h;
          float s = sparkPt(floor(g), g, vec2(cs / Z0, cs * d0 / Z0), 7.0, k == 0 ? 0.30 : 0.22, h);
          if (s < 0.001) continue;
          // when did the swash edge reach this point? (this wave or the last)
          float age = 99.0;
          float R = runUp(ns, Xs);
          if (up < R * 0.98) {
            float pu = 0.3 * (1.0 - sqrt(max(1.0 - max(up, 0.0) / R, 0.0)));
            if (phi > pu) age = (phi - pu) * WT;
          }
          if (age > 50.0) {
            float Rp = runUp(ns - 1.0, Xs);
            if (up < Rp * 0.98) age = (phi + 1.0 - 0.3 * (1.0 - sqrt(max(1.0 - max(up, 0.0) / Rp, 0.0)))) * WT;
          }
          float tw = 0.6 + 0.4 * wav(1.3 + 2.0 * h.w, h.y * TAU);
          tot += s * exp(-age / (0.7 + 1.4 * h.w)) * smoothstep(0.0, 0.08, age) * tw * (1.0 + 2.0 * h.z);
        }
        acc += bioCol(tot * 1.5);
      }
    }
  }
  float a = sat(max(acc.r, max(acc.g, acc.b)) * 0.9);
  return vec4(acc, a);
}

// ---------------------------------------------------------------- output
vec3 toDisp(vec3 c) {
  c *= 2.1 * VIG;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}
vec4 finish(vec4 v) {
  if (v.a <= 0.0) return vec4(0.0);
  return vec4(toDisp(v.rgb / v.a) * v.a, v.a);
}
vec4 layerLin(int k, vec2 p) {
  if (k == 0) return skyLin(p);
  if (k == 1) return islandLin(p);
  if (k == 2) return rocksLin(p);
  if (k == 3) return seaLin(p, p + u_par * (0.20 * PK));
  if (k == 4) return breakersLin(p);
  if (k == 5) return washLin(p);
  if (k == 6) return beachLin(p);
  return sparkLin(p);
}

void main() {
  TM = mod(u_time, TP);
  ZI = int(min(u_res.x, 0.0));
  PX = 1.0 / u_res.y;
  AA = 0.75 * PX;
  vec2 p = (gl_FragCoord.xy - vec2(0.5 * u_res.x, 0.0)) / u_res.y;
  VIG = 1.0 - 0.22 * pow(length((p - vec2(0.0, 0.48)) * vec2(0.62, 1.0)), 2.2);
  float dith = (h12(gl_FragCoord.xy) + h12(gl_FragCoord.xy + 17.31) - 1.0) / 255.0;
  if (u_layer >= 0.0) {
    vec4 c = finish(layerLin(int(u_layer + 0.5), p));
    fragColor = vec4(c.rgb + dith * c.a, c.a);
    return;
  }
  // front-to-back with early-out once opaque (identical to back-to-front "over")
  vec4 acc = finish(sparkLin(p));
  acc += (1.0 - acc.a) * finish(beachLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(washLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(breakersLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(seaLin(p, p + u_par * (0.20 * PK)));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(rocksLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(islandLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(skyLin(p));
  fragColor = vec4(acc.rgb / max(acc.a, 1e-4) + dith, 1.0);
}
`,
}
