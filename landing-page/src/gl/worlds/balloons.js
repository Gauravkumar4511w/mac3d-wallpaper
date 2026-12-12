// Balloon Dawn — sunrise over a Cappadocia-style valley of fairy chimneys
// (original art; no real place, photo or balloon livery is copied):
//   · a dawn sky from deep blue through lavender to apricot, broken high cloud
//     lit pink from below, the sun just clear of the horizon, its glow breathing
//     and its rim shimmering in the warm air;
//   · a flat-topped mesa ridge and a faint volcano whose snow cap catches first light;
//   · seven rows of eroded volcanic-tuff cones and capped pillars in cream,
//     apricot and rose: convex, leaning silhouettes, wandering rain runnels,
//     strata, cave windows, doors (a few lamp-lit) and painted dovecotes, ribbed
//     ridges with spurs and gullies, poplars, orchards and small fields on the
//     floor. First light: the tops of the rocks are sunlit while the valley
//     floor is still in shade, with haze banks drifting along the foot of each row;
//   · dozens of hot-air balloons at every depth, each in its own drifting cell:
//     specks in the far haze, mid balloons with readable gores (stripes, chevrons,
//     two-tone, patchwork, rainbow, rings, harlequin), and two big near ones with
//     wicker baskets, flying wires and burners whose blasts light the envelope
//     from inside (with heat shimmer above the flame). Envelopes are seen a
//     little from below, so seams curve and the open mouth shows;
//   · birds crossing, sun shafts shimmering, balloon shadows sliding over the
//     rock, backlit grass on the ledge we stand on, lens ghosts.
// Every motion is periodic in a 1200 s loop (TM), so the desktop app can run
// for days without a pop.
//
// Every layer is rendered in linear light, tone-mapped and gamma-encoded on
// its own (the lens glare is authored directly in display space), so the full
// scene is exactly the back-to-front "over" composite of the isolated layers
// shown in the exploded view.

export default {
  id: 'balloons',
  name: 'Balloon Dawn',
  tag: 'Cappadocia sunrise',
  accent: '#ff8a4c',
  accent2: '#7a6fd8',
  ink: '#8f3b1a',
  glow: '#ffd4a8',
  light: true,
  clockColor: '#241c3c',
  stillTime: 447.5, // the big balloon's burner firing, balloons spread over every depth
  sky: 'linear-gradient(180deg,#525d99 0%,#7e7ba8 10%,#a68fa7 20%,#b4a3ae 30%,#c4a9ad 40%,#d5beb3 50%,#d8c2b4 54%,#c1a799 60%,#a37d70 70%,#75614c 86%,#ac8e75 100%)',
  // back -> front; index = u_layer value
  layers: [
    { name: 'Dawn sky & sun', depth: 0 },
    { name: 'Mesa & volcano', depth: 0.08 },
    { name: 'Far balloons', depth: 0.14 },
    { name: 'Valley haze', depth: 0.22 },
    { name: 'Fairy chimneys', depth: 0.4 },
    { name: 'Mid balloons', depth: 0.58 },
    { name: 'Near tuff rocks', depth: 0.82 },
    { name: 'Near balloons', depth: 1.05 },
    { name: 'Sun glare', depth: 1.3 },
  ],
  clockAfter: 4,
  frag: /* glsl */ `
#define TAU 6.2831853
#define TP 1200.0
#define PK 0.030
#define YH 0.415

float TM;      // u_time folded into a 1200 s loop; every motion is periodic in it
float PX;      // one pixel in scene units (height-relative)
float AA;      // half-width of an anti-aliased edge
float VIG;     // lens vignette (same for every layer, so layers still composite exactly)
float BREATH;  // the sun's glow breathing
float SH = 1.0;  // balloon-shadow factor on direct sunlight (< 0: not computed yet)
vec4 SHP;        // what a row needs to compute it lazily: (q.x, q.y, row scale, row index)
float shf();     // the balloon-shadow / first-light factor (defined with the valley)
float SHF;      // sun-shaft pattern at this pixel (shared by the haze and glare layers)
int ZI;        // a zero the compiler cannot see: keeps big loops as loops

const vec2 SUNP = vec2(-0.56, 0.470);
const float SUNR = 0.0165;
const vec3 SUNC = vec3(1.0, 0.66, 0.38);     // low, warm sun
const vec3 AMB = vec3(0.24, 0.27, 0.46);     // lavender dawn skylight
const vec3 BOUNCE = vec3(0.50, 0.32, 0.21);  // warm light bounced off the sunlit tuff
const vec3 LDIR = vec3(-0.8486, 0.2795, -0.4492);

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
// value noise, periodic in x
float vnP(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = mod(i.x, per), b = mod(i.x + 1.0, per);
  return mix(mix(h12(vec2(a, i.y)), h12(vec2(b, i.y)), u.x), mix(h12(vec2(a, i.y + 1.0)), h12(vec2(b, i.y + 1.0)), u.x), u.y);
}
float gq(vec2 i, vec2 f) { return dot(h22(i) * 2.0 - 1.0, f); }
// gradient noise, periodic in x
float gnP(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = mod(i.x, per), b = mod(i.x + 1.0, per);
  return mix(mix(gq(vec2(a, i.y), f), gq(vec2(b, i.y), f - vec2(1.0, 0.0)), u.x),
             mix(gq(vec2(a, i.y + 1.0), f - vec2(0.0, 1.0)), gq(vec2(b, i.y + 1.0), f - 1.0), u.x), u.y);
}
float fbmP(vec2 s, float per, float oct) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 7; i++) {
    float w = sat(oct - float(i));
    if (w <= 0.0) break;
    v += w * a * gnP(s, per);
    s = s * 2.0 + vec2(0.0, 5.7);
    per *= 2.0; a *= 0.5;
  }
  return v;
}
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
vec4 over(vec4 b, vec4 f) { return f + b * (1.0 - f.a); }

// backlit valley haze: gold towards the sun, rose-lavender away from it
vec3 hazeC(float x, float y) {
  float s = exp(-abs(x - SUNP.x) * 1.6);
  vec3 c = mix(vec3(0.50, 0.36, 0.42), vec3(1.15, 0.72, 0.44), s);
  return c * (0.70 + 0.34 * smoothstep(0.20, 0.42, y));
}

// ---------------------------------------------------------------- sky
vec3 skyBase(vec2 p) {
  float h = p.y - YH;
  float az = exp(-abs(p.x - SUNP.x) * 1.15);
  vec3 c0 = mix(vec3(0.92, 0.46, 0.28), vec3(1.25, 0.72, 0.40), az);
  vec3 c1 = mix(vec3(0.62, 0.34, 0.38), vec3(0.95, 0.52, 0.38), az);
  vec3 c2 = mix(vec3(0.26, 0.24, 0.46), vec3(0.40, 0.32, 0.46), az);
  vec3 c3 = vec3(0.040, 0.075, 0.24);
  vec3 c = mix(c0, c1, smoothstep(0.0, 0.06, h));
  c = mix(c, c2, smoothstep(0.04, 0.26, h));
  c = mix(c, c3, smoothstep(0.20, 0.62, h));
  vec2 d = (p - SUNP) * vec2(1.0, 1.15);
  float r = length(d);
  c += SUNC * BREATH * (2.6 * exp(-r * 30.0) + 0.75 * exp(-r * 8.0) + 0.22 * exp(-r * 2.6));
  return c;
}
// broken high cloud on a perspective deck, lit pink and gold from below
vec4 cirrus(vec2 p) {
  float h = p.y - YH;
  if (h < 0.10) return vec4(0.0);
  float z = 0.30 / h;
  float dr = TM * (12.0 / TP);
  vec2 s = vec2(p.x * z * 1.7 - dr, z * 3.4);
  float fy = PX * z * z / 0.30 * 3.4;
  float oct = clamp(log2(0.5 / fy), 1.0, 3.6);
  float cv = fbmP(s * vec2(0.25, 0.30) + vec2(0.0, 1.7), 3.0, 2.0);
  float fade = smoothstep(0.10, 0.20, h) * smoothstep(1.0, 0.78, p.y);
  if (cv < -0.30 || fade <= 0.0) return vec4(0.0);
  float n = fbmP(s, 12.0, oct);
  float dens = sat((n + 0.85 * cv - 0.16) * 3.2);
  dens *= 1.0 - 0.6 * exp(-sq(p.x / 0.45) - sq((p.y - 0.76) / 0.12));
  dens *= fade;
  if (dens <= 0.0) return vec4(0.0);
  float az = exp(-abs(p.x - SUNP.x) * 1.3);
  float lit = sat(0.55 - cv * 1.8 + (n - 0.1) * 1.2);
  vec3 col = mix(vec3(0.42, 0.28, 0.40), vec3(1.55, 0.88, 0.55), sat(az * 0.9 + 0.25 * lit));
  col *= mix(0.75, 1.20, lit) * mix(1.0, 0.70, smoothstep(0.25, 0.55, h));
  return vec4(col, 1.0) * dens * 0.85;
}
vec4 skyLin(vec2 p) {
  vec3 c = skyBase(p);
  vec4 ci = cirrus(p);
  c = c * (1.0 - ci.a) + ci.rgb;
  // the sun: flattened by refraction, its rim shimmering in the warm air
  vec2 d = p - SUNP;
  d.x += 0.00035 * wav(0.43, d.y * 2600.0) * smoothstep(0.03, 0.0, abs(d.y));
  d.y *= 1.10;
  float r = length(d) / SUNR;
  float disk = smoothstep(1.0 + AA / SUNR, 1.0 - AA / SUNR, r);
  if (disk > 0.0) {
    float mu = sqrt(max(1.0 - r * r, 0.0));
    vec3 sc = vec3(1.0, 0.80, 0.56) * 26.0 * (0.60 + 0.40 * mu);
    c = mix(c, sc, disk);
  }
  return vec4(c, 1.0);
}

// ---------------------------------------------------------------- mesa ridge and volcano
float mesaH(float x) {
  float a = x * 2.2 + 5.0;
  float i = floor(a), f = fract(a);
  float m = mix(h11(i), h11(i + 1.0), smoothstep(0.30, 0.62, f));
  float a2 = x * 5.3 + 1.0;
  float i2 = floor(a2), f2 = fract(a2);
  float m2 = mix(h11(i2 + 40.0), h11(i2 + 41.0), smoothstep(0.38, 0.58, f2));
  return 0.4385 + 0.0075 * m + 0.0030 * m2 + 0.0009 * g1(x * 31.0) + 0.0004 * g1(x * 83.0) + 0.00015 * g1(x * 260.0);
}
float volH(float x) {
  float d = abs(x - 0.10);
  float dd = sqrt(d * d + 0.0002) - 0.014;
  float k = sat(1.0 - max(dd, 0.0) / 0.52);
  float h = 0.443 + 0.082 * pow(k, 2.3);
  h -= 0.0035 * exp(-sq((x - 0.106) / 0.009));                 // summit crater notch
  h += 0.012 * exp(-sq((x - 0.0) / 0.045)) * k;               // a parasitic cone on the flank
  h += (0.0016 * g1(x * 41.0) + 0.0006 * g1(x * 130.0)) * k;
  return h;
}
vec4 ridgeLin(vec2 p) {
  vec2 q = p + u_par * (0.08 * PK);
  if (q.y > 0.54) return vec4(0.0);
  float hv = volH(q.x);
  float hm = mesaH(q.x);
  float top = max(hv, hm);
  float a = smoothstep(AA, -AA, q.y - top);
  if (a <= 0.0) return vec4(0.0);
  vec3 hz = hazeC(q.x, 0.44);
  vec3 c;
  if (hv > hm && q.y > hm - 0.002) {
    // the volcano: hazy flanks seamed by gullies, a snow cap catching first light
    float d = q.x - 0.10;
    float depth = hv - q.y;
    float gx = d / max(depth * 1.6 + 0.01, 0.01);
    float gul = sin(gx * 9.0 + 2.0 * g1(q.y * 90.0)) * 0.5 + 0.5;
    float snow = smoothstep(0.494, 0.502, q.y + 0.006 * gul - 0.004 * g1(q.x * 70.0));
    float side = smoothstep(0.02, -0.02, d);      // left flank faces the sun
    vec3 rock = mix(hz * 0.62, hz * 0.80, side) * (0.92 + 0.12 * gul);
    vec3 sn = mix(vec3(0.62, 0.52, 0.70), vec3(1.45, 0.92, 0.80), side * (0.6 + 0.4 * gul));
    c = mix(rock, sn, snow * 0.85);
    c = mix(c, hz, 0.45);
  } else {
    // flat-topped tablelands, darker against the glow, rims catching the light
    float depth = hm - q.y;
    c = hz * mix(0.70, 0.60, exp(-abs(q.x - SUNP.x) * 3.0));
    c += hz * 0.25 * smoothstep(0.0015, 0.0, depth);
    // a nearer, darker range in front
    float hn = 0.4325 + 0.0045 * n1(q.x * 7.0 + 3.0) + 0.002 * n1(q.x * 23.0) + 0.0005 * g1(q.x * 90.0);
    float an = smoothstep(AA, -AA, q.y - hn);
    c = mix(c, hz * 0.52, an * 0.85);
  }
  return vec4(c, 1.0) * a;
}

// ---------------------------------------------------------------- balloons (shared)
const float VT = -1.45;   // throat height (envelope radii)
const float RT = 0.21;    // throat radius
const float V1 = -0.577;  // where the round crown meets the tapering cone (tangent point)
const float R1 = 0.8167;
const float KC = 0.6950;  // dr/dY along the cone

const vec3 PAL[12] = vec3[12](
  vec3(0.60, 0.035, 0.030),  // crimson
  vec3(0.86, 0.46, 0.020),   // marigold
  vec3(0.020, 0.075, 0.38),  // royal blue
  vec3(0.82, 0.80, 0.74),    // ivory
  vec3(0.010, 0.28, 0.27),   // teal
  vec3(0.78, 0.17, 0.030),   // tangerine
  vec3(0.26, 0.035, 0.36),   // violet
  vec3(0.030, 0.30, 0.060),  // emerald
  vec3(0.80, 0.66, 0.030),   // lemon
  vec3(0.58, 0.050, 0.20),   // rose madder
  vec3(0.020, 0.20, 0.56),   // azure
  vec3(0.035, 0.030, 0.035)  // black
);
const float RBW[8] = float[8](0.0, 5.0, 1.0, 8.0, 7.0, 4.0, 10.0, 6.0);
vec3 palC(float i) { return PAL[int(mod(i, 12.0))]; }

float envR(float Y) { return Y > V1 ? sqrt(max(1.0 - Y * Y, 0.0)) : R1 + (Y - V1) * KC; }

// pattern on the envelope: gu = gore coordinate, Y = height on the envelope
vec3 fabric(float pt, float gu, float NG, float Y, vec3 A, vec3 B, vec3 C, vec4 h) {
  float gi = mod(floor(gu), NG), gf = fract(gu);
  if (pt < 1.0) {                 // gore stripes with an accent gore
    return mod(gi, 4.0) < 1.0 ? C : mod(gi, 2.0) < 1.0 ? A : B;
  }
  if (pt < 2.0) {                 // chevrons
    float z = Y * 2.3 + abs(gf - 0.5) * 1.5 + h.w * 3.0;
    float k = mod(floor(z), 3.0);
    return Y > 0.86 ? A : k < 1.0 ? A : k < 2.0 ? B : C;
  }
  if (pt < 3.0) {                 // two-tone with a toothed band
    float tooth = abs(gf - 0.5) * 0.24;
    float t = Y - 0.05;
    return t > 0.17 + tooth ? A : t > -0.03 - tooth ? C : B;
  }
  if (pt < 4.0) {                 // patchwork
    float r = h12(vec2(gi, floor((Y + 2.0) / 0.21)) + h.xy * 97.0);
    return r < 0.40 ? A : r < 0.74 ? B : C;
  }
  if (pt < 5.0) {                 // rainbow gores
    return Y < -1.15 ? vec3(0.05, 0.04, 0.035) : palC(RBW[int(mod(gi, 8.0))]);
  }
  if (pt < 6.0) {                 // rings of latitude under a contrasting crown
    float k = floor((Y + 2.0) / 0.30);
    return Y > 0.78 ? C : mod(k, 2.0) < 1.0 ? A : B;
  }
  // harlequin diamonds
  float a = floor(gu + Y * 2.2), b = floor(gu - Y * 2.2);
  return mod(a + b, 2.0) < 1.0 ? A : (mod(a, 3.0) < 1.0 ? C : B);
}

// burner blasts: a few seconds at random intervals, seamless (slot length divides TP)
float burner(float seed, float slot) {
  float t = TM / slot;
  float i = floor(t), f = fract(t);
  float hh = h11(i * 1.37 + seed * 91.7);
  if (hh > 0.34) return 0.0;
  float st = 0.06 + 0.30 * h11(i + seed * 17.3);
  float du = min((2.2 + 2.8 * hh / 0.34) / slot, 0.95 - st - 0.5 / slot);
  float on = smoothstep(st, st + 0.25 / slot, f) * smoothstep(st + du + 0.5 / slot, st + du, f);
  return on * (0.86 + 0.14 * wav(7.0, seed * 5.0));
}

// One hot-air balloon. l: position in envelope radii (origin at the envelope's
// centre, y up); ps: one pixel in those units; eps: how far we look up at it
// (radians, shows the underside and the open mouth); spin: slow rotation about
// its axis; bk: how strongly the low sun shines through the fabric.
// Returns premultiplied linear colour.
vec4 envelope(vec2 l, float ps, vec4 h, vec4 pal, float burn, float eps, float spin, float bk) {
  vec2 e = vec2(l.x, l.y / 1.06);
  float x = abs(e.x);
  float ce = cos(eps), se = sin(eps);
  float dS = e.y > V1 ? length(e) - 1.0 : dot(vec2(x, e.y) - vec2(R1, V1), vec2(0.8212, -0.5707));
  float yM = VT * ce;
  float mw = sqrt(max(1.0 - sq(x / RT), 0.0));
  float dB = (yM - RT * se * mw) - e.y;
  float d = max(dS, dB);
  float cov = smoothstep(ps, -ps, d);
  if (cov <= 0.0) return vec4(0.0);
  vec3 A = palC(pal.x), B = palC(pal.y), C = palC(pal.z);
  float pt = pal.w;
  float NG = 12.0 + 4.0 * floor(h.w * 3.0);
  vec3 T;
  // looking up into the open mouth: the envelope's inside, glowing
  float inMouth = smoothstep(1.0, 0.92, length(vec2(e.x / RT, (e.y - yM) / max(RT * se, 1e-3))));
  // front surface: solve height Y on the envelope from the screen position
  float Y = e.y;
  for (int i = 0; i < 3; i++) {
    float z = sqrt(max(sq(envR(Y)) - x * x, 0.0));
    Y = (e.y - z * se) / ce;
  }
  float rY = envR(Y);
  float z = sqrt(max(rY * rY - x * x, 0.0));
  vec3 nb = Y > V1 ? vec3(e.x, Y, z) : normalize(vec3(e.x / max(rY, 1e-3), -KC, z / max(rY, 1e-3)));
  float phi = atan(e.x, max(z, 1e-4));
  float gu = (phi + spin) * NG / TAU;
  float fpg = ps * NG / TAU / max(z, 0.05);     // gore units per pixel
  float gf = fract(gu);
  // each gore bulges between its load tapes
  float bl = smoothstep(0.5, 0.15, fpg);
  float da = (gf - 0.5) * 1.6 * TAU / NG * bl;
  nb.xz = mat2(cos(da), -sin(da), sin(da), cos(da)) * nb.xz;
  // the cloth gathers into soft folds towards the mouth
  float fold = smoothstep(-0.8, -1.35, Y) * smoothstep(0.4, 0.15, fpg);
  nb.x += fold * 0.22 * sin(gu * TAU * 2.0 + 1.3 + 2.0 * sin(Y * 7.0));
  nb = normalize(nb);
  vec3 n = vec3(nb.x, nb.y * ce + nb.z * se, -nb.y * se + nb.z * ce);
  vec3 alb = fabric(pt, gu, NG, Y, A, B, C, h);
  vec3 avg = (A + B + C) / 3.0;
  alb = mix(alb, avg, smoothstep(0.30, 0.9, fpg));
  // the scoop at the bottom: plain heat-proof cloth
  alb = mix(alb, vec3(0.22, 0.17, 0.12), smoothstep(-1.30, -1.35, Y));
  // load tapes down each seam and the horizontal panel seams
  float tw = 0.016;
  float sg = abs(gf - 0.5);
  float tape = smoothstep(0.5 - tw - fpg, 0.5 - tw + fpg, sg) * min(1.0, tw * 2.0 / max(fpg, 1e-4));
  float hy = abs(fract((Y + 2.0) / 0.165) - 0.5);
  float fpy = ps / 0.165 / max(z / max(rY, 1e-3), 0.25);
  tape = max(tape, 0.28 * smoothstep(0.5 - 0.02 - fpy, 0.5 - 0.02 + fpy, hy) * min(1.0, 0.04 / max(fpy, 1e-4)));
  // light: sun on the near side, sky from above, warm bounce from the valley below
  float dif = sat((dot(n, LDIR) + 0.12) / 1.12);
  vec3 amb = AMB * (0.50 + 0.50 * n.y) + BOUNCE * 0.42 * sat(0.35 - n.y);
  T = alb * alb * 1.5 + alb * 0.20;              // what the coloured fabric lets through
  float inner = 0.10 + 0.90 * pow(smoothstep(0.6, -1.4, Y), 1.6);
  float occ = 0.45 + 0.55 * smoothstep(-1.45, 0.3, Y);
  float form = sat(0.55 - 0.45 * n.x + 0.35 * n.y);          // brighter towards the sun and the sky
  vec3 lit = alb * (SUNC * 2.8 * dif + amb * 0.75 * occ * (0.45 + 0.75 * form));
  float gs = 0.15 + 1.0 * sat(-n.x * 0.75 + n.y * 0.45 + 0.15);
  vec3 glow = T * (SUNC * bk * gs * 0.8 + vec3(1.0, 0.50, 0.17) * burn * 1.6 * inner);
  float rim = pow(1.0 - sat(n.z), 3.0) * sat(dot(normalize(n.xy + vec2(1e-4)), normalize(LDIR.xy)));
  vec3 col = lit + glow + (alb * 0.6 + 0.4) * SUNC * rim * 1.8;
  // tapes are opaque webbing: dark lines against the glow
  vec3 tc = alb * 0.55 * (SUNC * 2.3 * dif + amb) + vec3(0.015);
  col = mix(col, tc, tape * 0.85);
  // inside the mouth
  vec3 inside = T * (SUNC * bk * 0.5 + vec3(1.0, 0.50, 0.17) * burn * 4.0) * 0.8 + alb * AMB * 0.06;
  col = mix(col, inside, inMouth);
  return vec4(col, 1.0) * cov;
}

float segD(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * sat(dot(pa, ba) / dot(ba, ba)));
}
// basket, burner frame, flying wires and flame below an envelope (same local units)
vec4 rig(vec2 l, float ps, float burn, float eps, float full, float seed) {
  if (l.y > -1.35 || l.y < -2.25 || abs(l.x) > 0.32) return vec4(0.0);
  vec4 acc = vec4(0.0);
  float ce = cos(eps), se = sin(eps);
  float yR = 1.06 * VT * ce;
  vec2 fl = vec2(-0.066, -1.865), fr = vec2(0.066, -1.865);
  // flying wires from the mouth to the burner frame
  if (full > 0.5) {
    float wd = 0.0035;
    float wa = min(1.0, 2.0 * wd / ps);
    float m = 0.0;
    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      float ph = (fi < 3.0 ? -1.0 : 1.0) * (fi < 3.0 ? fi : fi - 3.0) * 0.62 + (fi < 3.0 ? -0.35 : 0.35);
      vec2 a = vec2(RT * sin(ph), yR + 1.06 * RT * se * cos(ph));
      vec2 b = ph < 0.0 ? fl : fr;
      m = max(m, smoothstep(wd + ps, wd - ps * 0.5, segD(l, a, b)));
    }
    acc = vec4(vec3(0.05, 0.04, 0.04), 1.0) * m * wa;
  } else {
    float wd = 0.006;
    float wa = min(1.0, 2.0 * wd / ps);
    float m = max(smoothstep(wd + ps, wd - ps, segD(l, vec2(-RT * 0.9, yR), fl)), smoothstep(wd + ps, wd - ps, segD(l, vec2(RT * 0.9, yR), fr)));
    acc = vec4(vec3(0.06, 0.05, 0.05), 1.0) * m * wa * 0.8;
  }
  // flame: a roaring jet when the burner fires, a little blue pilot otherwise
  vec2 fb = vec2(0.0, -1.80);
  float flen = 0.05 + 0.33 * burn;
  float t = (l.y - fb.y) / flen;
  if (t > 0.0 && t < 1.0) {
    float wob = (0.012 * wavt(6.3, t * 7.0 + seed, TM) + 0.006 * wavt(11.1, t * 13.0, TM)) * t * burn;
    float wdt = (0.028 + 0.014 * burn) * pow(sin(3.14159 * sat(t * 0.9 + 0.1)), 0.7) * (1.0 - 0.35 * t);
    float dx = abs(l.x - wob) / max(wdt, 1e-4);
    float m = smoothstep(1.0, 0.55, dx) * smoothstep(1.0, 0.75, t);
    if (m > 0.0) {
      vec3 cc = mix(vec3(0.55, 0.75, 1.7), vec3(2.6, 1.7, 0.7), smoothstep(0.05, 0.30, t));
      cc = mix(cc, vec3(2.4, 0.70, 0.14), smoothstep(0.25, 0.85, t * 0.7 + 0.6 * dx));
      cc *= (burn > 0.05 ? 5.0 : 2.2) * (1.0 - 0.4 * dx);
      float fa = m * (burn > 0.05 ? 0.92 : 0.6);
      acc = over(acc, vec4(cc, 1.0) * fa);
    }
  }
  // burner block on its frame
  vec2 bq = l - vec2(0.0, -1.83);
  float bd = max(abs(bq.x) - 0.045, abs(bq.y) - 0.022);
  float bm = smoothstep(ps, -ps, bd);
  float rm = smoothstep(0.0035 + ps, 0.0035 - ps * 0.5, abs(l.y - fl.y)) * step(abs(l.x), 0.068) * min(1.0, 0.007 / ps);
  rm = max(rm, smoothstep(0.003 + ps, 0.003 - ps * 0.5, segD(l, vec2(-0.095, -1.985), fl)) * min(1.0, 0.006 / ps));
  rm = max(rm, smoothstep(0.003 + ps, 0.003 - ps * 0.5, segD(l, vec2(0.095, -1.985), fr)) * min(1.0, 0.006 / ps));
  float m2 = max(bm, rm);
  if (m2 > 0.0) {
    float hi = smoothstep(0.022, -0.01, bq.x + bq.y * 0.4) * step(bd, 0.0);
    vec3 steel = vec3(0.06, 0.06, 0.065) + vec3(0.30, 0.24, 0.18) * hi * 0.6 + vec3(1.0, 0.55, 0.2) * burn * 0.25;
    steel += 0.25 * vec3(0.5, 0.45, 0.4) * step(0.5, fract(bq.y / 0.011 + 0.5)) * bm * smoothstep(0.004, 0.0, ps);
    acc = over(acc, vec4(steel, 1.0) * m2);
  }
  // wicker basket (seen a little from below: its floor shows under the front face)
  vec2 kq = l - vec2(0.0, -2.045);
  float kd = max(abs(kq.x) - 0.100, abs(kq.y) - 0.062);
  float floorD = max(abs(kq.x + 0.006) - 0.094, abs(kq.y + 0.062 + 0.017 * se / 0.2) - 0.017 * se / 0.2);
  float km = smoothstep(ps, -ps, min(kd, floorD));
  if (km > 0.0) {
    vec3 col;
    if (kd < floorD) {
      float u = kq.x, v = kq.y + 0.062;            // v: 0 at the bottom .. 0.124 at the rim
      float wl = smoothstep(0.0012 * 6.0, 0.0012, ps);
      float row = floor(v / 0.0078);
      float fy = fract(v / 0.0078);
      float stake = fract(u / 0.0125 + 0.5 * mod(row, 2.0));
      float weaver = 0.55 + 0.45 * sin(3.14159 * fy);
      float st = smoothstep(0.30, 0.20, abs(stake - 0.5));
      float wv = mix(weaver * (0.82 + 0.18 * sin(stake * 6.283)), 0.62, st * 0.6);
      vec3 wick = mix(vec3(0.50, 0.36, 0.19), vec3(0.62, 0.47, 0.26), h12(vec2(row, floor(u / 0.0125)) + seed));
      vec3 alb = wick * mix(0.85, wv, wl);
      float side = smoothstep(0.080, 0.086, u);    // the right-hand side face turns away
      alb *= mix(1.0, 0.55, side);
      // padded leather rim and a dark skid at the bottom
      float rim = smoothstep(0.106, 0.110, v);
      alb = mix(alb, vec3(0.16, 0.08, 0.045) * (0.8 + 0.4 * smoothstep(0.124, 0.115, v)), rim);
      alb = mix(alb, vec3(0.12, 0.08, 0.05), smoothstep(0.006, 0.002, v));
      float dif = sat(0.35 - 0.6 * side + 0.25 * smoothstep(0.0, -0.1, u));
      col = alb * (SUNC * 1.6 * dif + AMB * 0.75 + BOUNCE * 0.45) + alb * vec3(1.0, 0.5, 0.18) * burn * 0.5 * smoothstep(0.08, 0.124, v);
    } else {
      col = vec3(0.30, 0.21, 0.12) * (AMB * 0.5 + BOUNCE * 0.55);
    }
    acc = over(acc, vec4(col, 1.0) * km);
  }
  return acc;
}

vec4 palOf(vec4 h) {
  float a = floor(h.x * 12.0);
  return vec4(a, h.y > 0.82 ? 3.0 : a + 1.0 + floor(h.y * 10.0), a + 3.0 + floor(h.w * 7.0), floor(h.z * 7.0));
}
// a whole balloon (envelope + rig), pendulum sway about its centre; hz: haze amount
vec4 balloon(vec2 l, float ps, vec4 h, vec4 pal, float burn, float eps, float spin, float bk, float sw, float full, vec3 hzc, float hz) {
  if (l.y > 1.2 || l.y < -2.3 || abs(l.x) > 1.15) return vec4(0.0);
  l = rot(sw) * l;
  vec4 env = envelope(l, ps, h, pal, burn, eps, spin, bk);
  vec4 c = env;
  if (env.a < 0.999 && l.y < -1.3) {
    // the basket swings a little more than the envelope
    vec2 lb = rot(sw * 0.8) * (l - vec2(0.0, -1.5)) + vec2(0.0, -1.5);
    c = over(rig(lb, ps, burn, eps, full, h.x * 13.0), env);
  }
  if (c.a <= 0.0) return c;
  c.rgb = mix(c.rgb, hzc * c.a, hz);
  return c;
}

// ---------------------------------------------------------------- far balloons
vec4 farLin(vec2 p) {
  vec2 q = p + u_par * (0.14 * PK);
  if (q.y < 0.385 || q.y > 0.80) return vec4(0.0);
  vec4 acc = vec4(0.0);
  for (int k = ZI; k < 2; k++) {
    float fk = float(k);
    vec2 cs = k == 0 ? vec2(0.048, 0.038) : vec2(0.078, 0.062);
    float NX = k == 0 ? 54.0 : 34.0;
    float dx = TM * (k == 0 ? -1.0 : -2.0) * NX * cs.x / TP;
    vec2 g = vec2(q.x - dx, q.y - 0.385) / cs;
    vec2 ci = floor(g);
    vec4 h = h42(vec2(mod(ci.x, NX), ci.y) + 17.0 * fk + 3.0);
    float dens = mix(0.40, 0.05, sat(ci.y / (k == 0 ? 7.0 : 4.0)));
    if (h.z > dens) continue;
    vec2 f = g - ci;
    float yc = 0.385 + (ci.y + 0.5) * cs.y;
    float R = (k == 0 ? 0.0024 : 0.0040) + (k == 0 ? 0.0018 : 0.0026) * h.w;
    R *= mix(0.62, 1.15, sat((yc - 0.39) / 0.30));
    vec2 c = vec2(0.5 + (h.x - 0.5) * 0.5, 0.5 + 0.22 * wav(0.0025 + 0.004 * h.y, h.x * TAU));
    vec2 l = (f - c) * cs / R;
    if (abs(l.x) > 1.2 || l.y > 1.2 || l.y < -2.3) continue;
    vec2 cen = q - (f - c) * cs;
    float bk = 0.25 + 2.2 * exp(-length(cen - SUNP) * 6.0);
    float hz = 0.62 - 0.30 * sat((cen.y - 0.42) / 0.30);
    float burn = burner(h.y * 31.0 + fk, 10.0);
    vec4 b = balloon(l, PX / R, h, palOf(h), burn, 0.06, 0.0, bk, 0.04 * wav(0.09 + 0.03 * h.w, h.z * TAU), 0.0, hazeC(cen.x, cen.y), hz);
    // seen against the sun the far ones turn into dark silhouettes with glowing rims
    acc = over(acc, b);
  }
  return acc;
}

// ---------------------------------------------------------------- valley haze and sun shafts
float shafts(vec2 d) {
  float a = atan(d.y, d.x) / TAU;
  float r = 0.0;
  for (int o = 0; o < 2; o++) {
    float k = o == 0 ? 46.0 : 118.0;
    float x = a * k;
    float i = floor(x), f = fract(x);
    float v0 = h11(i + k) * (0.55 + 0.45 * wav(0.010 + 0.022 * h11(i + 7.0 + k), h11(i + 3.0) * TAU));
    float v1 = h11(mod(i + 1.0, k) + k) * (0.55 + 0.45 * wav(0.010 + 0.022 * h11(mod(i + 1.0, k) + 7.0 + k), h11(mod(i + 1.0, k) + 3.0) * TAU));
    r += (o == 0 ? 0.65 : 0.35) * mix(v0, v1, f * f * (3.0 - 2.0 * f));
  }
  return smoothstep(0.30, 0.85, r);
}
vec4 hazeLin(vec2 p) {
  vec2 q = p + u_par * (0.22 * PK);
  if (q.y > 0.64) return vec4(0.0);
  vec4 acc = vec4(0.0);
  float dr = TM * (13.0 / TP);
  float n = vnP(vec2(q.x * 5.0 - dr, q.y * 34.0), 13.0);
  // a luminous bank lying along the far valley and the foot of the ridge
  float band = exp(-sq((q.y - 0.420) / 0.020));
  float a = band * (0.30 + 0.50 * n);
  // a lower bank drifting the other way through the far rows of chimneys
  float n2 = vnP(vec2(q.x * 7.0 + TM * (14.0 / TP), q.y * 40.0 + 9.0), 14.0);
  a = max(a, exp(-sq((q.y - 0.402) / 0.012)) * smoothstep(0.35, 0.75, n2) * 0.65);
  acc = vec4(hazeC(q.x, q.y) * 1.08, 1.0) * sat(a);
  // shafts of sunlight fanning out through the haze
  vec2 d = q - SUNP;
  float r = length(d);
  float sh = SHF * exp(-r * 2.3) * smoothstep(0.02, 0.10, r) * smoothstep(0.62, 0.36, q.y);
  acc = over(acc, vec4(SUNC * 1.6, 1.0) * sh * 0.16 * BREATH);
  return acc;
}

// ---------------------------------------------------------------- tuff (shared by valley and near rocks)
vec3 tuffAlb(float m, float pm) {
  vec3 cream = vec3(0.70, 0.56, 0.40);
  vec3 apricot = vec3(0.78, 0.44, 0.24);
  vec3 rose = vec3(0.68, 0.36, 0.32);
  vec3 pale = vec3(0.80, 0.71, 0.58);
  vec3 a = mix(cream, apricot, smoothstep(0.30, 0.75, n1(m * 0.22 + 1.3)));
  a = mix(a, rose, 0.75 * smoothstep(0.50, 0.85, n1(m * 0.09 + 7.1)));
  a = mix(a, pale, 0.65 * smoothstep(0.55, 0.90, n1(m * 0.55 + 3.3)));
  float lod = smoothstep(0.6, 0.15, pm);
  a *= 0.90 + 0.14 * mix(0.5, n1(m * 2.8 + 0.7), lod);
  return a;
}

// shading of an eroded tuff body of revolution.
// s: across (-1..1), w: height (local units), hw: half-width here, sl: -d(hw)/dw,
// ps: one pixel (local units), ws: local units per metre, sd: seed,
// m0: strata offset (m), feat: 0 plain, 1 cave windows, 2 windows + dovecote, H: top
vec3 tuff(float s, float w, float hw, float sl, float ps, float ws, vec4 sd, float m0, float feat, float H, float shTop) {
  s = clamp(s, -0.999, 0.999);
  float cz = sqrt(1.0 - s * s);
  float X = asin(s) * hw / ws;                    // metres along the surface from the front
  float wm = w / ws;                              // metres above the base
  float pm = ps / ws / max(cz, 0.15);             // one pixel, metres along the surface
  float pv = ps / ws;
  vec3 n = vec3(s, sl, cz);
  // rain runnels: irregular ridged channels that wander as they run down,
  // three scales, each faded out before it would alias
  float a1 = smoothstep(0.9, 0.3, pm / 2.0) * smoothstep(0.0, 0.3, cz);
  float a2 = smoothstep(0.9, 0.3, pm / 0.65) * smoothstep(0.0, 0.3, cz);
  float a3 = smoothstep(0.9, 0.3, pm / 0.22) * smoothstep(0.0, 0.3, cz);
  float rn = 0.0, occ = 1.0;
  if (a1 > 0.0) {
    float wx = X + 0.9 * g1(wm * 0.13 + sd.x * 30.0) + 0.35 * g1(wm * 0.41 + sd.y * 30.0);
    float deep = 0.55 + 0.45 * smoothstep(H / ws, 0.0, wm);
    float e = 0.06;
    float u1 = wx / 2.0 + sd.z * 11.0, u2 = wx / 0.65 + 5.3 + sd.w * 7.0, u3 = wx / 0.22 + 9.1;
    float r1 = 1.0 - abs(g1(u1)), r2 = 1.0 - abs(g1(u2)), r3 = a3 > 0.0 ? 1.0 - abs(g1(u3)) : 0.5;
    float q1 = 1.0 - abs(g1(u1 + e / 2.0)), q2 = 1.0 - abs(g1(u2 + e / 0.65)), q3 = a3 > 0.0 ? 1.0 - abs(g1(u3 + e / 0.22)) : 0.5;
    float R0 = a1 * r1 * r1 * 0.55 + a2 * r2 * r2 * 0.22 + a3 * r3 * r3 * 0.08;
    float R1 = a1 * q1 * q1 * 0.55 + a2 * q2 * q2 * 0.22 + a3 * q3 * q3 * 0.08;
    rn = R0;
    n.x -= deep * (R1 - R0) / e * cz * 0.5;
    occ = 0.80 + 0.20 * sat(R0 / 0.55 + 0.35) * deep + 0.20 * (1.0 - deep);
  }
  n = normalize(n);
  vec3 alb = tuffAlb(wm + m0, pv);
  // darker streaks washed down from ledges
  if (pm < 2.0) alb *= 1.0 - 0.16 * smoothstep(2.0, 1.0, pm) * smoothstep(0.55, 0.85, vn(vec2(X * 0.45 + sd.z * 50.0, wm * 0.04)));
  // pumice grain
  float gl = smoothstep(0.08, 0.025, pm);
  if (gl > 0.0) alb *= 1.0 + 0.20 * gl * (vn(vec2(X, wm) * 14.0) - 0.5) + 0.08 * gl * (vn(vec2(X, wm) * 41.0) - 0.5);
  // foot of the rock in shadow of its own talus, dusted with the floor's soil
  occ *= 0.65 + 0.35 * smoothstep(0.0, 2.8, wm);
  alb = mix(alb, vec3(0.30, 0.24, 0.15), 0.70 * smoothstep(2.4, 0.0, wm));
  float dif = sat((dot(n, LDIR) + 0.25) / 1.25);
  vec3 amb = AMB * (0.55 + 0.45 * n.y) + BOUNCE * 0.42 * (0.7 - 0.3 * n.y);
  vec3 c = alb * (SUNC * 3.0 * dif * shf() * shTop + amb * occ);
  // rim of light where the surface turns towards the sun
  c += alb * SUNC * 1.1 * pow(1.0 - cz, 3.0) * step(s, 0.0) * shf();
  // cave windows and doors cut into the rock
  float lodW = smoothstep(1.3, 0.5, pm);
  if (feat > 0.5 && lodW > 0.0 && cz > 0.35) {
    vec2 G = vec2(X / 3.3, wm / 3.7);
    vec2 gi = floor(G);
    vec4 hh = h42(gi + sd.xy * 113.0);
    float isDoor = step(gi.y, 0.5);
    float pw = isDoor > 0.5 ? 0.30 : 0.20;
    if (hh.x < pw && wm > 0.4 && wm < H / ws - 2.6) {
      vec2 o = vec2(fract(G.x) - 0.5, fract(G.y) - 0.5) * vec2(3.3, 3.7) - (hh.zw - 0.5) * vec2(1.3, 0.8);
      vec2 hs = isDoor > 0.5 ? vec2(0.55 + 0.15 * hh.y, 0.95) : vec2(0.38 + 0.18 * hh.y, 0.55 + 0.2 * hh.y);
      if (isDoor > 0.5) o.y = wm - 0.95;
      // rectangle with an arched head
      vec2 oa = vec2(abs(o.x), o.y);
      float dr = max(oa.x - hs.x, abs(o.y) - hs.y);
      float da = length(vec2(oa.x, o.y - (hs.y - hs.x))) - hs.x;
      float dw = o.y > hs.y - hs.x ? da : dr;
      float m = smoothstep(pm, -pm, dw) * lodW;
      if (m > 0.0) {
        float lamp = step(0.86, hh.y) * step(feat, 1.5) * (0.75 + 0.25 * wav(0.05 + 0.05 * hh.w, hh.z * TAU));
        vec3 inside = alb * (AMB * 0.07 + BOUNCE * 0.05) + vec3(1.0, 0.55, 0.22) * 0.55 * lamp;
        // the jamb facing the light, and the deep shadow under the head
        float jamb = smoothstep(hs.x - 0.20, hs.x - 0.05, o.x) * step(o.y, hs.y - hs.x * 0.5);
        inside = mix(inside, alb * (SUNC * 0.55 * shf() + AMB * 0.4), jamb * (1.0 - lamp));
        c = mix(c, inside, m);
      }
      // a carved lip around the opening
      float lip = smoothstep(pm, -pm, abs(dw - 0.10) - 0.05) * lodW * 0.25;
      c *= 1.0 + lip;
    }
  }
  // dovecote: a whitewashed panel with ochre bands and rows of pigeon holes
  if (feat > 1.5 && lodW > 0.0) {
    float Hd = H / ws - 3.4;
    float py = wm - Hd;
    if (abs(py) < 1.1 && abs(X) < 2.6) {
      float pmk = smoothstep(pm, -pm, max(abs(X) - 2.4, abs(py) - 0.95)) * lodW;
      vec3 wash = vec3(0.74, 0.66, 0.54);
      float ochre = smoothstep(pm, -pm, abs(abs(py) - 0.80) - 0.07);
      ochre = max(ochre, smoothstep(pm, -pm, abs(abs(py) - 0.80 + 0.22 * (0.5 - abs(fract(X / 0.5) - 0.5))) - 0.03) * step(abs(py), 0.80));
      vec3 pa = mix(wash, vec3(0.62, 0.20, 0.10), ochre);
      vec3 pc = pa * (SUNC * 2.6 * dif * shf() * shTop + amb * occ);
      c = mix(c, pc, pmk * 0.75);
      // holes
      vec2 hq = vec2(fract(X / 0.62) - 0.5, fract((py + 0.4) / 0.8) - 0.5) * vec2(0.62, 0.8);
      vec2 hj = (h22(floor(vec2(X / 0.62, (py + 0.4) / 0.8)) + sd.xy * 50.0) - 0.5) * 0.05;
      float hd = max(abs(hq.x - hj.x) - 0.10, abs(hq.y - hj.y) - 0.13);
      hd = min(hd, length(vec2(hq.x - hj.x, hq.y - hj.y - 0.13)) - 0.10);
      float hm = smoothstep(pm, -pm, hd) * step(abs(py), 0.62) * step(abs(X), 2.2) * lodW;
      c = mix(c, vec3(0.012, 0.010, 0.010), hm);
    }
  }
  return c;
}
vec3 capShade(vec2 cl, vec2 cr, float ps, float ws, vec4 sd) {
  vec2 e = cl / cr;
  float r2 = dot(e, e);
  float lod = smoothstep(0.5, 0.1, ps / ws);
  vec2 bump = (vec2(vn(cl / ws * 1.3 + sd.xy * 30.0), vn(cl / ws * 1.3 + 7.0)) - 0.5) * 0.7 * lod;
  vec3 n = normalize(vec3(e.x + bump.x, max(e.y, -0.4) * 0.8 + 0.3 + bump.y, sqrt(max(1.0 - r2, 0.0)) + 0.15));
  float top = smoothstep(-0.1, 0.7, e.y);
  vec3 alb = mix(vec3(0.15, 0.12, 0.11), vec3(0.27, 0.22, 0.19), top);
  if (lod > 0.0) alb *= 1.0 + 0.3 * lod * (vn(cl / ws * 6.0) - 0.5);
  float dif = sat((dot(n, LDIR) + 0.2) / 1.2);
  vec3 amb = AMB * (0.5 + 0.5 * n.y) + BOUNCE * 0.3 * sat(-n.y);
  vec3 c = alb * (SUNC * 2.6 * dif * shf() + amb);
  c += alb * SUNC * 1.5 * pow(sat(1.0 - n.z), 3.0) * step(e.x, 0.0) * shf();
  return c;
}

// chimney silhouette: C = (unused, height, base half-width, type 0 cone / 1 capped / 2 castle)
float chimHW(float w, vec4 C) {
  float H = C.y, Wb = C.z;
  float sk = Wb * 0.28 * sq(sq(sat(1.0 - w / (0.22 * H))));   // concave talus skirt at the foot
  float bump = 1.0 + 0.07 * g1(w * 7.0 / H + C.x * 3.1) + 0.035 * g1(w * 19.0 / H + C.x * 5.7);
  Wb *= bump;
  if (C.w < 0.5) {
    // convex flanks and a blunt, rounded tip
    float f = sat(w / H);
    return Wb * pow(max(1.0 - pow(f, 1.35), 0.0), 0.72) + sk;
  }
  if (C.w < 1.5) {
    float f = sat(1.0 - w / (0.80 * H));
    return Wb * (0.30 + 0.70 * pow(f, 1.5)) + sk;
  }
  float f = sat(w / H);
  return Wb * sqrt(max(1.0 - f * f * f, 0.0)) + sk * 0.6;
}
// basalt cap of a capped chimney: (x offset, centre height, half-width, half-height)
vec4 capOf(vec4 C, vec4 h) {
  float capH = C.z * (0.34 + 0.18 * h.w);
  return vec4((h.y - 0.5) * 0.25 * C.z, 0.80 * C.y + capH * 0.50 + 0.02 * C.z, C.z * (0.46 + 0.18 * h.z), capH);
}
// one chimney. L = (x from its axis, height above its base), local units
vec4 chimney(vec2 L, vec4 C, vec4 K, vec4 sd, float ps, float ws, float m0, float feat) {
  float w = L.y;
  L.x -= (sd.w - 0.5) * 0.10 * C.z * sq(max(w, 0.0) / C.y) * 2.0;   // a slight lean
  bool capped = C.w > 0.5 && C.w < 1.5;
  float top = capped ? K.y : C.y;
  if (w > top + (capped ? K.w : 0.0) + 2.0 * ps) return vec4(0.0);
  float hw = chimHW(w, C);
  float dB = max(abs(L.x) - hw, w - top);
  float dC = 1e3;
  vec2 cl = vec2(0.0), cr = vec2(1.0);
  if (capped) {
    cl = vec2(L.x - K.x, w - K.y);
    cr = vec2(K.z, cl.y > 0.0 ? K.w : K.w * 0.62);
    float an = atan(cl.y / cr.y, cl.x / cr.x);
    dC = (length(cl / cr) - 1.0 + 0.10 * (n1(an * 2.5 + sd.x * 20.0) - 0.5) + 0.05 * (n1(an * 7.0 + sd.y * 20.0) - 0.5)) * min(cr.x, cr.y);
  }
  float d = min(dB, dC);
  float cov = smoothstep(ps * 0.8, -ps * 0.8, d) * smoothstep(-0.20 * C.y, 0.04 * C.y, w + 0.05 * C.y * g1(L.x / C.z * 2.0 + sd.x * 9.0));
  if (cov <= 0.0) return vec4(0.0);
  vec3 col;
  if (dC < dB) col = capShade(cl, cr, ps, ws, sd);
  else {
    float e = 0.012 * C.y;
    float sl = (chimHW(w - e, C) - chimHW(w + e, C)) / (2.0 * e);
    // shadow of the cap on the neck (the sun is low, so it reaches well down)
    float shTop = 1.0;
    if (capped) shTop = 1.0 - 0.75 * smoothstep(K.y - K.w * 0.62 - 0.30 * K.z, K.y - K.w * 0.62 - 0.02 * K.z, w) * smoothstep(K.z * 1.1, K.z * 0.6, abs(L.x - K.x + 0.25 * K.z));
    col = tuff(L.x / max(hw, 1e-4), w, hw, sl, ps, ws, sd, m0, feat, top, shTop);
  }
  return vec4(col, 1.0) * cov;
}

// ---------------------------------------------------------------- fairy-chimney valley
const float BY[7] = float[7](0.4085, 0.3985, 0.3820, 0.3560, 0.3150, 0.2520, 0.1550);
const float FOG[7] = float[7](0.72, 0.58, 0.45, 0.32, 0.20, 0.11, 0.045);
const float MIST[7] = float[7](0.25, 0.32, 0.40, 0.42, 0.38, 0.30, 0.18);
#define BWS 0.05   // band units per metre

// how crowded a stretch of a row is: chimneys stand in clusters on eroded ridges,
// with orchards and open ground between them
float clusterN(float U, float fb) { return n1(U * 0.16 + fb * 7.3); }
vec4 chimCell(float c, float fb, float sub, float cl, out vec4 h) {
  h = h42(vec2(c + sub * 517.0, fb * 13.7 + 5.0));
  float pr = 0.10 + 0.88 * smoothstep(0.30 - 0.025 * fb, 0.58 - 0.03 * fb, cl);
  float uc = c + 0.5 + sub * 0.5 + (h.y - 0.5) * 0.6;
  float t = fract(h.x * 7.31 + h.w * 3.17);
  float typ = t < 0.55 ? 0.0 : 1.0;
  float H = (0.26 + 0.92 * h.z * h.z + 0.16 * h.z) * mix(1.0, 0.80, fb / 6.0) * (0.70 + 0.50 * smoothstep(0.45, 0.80, cl));
  float Wb = 0.13 + 0.14 * h.w;
  if (typ > 1.5) { H *= 0.6; Wb *= 1.8; }
  if (sub > 0.5) H *= 0.9;
  return vec4(uc, h.x < pr ? H : -1.0, Wb, typ);
}
// ribs and gullies cut down the ridges (rib coordinate wanders and leans)
float ribX(float U, float W, float fb) { return U * 5.0 + 1.8 * n1(U * 0.8 + fb * 5.0) + W * 0.9 * (n1(U * 0.37 + fb) - 0.5); }
// spurs and gullies down a ridge face: 1 on a spur, 0 in a gully
float spurX(float X, float o2) {
  float a = 1.0 - abs(g1(X));
  float b = o2 > 0.0 ? 1.0 - abs(g1(X * 2.3 + 1.7)) : 0.63;
  return 0.65 * a * a + 0.35 * mix(0.4, b * b, o2);
}
// broad shape of the ridge along a row (band units above its base)
float ridgeC(float U, float fb) {
  float cl = clusterN(U, fb);
  float r = 0.70 * smoothstep(0.26 - 0.02 * fb, 0.78 - 0.03 * fb, cl + 0.16 * (n1(U * 1.1 + fb * 2.0) - 0.5));
  r *= (0.45 + 0.55 * n1(U * 0.55 + fb * 4.1)) * mix(1.0, 0.62, fb / 6.0);
  r += 0.22 * smoothstep(0.72, 0.95, n1(U * 0.33 + fb * 8.7)) * smoothstep(0.05, 0.2, r);
  return r * (1.0 - 0.30 * r);
}
// crest: the broad shape notched by spurs and ribs
float ridgeH(float rc, float U, float fb, float lod) {
  float k = smoothstep(0.0, 0.18, rc);
  float r = rc + (0.13 * spurX(U * 2.4 + 0.8 * rc * (n1(U * 0.31 + fb) - 0.5) + fb * 3.3, lod) - 0.06) * k;
  if (lod > 0.0) {
    float rib = 1.0 - abs(fract(ribX(U, r, fb)) - 0.5) * 2.0;
    r += (0.010 * (rib * rib - 0.4) * k + 0.006 * g1(U * 9.0 + fb * 2.0)) * lod;
  }
  return r - 0.03;
}
// slow shadows of balloons sliding across the valley
float balloonShadow(vec2 q, float S, float fb) {
  float cw = 0.42, NX = 6.0;
  float dr = TM * (NX * cw / TP) * (fb > 3.5 ? 2.0 : 1.0);
  float X = q.x - dr + fb * 0.31;
  float ci = floor(X / cw);
  vec4 h = h42(vec2(mod(ci, NX), fb * 7.0 + 1.0));
  if (h.x > 0.55) return 1.0;
  float xc = (ci + 0.3 + 0.4 * h.y) * cw;
  float yc = (YH - S) + S * (0.10 + 0.75 * h.z);
  vec2 d = vec2(X - xc, q.y - yc) / (vec2(0.30, 0.55) * S * (0.7 + 0.6 * h.w));
  return 1.0 - 0.80 * smoothstep(1.0, 0.35, length(d));
}
float shf() {
  if (SH < 0.0) {
    float fb = SHP.w, S = SHP.z;
    float W = (SHP.y - BY[int(fb + 0.5)]) / S, U = SHP.x / S + fb * 37.13;
    float up = smoothstep(0.02, 0.62, W + 0.30 * (n1(U * 0.6 + fb * 3.0) - 0.5));
    SH = (fb > 1.5 ? balloonShadow(SHP.xy, S, fb) : 1.0) * (0.10 + 0.90 * up);
  }
  return SH;
}
// poplars and apricot trees on the floor in front of a row, thickest in the open ground
vec4 trees(float U, float W, float pb, float fb) {
  float cw = 0.30;
  float ci = floor(U / cw);
  vec4 acc = vec4(0.0);
  float open = 1.0 - smoothstep(0.40, 0.62, clusterN(U, fb));
  for (int k = 0; k < 2; k++) {
    float c = ci + float(k) - (fract(U / cw) < 0.5 ? 1.0 : 0.0);
    vec4 h = h42(vec2(c, fb * 3.3 + 71.0));
    if (h.x > 0.16 + 0.50 * open) continue;
    float base = -0.03 - 0.20 * h.y;
    float poplar = fb < 3.5 ? 1.0 : step(0.50, h.w);
    float x0 = (c + 0.25 + 0.5 * h.z) * cw;
    float ht = poplar > 0.5 ? 0.22 + 0.22 * h.z : 0.09 + 0.06 * h.z;
    float hwd = poplar > 0.5 ? 0.028 + 0.012 * h.y : 0.055 + 0.03 * h.y;
    float v = (W - base) / ht;
    if (v < -0.05 || v > 1.05) continue;
    float sway = 0.012 * wav(0.21 + 0.08 * h.w, h.z * TAU) * v * v;
    float dx = U - x0 - sway;
    float prof = poplar > 0.5 ? hwd * pow(sat(sin(3.14159 * pow(sat(v * 0.92 + 0.08), 0.75))), 0.8) : hwd * sqrt(sat(1.0 - sq((v - 0.55) / 0.45)));
    float trunk = 0.006 * step(v, 0.25);
    float d = min(abs(dx) - prof, max(abs(dx) - trunk - 0.002, v - 0.3));
    float m = smoothstep(pb, -pb, d) * step(-0.02, v);
    if (m <= 0.0) continue;
    float s = clamp(dx / max(prof, 1e-3), -1.0, 1.0);
    float lod = smoothstep(0.03, 0.008, pb);
    float leaf = lod > 0.0 ? vn(vec2(U, W) * vec2(160.0, 120.0) + h.xy * 40.0) : 0.5;
    vec3 n = normalize(vec3(s, 0.3 + 0.4 * (v - 0.5), sqrt(max(1.0 - s * s, 0.0))));
    vec3 alb = poplar > 0.5 ? mix(vec3(0.11, 0.14, 0.045), vec3(0.40, 0.30, 0.05), h.y * h.y) : mix(vec3(0.08, 0.12, 0.045), vec3(0.16, 0.17, 0.05), h.z);
    alb *= 0.7 + 0.6 * mix(0.5, leaf, lod);
    float dif = sat((dot(n, LDIR) + 0.3) / 1.3);
    vec3 col = alb * (SUNC * 2.4 * dif * shf() + AMB * 0.6 + BOUNCE * 0.15);
    col += alb * SUNC * 0.9 * pow(1.0 - sat(n.z), 2.0) * step(s, 0.0);
    if (abs(dx) < trunk + 0.002 && v < 0.3 && abs(dx) > prof) col = vec3(0.04, 0.03, 0.025);
    acc = over(vec4(col, 1.0) * m, acc);
  }
  return acc;
}
// the valley floor as one ground plane (continuous across the rows):
// dry grass, stubble, orchards
vec3 floorAlb(vec2 q) {
  float D = max(YH - q.y, 0.004);
  vec2 g = vec2(q.x / D, 1.0 / D);
  float fl = PX / D;                  // ground units per pixel (across)
  float fd = PX / (D * D);            // ground units per pixel (in depth)
  float f1 = vn(g * vec2(0.9, 0.35));
  float f3 = vn(g * vec2(0.35, 0.12) + 17.0);
  vec3 c = mix(vec3(0.50, 0.35, 0.20), vec3(0.24, 0.25, 0.11), smoothstep(0.40, 0.75, f1));
  c = mix(c, vec3(0.62, 0.46, 0.30), 0.5 * smoothstep(0.55, 0.85, f3));
  // patchwork of small fields: stubble, ploughed earth, sage, vines
  float pl = smoothstep(0.7, 0.25, max(1.5 * fl, 0.6 * fd));
  if (pl > 0.0) {
    vec2 pg = g * vec2(0.55, 0.22) + 0.25 * vn(g * 0.3);
    vec2 pi = floor(pg), pf = fract(pg);
    vec4 ph = h42(pi + 77.0);
    vec3 fc = ph.x < 0.3 ? vec3(0.58, 0.44, 0.24) : ph.x < 0.5 ? vec3(0.34, 0.22, 0.13) : ph.x < 0.75 ? vec3(0.30, 0.30, 0.15) : vec3(0.40, 0.33, 0.17);
    float edge = smoothstep(0.0, 0.04, min(min(pf.x, 1.0 - pf.x), min(pf.y, 1.0 - pf.y)) * 3.0);
    float rows = ph.y < 0.5 ? 0.5 + 0.5 * sin((ph.z < 0.5 ? g.x * 18.0 : g.y * 40.0) * 3.14159) : 0.5;
    fc *= 0.9 + 0.2 * mix(0.5, rows, smoothstep(0.5, 0.15, max(18.0 * fl, 40.0 * fd)));
    c = mix(c, mix(c, fc, 0.75), pl * edge);
  }
  float td = smoothstep(1.0, 0.3, max(3.0 * fl, 1.2 * fd));
  if (td > 0.0) c *= 0.85 + 0.3 * mix(0.5, vn(g * vec2(3.0, 1.2) + 7.0), td);
  // orchards: loose rows of round dark crowns, each throwing a shadow away from the sun
  float tr = smoothstep(0.6, 0.2, max(9.0 * fl, 3.5 * fd));
  if (tr > 0.0) {
    vec2 cg = g * vec2(6.0, 2.4);
    vec2 ci = floor(cg), cf = fract(cg) - 0.5;
    vec4 h = h42(ci + 51.0);
    float orch = smoothstep(0.50, 0.62, vn(g * vec2(0.5, 0.2) + 23.0));
    if (h.x < 0.12 + 0.55 * orch) {
      vec2 o = cf - (h.yz - 0.5) * 0.4;
      float r = 0.14 + 0.12 * h.w;
      float sh = smoothstep(r, r * 0.5, length((o - vec2(0.15, 0.08)) * vec2(0.8, 1.7)));
      float cr = smoothstep(r, r * 0.7, length(o * vec2(1.0, 1.2)));
      c *= 1.0 - 0.25 * sh * tr;
      vec3 leaf = mix(vec3(0.10, 0.12, 0.045), vec3(0.22, 0.20, 0.06), h.y) * (0.8 + 0.5 * sat(0.5 - o.x / r));
      c = mix(c, leaf, cr * tr * 0.8);
    }
  }
  return c;
}
float floorFog(float y) { return 0.04 + 0.70 * sq(smoothstep(0.10, 0.41, y)); }
vec3 floorCol(vec2 q) {
  float dif = sat((dot(vec3(0.0, 0.944, 0.330), LDIR) + 0.25) / 1.25);
  vec3 fc = floorAlb(q) * (SUNC * 2.6 * dif * shf() + (AMB * 0.88 + BOUNCE * 0.15) * 0.85);
  return mix(fc, hazeC(q.x, q.y) * 0.92, floorFog(q.y));
}
// ridge face (ribbed, rose and cream); slope = d(broad shape)/dU
vec3 ridgeShade(float U, float W, float R, float slope, float pb, float fb, float m0) {
  float dd = R - W;
  float wm = W / BWS;
  float pm = pb / BWS;
  float um = U / BWS;
  float fan = clamp(slope, -1.2, 1.2) * dd * 0.55;
  float face = smoothstep(0.0, 0.05, dd) * smoothstep(-0.02, 0.06, W);
  float top = smoothstep(0.11, 0.0, dd) * step(0.02, R);
  float talus = smoothstep(0.0, 0.22, W);
  float amp = 0.7 * smoothstep(0.9, 0.3, pb * 10.0) * face * smoothstep(0.0, 0.15, W);
  float amp2 = smoothstep(0.9, 0.3, pb * 27.0) * face * smoothstep(0.0, 0.10, W);
  float tri = 0.0, tri2 = 0.0;
  if (amp > 0.0) {
    float rx = ribX(U + fan, W, fb);
    tri = fract(rx) - 0.5;
    tri2 = fract(rx * 2.7 + 0.37) - 0.5;
  }
  // big spurs and gullies give the face its form
  float o2 = smoothstep(0.06, 0.02, pb);
  float Xs = (U + fan) * 2.4 + 0.8 * W * (n1(U * 0.31 + fb) - 0.5) + fb * 3.3;
  float sp0 = spurX(Xs, o2);
  float dsp = (spurX(Xs + 0.036, o2) - sp0) / 0.015;
  vec3 n = normalize(vec3(-slope * 0.7 * face - 0.16 * dsp * face * talus + amp * 0.55 * clamp(tri * 7.0, -1.0, 1.0) + amp2 * 0.25 * clamp(tri2 * 6.0, -1.0, 1.0),
                          0.45 + 0.8 * top + 0.5 * (1.0 - talus), 1.0 - 0.4 * top));
  vec3 alb = tuffAlb(wm + m0, pm);
  if (o2 > 0.0) alb *= 1.0 - 0.12 * o2 * smoothstep(0.55, 0.85, vn(vec2(um * 0.4, wm * 0.05)));
  alb *= 0.88 + 0.16 * sp0;
  float occ = (1.0 + 0.10 * top) * (1.0 - 0.32 * amp * (1.0 - smoothstep(0.0, 0.18, abs(abs(tri) - 0.5)))) * mix(1.0, 0.62 + 0.45 * sp0, face);
  occ *= 0.72 + 0.28 * smoothstep(-0.03, 0.15, W);
  float dif = sat((dot(n, LDIR) + 0.25) / 1.25);
  vec3 amb = AMB * (0.50 + 0.40 * n.y) + BOUNCE * 0.36 * (0.7 - 0.3 * n.y);
  vec3 c = alb * (SUNC * 3.0 * dif * shf() + amb * occ);
  c += alb * SUNC * 0.9 * top * smoothstep(0.2, -0.6, slope) * shf();
  return c;
}
// one sub-row of chimneys (sub 0 in front of the ridge, 1 behind it), front to back
vec4 chimRow(vec4 acc, float U, float W, float pb, float fb, float sub, float m0) {
  float base = sub > 0.5 ? 0.10 : -0.05;
  // a chimney never reaches more than half a cell beyond its own cell, so only this
  // cell and the nearer neighbour can touch the pixel
  float c0 = floor(U - sub * 0.5);
  float cn = U - sub * 0.5 - c0 < 0.5 ? c0 - 1.0 : c0 + 1.0;
  float x0 = (c0 + 0.5 + sub * 0.5) * 0.16 + fb * 7.3;
  float cla = n1(x0), clb = n1(x0 + (cn - c0) * 0.16);
  // the tallest chimney either cell can hold
  float Hloc = 1.34 * mix(1.0, 0.80, fb / 6.0) * (0.70 + 0.50 * smoothstep(0.45, 0.80, max(cla, clb))) * 1.1 + 0.05;
  if (W - base > Hloc) return acc;
  vec4 HA, HB;
  vec4 CA = chimCell(c0, fb, sub, cla, HA);
  vec4 CB = chimCell(cn, fb, sub, clb, HB);
  float za = CA.y < 0.0 ? 9.0 : fract(HA.x * 17.3 + HA.y * 3.1);
  float zb = CB.y < 0.0 ? 9.0 : fract(HB.x * 17.3 + HB.y * 3.1);
  bool aFirst = za <= zb;
  // front to back by a hashed depth
  for (int i = ZI; i < 2; i++) {
    bool useA = (i == 0) == aFirst;
    vec4 C = useA ? CA : CB;
    if (C.y < 0.0) break;
    vec4 Hh = useA ? HA : HB;
    // cheap bounding box before the real silhouette
    float wl = W - base;
    if (abs(U - C.x) > C.z * 1.75 + pb || wl > max(C.y * 1.08, 0.8 * C.y + 0.9 * C.z) + 0.02 || wl < -0.25 * C.y) continue;
    vec4 K = capOf(C, Hh);
    float feat = fb < 2.5 ? 0.0 : (Hh.z > 0.55 ? (C.w < 0.5 && Hh.w > 0.5 ? 2.0 : 1.0) : 0.0);
    vec4 ch = chimney(vec2(U - C.x, wl), C, K, Hh, pb, BWS, m0 + base / BWS, feat);
    if (ch.a > 0.0) {
      acc += (1.0 - acc.a) * ch;
      if (acc.a > 0.995) break;
    }
  }
  return acc;
}
float FOGF;   // fog factor of the current row (computed once something is hit)
vec3 FOGC;
void rowFog(vec2 q, float W, int b) {
  if (FOGF >= 0.0) return;
  float fb = float(b);
  FOGC = hazeC(q.x, q.y) * 0.92;
  if (b < 2) { FOGF = sat(FOG[b] + MIST[b] * smoothstep(0.40, -0.25, W) * (1.0 - FOG[b])); return; }
  float dr = TM * (26.0 / TP) * (mod(fb, 2.0) < 0.5 ? 1.0 : -1.0);
  float mn = vnP(vec2(q.x * 5.0 - dr, fb * 3.7 + W * 1.3), 13.0) * 0.65 + vnP(vec2(q.x * 12.0 + dr * (24.0 / 13.0), fb * 5.1 + W * 2.5), 24.0) * 0.35;
  float mist = MIST[b] * smoothstep(0.40, -0.25, W + 0.45 * (mn - 0.5));
  FOGF = sat(FOG[b] + mist * (1.0 - FOG[b]));
}
vec4 band(vec2 q, int b) {
  float fb = float(b);
  float S = YH - BY[b];
  float W = (q.y - BY[b]) / S;
  // nothing in a row stands taller than its tallest chimney
  float Hmax = 1.62 * mix(1.0, 0.80, fb / 6.0) + 0.06;
  if (W > Hmax) return vec4(0.0);
  float U = q.x / S + fb * 37.13;
  float pb = PX / S;
  // first light: the low sun reaches the tops of the rocks, the floor is still in shade
  SHP = vec4(q, S, fb);
  SH = -1.0;
  float m0 = fb * 2.7;
  FOGF = -1.0;
  vec4 acc = vec4(0.0);
  float fW = 0.0;   // weight of the floor colour (added once at the end)
  if (b >= 3 && W < 0.46) acc = trees(U, W, pb, fb);
  float R = -1.0;
  float Rmax = 0.80 * mix(1.0, 0.70, fb / 6.0);
  // sub-row 0 in front of the ridge, then the ridge, then sub-row 1 behind it
  for (int it = ZI; it < 2; it++) {
    if (acc.a > 0.995) break;
    if (it == 1) {
      // a local bound from the cluster value before the full crest
      float clu = clusterN(U, fb);
      float Rloc = (0.70 * smoothstep(0.26 - 0.02 * fb, 0.78 - 0.03 * fb, clu + 0.08) * mix(1.0, 0.62, fb / 6.0) + 0.22) + 0.08;
      if (W < min(Rmax, Rloc)) {
        float lod = smoothstep(0.08, 0.02, pb);
        float rc = ridgeC(U, fb);
        R = ridgeH(rc, U, fb, lod);
        float a = smoothstep(pb, -pb, W - R);
        if (a > 0.0 && W > -0.08) {
          float foot = max(smoothstep(0.04, -0.07, W), smoothstep(0.10, 0.0, R));
          float wgt = (1.0 - acc.a) * a;
          if (foot < 1.0) {
            float slope = (ridgeC(U + 0.06, fb) - rc) / 0.06;
            rowFog(q, W, b);
            acc.rgb += wgt * (1.0 - foot) * mix(ridgeShade(U, W, R, slope, pb, fb, m0), FOGC, FOGF);
          }
          fW += wgt * foot;
          acc.a += wgt;
        }
      }
      if (acc.a > 0.995 || b < 3 || !(W > R - pb || W < -0.07)) break;
    }
    vec4 rcol = chimRow(vec4(0.0), U, W, pb, fb, float(it), m0);
    if (rcol.a > 0.0) {
      rowFog(q, W, b);
      rcol.rgb = mix(rcol.rgb, FOGC * rcol.a, FOGF);
      acc += (1.0 - acc.a) * rcol;
    }
  }
  if (acc.a < 0.995 && W < 0.14) {
    // the floor reaches back behind the far sub-row (it carries its own, continuous fog)
    float a = smoothstep(pb, -pb, W - 0.14) * (1.0 - acc.a);
    fW += a;
    acc.a += a;
  }
  if (fW > 0.0) {
    SH = 0.10;
    acc.rgb += fW * floorCol(q);
  }
  return acc;
}
vec4 valleyLin(vec2 p) {
  vec2 q0 = p + u_par * (0.40 * PK);
  if (q0.y > 0.52) return vec4(0.0);
  vec4 acc = vec4(0.0);
  for (int b = 6 + ZI; b >= 0; b--) {
    vec2 q = p + u_par * ((0.26 + 0.035 * float(b)) * PK);
    vec4 c = band(q, b);
    acc += (1.0 - acc.a) * c;
    if (acc.a > 0.995) break;
  }
  SH = 1.0;
  return acc;
}

// ---------------------------------------------------------------- mid balloons and birds
vec4 midGrid(vec2 q, int k) {
  vec2 cs = k == 0 ? vec2(0.135, 0.125) : vec2(0.27, 0.25);
  float NX = k == 0 ? 20.0 : 10.0;
  float NY = k == 0 ? 8.0 : 5.0;
  float y0 = k == 0 ? 0.29 : 0.24;
  vec2 dr = TM / TP * vec2(NX * cs.x * (k == 0 ? 1.0 : 2.0), NY * cs.y * (k == 0 ? 2.0 : 3.0));
  vec2 g = (q - vec2(0.0, y0) - dr) / cs;
  float cx = floor(g.x);
  g.y += 0.5 * mod(cx, 2.0);
  vec2 ci = vec2(cx, floor(g.y));
  vec2 f = g - ci;
  vec4 h = h42(vec2(mod(ci.x, NX), mod(ci.y, NY)) + 31.0 * float(k) + 7.0);
  if (h.z > (k == 0 ? 0.30 : 0.36)) return vec4(0.0);
  float R = k == 0 ? 0.0105 + 0.0075 * h.w : 0.021 + 0.020 * h.w;
  vec2 c = vec2(0.5 + (h.x - 0.5) * 0.55, (k == 0 ? 0.57 : 0.59) + (k == 0 ? 0.17 : 0.18) * wav(0.0035 + 0.004 * h.y, h.w * TAU));
  vec2 cen = q - (f - c) * cs;
  float span = NY * cs.y;
  if (cen.y < y0 || cen.y > y0 + span) return vec4(0.0);
  vec2 l = (f - c) * cs / R;
  if (abs(l.x) > 1.2 || l.y > 1.2 || l.y < -2.3) return vec4(0.0);
  float fade = smoothstep(y0, y0 + 0.10, cen.y);
  float eps = atan(max(cen.y - YH, 0.0) / 1.3) * 0.9;
  float bk = 0.22 + 2.0 * exp(-length(cen - SUNP) * 5.0);
  float burn = burner(h.y * 47.0 + float(k) * 3.0, k == 0 ? 8.0 : 12.0);
  float spin = TAU * fract(TM / (h.w < 0.33 ? 300.0 : h.w < 0.66 ? 400.0 : 600.0)) * (h.x > 0.5 ? 1.0 : -1.0);
  float hz = (k == 0 ? 0.30 : 0.14) + 0.45 * (1.0 - fade);
  vec4 b = balloon(l, PX / R, h, palOf(h), burn, eps, spin, bk, 0.035 * wav(0.10 + 0.03 * h.z, h.y * TAU), k == 1 ? 1.0 : 0.0, hazeC(cen.x, cen.y), hz);
  return b * fade;
}
vec4 birds(vec2 q) {
  float per = 150.0;
  float ph = fract(TM / per);
  float cyc = floor(TM / per);
  vec2 C = vec2(1.40 - ph * 2.8, 0.54 + 0.08 * h11(cyc + 3.0) + 0.04 * ph);
  if (abs(q.x - C.x) > 0.17 || abs(q.y - C.y) > 0.09) return vec4(0.0);
  vec4 acc = vec4(0.0);
  for (int i = ZI; i < 9; i++) {
    float fi = float(i);
    vec4 hb = h42(vec2(fi, 3.0));
    float side = mod(fi, 2.0) * 2.0 - 1.0;
    float rank = floor((fi + 1.0) * 0.5);
    vec2 o = vec2(rank * 0.024, side * rank * 0.011) + (hb.xy - 0.5) * 0.014 + 0.004 * vec2(wav(0.05 + 0.03 * hb.z, fi), wav(0.07 + 0.02 * hb.w, fi * 2.0));
    float S = 0.0060 * (0.85 + 0.3 * hb.z);
    vec2 l = (q - C - o) / S;
    if (dot(l, l) > 2.6) continue;
    float flap = wav(2.6 + 0.6 * hb.z, hb.w * TAU);
    float ax = abs(l.x);
    float k = AA / S;
    float wy = (0.55 * flap) * ax - 0.30 * ax * ax * (0.5 + 0.5 * flap) + 0.05;
    float th = 0.11 * (1.0 - 0.6 * ax) + 0.02;
    float wing = smoothstep(th + k, th - k, abs(l.y - wy)) * smoothstep(1.0 + k, 1.0 - k, ax);
    float body = smoothstep(1.0 + 3.0 * k, 1.0 - 3.0 * k, length(vec2(l.x / 0.30, l.y / 0.10)));
    float m = max(wing, body);
    acc = over(acc, vec4(mix(vec3(0.05, 0.035, 0.04), hazeC(q.x, q.y), 0.30), 1.0) * m);
  }
  return acc;
}
vec4 midLin(vec2 p) {
  vec2 q = p + u_par * (0.58 * PK);
  if (q.y < 0.22) return vec4(0.0);
  vec4 acc = vec4(0.0);
  for (int k = ZI; k < 2; k++) {
    acc = over(acc, midGrid(q, k));
    if (k == 0) acc = over(acc, birds(q));
  }
  return acc;
}

// ---------------------------------------------------------------- near tuff rocks
#define NU 0.10    // near-rock local unit (screen heights)
#define NWS 0.25   // near-rock local units per metre
float ledgeH(float x) { return 0.052 + 0.150 * sq(smoothstep(-0.30, -1.05, x)) + 0.020 * g1(x * 3.3 + 1.0) + 0.007 * g1(x * 11.0 + 4.0) + 0.0025 * g1(x * 37.0) + 0.0008 * g1(x * 120.0); }
float moundH(float x) {
  return 0.050 + 0.125 * exp(-sq((x - 0.74) / 0.22)) + 0.06 * exp(-sq((x - 1.05) / 0.16)) + 0.065 * exp(-sq((x + 0.80) / 0.16))
       + 0.010 * g1(x * 9.0 + 2.0) + 0.004 * g1(x * 27.0) + 0.0012 * g1(x * 90.0);
}
// a near rock face: bulging strata, soft gullies, pits and pumice grain (8K-crisp)
vec3 rockFace(vec2 q, float top, float sl, float seed, float ps) {
  float dd = (top - q.y) / NU;               // local units below the crest
  vec2 m = q / (NU * NWS) + seed * 17.0;     // metres
  float pm = ps / NWS;                       // metres per pixel
  float face = smoothstep(0.0, 0.3, dd);
  float topw = smoothstep(0.35, 0.0, dd);
  // layers: each stratum bulges out a little, its top catching light, its underside in shadow
  float lay = m.y / 0.85 + 0.7 * g1(m.x * 0.19 + seed) + 0.25 * g1(m.x * 0.7 + seed * 3.0);
  float lf = fract(lay), li = floor(lay);
  float ll = smoothstep(0.5, 0.15, pm / 0.85);
  float bul = sin(lf * 3.14159);
  // soft gullies
  float X = m.x * 0.22 + 0.4 * n1(m.y * 0.08 + seed);
  float S = 1.0 - abs(g1(X));
  float dS = ((1.0 - abs(g1(X + 0.03))) - S) / (0.03 / 0.22);
  float lod1 = smoothstep(0.6, 0.2, pm), lod2 = smoothstep(0.12, 0.035, pm);
  vec2 bq = m * 1.3;
  float b0 = vn(bq);
  float bx = vn(bq + vec2(0.06, 0.0)) - b0, by = vn(bq + vec2(0.0, 0.06)) - b0;
  vec3 n = vec3(-sl * 0.8 - 0.6 * dS * face - bx * 4.0 * lod1, 0.30 + 1.0 * topw + (lf - 0.5) * 1.3 * ll * face - by * 4.0 * lod1, 1.0 - 0.5 * topw);
  n = normalize(n);
  vec3 alb = tuffAlb(li * 0.85 + 3.0 + seed * 5.0, pm) * (0.90 + 0.14 * S);
  alb *= 0.92 + 0.16 * h11(li + seed * 7.0) * ll;
  alb *= 1.0 - 0.14 * smoothstep(0.55, 0.85, vn(vec2(m.x * 0.45, m.y * 0.05)));
  // pits and small holes weathered out of the softer layers
  if (lod1 > 0.0) {
    float pit = smoothstep(0.80, 0.92, vn(m * 5.5 + seed)) * lod1;
    alb *= 1.0 - 0.22 * pit;
  }
  if (lod2 > 0.0) alb *= 1.0 + lod2 * (0.20 * (vn(m * 14.0) - 0.5) + 0.10 * (vn(m * 41.0) - 0.5));
  float occ = mix(1.0, (0.65 + 0.35 * S) * (0.72 + 0.28 * mix(1.0, bul, ll)), face);
  float dif = sat((dot(n, LDIR) + 0.25) / 1.25);
  vec3 amb = AMB * (0.55 + 0.45 * n.y) + BOUNCE * 0.42 * (0.7 - 0.3 * n.y);
  vec3 c = alb * (SUNC * 3.0 * dif * shf() + amb * occ);
  c += alb * SUNC * 1.2 * topw * smoothstep(0.3, -0.6, sl) * shf();
  return c;
}
// dry grass on the foreground ledge, backlit by the low sun
vec4 grass(vec2 q, float top) {
  float h = q.y - top;
  if (h < -0.004 || h > 0.042) return vec4(0.0);
  vec4 acc = vec4(0.0);
  for (int k = 0; k < 2; k++) {
    float cw = k == 0 ? 0.0042 : 0.0075;
    float X = q.x / cw + float(k) * 0.5;
    float ci = floor(X);
    vec4 hh = h42(vec2(ci, 9.0 + float(k)));
    float pch = smoothstep(0.25, 0.60, n1(q.x * 5.0 + float(k) * 3.0));
    if (hh.x > 0.85 * pch) continue;
    float bh = (0.014 + 0.026 * hh.y) * (0.4 + 0.6 * pch);
    float v = h / bh;
    if (v < -0.1 || v > 1.0) continue;
    float sway = 0.15 * wav(0.32 + 0.1 * hh.w, hh.z * TAU + q.x * 3.0) + (hh.z - 0.5) * 0.8;
    float dx = (X - ci - 0.5) * cw - sway * v * v * bh * 0.6;
    float wdt = 0.0008 * (1.0 - v) + 0.00018;
    float m = smoothstep(wdt + AA, wdt - AA, abs(dx)) * min(1.0, wdt * 2.0 / PX) * smoothstep(-0.12, 0.05, v);
    if (m <= 0.0) continue;
    // seed heads and blade tips glow where the sun shines through them
    vec3 col = mix(vec3(0.10, 0.065, 0.035), vec3(1.25, 0.78, 0.36), pow(sat(v), 2.2)) * (0.55 + 0.45 * hh.w);
    acc = over(acc, vec4(col, 1.0) * m);
  }
  return acc;
}
float rockTop(float x, int i) { return i == 0 ? ledgeH(x) : moundH(x); }
vec4 rocksLin(vec2 p) {
  vec2 q = p + u_par * (0.82 * PK);
  if (q.y > 0.56 || (q.y > 0.26 && q.x < 0.36)) return vec4(0.0);
  float ps = PX / NU;
  SH = balloonShadow(q, 0.36, 5.0);
  // dry grass along the lip of the ledge we stand on
  vec4 acc = grass(q, ledgeH(q.x));
  // front to back: the ledge, a small cone, a tall capped pillar, a cone behind, the mound
  for (int i = ZI; i < 5; i++) {
    if (acc.a > 0.995) break;
    if (i == 1 && q.y < 0.0) break;
    vec4 c;
    if (i == 0 || i == 4) {
      int k = i == 0 ? 0 : 1;
      if (q.y > (k == 0 ? 0.26 : 0.27)) continue;
      float top = rockTop(q.x, k);
      float a = smoothstep(AA, -AA, q.y - top);
      if (a <= 0.0) continue;
      float e = 0.003;
      float sl = (rockTop(q.x + e, k) - rockTop(q.x - e, k)) / (2.0 * e);
      c = vec4(rockFace(q, top, sl, i == 0 ? 7.0 : 2.0, ps) * (i == 0 ? vec3(0.52, 0.47, 0.44) : vec3(1.0)), 1.0) * a;
    } else {
      vec2 o = i == 1 ? vec2(0.50, 0.0) : i == 2 ? vec2(0.80, -0.06) : vec2(1.03, -0.02);
      vec4 C = i == 1 ? vec4(0.0, 1.9, 0.60, 0.0) : i == 2 ? vec4(0.0, 4.9, 1.02, 1.0) : vec4(0.0, 4.1, 0.95, 0.0);
      vec4 K = i == 2 ? vec4(-0.05, 0.80 * 4.9 + 0.30, 0.50, 0.36) : vec4(0.0);
      vec4 sd = i == 1 ? vec4(0.31, 0.62, 0.15, 0.77) : i == 2 ? vec4(0.71, 0.27, 0.58, 0.33) : vec4(0.12, 0.83, 0.44, 0.61);
      vec2 L = (q - o) / NU;
      if (abs(L.x) > C.z * 1.8 + 0.1 || L.y > C.y + 0.6) continue;
      c = chimney((q - o) / NU, C, K, sd, ps, NWS, i == 1 ? 1.0 : i == 2 ? 4.0 : 2.0, i == 3 ? 2.0 : 1.0);
    }
    acc += (1.0 - acc.a) * c;
  }
  SH = 1.0;
  if (acc.a <= 0.0) return acc;
  // a breath of morning haze even this close
  acc.rgb = mix(acc.rgb, hazeC(q.x, q.y) * acc.a, 0.05 + 0.10 * smoothstep(0.1, 0.5, q.y));
  return acc;
}

// ---------------------------------------------------------------- near balloons
vec4 nearLin(vec2 p) {
  vec2 q = p + u_par * (1.05 * PK);
  vec4 acc = vec4(0.0);
  // a second big balloon close to the sun (the low light glows through its fabric), then the big one
  for (int i = ZI; i < 2; i++) {
    float R = i == 0 ? 0.044 : 0.135;
    vec2 cen = i == 0
      ? vec2(-0.40 + 0.030 * wav(1.0 / 300.0, 1.0) + 0.010 * wav(1.0 / 75.0, 2.2), 0.565 + 0.030 * wav(1.0 / 240.0, 0.4) + 0.006 * wav(1.0 / 60.0, 1.9))
      : vec2(0.47 + 0.025 * wav(1.0 / 600.0, 0.3) + 0.008 * wav(1.0 / 150.0, 1.1), 0.655 + 0.032 * wav(1.0 / 400.0, 2.0) + 0.006 * wav(1.0 / 97.0, 0.5));
    vec2 l = (q - cen) / R;
    if (abs(l.x) > 1.2 || l.y > 1.2 || l.y < -2.3) continue;
    float burn = i == 0 ? burner(5.0, 10.0) : burner(1.0, 12.0);
    // heat shimmer above the flame
    float shm = exp(-sq(l.x / 0.22)) * smoothstep(-1.85, -1.55, l.y) * smoothstep(-0.7, -1.3, l.y);
    l.x += shm * (0.004 + 0.010 * burn) * wavt(1.7, l.y * 55.0, TM);
    float bk = 0.25 + 2.0 * exp(-length(cen - SUNP) * 5.0);
    vec4 h = i == 0 ? vec4(0.41, 0.15, 0.30, 0.93) : vec4(0.02, 0.62, 0.05, 0.70);
    vec4 pal = i == 0 ? vec4(4.0, 3.0, 5.0, 2.0) : vec4(0.0, 1.0, 3.0, 1.0);
    float sw = i == 0 ? 0.03 * wav(0.11, 0.7) : 0.022 * wav(0.085, 0.2) + 0.008 * wav(0.23, 1.0);
    acc = over(acc, balloon(l, PX / R, h, pal, burn, i == 0 ? 0.10 : 0.18, TAU * fract(TM / (i == 0 ? 400.0 : 600.0)), bk, sw, 1.0, hazeC(cen.x, cen.y), i == 0 ? 0.08 : 0.03));
  }
  return acc;
}

// ---------------------------------------------------------------- sun glare
// veiling glare, shafts and lens ghosts. A lens effect: authored directly in
// display space (premultiplied), so it needs no tone mapping of its own
vec4 glareDisp(vec2 p) {
  vec2 d = p - SUNP;
  float r = length(d * vec2(1.0, 1.12));
  float a = BREATH * (0.16 * exp(-r * 10.0) + 0.05 * exp(-r * 2.6));
  // faint shafts over everything
  a += SHF * exp(-r * 1.8) * smoothstep(0.03, 0.12, r) * smoothstep(0.62, 0.30, p.y) * 0.07;
  vec4 acc = vec4(1.0, 0.90, 0.74, 1.0) * a;
  // ghosts along the axis through the centre of the lens (they move with the cursor)
  vec2 pg = p + u_par * (1.3 * PK);
  vec2 axis = vec2(0.0, 0.5) - SUNP;
  vec2 pa = pg - SUNP;
  float ta = dot(pa, axis) / dot(axis, axis);
  if (length(pa - axis * ta) < 0.08 && ta > 0.4 && ta < 2.1) {
    for (int i = ZI; i < 4; i++) {
      float fi = float(i);
      float t = fi < 0.5 ? 0.55 : fi < 1.5 ? 1.25 : fi < 2.5 ? 1.55 : 1.95;
      float rad = fi < 0.5 ? 0.020 : fi < 1.5 ? 0.045 : fi < 2.5 ? 0.012 : 0.075;
      float dd = length(pg - SUNP - axis * t) / rad;
      if (dd > 1.0) continue;
      float g = smoothstep(1.0, 0.86, dd) * (0.35 + 0.65 * smoothstep(0.4, 0.98, dd));
      vec3 tint = fi < 0.5 ? vec3(1.0, 0.86, 0.62) : fi < 1.5 ? vec3(0.70, 0.88, 1.0) : fi < 2.5 ? vec3(1.0, 0.72, 0.60) : vec3(0.78, 0.96, 0.84);
      acc = over(acc, vec4(tint, 1.0) * g * (fi > 2.5 ? 0.025 : 0.04) * BREATH);
    }
  }
  return acc;
}

// ---------------------------------------------------------------- output
vec3 toDisp(vec3 c) {
  c *= 0.88 * VIG;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}
vec4 finish(vec4 v) {
  if (v.a <= 0.0) return vec4(0.0);
  return vec4(toDisp(v.rgb / v.a) * v.a, v.a);
}
vec4 layerLin(int k, vec2 p) {
  if (k == 0) return skyLin(p);
  if (k == 1) return ridgeLin(p);
  if (k == 2) return farLin(p);
  if (k == 3) return hazeLin(p);
  if (k == 4) return valleyLin(p);
  if (k == 5) return midLin(p);
  if (k == 6) return rocksLin(p);
  if (k == 7) return nearLin(p);
  return vec4(0.0);
}

void main() {
  TM = mod(u_time, TP);
  ZI = int(min(u_res.x, 0.0));
  PX = 1.0 / u_res.y;
  AA = 0.75 * PX;
  BREATH = 1.0 + 0.06 * wav(1.0 / 40.0, 0.0) + 0.03 * wav(1.0 / 13.0, 1.3);
  vec2 p = (gl_FragCoord.xy - vec2(0.5 * u_res.x, 0.0)) / u_res.y;
  float rs = length(p - SUNP);
  SHF = p.y < 0.64 && rs < 0.95 ? shafts(p - SUNP) * smoothstep(0.95, 0.75, rs) : 0.0;
  VIG = 1.0 - 0.18 * pow(length((p - vec2(0.0, 0.52)) * vec2(0.66, 1.0)), 2.2);
  float dith = (h12(gl_FragCoord.xy) + h12(gl_FragCoord.xy + 17.31) - 1.0) / 255.0;
  if (u_layer >= 0.0) {
    int k = int(u_layer + 0.5);
    vec4 c = k == 8 ? glareDisp(p) : finish(layerLin(k, p));
    fragColor = vec4(c.rgb + dith * c.a, c.a);
    return;
  }
  // front-to-back with early-out once opaque (identical to back-to-front "over")
  vec4 acc = glareDisp(p);
  acc += (1.0 - acc.a) * finish(nearLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(rocksLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(midLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(valleyLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(hazeLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(farLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(ridgeLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(skyLin(p));
  fragColor = vec4(acc.rgb / max(acc.a, 1e-4) + dith, 1.0);
}
`,
}
