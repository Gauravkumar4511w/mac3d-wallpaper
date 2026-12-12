// Kerala Backwaters — a wide, glassy backwater lagoon in Kerala at golden hour.
//   · a low sun over the far bank in a humid sky going from gold at the horizon
//     through coral to dusky violet, under a broken deck of altocumulus whose
//     undersides glow coral (backlit and gold-edged near the sun); night herons
//     crossing high on their way to roost;
//   · the far bank: coconut palms thick above mango and jack along a laterite
//     embankment, a paddy opening under the sun, a fainter tree line beyond, and
//     on the right a promontory whose open tip carries two Chinese fishing nets
//     (cheenavala): booms that dip the nets and lift them dripping on their stone
//     counterweights, a fisherman on each platform;
//   · a warm mist lying along the far shore, a cooking-fire smoke thread rising;
//   · a kettuvallam houseboat (stitched jackwood hull, woven-bamboo barrel roof,
//     lamps lit in its rooms, a guest on the veranda, galley smoke, a pennant)
//     gliding across the middle distance, its wake spreading behind it;
//   · mats of water hyacinth drifting with lilac flower spikes; egrets beating
//     low over the water; a white-throated kingfisher on a fishing stake that
//     dives now and then;
//   · a boatman in a white mundu and thorthu poling his vallam across, stroke by
//     stroke, rings spreading where his pole goes in;
//   · coconut palms leaning out over the water from both banks, backlit fronds
//     swaying; motes glinting in the low light, the glare of the sun.
//
// The water is a plane in perspective (camera 2 m above it): wave trains, cat's
// paws, a wandering wind lane, wakes, pole rings and fish rings are evaluated in
// world metres and filtered against the pixel footprint (what can't be resolved
// becomes roughness, which spreads the sun's glitter and blurs the mirror). Each
// caster is mirrored about its own waterline in its own parallax frame, so the
// reflections stay attached; the water's parallax grows with nearness, and each
// boat and clump parallaxes with the water at its own waterline.
//
// Every layer is rendered in linear light, tone-mapped and gamma-encoded on
// its own, so the full scene is exactly the back-to-front "over" composite of
// the isolated layers shown in the exploded view. Time: TM = u_time mod 720 s;
// every oscillator, drift and crossing is quantised to that loop (cloud and mist
// drift loop over 2880 s and 1440 s).

// Frond tables for the three leaning palms (crown-relative, in frond lengths L):
//   F0 = (dir.x, dir.y, length, gravity droop), F1 = (cos phase, sin phase, back, dead),
//   F2 = (bounding circle centre x, y, radius, 0). Front fronds come first: they are
//   composited front to back and the loop stops as soon as a pixel is opaque.
function palmFronds(seed, rot, inwardSign) {
  let st = seed
  const rnd = () => (st = (st * 16807) % 2147483647) / 2147483647
  const sm = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t) }
  const N = 14
  const fr = []
  for (let i = 0; i < N; i++) {
    const back = i % 2
    let a = (Math.PI * 2 * (i + 0.6 * rnd())) / N + rot
    // no frond stands straight up: the top ones lean out and arch over
    const up = Math.sin(a), side = Math.cos(a)
    if (up > 0.8) a += side >= 0 ? -0.35 : 0.35
    const dx = Math.cos(a), dy = Math.sin(a)
    let lf = (0.72 + 0.28 * rnd()) * (back ? 0.88 : 1)
    lf *= 1 - 0.45 * sm(0, 0.9, inwardSign * dx)   // fronds reaching into the clock's sky are seen end-on
    const droop = 0.55 + 0.40 * rnd()
    const gam = droop * (0.80 + 0.30 * dy)
    const gx = -0.06, gy = -gam
    lf /= Math.max(0.5 * (1 + Math.hypot(dx + 2 * gx, dy + 2 * gy)), 0.85)   // about the same arc length for all
    const ph = rnd() * Math.PI * 2
    const dead = rnd() > 0.84 && dy < -0.25 ? 1 : 0
    const chx = (dx + gx) * lf, chy = (dy + gy) * lf
    const r = 0.5 * Math.hypot(chx, chy) + 0.26 * gam * lf + 0.31 + 0.09
    fr.push({ back, f0: [dx, dy, lf, gam], f1: [Math.cos(ph), Math.sin(ph), back, dead], f2: [0.5 * chx + 0.04 * dx, 0.5 * chy - 0.05 * gam * lf, r, 0] })
  }
  fr.sort((p, q) => p.back - q.back)
  const box = [9, 9, -9, -9]
  for (const f of fr) {
    const [cx, cy, r] = f.f2
    box[0] = Math.min(box[0], cx - r); box[1] = Math.min(box[1], cy - r)
    box[2] = Math.max(box[2], cx + r); box[3] = Math.max(box[3], cy + r)
  }
  return { fr, box }
}
// Which fronds can reach each cell of a GxG grid over the crown box (a bit per frond), so a
// pixel only evaluates the few fronds near it. Margins cover the sway.
const PG = 10
function frondMasks({ fr, box }) {
  const [x0, y0, x1, y1] = box
  const masks = []
  for (let gy = 0; gy < PG; gy++) {
    for (let gx = 0; gx < PG; gx++) {
      const cx0 = x0 + ((x1 - x0) * gx) / PG, cx1 = x0 + ((x1 - x0) * (gx + 1)) / PG
      const cy0 = y0 + ((y1 - y0) * gy) / PG, cy1 = y0 + ((y1 - y0) * (gy + 1)) / PG
      let m = 0
      fr.forEach((f, j) => {
        const [dx, dy, lf, gam] = f.f0
        for (let i = 0; i <= 32; i++) {
          const t = i / 32
          const px = 0.04 * dx + lf * (dx * t - 0.065 * t * t)
          const py = 0.04 * dy + lf * (dy * t - gam * t * t)
          const ex = Math.max(cx0 - px, 0, px - cx1), ey = Math.max(cy0 - py, 0, py - cy1)
          const env = Math.sqrt(Math.max(Math.sin(Math.PI * t), 0)) * Math.min(Math.max((t - 0.02) / 0.14, 0), 1) * (1 - 0.25 * t)
          const reach = 0.04 + 0.28 * env + 0.09
          if (ex * ex + ey * ey < reach * reach) { m |= 1 << j; break }
        }
      })
      masks.push(m)
    }
  }
  return masks
}
const PALMS = [palmFronds(48271, 0.25, 1), palmFronds(16807, 1.30, 1), palmFronds(69621, 2.40, -1)]
const PMASKS = PALMS.flatMap(frondMasks)
const palmTable = (k) => `vec4[42](${PALMS.flatMap((p) => p.fr).map((f) => `vec4(${f[k].map((x) => x.toFixed(5)).join(', ')})`).join(', ')})`
const palmBox = (i) => `vec4(${PALMS[i].box.map((x) => x.toFixed(3)).join(', ')})`

export default {
  id: 'backwaters',
  name: 'Kerala Backwaters',
  tag: 'Golden hour, India',
  accent: '#e8922c',
  accent2: '#3e8a5c',
  ink: '#7a3a0a',
  glow: '#ffdca0',
  light: true,
  clockColor: '#2a1608',
  stillTime: 130, // the houseboat crossing the sun's glow, both nets lifted, the boatman mid-stroke
  sky: 'linear-gradient(180deg,#8f7d98 0%,#b2888c 20%,#cc9384 32%,#e0a37c 42%,#f2c27e 48%,#9a6a42 52%,#d6935a 56%,#c98a66 64%,#a8746c 76%,#8a6366 88%,#5e4a55 100%)',
  // back -> front; index = u_layer value
  layers: [
    { name: 'Golden sky', depth: 0 },
    { name: 'Far bank and Chinese nets', depth: 0.12 },
    { name: 'Evening haze', depth: 0.2 },
    { name: 'Backwater', depth: 0.3 },
    { name: 'Kettuvallam', depth: 0.43 },
    { name: 'Hyacinth and egrets', depth: 0.62 },
    { name: 'Vallam and boatman', depth: 0.78 },
    { name: 'Leaning palms', depth: 1.1 },
    { name: 'Motes and sun flare', depth: 1.3 },
  ],
  clockAfter: 2,
  frag: /* glsl */ `
#define TAU 6.2831853
#define PI 3.1415927
#define TP 720.0
#define PK 0.030
#define YH 0.452
#define FOC 1.5
#define CAMH 2.0
#define WLF 0.440
#define CLS 16.0
#define ZB 70.0
#define ZC 22.0
#define DHB 0.43
#define DCN 0.78

float TM;    // u_time folded into the 720 s loop
float PX;    // one pixel in scene units (height-relative)
float AA;    // half-width of an anti-aliased edge
float VIG;   // lens vignette (same for every layer)
float HW;    // half the screen width in scene units
int ZI;      // a zero the compiler cannot see (keeps big loops as loops)
float WIND;  // breeze strength, slow gusts

// houseboat and canoe state (set in main)
float HBX, HBY, HBS, HBH, HBP, HBXW;
mat2 HBR;
float CNX, CNY, CNS, CNXW, PPH, CNV;

const vec3 SUNC = vec3(1.0, 0.57, 0.25);
const vec2 SUNP = vec2(0.165, 0.540);
const float SUNR = 0.0125;
const vec3 AMB = vec3(0.24, 0.27, 0.40);   // the cool eastern sky behind the viewer
const vec3 LAMP = vec3(1.0, 0.50, 0.17);

float sat(float x) { return clamp(x, 0.0, 1.0); }
float sq(float x) { return x * x; }
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 h22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
vec4 h42(vec2 p) { vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099)); p4 += dot(p4, p4.wzxy + 33.33); return fract((p4.xxyz + p4.yzzw) * p4.zywx); }

// seamless oscillators and phases: frequency snapped to the TP loop
float wavt(float f, float ph, float t) { return sin(TAU * fract(floor(f * TP + 0.5) / TP * t) + ph); }
float wav(float f, float ph) { return wavt(f, ph, TM); }
float cyc(float per) { return fract(TM * floor(TP / per + 0.5) / TP); }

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
    p = mat2(0.80, 0.60, -0.60, 0.80) * p * 2.03 + vec2(3.1, 1.7);
    a *= 0.5;
  }
  return 0.5 + v;
}
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
vec4 over(vec4 b, vec4 f) { return f + b * (1.0 - f.a); }
// coverage of a line of half-width w at distance d (thin lines fade instead of aliasing)
float lineAA(float d, float w) { return sat(min(w + AA - d, 2.0 * w) / (2.0 * AA)); }
float segD(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = sat(dot(pa, ba) / dot(ba, ba)); return length(pa - ba * h); }
// closest parameter on S(t) = t b1 + t^2 b2, t in [0,1] (Newton from the chord)
float bezT(vec2 q, vec2 b1, vec2 b2) {
  vec2 ch = b1 + b2;
  float t = sat(dot(q, ch) / dot(ch, ch));
  for (int i = 0; i < 3; i++) {
    vec2 sv = (b1 + b2 * t) * t - q;
    vec2 d1 = b1 + 2.0 * t * b2;
    t = sat(t - dot(sv, d1) / max(dot(d1, d1) + 2.0 * dot(sv, b2), 1e-6));
  }
  return t;
}
// how much a backlit edge at screen point x, with outward 2D normal n, catches the low sun
float rimSun(vec2 x, vec2 n) {
  vec2 ds = SUNP - x;
  float r = length(ds);
  return sat(dot(n, ds / max(r, 1e-4))) * (0.35 + 0.65 * exp(-r / 0.5));
}
// forward scattering towards the sun (for translucent leaves, motes, haze)
float fwdSun(vec2 x) { float r = length((x - SUNP) * vec2(1.0, 1.2)); return exp(-r / 0.16) * 0.7 + exp(-r / 0.6) * 0.3; }

// ---------------------------------------------------------------- sky
vec3 skyBase(vec2 p) {
  float h = p.y - YH;
  float side = exp(-sq((p.x - SUNP.x) / 0.55));
  vec3 hor = mix(vec3(1.55, 0.26, 0.085), vec3(3.0, 0.66, 0.17), side);
  vec3 c = mix(hor, vec3(0.92, 0.27, 0.135), smoothstep(-0.005, 0.10, h));
  c = mix(c, vec3(0.50, 0.19, 0.16), smoothstep(0.05, 0.25, h));
  c = mix(c, vec3(0.23, 0.16, 0.21), smoothstep(0.19, 0.42, h));
  c = mix(c, vec3(0.12, 0.125, 0.215), smoothstep(0.36, 0.58, h));
  c *= mix(0.84, 1.08, side);
  return c;
}
vec3 sunGlow(vec2 p) {
  vec2 d = (p - SUNP) * vec2(1.0, 1.3);
  float r2 = dot(d, d), r = sqrt(r2);
  return SUNC * (2.6 * exp(-r2 / 0.0012) + 1.0 * exp(-r / 0.05) + 0.40 * exp(-r / 0.22));
}
// air between the eye and the far shore (aerial perspective, brightest towards the sun)
vec3 hazeCol(vec2 p) {
  return vec3(1.05, 0.40, 0.15) * mix(0.75, 1.0, exp(-sq((p.x - SUNP.x) / 0.6))) + sunGlow(vec2(p.x, max(p.y, SUNP.y - 0.06))) * 0.50;
}

// a deck of altocumulus on a perspective plane: backlit near the sun, lit from below up high
vec4 clouds(vec2 p, float lod) {
  if (p.y < 0.488) return vec4(0.0);
  float dy = p.y - YH + 0.010;
  float z = 0.30 / dy;
  vec2 cq = vec2(p.x * z, z * 1.7);
  float fz = PX * z * z / 0.30 * 1.7;
  float oct = clamp(log2(0.45 / max(fz, PX * z)), 1.0, 4.5) - lod;
  float dr = mod(u_time, 2880.0) * (CLS / 2880.0);
  vec2 s = cq * vec2(2.0, 1.6) + vec2(dr * 2.0, 0.0);
  // puffy cells of altocumulus, warped so they never line up
  vec2 wq = lod < 2.0 ? vec2(gnP(s * 0.5 + vec2(1.3, 7.1), CLS), gnP(s * 0.5 + vec2(8.2, 2.4), CLS)) * 0.6 : vec2(0.0);
  float n = fbmP(s + wq * 1.1, CLS * 2.0, oct);
  float big = vnP(s * 0.22 + vec2(0.0, 3.3), CLS * 0.44) - 0.5;
  // a broken deck: bands of cloud with clear lanes, the sun itself left clear
  float cov = 0.03 - 0.34 * big + 0.04 * smoothstep(0.85, 1.0, p.y) + 0.18 * exp(-sq((p.x - SUNP.x) / 0.18) - sq((p.y - SUNP.y) / 0.07));
  float d = sat((n - cov) * 5.5);
  d *= smoothstep(0.488, 0.54, p.y);
  if (d <= 0.0) return vec4(0.0);
  float lit = 0.5 + n * 1.6;
  if (lod < 1.0) {
    vec2 tow = vec2((SUNP.x - p.x) * 0.5, 0.45);
    float n2 = fbmP(s + wq * 1.1 + tow, CLS * 2.0, min(oct, 1.6));
    lit = sat(0.5 + (n - n2) * 3.6);
  }
  float near = exp(-length((p - SUNP) * vec2(0.75, 1.0)) / 0.26);
  // up high the undersides glow coral; towards the sun the clouds go dark against it
  vec3 litC = mix(vec3(1.75, 0.46, 0.22), vec3(2.2, 0.80, 0.30), near);
  vec3 shC = mix(vec3(0.21, 0.13, 0.17), vec3(0.42, 0.17, 0.10), near);
  vec3 col = mix(shC, litC, lit * (1.0 - 0.55 * near));
  // thin edges near the sun light up gold (forward scattering)
  col += SUNC * (4.5 * near * near + 0.25) * sq(1.0 - d) * (0.5 + 0.5 * lit);
  // haze towards the horizon
  vec3 sky = skyBase(p);
  col = mix(col, sky, 0.12 + 0.55 * smoothstep(0.60, 0.49, p.y));
  return vec4(col, 1.0) * d;
}
// fine mares' tails up high, catching rose light
vec4 cirrus(vec2 p, float lod) {
  if (p.y < 0.62) return vec4(0.0);
  float dr = mod(u_time, 2880.0) * (8.0 / 2880.0);
  vec2 s = vec2(p.x * 1.6 + 0.35 * p.y + dr, p.y * 9.0);
  float n = fbmP(s, 8.0, 3.0) + 0.3 * fbmP(s * vec2(3.0, 1.0) + 3.0, 24.0, 1.5);
  float d = sat((n - 0.12) * 3.0) * smoothstep(0.62, 0.78, p.y) * 0.45;
  return vec4(vec3(1.05, 0.42, 0.34), 1.0) * d;
}
// a loose skein of night herons heading to roost, crossing high every four minutes
float skyBirds(vec2 p) {
  float t = cyc(240.0);
  vec2 c0 = vec2(-HW - 0.15 + t * (2.0 * HW + 0.3), 0.80 + 0.03 * sin(t * 5.0));
  vec2 d = p - c0;
  if (abs(d.x) > 0.12 || abs(d.y) > 0.06) return 0.0;
  float a = 0.0;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    vec2 o = vec2(-0.018 * fi + 0.004 * h11(fi), 0.006 * fi * (mod(fi, 2.0) * 2.0 - 1.0) + 0.006 * h11(fi + 4.0));
    vec2 l = (d - o) / 0.0055;
    float fl = wav(1.6 + 0.1 * fi, fi * 1.7);
    float ax = abs(l.x);
    float wy = fl * 0.55 * ax - 0.15 * ax * ax;
    float w = lineAA(abs(l.y - wy) * 0.0055, 0.0006 * (1.2 - 0.6 * ax)) * step(ax, 1.0);
    a = max(a, w);
  }
  return a;
}
vec4 skyL(vec2 p, float lod) {
  vec3 c = skyBase(p);
  vec4 ci = vec4(0.0);
  c = c * (1.0 - ci.a) + ci.rgb;
  vec4 cl = clouds(p, lod);
  c = c * (1.0 - cl.a) + cl.rgb;
  c += sunGlow(p) * (1.0 - 0.6 * cl.a);
  // the sun's disc: softened by the humid air, limb-darkened
  float rs = length(p - SUNP);
  float disc = smoothstep(SUNR + 2.0 * AA + 0.0010, SUNR - 2.0 * AA - 0.0010, rs);
  c = mix(c, vec3(36.0, 20.0, 7.0) * (1.0 - 0.4 * sq(rs / SUNR)), disc * (1.0 - 0.8 * cl.a));
  if (lod < 0.5) c = mix(c, vec3(0.06, 0.035, 0.035), skyBirds(p) * 0.85);
  return vec4(c, 1.0);
}
// ---------------------------------------------------------------- far bank
// waterline (bank frame): a promontory on the right comes closer (~120 m against ~250 m)
float wlOf(float x) { return WLF - 0.013 * smoothstep(0.25, 0.62, x) + 0.0005 * g1(x * 13.0); }
// screen units per metre at the bank above x
float scOf(float wl) { return (YH - wl) / CAMH; }

// a coconut crown seen from afar: fronds arcing out and over from c (frond length R)
// returns (coverage, thinness: how much light the leaflets let through)
vec2 crownFar(vec2 q, vec2 c, float R, float sd, float lod) {
  vec2 d = (q - c) / R;
  if (dot(d, d) > 1.3) return vec2(0.0);
  d.y += 0.72 * d.x * d.x;   // fronds bend under their weight
  float r = length(d);
  float a = atan(d.y, d.x);
  float N = 13.0;
  float k = a * (N / TAU) + sd;
  float ki = floor(k + 0.5);
  float f = k - ki;
  float hk = h11(ki * 1.7 + sd * 13.0);
  float L = 0.72 + 0.36 * hk;
  float t = r / L;
  if (t > 1.0) return vec2(0.0);
  float across = abs(f) * (TAU / N) * r;
  float env = sqrt(max(sin(PI * min(t * 1.08, 1.0)), 0.0)) * smoothstep(0.0, 0.12, t);
  float wl = 0.12 * env * (0.75 + 0.5 * hk);
  float aaR = AA / R;
  float rach = lineAA(across * R, 0.010 * R * (1.0 - 0.7 * t));
  // leaflets: slanted strips running out from the rachis, ragged tips
  float s0 = (r - across * 1.25) * 40.0 + hk * 7.0;
  float hs = h11(floor(s0) + sd * 3.0 + ki);
  float res = sat((R / 40.0) / (3.5 * AA)) * (1.0 - lod);
  float fl = abs(fract(s0) - 0.5) * 2.0;
  float strip = mix(0.62, smoothstep(0.55 + 0.4 * aaR * 40.0, 0.55 - 0.4 * aaR * 40.0, fl), res);
  float edge = smoothstep(wl + aaR, wl - aaR, across * (0.85 + 0.35 * hs * res));
  float cov = max(rach, strip * edge);
  float thin = smoothstep(0.25 * wl, wl, across) * (1.0 - rach) + 0.3 * smoothstep(0.75, 1.0, t);
  return vec2(cov, sat(thin));
}
// one far palm: base b, crown top, frond length R
vec2 farPalm(vec2 q, vec2 b, vec2 top, float R, float w0, float sd, float lod) {
  if (q.x < min(b.x, top.x) - R * 1.15 || q.x > max(b.x, top.x) + R * 1.15 || q.y > top.y + R * 0.75 || q.y < b.y) return vec2(0.0);
  vec2 res = vec2(0.0);
  float H = top.y - b.y;
  float t = (q.y - b.y) / H;
  if (t < 1.0) {
    float bow = (top.x - b.x) * 0.35;
    float x = mix(b.x, top.x, t) - bow * t * (1.0 - t);
    float slope = (top.x - b.x - bow * (1.0 - 2.0 * t)) / H;
    float w = w0 * (1.0 - 0.35 * t) * sqrt(1.0 + slope * slope);
    res.x = lineAA(abs(q.x - x), w);
  }
  vec2 cr = crownFar(q, top, R, sd, lod);
  if (cr.x > res.x) res = vec2(cr.x, cr.y);
  return res;
}
// palms along the bank (cell-based); returns (coverage, thinness)
vec2 farPalms(vec2 q, float lod) {
  float cw = 0.020;
  float ci = floor(q.x / cw);
  vec2 acc = vec2(0.0);
  float sq0 = scOf(wlOf(q.x));
  float reach = 11.6 * sq0 + 0.004;   // tallest palm's lean plus its crown
  float wl0 = wlOf(q.x);
  if (q.y > wl0 + 26.0 * sq0) return acc;
  for (int i = ZI; i < 11; i++) {
    float c = ci + float(i - 5);
    vec4 h = h42(vec2(c, 7.0));
    float bx = (c + 0.15 + 0.7 * h.x) * cw;
    if (abs(q.x - bx) > reach) continue;
    float cx = c * cw;
    // groves and gaps; the paddy opening below the sun
    float dens = 0.80 + 0.2 * n1(c * 0.21) - 0.80 * exp(-sq((cx - 0.165) / 0.075)) - 0.3 * exp(-sq((cx + 0.30) / 0.04)) - 0.9 * smoothstep(0.27, 0.31, cx) * smoothstep(0.52, 0.48, cx);
    if (h.w > dens) continue;
    float wb = wlOf(bx);
    float s = scOf(wb);
    float Hm = 10.0 + 12.0 * h.y * h.y;
    if (q.y > wb + (1.2 + Hm + 4.5) * s) continue;
    float ln = (h.z - 0.5) * 0.42;
    vec2 b = vec2(bx, wb + 1.2 * s);
    vec2 top = b + Hm * s * vec2(ln * (1.0 - ln * ln / 6.0), 1.0 - 0.5 * ln * ln);
    // the crowns sway in the breeze
    top.x += s * WIND * (0.35 + 0.25 * wav(0.071 + 0.01 * h.x, h.y * TAU));
    float R = (3.8 + 1.8 * h.z) * s;
    vec2 pr = farPalm(q, b, top, R, 0.17 * s, c * 1.37, lod);
    if (pr.x > acc.x) acc = pr;
    if (acc.x > 0.999) break;
  }
  return acc;
}
// rounded crowns of mango, jack and cashew trees massed along the bank: (top y, crown shade)
vec2 canopy(vec2 q, float lod) {
  float cw = 0.016;
  float ci = floor(q.x / cw);
  float top = -1.0, sh = 0.0;
  for (int i = -2; i <= 2; i++) {
    float c = ci + float(i);
    vec4 h = h42(vec2(c, 23.0));
    float cx = (c + 0.5 + 0.6 * (h.x - 0.5)) * cw;
    float wb = wlOf(cx);
    float sc = scOf(wb);
    float pad = max(exp(-sq((cx - 0.165) / 0.065)), smoothstep(0.27, 0.31, cx) * smoothstep(0.52, 0.48, cx));   // paddy under the sun, the open spit: only low scrub
    float r = (1.7 + 1.6 * h.y) * sc * (1.0 - 0.55 * pad);
    float cy = wb + (1.4 + 2.4 * h.z + 3.0 * h.w) * sc * (1.0 - 0.7 * pad) + r * 0.25;
    float dx = q.x - cx;
    if (abs(dx) < r) {
      float yt = cy + sqrt(r * r - dx * dx) * 0.9;
      if (yt > top) { top = yt; sh = sat(0.5 + 0.5 * (q.y - cy) / r) * (0.7 + 0.3 * h.x); }
    }
  }
  // embankment line in front
  return vec2(top, sh);
}

// ---- Chinese fishing nets (cheenavala), drawn in metres around the pivot F
float liftCurve(float ph) { return smoothstep(0.40, 0.60, ph) * (1.0 - smoothstep(0.80, 0.97, ph)); }
// returns (timber + rope coverage, net coverage); the boom reaches out to the left
vec2 netRig(vec2 q, vec2 F, float s, float lift, float sd, float lod) {
  vec2 l = (q - F) / s;
  l.x = -l.x;
  if (l.x < -10.0 || l.x > 22.0 || l.y < -2.4 || l.y > 19.0) return vec2(0.0);
  float al = mix(0.08, 0.62, lift);
  const float CP = 0.64;   // the boom heads out over the water, three-quarters towards us
  vec2 bd = vec2(cos(al) * CP, sin(al));
  vec2 T = bd * 15.5;                                   // boom head / hub
  vec2 Bk = -bd * 5.5;                                  // counterweight end
  vec2 Mt = vec2(cos(al + 1.42) * CP * 0.6, sin(al + 1.42)) * 8.5;   // short mast
  float px = 1.0 / s;                                   // metres per scene unit
  float cov = 0.0;
  cov = max(cov, lineAA(segD(l, Bk, T) * s, 0.17 * s * (1.0 + 0.4 * (1.0 - sat(dot(l, bd) / 15.5)))));
  cov = max(cov, lineAA(segD(l, Bk + bd * 0.4, Mt) * s, 0.14 * s));
  cov = max(cov, lineAA(segD(l, bd * 2.0, Mt) * s, 0.11 * s));
  cov = max(cov, lineAA(segD(l, Mt, T) * s, 0.04 * s));
  cov = max(cov, lineAA(segD(l, Mt, T - bd * 6.0) * s, 0.035 * s));
  cov = max(cov, lineAA(segD(l, Mt, Bk) * s, 0.04 * s));
  // four spreaders from the hub to the net corners (two seen spread, two nearly end-on)
  float sway = 0.25 * wav(0.11, sd) * (1.0 - lift * 0.5);
  vec2 cA = T + vec2(0.87 + 0.02 * sway, -0.48) * 9.0;
  vec2 cB = T + vec2(-0.87 + 0.02 * sway, -0.48) * 9.0;
  vec2 cC = T + vec2(0.10, -0.50) * 9.0;
  vec2 cD = T + vec2(-0.14, -0.46) * 9.0;
  cov = max(cov, lineAA(segD(l, T, cA) * s, 0.065 * s));
  cov = max(cov, lineAA(segD(l, T, cB) * s, 0.065 * s));
  cov = max(cov, lineAA(segD(l, T, cC) * s, 0.06 * s));
  cov = max(cov, lineAA(segD(l, T, cD) * s, 0.06 * s));
  // the net: a bowl hanging between the corners, sagging in the middle
  float net = 0.0;
  float xm = 0.5 * (cA.x + cB.x), hwid = 0.5 * (cA.x - cB.x);
  float ux = (l.x - xm) / hwid;
  if (abs(ux) < 1.0) {
    float ytop = mix(cB.y, cA.y, 0.5 + 0.5 * ux);
    float sag = 3.4 * (1.0 - ux * ux) * (0.85 + 0.15 * lift);
    float yb = ytop - sag;
    float inside = smoothstep(yb - px * AA, yb + px * AA, l.y) * smoothstep(ytop + 0.3 + px * AA, ytop + 0.3 - px * AA, l.y);
    if (inside > 0.0) {
      // diamond mesh, denser where the bowl turns away from us
      float vy = (l.y - yb) / max(ytop - yb, 0.2);
      float msz = 0.42 * (0.55 + 0.45 * sqrt(1.0 - ux * ux));
      vec2 m = vec2(l.x + l.y * 0.8, l.x - l.y * 0.8) / msz;
      vec2 mf = abs(fract(m) - 0.5);
      float mw = 0.035 * s;
      float mres = sat(msz * s / (4.0 * AA)) * (1.0 - lod);
      float mesh = max(lineAA(mf.x * msz * s, mw), lineAA(mf.y * msz * s, mw));
      float veil = 0.20 + 0.25 * sq(ux) + 0.25 * smoothstep(0.25, 0.0, vy);
      net = inside * mix(veil, max(mesh, veil * 0.35), mres);
      net = max(net, lineAA(abs(l.y - yb) * s, 0.05 * s) * inside);
    }
    net = max(net, lineAA(abs(l.y - ytop) * s, 0.04 * s) * step(abs(ux), 1.0));
  }
  // water streaming off the lifted net, falling in threads
  if (lift > 0.05 && abs(ux) < 0.9) {
    float yb0 = mix(cB.y, cA.y, 0.5 + 0.5 * ux) - 3.4 * (1.0 - ux * ux);
    float below = yb0 - l.y;
    if (below > 0.0 && below < 6.0) {
      float col = floor(l.x / 0.35);
      float hd = h11(col + sd * 7.0);
      float fall = fract(TM * floor((0.9 + 0.4 * hd) * TP + 0.5) / TP + hd * 5.0 - below * 0.18);
      float drip = step(0.82, hd) * lineAA(abs(fract(l.x / 0.35) - 0.5) * 0.35 * s, 0.02 * s) * smoothstep(0.75, 1.0, fall) * smoothstep(0.0, 0.3, lift);
      net = max(net, drip * 0.8);
    }
  }
  if (lod > 0.5) return vec2(cov, net);
  // stones on ropes hanging from the counterweight arm
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    vec2 a = -bd * (2.2 + 1.0 * fi);
    float rl = 1.6 + 0.9 * fi - 0.6 * lift * fi * 0.4;
    vec2 st = a + vec2(0.12 * wav(0.23 + 0.05 * fi, fi + sd), -rl);
    cov = max(cov, lineAA(segD(l, a, st) * s, 0.03 * s));
    float rr = 0.42 + 0.12 * h11(fi + sd);
    cov = max(cov, smoothstep(rr + px * AA, rr - px * AA, length((l - st - vec2(0.0, -rr * 0.6)) / vec2(1.0, 1.3))));
  }
  // platform on posts, and the fisherman working the rig
  cov = max(cov, lineAA(abs(l.y + 0.35) * s, 0.12 * s) * step(-4.5, l.x) * step(l.x, 3.0));
  for (int i = 0; i < 4; i++) {
    float x = -4.2 + 2.3 * float(i);
    cov = max(cov, lineAA(abs(l.x - x) * s, 0.09 * s) * step(-2.4, l.y) * step(l.y, -0.35));
  }
  vec2 man = vec2(-2.4 + 0.6 * lift, -0.25);
  cov = max(cov, smoothstep(0.17 + px * AA, 0.17 - px * AA, length(l - man - vec2(0.0, 1.62))));
  cov = max(cov, lineAA(segD(l, man + vec2(0.0, 0.85), man + vec2(0.0, 1.45)) * s, 0.20 * s));
  cov = max(cov, lineAA(segD(l, man + vec2(-0.1, 0.0), man + vec2(0.0, 0.85)) * s, 0.10 * s));
  cov = max(cov, lineAA(segD(l, man + vec2(0.0, 1.35), man + vec2(0.55, 1.9 - 0.4 * lift)) * s, 0.06 * s));
  return vec2(cov, net);
}
// the far tree line beyond the lagoon (scene units above the horizon)
float distTop(float x) {
  float b = 0.0;
  float ci = floor(x / 0.010);
  for (int i = -1; i <= 1; i++) {
    float c = ci + float(i);
    vec4 h = h42(vec2(c, 41.0));
    float cx = (c + 0.5) * 0.010 + 0.004 * (h.x - 0.5);
    float r = 0.006 + 0.005 * h.y;
    float dx = x - cx;
    if (abs(dx) < r) b = max(b, 0.004 + 0.008 * h.z + sqrt(r * r - dx * dx) * 0.6);
  }
  return b + 0.005 * pow(n1(x * 260.0), 4.0) + 0.006 * smoothstep(0.5, 0.9, n1(x * 6.0 + 2.0));
}
vec4 bankL(vec2 q, float lod) {
  float wl = wlOf(q.x);
  float s = scOf(wl);
  // nothing on the bank stands taller than ~26 m
  if (q.y < wl - 2.0 * AA || q.y > wl + 26.0 * s + 0.004) return vec4(0.0);
  vec3 haze = hazeCol(q);
  float fs = fwdSun(q);
  float prom = smoothstep(0.25, 0.62, q.x);
  vec4 acc = vec4(0.0);
  // the far tree line, pale with distance
  float dt = YH - 0.0045 + distTop(q.x);
  float ad = smoothstep(AA, -AA, q.y - dt);
  if (ad > 0.0) {
    vec3 c = mix(vec3(0.10, 0.05, 0.05), haze, 0.62 + 0.20 * fs);
    acc = vec4(c, 1.0) * ad;
  }
  // embankment and the massed trees behind it
  float ground = 1.1 * s;
  vec2 cn = canopy(q, lod);
  float leafy = (lod < 0.5 ? 0.30 : 0.15) * (vn(q / max(s, 1e-4) * 0.9) - 0.5) * s * 2.0;
  float ab = smoothstep(AA, -AA, q.y - cn.x - leafy);
  float ground2 = smoothstep(AA, -AA, q.y - (wl + ground));
  float land = max(ab, ground2) * step(wl - 2.0 * AA, q.y);
  if (land > 0.0) {
    float tn = lod < 0.5 ? vn(vec2(q.x * 900.0, q.y * 700.0)) : 0.5;
    vec3 veg = vec3(0.028, 0.032, 0.018) * (0.75 + 0.5 * tn) * (0.8 + 0.4 * cn.y);
    vec3 c = veg * (AMB * 1.15 + SUNC * 0.30);
    // crowns' tops catch the low sun through the haze
    float rimT = smoothstep(cn.x - 0.8 * s, cn.x, q.y) * ab;
    c += vec3(0.6, 0.45, 0.12) * SUNC * 0.35 * rimT * (0.2 + 1.5 * fs);
    // paddy: bright young rice under the sun, a bund along the water
    float paddy = exp(-sq((q.x - 0.165) / 0.075)) * step(q.y, wl + 1.6 * s);
    c = mix(c, vec3(0.13, 0.15, 0.03) * (SUNC * 1.2 + AMB), paddy * 0.7);
    // laterite embankment at the waterline
    float emb = step(q.y, wl + ground) * (1.0 - paddy);
    float bk = lod < 0.5 ? vn(vec2(q.x * 1800.0, q.y * 900.0)) : 0.5;
    vec3 lat = vec3(0.13, 0.05, 0.025) * (AMB * 1.3 + SUNC * 0.2) * (0.8 + 0.4 * bk);
    c = mix(c, lat, emb * 0.85);
    acc = over(acc, vec4(c, 1.0) * land);
  }
  // palms
  vec2 pal = farPalms(q, lod);
  if (pal.x > 0.0) {
    vec3 c = vec3(0.024, 0.028, 0.015) * (AMB * 1.1 + SUNC * 0.22);
    c += vec3(0.55, 0.55, 0.12) * SUNC * pal.y * (0.05 + 1.3 * fs);
    acc = over(acc, vec4(c, 1.0) * pal.x);
  }
  // Chinese nets on the tip of the promontory, against the glow
  float rigA = 0.0;
  if (q.x > 0.18 && q.x < 0.62 && q.y < wl + 0.16) {
    float w1 = wlOf(0.365), w2 = wlOf(0.465);
    float s1 = scOf(w1), s2 = scOf(w2);
    vec2 r1 = netRig(q, vec2(0.365, w1 + 2.0 * s1), s1, liftCurve(cyc(48.0)), 1.0, lod);
    vec2 r2 = netRig(q, vec2(0.465, w2 + 2.0 * s2), s2, liftCurve(fract(cyc(60.0) + 0.45)), 2.0, lod);
    float tim = max(r1.x, r2.x), net = max(r1.y, r2.y);
    if (tim + net > 0.0) {
      vec3 wood = vec3(0.04, 0.028, 0.02) * (AMB * 1.1 + SUNC * 0.25);
      vec3 netc = vec3(0.07, 0.05, 0.04) * (AMB + SUNC * 0.3) + SUNC * 0.35 * fs;
      acc = over(acc, vec4(netc, 1.0) * net * 0.85);
      acc = over(acc, vec4(wood, 1.0) * tim);
      rigA = max(tim, net);
    }
  }
  if (acc.a <= 0.0) return acc;
  // aerial perspective: the far shore sits in warm, sunlit air; the promontory is nearer
  vec3 c = acc.rgb / acc.a;
  float hz = (0.24 + 0.42 * fs) * (1.0 - 0.35 * prom) * (1.0 - 0.45 * rigA);
  c = mix(c, haze, hz);
  return vec4(c, 1.0) * acc.a;
}
// ---------------------------------------------------------------- haze over the far shore
vec4 hazeL(vec2 q) {
  float wl = wlOf(q.x);
  if (q.y < wl - 2.0 * AA || q.y > 0.66) return vec4(0.0);
  float h = q.y - wl;
  // a low mist lying along the shore, thicker in drifting banks
  float band = exp(-h / 0.045) * 0.07;
  if (h < 0.05) {
    float dr = mod(u_time, 1440.0) * (16.0 / 1440.0);
    float n = fbmP(vec2(q.x * 9.0 - dr, q.y * 60.0), 16.0, 4.0);
    float n2 = fbmP(vec2(q.x * 3.0 + dr * 0.5, q.y * 20.0 + 4.0), 8.0, 3.0);
    band += exp(-h / 0.008) * (0.26 + 0.40 * n + 0.25 * n2);
  }
  band *= smoothstep(wl - 2.0 * AA, wl + 0.001, q.y) * (1.0 - 0.4 * smoothstep(0.25, 0.62, q.x));
  // the low sun's glare spreading through the humid air
  float glare = exp(-length((q - SUNP) * vec2(0.7, 1.0)) / 0.075) * 0.42;
  vec3 col = hazeCol(q) * 1.05;
  float a = sat(band * (0.6 + 0.7 * fwdSun(q)) + glare * smoothstep(wl, wl + 0.008, q.y));
  vec4 acc = vec4(col, 1.0) * a;
  // a thread of smoke from a cooking fire, leaning with the breeze
  float sx = -0.045;
  float sy = q.y - (wlOf(sx) + 0.006);
  if (sy > 0.0 && sy < 0.16) {
    float bend = sy * 0.9 * (0.55 + 0.25 * WIND) + 0.02 * sin(sy * 40.0 - TM * TAU * (36.0 / TP)) * sy * 5.0;
    float w = 0.0012 + sy * 0.10;
    float sn = vnP(vec2(sy * 70.0 - TM * (64.0 * 8.0 / TP), (q.x - sx - bend) / w * 0.6), 64.0);
    float m = exp(-sq((q.x - sx - bend) / w)) * smoothstep(0.0, 0.004, sy) * (1.0 - smoothstep(0.04, 0.16, sy));
    float sa = sat(m * (0.35 + 0.8 * sn) * 0.5);
    vec3 sc = mix(vec3(0.45, 0.33, 0.36), hazeCol(q) * 1.1, 0.45);
    acc = over(acc, vec4(sc, 1.0) * sa);
  }
  return acc;
}
// ---------------------------------------------------------------- the houseboat
// local metres: u along the hull (bow at +u, she heads right), v above the still waterline
float hbSheer(float u) { return 1.15 + 1.95 * sq(smoothstep(6.6, 12.0, u)) + 0.85 * sq(smoothstep(-7.4, -11.6, u)); }
float hbRoof(float u) {
  float x = (u + 0.7) / 8.15;
  return 2.12 + 1.72 * sqrt(max(1.0 - pow(abs(x), 7.0), 0.0));
}
// premultiplied linear colour of the kettuvallam at local point l (metres)
vec4 boatAt(vec2 l, float lod) {
  float u = l.x, v = l.y;
  float am = AA / HBS;   // AA in metres
  vec4 acc = vec4(0.0);
  // hull: jackwood planks, the upswept prow and stern
  float sh = hbSheer(u);
  float bowX = 10.7 + 1.5 * pow(sat(v / 3.1), 1.4);
  float stX = -10.9 - 0.8 * sat(v / 2.0);
  float dh = max(max(v - sh, u - bowX), stX - u);
  float hull = smoothstep(am, -am, dh) * step(-0.02, v);
  // roof: woven bamboo barrel vault over the cabins
  float vr = hbRoof(u);
  float roofA = smoothstep(am, -am, v - vr) * step(abs(u + 0.7), 8.15) * step(2.0, v);
  // cabin walls between deck and eave (set back under the eave)
  float wallA = step(sh - 0.05, v) * step(v, 2.2) * step(-7.9, u) * step(u, 6.9);
  // a small flag at the front of the roof
  float fp = 6.2;
  float flagPole = lineAA(abs(u - fp) * HBS, 0.04 * HBS) * step(3.6, v) * step(v, 5.0);
  vec2 fl = vec2(u - fp, v - 4.75);
  float wave = 0.12 * sin(fl.x * 3.0 - TM * TAU * (420.0 / TP)) * fl.x;
  float flag = step(0.0, fl.x) * step(fl.x, 0.9) * step(abs(fl.y - wave + 0.1 * fl.x), 0.22 * (1.0 - fl.x / 1.0));
  // chimney pipe at the galley
  float chim = step(abs(u + 6.6), 0.09) * step(vr - 0.2, v) * step(v, vr + 0.75);

  float any = max(max(hull, roofA), max(wallA, max(flagPole, max(flag, chim))));
  if (any <= 0.0) return vec4(0.0);

  vec3 bounce = vec3(0.55, 0.35, 0.20);   // golden light bounced off the water
  if (wallA > 0.0) {
    vec3 c = vec3(0.10, 0.05, 0.025) * (AMB * 1.0 + bounce * 0.3);
    // woven bamboo wall panels between dark teak posts
    if (lod < 0.5) c *= 0.85 + 0.3 * mix(0.5, step(0.5, fract(u / 0.05 + step(0.5, fract(v / 0.10)) * 0.5)), sat(0.05 * HBS / (4.0 * AA)));
    // windows: lamps lit inside some, carved lattice frames
    float wx = (u + 7.6) / 1.55;
    float wi = floor(wx), wf = fract(wx);
    float wum = am / 1.55;
    float isWin = smoothstep(0.18 - wum, 0.18 + wum, wf) * smoothstep(0.82 + wum, 0.82 - wum, wf) * smoothstep(1.45 - am, 1.45 + am, v) * smoothstep(2.02 + am, 2.02 - am, v) * step(-6.1, u) * step(u, 3.9);
    float post = smoothstep(0.08 + am, 0.08 - am, abs(fract(wx + 0.5) - 0.5) * 1.55) * step(u, 4.2);
    float lit = step(0.35, h11(wi * 3.7 + 1.0));
    float lat = 0.0;
    if (lod < 0.5) {
      vec2 lg = vec2(wf * 1.55 * 9.0, v * 9.0);
      vec2 lgf = abs(fract(lg) - 0.5);
      float lres = sat(HBS / 9.0 / (3.0 * AA));
      lat = mix(0.3, max(lineAA(lgf.x * HBS / 9.0, 0.012 * HBS), lineAA(lgf.y * HBS / 9.0, 0.012 * HBS)), lres);
    }
    vec3 interior = mix(vec3(0.02, 0.012, 0.008), LAMP * (1.6 + 0.6 * h11(wi)), lit);
    interior = mix(interior, vec3(0.08, 0.04, 0.02) * (AMB + LAMP * lit * 0.8), lat * 0.7);
    c = mix(c, interior, isWin);
    c = mix(c, vec3(0.05, 0.026, 0.014) * (AMB + bounce * 0.3), post);
    // the eave's shadow on the wall, the glow of lit rooms on the frames
    c *= 1.0 - 0.45 * smoothstep(1.95, 2.18, v);
    // the open front veranda: posts, rail, warm lamplight, a guest sitting
    float ver = step(4.2, u) * step(u, 6.9) * step(sh, v);
    if (ver > 0.0) {
      vec3 vc = mix(vec3(0.03, 0.018, 0.012), LAMP * 1.1, 0.55 * smoothstep(2.15, 1.5, v));
      float post = step(abs(fract((u - 4.2) / 1.35 + 0.5) - 0.5) * 1.35, 0.07);
      float rail = step(abs(v - 1.6), 0.04) + step(abs(v - 1.35), 0.025);
      vec2 pg = vec2(u - 5.3, v - sh);
      float guest = step(length((pg - vec2(0.0, 0.95)) / vec2(0.14, 0.16)), 1.0) + step(abs(pg.x), 0.21) * step(0.0, pg.y) * step(pg.y, 0.78);
      vc = mix(vc, vec3(0.42, 0.40, 0.38) * (AMB + LAMP * 0.5), step(abs(pg.x), 0.21) * step(0.35, pg.y) * step(pg.y, 0.78));
      vc = mix(vc, vec3(0.03, 0.02, 0.015), sat(guest) * step(0.78, pg.y));
      vc = mix(vc, vec3(0.06, 0.035, 0.02) * (AMB + bounce * 0.4), sat(post + rail));
      c = mix(c, vc, ver);
    }
    // a carved teak rail along the deck edge
    float railB = smoothstep(sh + 0.32 + am, sh + 0.30 - am, v) * step(-7.9, u) * step(u, 4.2);
    if (railB > 0.0) {
      float baluster = lod < 0.5 ? smoothstep(0.025 + am, 0.025 - am, abs(fract(u / 0.22) - 0.5) * 0.22) : 0.5;
      float rails = smoothstep(0.03 + am, 0.03 - am, abs(v - sh - 0.29)) + smoothstep(0.02 + am, 0.02 - am, abs(v - sh - 0.04));
      vec3 rc = vec3(0.12, 0.06, 0.03) * (AMB * 1.1 + bounce * 0.4) + SUNC * 0.25 * smoothstep(sh + 0.25, sh + 0.32, v);
      c = mix(c, rc, sat(baluster + rails) * railB);
    }
    acc = over(acc, vec4(c, 1.0) * wallA);
  }
  if (roofA > 0.0) {
    // barrel vault: height fraction gives the cross-section normal
    float hf = sat((v - 2.12) / max(vr - 2.12, 0.05));
    vec3 nrm = vec3(0.0, hf, sqrt(max(1.0 - hf * hf, 0.0)));
    vec3 straw = vec3(0.36, 0.25, 0.12);
    float weave = 0.5, rib = 0.0;
    if (lod < 0.5) {
      // twill-woven bamboo strips, 6 cm, with arching ribs every 55 cm
      float arc = asin(hf) * 1.9;
      vec2 wv = vec2(u, arc) / 0.06;
      vec2 wi = floor(wv);
      float dirH = mod(wi.x + wi.y, 4.0) < 2.0 ? 1.0 : 0.0;
      vec2 wf = fract(wv);
      float strip = dirH > 0.5 ? wf.y : wf.x;
      float wres = sat(0.06 * HBS / (3.0 * AA));
      weave = mix(0.5, 0.35 + 0.5 * smoothstep(0.0, 0.25, strip) * smoothstep(1.0, 0.75, strip) * (0.8 + 0.4 * dirH), wres);
      float rq = abs(fract((u + 0.7) / 0.55) - 0.5) * 0.55;
      rib = lineAA(rq * HBS, 0.025 * HBS) * 0.6;
      straw *= 0.75 + 0.5 * vn(vec2(u * 1.3, arc * 4.0)) ;
      straw = mix(straw, vec3(0.16, 0.10, 0.05), smoothstep(0.55, 0.8, vn(vec2(u * 0.4, arc * 1.5) + 7.0)) * 0.5);
    }
    vec3 alb = straw * (0.65 + 0.7 * weave) * (1.0 - 0.35 * rib);
    float amb = 0.55 + 0.45 * hf;
    vec3 c = alb * (AMB * 1.5 * amb + bounce * 0.5 * (1.0 - hf));
    // the ridge catches the low sun from behind
    c += alb * SUNC * 3.2 * smoothstep(0.82, 1.0, hf) * (0.4 + 0.6 * rimSun(vec2(HBX + u * HBS, HBY), vec2(0.0, 1.0)));
    // dark binding along the eave
    c *= 1.0 - 0.55 * smoothstep(0.12, 0.0, hf);
    acc = over(acc, vec4(c, 1.0) * roofA);
  }
  if (hull > 0.0) {
    vec3 alb = vec3(0.075, 0.036, 0.018);
    float seam = 0.0;
    if (lod < 0.5) {
      // planks follow the sheer; coir stitching along the seams; butt joints
      float pv = (sh - v) / max(sh, 0.4) * 6.0;
      float pf = abs(fract(pv) - 0.5);
      float pres = sat(max(sh, 0.4) / 6.0 * HBS / (3.0 * AA));
      seam = lineAA(pf * max(sh, 0.4) / 6.0 * HBS, 0.012 * HBS) * pres;
      float stitch = step(0.5, fract(u / 0.12)) * seam;
      float pk = floor(pv);
      float butt = lineAA(abs(fract(u / 3.7 + h11(pk) ) - 0.5) * 3.7 * HBS - 1.83 * HBS, 0.01 * HBS) * pres;
      alb *= (0.8 + 0.4 * vn(vec2(u * 2.0, pv * 3.0 + pk))) * (1.0 - 0.45 * seam - 0.3 * butt) * (1.0 + 0.3 * stitch);
    }
    // oiled wood: warm bounce from the water, and the bright water itself mirrored low on
    // the hull, rippling as the wavelets pass
    float low = smoothstep(0.9, 0.0, v);
    vec3 c = alb * (AMB * 1.1 + bounce * (0.4 + 0.8 * low));
    c += vec3(0.30, 0.20, 0.12) * 0.12 * (1.0 - seam);
    float rip = 0.5 + 0.5 * sin(u * 3.1 + 7.0 * sin(u * 0.7 + v * 2.0) - TM * TAU * (180.0 / TP));
    rip *= 0.5 + 0.5 * sin(u * 1.3 - v * 9.0 + TM * TAU * (96.0 / TP));
    c += vec3(0.9, 0.55, 0.28) * 0.16 * smoothstep(0.75, 0.05, v) * (0.35 + 0.65 * rip) * (1.0 - seam);
    // the gunwale and the prow's crest catch the sun
    float edge = smoothstep(sh - 0.14, sh - 0.02, v);
    c += SUNC * 1.4 * edge * (0.3 + 0.7 * smoothstep(8.0, 11.5, u) + 0.5 * smoothstep(-8.0, -11.0, u)) * vec3(1.0, 0.8, 0.6);
    // wet dark band at the waterline
    c *= 1.0 - 0.5 * smoothstep(0.18, 0.0, v);
    acc = over(acc, vec4(c, 1.0) * hull);
  }
  if (chim > 0.0) acc = over(acc, vec4(vec3(0.03, 0.025, 0.02), 1.0) * chim);
  if (flagPole + flag > 0.0) {
    acc = over(acc, vec4(vec3(0.05, 0.04, 0.03), 1.0) * flagPole);
    acc = over(acc, vec4(vec3(0.70, 0.08, 0.04) * (AMB + SUNC * 1.5 * 0.7), 1.0) * flag);
  }
  return acc;
}
vec4 houseboat(vec2 q, float lod) {
  vec2 l = (q - vec2(HBX, HBY)) / HBS;
  if (l.x < -12.5 || l.x > 12.8 || l.y < -0.3 || l.y > 5.4) return vec4(0.0);
  l.y -= HBH;
  l = HBR * l;
  return boatAt(l, lod);
}
// galley smoke drifting back from the houseboat's chimney
vec4 hbSmoke(vec2 q) {
  vec2 l = (q - vec2(HBX, HBY)) / HBS;
  vec2 s0 = vec2(-6.6, hbRoof(-6.6) + 0.75 + HBH);
  vec2 d = l - s0;
  if (d.y < 0.0 || d.y > 7.0 || d.x > 1.0 || d.x < -14.0) return vec4(0.0);
  float trail = -d.x;   // the boat moves right, smoke trails left
  float yc = 0.45 * sqrt(max(trail, 0.0)) * (1.0 + 0.3 * WIND) + 0.15 * sin(trail * 0.8 - TM * TAU * (60.0 / TP));
  float w = 0.12 + 0.13 * max(trail, 0.0);
  float m = exp(-sq((d.y - yc) / w)) * smoothstep(-0.2, 0.3, trail) * exp(-max(trail, 0.0) / 6.0);
  float n = vnP(vec2(trail * 1.4 + TM * (64.0 * 20.0 / TP), d.y * 2.0), 64.0);
  float a = sat(m * (0.25 + 0.6 * n) * 0.6);
  return vec4(mix(vec3(0.45, 0.40, 0.42), hazeCol(q), 0.4), 1.0) * a;
}
vec4 boatLayer(vec2 p) {
  vec2 q = p + u_par * (DHB * PK);
  if (q.y < HBY - 0.01 || q.y > HBY + 0.27) return vec4(0.0);
  vec4 acc = houseboat(q, 0.0);
  acc = over(hbSmoke(q), acc);
  return acc;
}

// ---------------------------------------------------------------- the vallam and its boatman
// tapered capsule distance; n receives the outward normal when it is the closest so far
float capD(vec2 p, vec2 a, vec2 b, float ra, float rb, inout float best, inout vec2 n) {
  vec2 pa = p - a, ba = b - a;
  float h = sat(dot(pa, ba) / dot(ba, ba));
  vec2 v = pa - ba * h;
  float l = length(v);
  float d = l - mix(ra, rb, h);
  if (d < best) { best = d; n = v / max(l, 1e-5); }
  return d;
}
// the boatman's pose through the poling cycle (set once in main):
// push (0 - 0.6), lift and swing (0.6 - 0.86), plant (0.86 - 1)
float PPUSH;
vec2 PHIP, PUP, PSHO, PHEAD, PHC, PPD, PBOT, PTOP;
void poleePose() {
  float ph = PPH;
  float push = smoothstep(0.0, 0.6, ph) * (1.0 - smoothstep(0.86, 1.0, ph));
  float rec = smoothstep(0.6, 0.72, ph) * (1.0 - smoothstep(0.86, 0.98, ph));
  float lean = mix(0.04, 0.36, push * (1.0 - rec)) - 0.08 * rec;   // forward lean (towards -u)
  PPUSH = push;
  PHIP = vec2(2.05 - 0.10 * push * (1.0 - rec), 0.97 - 0.05 * push * (1.0 - rec));
  PUP = vec2(-sin(lean), cos(lean));
  PSHO = PHIP + PUP * 0.52;
  PHEAD = PSHO + PUP * 0.25 + vec2(-0.025, 0.0);
  // the pole slides through his hands: angle from vertical (bottom aft) and length below the hands
  float th = mix(0.06, 0.56, push) * (1.0 - rec) + mix(0.56, -0.08, rec) * rec;
  float below = mix(3.0, 1.1, rec);
  PHC = PSHO + vec2(-0.14 - 0.20 * push * (1.0 - rec), -0.32 - 0.16 * push * (1.0 - rec) + 0.40 * rec);
  PPD = vec2(sin(th), -cos(th));
  PBOT = PHC + PPD * below;
  PTOP = PHC - PPD * (5.6 - below);
}
// a cheap stand-in for the water's mirror image: hull, pole, a silhouette of the man
vec4 canoeRefl(vec2 l) {
  float u = l.x, v = l.y;
  if (u < -3.6 || u > 3.8 || v < -0.1 || v > 5.0) return vec4(0.0);
  float am = AA / CNS * 2.0;
  vec4 acc = vec4(0.0);
  if (u > min(PBOT.x, PTOP.x) - 0.1 && u < max(PBOT.x, PTOP.x) + 0.1) {
    float pole = smoothstep(0.05 + am, 0.03 - am, segD(l, PBOT, PTOP)) * step(0.0, v);
    acc = vec4(vec3(0.05, 0.04, 0.025), 1.0) * pole;
  }
  if (u > 1.4 && u < 2.7 && v < 2.0) {
    float d = min(segD(l, vec2(2.08, 0.15), PHIP) - 0.07, segD(l, PHIP, PSHO) - 0.14);
    d = min(d, length(l - PHEAD) - 0.11);
    d = min(d, segD(l, PSHO, PHC) - 0.05);
    float mund = smoothstep(am, -am, segD(l, PHIP, vec2(2.1, 0.58)) - 0.17);
    float man = max(smoothstep(am, -am, d), mund);
    acc = over(acc, vec4(mix(vec3(0.03, 0.018, 0.012), vec3(0.20, 0.17, 0.14), mund), 1.0) * man);
  }
  if (v < 0.6) {
    float x = u / 3.3;
    float sh = 0.30 + 0.20 * pow(abs(x), 4.0);
    float hull = smoothstep(am, -am, max(v - sh, abs(u) - 3.3)) * step(0.0, v);
    acc = over(acc, vec4(vec3(0.025, 0.016, 0.01), 1.0) * hull);
  }
  return acc;
}
// local metres: u along the canoe (she heads left, bow at -u), v above the waterline
vec4 canoeAt(vec2 l, float lod) {
  float u = l.x, v = l.y;
  float am = AA / CNS;
  if (u < -4.0 || u > 6.0 || v < -0.1 || v > 5.6) return vec4(0.0);
  vec4 acc = vec4(0.0);
  vec2 wp = vec2(CNX + u * CNS, CNY + v * CNS);   // screen position (for the sun direction)
  float push = PPUSH;
  vec2 hip = PHIP, up = PUP, sho = PSHO, head = PHEAD, hc = PHC, pd = PPD, pbot = PBOT, ptop = PTOP;
  float pole = 0.0;
  if (u > min(pbot.x, ptop.x) - 0.1 && u < max(pbot.x, ptop.x) + 0.1) pole = lineAA(segD(l, pbot, ptop) * CNS, 0.032 * CNS) * step(0.0, v);
  if (pole > 0.0) {
    vec3 c = vec3(0.14, 0.11, 0.06) * (AMB + vec3(0.3, 0.2, 0.1));
    vec2 pn = vec2(-pd.y, pd.x);
    c += SUNC * 1.2 * rimSun(wp, dot(l - hc, pn) > 0.0 ? pn : -pn);
    c *= 1.0 - 0.45 * smoothstep(0.4, 0.0, dot(l - pbot, -pd) - 0.1);   // wet where it was in the water
    c *= 1.0 - 0.35 * smoothstep(0.03, 0.0, (0.5 - abs(fract(dot(l - pbot, -pd) / 0.45) - 0.5)) * 0.45);   // bamboo nodes
    acc = vec4(c, 1.0) * pole;
  }
  // the boatman: bare-chested, white mundu tucked up to the knee, a thorthu round his head
  if (u > 1.2 && u < 2.9 && v < 2.1) {
    float best = 1e9;
    vec2 nrm = vec2(0.0, 1.0);
    vec2 side = vec2(up.y, -up.x);   // towards the stern, across the body
    // calves below the mundu, feet planted on the bottom boards
    vec2 f1 = vec2(1.84, 0.14), f2 = vec2(2.30, 0.14);
    vec2 k1 = vec2(1.96 - 0.12 * push, 0.56), k2 = vec2(2.22, 0.57);
    capD(l, f1, k1, 0.040, 0.054, best, nrm);
    capD(l, f2, k2, 0.040, 0.054, best, nrm);
    // torso, three-quarters on: narrow waist, broad chest, the line of the shoulders
    capD(l, hip + up * 0.10, sho - up * 0.10, 0.112, 0.160, best, nrm);
    capD(l, sho - side * 0.09 - up * 0.03, sho + side * 0.11 - up * 0.03, 0.072, 0.072, best, nrm);
    // neck and head: brow, nose and chin forward
    capD(l, sho - up * 0.02, head - up * 0.07, 0.047, 0.043, best, nrm);
    {
      vec2 dv = l - head;
      float d = length(dv / vec2(0.90, 1.0)) - 0.102;
      d = min(d, length(l - head + side * 0.095 + up * 0.005) - 0.022);   // nose
      d = min(d, length(l - head + side * 0.06 + up * 0.075) - 0.035);    // chin and beard
      if (d < best) { best = d; nrm = normalize(dv); }
    }
    // arms: near and far, elbows out, hands gripping the pole
    vec2 hA = hc - pd * 0.26, hB = hc + pd * 0.30;
    vec2 sA = sho - side * 0.06, sB = sho + side * 0.09;
    vec2 elA = mix(sA, hA, 0.5) + side * 0.11 - up * 0.02, elB = mix(sB, hB, 0.5) + side * 0.13;
    capD(l, sA, elA, 0.052, 0.042, best, nrm);
    capD(l, elA, hA, 0.042, 0.034, best, nrm);
    capD(l, sB, elB, 0.050, 0.040, best, nrm);
    capD(l, elB, hB, 0.040, 0.033, best, nrm);
    capD(l, hA - pd * 0.03, hA + pd * 0.05, 0.045, 0.045, best, nrm);
    capD(l, hB - pd * 0.03, hB + pd * 0.05, 0.045, 0.045, best, nrm);
    float dSkin = best;
    // mundu: tucked up to the knee, hanging in folds
    float bm = 1e9; vec2 nm = vec2(0.0, 1.0);
    capD(l, hip + up * 0.06, mix(k1, k2, 0.5) + vec2(0.0, 0.035), 0.128, 0.172, bm, nm);
    // thorthu: a cotton towel wound round the head, its end tucked
    float bt = 1e9; vec2 nt = vec2(0.0, 1.0);
    capD(l, head + up * 0.045 - side * 0.085, head + up * 0.055 + side * 0.09, 0.046, 0.052, bt, nt);
    capD(l, head + up * 0.03 + side * 0.10, head - up * 0.04 + side * 0.13, 0.025, 0.02, bt, nt);
    float skin = smoothstep(am, -am, dSkin);
    float cloth = max(smoothstep(am, -am, bm), smoothstep(am, -am, bt));
    float man = max(skin, cloth);
    if (man > 0.0) {
      // backlit: a rim of sun along the edges that face it, warm water light from below
      vec2 nc = bm < bt ? nm : nt;
      float rimS = rimSun(wp, nrm) * smoothstep(-0.04, -0.004, dSkin);
      float rimC = rimSun(wp, nc) * smoothstep(-0.05, -0.004, min(bm, bt));
      vec3 bnc = vec3(0.45, 0.28, 0.15);
      vec3 skinC = vec3(0.115, 0.062, 0.038);
      vec3 cs = skinC * (AMB * 1.2 + bnc * 0.5 * sat(-nrm.y + 0.3)) + skinC * SUNC * 8.0 * rimS;
      cs += vec3(0.5, 0.35, 0.25) * 0.05 * smoothstep(0.5, 1.0, nrm.y) * (1.0 - cloth);   // sweat sheen on the shoulders
      vec3 clothA = vec3(0.62, 0.58, 0.50);
      if (lod < 0.5) {
        if (bt < bm) clothA *= 0.88 + 0.12 * step(0.5, fract((l.x + l.y) * 14.0));
        else {
          float fold = sin((l.x - hip.x) * 48.0 + (hip.y - l.y) * 9.0 * sign(l.x - hip.x));
          clothA *= 0.86 + 0.14 * fold * smoothstep(0.0, 0.25, hip.y - l.y);
          clothA *= 1.0 - 0.25 * smoothstep(0.03, 0.0, abs(l.y - hip.y - 0.02));   // the tucked waist
        }
      }
      vec3 cc = clothA * (AMB * 1.05 + bnc * 0.30 * sat(-nc.y + 0.4)) + clothA * SUNC * 2.0 * rimC;
      acc = over(acc, vec4(mix(cs, cc, cloth), 1.0) * man);
    }
  }
  // hull: a slim vallam with upturned ends, a little load amidships
  if (v > 0.9) return acc;
  float hl = 3.3;
  float x = u / hl;
  float sh = 0.27 + 0.36 * pow(abs(x), 3.2) + (x < 0.0 ? 0.08 * pow(-x, 8.0) : 0.0);
  float endX = hl * (1.0 - 0.05 * sat(v / 0.4)) + 0.22 * sq(sat(v / sh));
  float dh = max(v - sh, abs(u) - endX);
  float hull = smoothstep(am, -am, dh) * step(0.0, v);
  // load: husked coconuts and a folded cast net
  float load = 0.0, netb = 0.0;
  if (abs(u + 0.5) < 1.3 && v < 0.6) {
    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      vec2 cc = vec2(-1.45 + 0.24 * fi + 0.05 * h11(fi), 0.35 + 0.11 * mod(fi, 2.0));
      vec2 dl = (l - cc) / vec2(0.125, 0.112);
      float m = smoothstep(1.0 + am / 0.12, 1.0 - am / 0.12, length(dl));
      if (m > load) { load = m; netb = -1.0 - fi - 0.5 * sat(dl.y * 0.5 + 0.5); }
    }
    float nb = smoothstep(am, -am, length((l - vec2(0.25, 0.34)) / vec2(0.45, 0.15)) - 1.0);
    if (nb > load) { load = nb; netb = nb; }
  }
  if (load > 0.0) {
    float nut = netb < 0.0 ? 1.0 : 0.0;
    float top = netb < 0.0 ? fract(-netb) * 2.0 : 0.5;   // 0 low on the husk .. 1 at its top
    vec3 husk = mix(vec3(0.20, 0.12, 0.05), vec3(0.16, 0.15, 0.05), step(0.5, h11(floor(-netb))));
    vec3 c = mix(vec3(0.09, 0.09, 0.075), husk * (0.55 + 0.6 * top), nut) * (AMB * 1.2 + vec3(0.5, 0.3, 0.15) * 0.4);
    c += SUNC * 0.5 * rimSun(wp, vec2(0.0, 1.0)) * smoothstep(0.36, 0.5, v);
    acc = over(acc, vec4(c, 1.0) * load * (1.0 - hull));
  }
  if (hull > 0.0) {
    vec3 alb = vec3(0.055, 0.032, 0.018);
    if (lod < 0.5) {
      // adzed wood grain, a tarred seam, a painted band under the rail
      alb *= 0.8 + 0.35 * vn(vec2(u * 5.0, v * 40.0)) + 0.12 * vn(vec2(u * 26.0, v * 3.0));
      alb = mix(alb, vec3(0.025, 0.02, 0.018), lineAA(abs(v - sh * 0.55) * CNS, 0.012 * CNS) * 0.8);
      alb = mix(alb, vec3(0.20, 0.05, 0.03), step(sh - 0.08, v) * step(v, sh - 0.035) * 0.6);
    }
    vec3 c = alb * (AMB * 1.05 + vec3(0.55, 0.35, 0.18) * smoothstep(0.35, 0.0, v));
    float edge = smoothstep(sh - 0.05, sh - 0.01, v);
    c += SUNC * 1.4 * edge * vec3(1.0, 0.8, 0.55) * (0.3 + 0.7 * rimSun(wp, vec2(0.0, 1.0)));
    c *= 1.0 - 0.4 * smoothstep(0.06, 0.0, v);
    acc = over(acc, vec4(c, 1.0) * hull);
  }
  return acc;
}
vec4 canoeLayer(vec2 p) {
  vec2 q = p + u_par * (DCN * PK);
  vec2 l = (q - vec2(CNX, CNY)) / CNS;
  if (l.y < -0.1 || l.y > 5.6 || l.x < -4.0 || l.x > 6.0) return vec4(0.0);
  return canoeAt(l, 0.0);
}
// ---------------------------------------------------------------- water hyacinth, egrets, a kingfisher
float dWf(float d) { return 0.12 + 0.62 * (1.0 - exp(-d / 0.05)) + 0.31 * d / 0.44; }
// clump k: world (X, Z, width m), drifting slowly with the current
float clumpZ(int k) {
  float fk = float(k);
  float hx = h11(fk * 3.17 + 19.0);
  return k < 3 ? 6.4 + 3.4 * fk + 1.4 * hx : 14.0 + 7.5 * (fk - 3.0) + 4.0 * hx;
}
vec3 clumpPos(int k) {
  float fk = float(k);
  vec4 h = h42(vec2(fk, 19.0));
  float Z = clumpZ(k);
  float half_ = HW * Z / FOC + 2.5;
  float n = k < 3 ? 1.0 : 2.0;
  float X = -half_ + mod(h.y * 2.0 * half_ + n * 2.0 * half_ * TM / TP, 2.0 * half_);
  return vec3(X, Z, 0.9 + 1.5 * h.z);
}
// a clump: a mat of glossy rosettes on swollen stalks, a lilac flower spike or two.
// q, base in scene units; ss: scene units per metre. Leaves sit on a jittered grid in
// two rows (taller at the back), so a pixel only visits the few leaves that can reach it.
vec4 clump(vec2 q, vec2 base, float ss, float wid, float mdep, float sd, float lod) {
  vec2 l = (q - base) / ss;   // metres
  if (abs(l.x) > wid * 0.5 + 0.32 || l.y < -0.04 || l.y > mdep + 0.72) return vec4(0.0);
  float am = AA / ss;
  vec4 acc = vec4(0.0);
  float fs = fwdSun(q);
  l.y -= 0.012 * wav(0.13 + 0.02 * sd, sd);
  const float SP = 0.085;
  // the floating mat seen a little from above: a dark tangle of stalks and floats
  float my = (l.y - 0.5 * mdep) / (0.5 * mdep + 0.02);
  float mw = 0.34 * wid * sqrt(max(1.0 - my * my, 0.0)) * (0.9 + 0.2 * vn(vec2(l.y * 20.0, sd)));
  float bm = smoothstep(am, -am, abs(l.x) - mw) * smoothstep(0.15 * mdep, 0.35 * mdep, l.y) * step(l.y, mdep + 0.03);
  if (bm > 0.0 && lod < 0.5) acc = vec4(vec3(0.028, 0.050, 0.014) * (AMB * 1.3 + SUNC * 0.2) * (0.6 + 0.8 * vn(l * 40.0)), 1.0) * bm;
  float n = floor(wid / SP);
  // three rows of rosettes across the mat, back to front
  for (int row = 0; row < 3; row++) {
    if ((lod > 0.5 || mdep < 0.12) && row == 1) continue;
    if (lod > 0.5 && row == 0) continue;
    float fr = float(row);
    float rowY = mdep * (1.0 - 0.5 * fr);
    if (l.y < rowY * 0.75 - 0.03 || l.y > rowY + 0.48) continue;
    float g0 = floor((l.x + 0.5 * wid) / SP - 0.33 * fr);
    for (int o = ZI - 2; o <= 2; o++) {
      float gi = g0 + float(o);
      if (gi < 0.0 || gi >= n) continue;
      vec4 h = h42(vec2(gi + fr * 101.0, sd));
      vec4 h2 = fract(h.wzyx * vec4(13.7, 7.1, 5.3, 11.9) + 0.37);
      float bx = (gi + 0.33 * fr + 0.5 + 0.8 * (h.x - 0.5)) * SP - 0.5 * wid;
      float by = mdep * (1.0 - 0.5 * fr) * (0.75 + 0.25 * h2.w);
      float rowW = 0.5 * wid * sqrt(max(1.0 - sq((by - 0.5 * mdep) / (0.5 * mdep + 0.02)), 0.0));
      if (abs(bx) > rowW + 0.02) continue;
      float edgeF = sat(abs(bx) / max(rowW, 0.05));
      float tall = (1.0 - edgeF * edgeF) * (row == 0 ? 0.55 + 0.45 * h2.x : (row == 1 ? 0.30 + 0.4 * h2.x : 0.05 + 0.3 * h2.x));
      float sz = 0.115 + 0.09 * h.y * (0.5 + 0.5 * tall);        // blade size
      float plen = 0.015 + 0.17 * tall * h2.y;                    // stalk length
      float ang0 = (h.z - 0.5) * 0.36 + clamp(bx, -1.0, 1.0) * 0.12;
      // cheap bound before any trig
      if (l.y < by - 0.03 || l.y > by + plen + sz * 1.25 || abs(l.x - bx) > (plen + sz * 1.2) * (abs(ang0) + 0.06) + sz * 0.66) continue;
      float ang = ang0 + 0.05 * WIND * wav(0.19 + 0.05 * h.w, gi + fr);
      vec2 d = rot(-ang) * (l - vec2(bx, by));
      if (d.y < -0.02 || d.y > plen + sz * 1.2 || abs(d.x) > sz * 0.62) continue;
      // swollen spongy stalk
      float ty = d.y / max(plen, 1e-3);
      float sw = sz * (0.05 + 0.10 * sin(PI * sat(ty)) * smoothstep(0.03, 0.10, plen));
      float stalk = smoothstep(sw + am, sw - am, abs(d.x)) * step(0.0, d.y) * step(d.y, plen + sz * 0.1);
      // spade-shaped blade turned at its own angle to us (aw: face-on 1, edge-on ~0.3)
      float aw = 0.28 + 0.72 * h2.z;
      vec2 e = (d - vec2(0.0, plen + sz * 0.56)) / vec2(sz * 0.54 * aw, sz * 0.56);
      e.y += 0.28 * max(1.0 - abs(e.x) * 1.6, 0.0) * smoothstep(-0.45, -0.85, e.y);   // notch at the stalk
      float r = length(e) - 0.05 * smoothstep(0.45, 1.0, e.y) * max(1.0 - abs(e.x) * 2.2, 0.0);   // a soft point
      float ea = 2.0 * am / (sz * 0.54 * aw);
      float blade = smoothstep(1.0 + ea, 1.0 - ea, r);
      float cov = max(blade, stalk);
      if (cov <= 0.0) continue;
      vec3 c;
      float depthF = (0.6 + 0.2 * fr) * (0.85 + 0.15 * h2.w);
      if (stalk > blade) {
        c = vec3(0.09, 0.14, 0.03) * (AMB * 1.2 + SUNC * 0.2) * depthF;
        c += vec3(0.25, 0.35, 0.05) * SUNC * fs * 0.5;
      } else {
        vec3 alb = mix(vec3(0.024, 0.062, 0.012), vec3(0.050, 0.100, 0.018), h.w) * depthF;
        alb = mix(alb, vec3(0.10, 0.12, 0.02), step(0.86, h2.y) * 0.7);   // an older, yellowing leaf
        alb = mix(alb, vec3(0.09, 0.05, 0.02), step(0.95, h.z) * 0.8);    // one dying back
        // a glossy blade: deep green, a cool sheen of the sky behind us across its face
        c = alb * (AMB * 1.15 + vec3(0.5, 0.32, 0.16) * 0.12);
        float sheen = smoothstep(0.9, 0.2, length(e - vec2(-0.25, 0.3))) * aw;
        c += vec3(0.30, 0.30, 0.42) * 0.11 * sheen * depthF;
        // light through the thin blade, strongest near the edge
        c += vec3(0.26, 0.38, 0.05) * SUNC * (0.05 + 1.0 * fs) * (0.3 + 0.7 * smoothstep(0.3, 1.0, r)) * (0.4 + 0.6 * aw) * (0.6 + 0.4 * h.y);
        // midrib and a few curving veins
        if (lod < 0.5) {
          float vres = sat(sz * aw * ss * 0.08 / (2.0 * AA));
          float mid = smoothstep(0.06, 0.0, abs(e.x + 0.08 * e.y * e.y)) * step(e.y, 0.85);
          float va = atan(e.x, e.y + 1.1) * 6.0;
          float vein = smoothstep(0.10, 0.0, abs(fract(va) - 0.5) * r) * step(r, 0.9);
          c += alb * (0.6 * mid - 0.25 * vein) * vres;
        }
        // golden rim on the edge towards the sun
        vec2 en = rot(ang) * normalize(vec2(e.x * aw, e.y) + 1e-4);
        c += vec3(1.0, 0.75, 0.35) * SUNC * 0.45 * rimSun(q, en) * smoothstep(0.86, 0.98, r);
      }
      acc = over(acc, vec4(c, 1.0) * cov);
    }
  }
  // flower spikes
  for (int j = 0; j < 2; j++) {
    if (lod > 0.5) break;
    float fj = float(j);
    vec4 h = h42(vec2(fj + 40.0, sd));
    if (h.w > 0.40 + 0.30 * wid) continue;
    float fx = (h.x - 0.5) * wid * 0.5;
    float ht = 0.32 + 0.14 * h.y + mdep * 0.55;
    vec2 top = vec2(fx + 0.025 * wav(0.21, fj + sd), ht);
    float stem = lineAA(segD(l, vec2(fx, mdep * 0.5), top) * ss, 0.006 * ss);
    if (stem > 0.0) acc = over(acc, vec4(vec3(0.08, 0.12, 0.03) * (AMB * 1.3 + SUNC * 0.4), 1.0) * stem);
    if (abs(l.x - top.x) > 0.09 || l.y < top.y - 0.17 || l.y > top.y + 0.06) continue;
    for (int k = 0; k < 8; k++) {
      float fk = float(k);
      vec4 hf = h42(vec2(fk + fj * 8.0, sd + 3.0));
      vec2 fc = top + vec2((hf.x - 0.5) * 0.085 + 0.02 * sin(fk * 2.4), -0.15 * fk / 8.0 + 0.015 * hf.y);
      float fr = 0.030 + 0.006 * hf.w;
      vec2 d = (l - fc) / fr;
      float r = length(d);
      if (r > 1.3) continue;
      float a = atan(d.y, d.x) + hf.z;
      float petal = 0.62 + 0.38 * pow(abs(cos(a * 3.0)), 0.7);
      float fm = smoothstep(petal + am / fr * 1.5, petal - am / fr * 1.5, r);
      if (fm <= 0.0) continue;
      vec3 fcol = mix(vec3(0.42, 0.28, 0.72), vec3(0.62, 0.48, 0.88), r);
      // the upper petal: a violet blotch with a yellow eye
      float up_ = step(0.0, d.y) * smoothstep(0.9, 0.3, abs(atan(d.y, d.x) - 1.57));
      fcol = mix(fcol, vec3(0.26, 0.12, 0.55), up_ * smoothstep(0.75, 0.3, r));
      fcol = mix(fcol, vec3(0.95, 0.72, 0.08), up_ * smoothstep(0.30, 0.16, length(d - vec2(0.0, 0.36))));
      // petal veins and the darker centre
      fcol *= 0.82 + 0.18 * smoothstep(0.1, 0.3, r);
      vec3 c = fcol * (AMB * 1.25 + SUNC * (0.25 + 1.2 * fs)) + fcol * SUNC * 1.2 * rimSun(q, normalize(d + 1e-4)) * smoothstep(0.7, 1.0, r / petal);
      acc = over(acc, vec4(c, 1.0) * fm);
    }
  }
  return acc;
}
// a little egret in flight, heading left, seen a little from in front; l in egret units
// (half wingspan ~1). Returns (coverage, part: 0 plumage, 1 bill/legs, 2 far wing)
vec2 wingD(vec2 l, vec2 root, vec2 tip, float w0, float w1, float aal) {
  vec2 pa = l - root, ba = tip - root;
  float h = sat(dot(pa, ba) / dot(ba, ba));
  float w = mix(w0, w1, h * h) * (1.0 - 0.15 * h);
  float d = length(pa - ba * h) - w;
  // the trailing edge is ragged with primaries near the tip
  d += 0.02 * smoothstep(0.6, 1.0, h) * sin(h * 40.0);
  return vec2(smoothstep(aal, -aal, d), h);
}
vec2 egretShape(vec2 l, float flap, float aal) {
  // wings beat about the shoulder; the near one swings towards us, the far one away
  float ph = flap * 1.05;
  vec2 sh = vec2(-0.06, 0.03);
  vec2 tipN = sh + vec2(0.18 + 0.30 * cos(ph), 0.88 * sin(ph));
  vec2 tipF = sh + vec2(0.18 - 0.22 * cos(ph), 0.80 * sin(ph));
  vec2 far = wingD(l, sh + vec2(0.04, 0.0), tipF, 0.15, 0.05, aal);
  float body = smoothstep(1.0 + aal * 3.0, 1.0 - aal * 3.0, length((l - vec2(0.02, 0.0)) / vec2(0.34, 0.10)));
  // neck folded back into the shoulders, head and dagger bill forward
  float neck = smoothstep(0.07 + aal, 0.07 - aal, segD(l, vec2(-0.24, 0.02), vec2(-0.36, 0.07)));
  float head = smoothstep(0.065 + aal, 0.065 - aal, length(l - vec2(-0.40, 0.075)));
  float bill = smoothstep(0.018 + aal, 0.018 - aal, segD(l, vec2(-0.44, 0.07), vec2(-0.62, 0.05)));
  // black legs trailing, yellow feet
  float legs = smoothstep(0.016 + aal, 0.016 - aal, segD(l, vec2(0.25, -0.03), vec2(0.78, -0.07)));
  vec2 near = wingD(l, sh, tipN, 0.17, 0.05, aal);
  float plum = max(max(body, neck), max(head, near.x));
  float dark = max(bill, legs) * (1.0 - near.x);
  float cov = max(max(plum, dark), far.x);
  float part = plum > 0.5 ? 0.0 : (dark > far.x ? 1.0 : 2.0);
  return vec2(cov, part + 0.5 * near.y * step(0.5, near.x));
}
// egret state: screen position (egret frame), size, flap; id 0..1
vec4 egretState(float id) {
  float per = id < 0.5 ? 90.0 : 144.0;
  float t = fract(cyc(per) + id * 0.37);
  float x = HW + 0.08 - t * (2.0 * HW + 0.16);
  float y = 0.418 + 0.012 * id + 0.006 * wav(1.0 / 9.0, id * 3.0);
  float S = 0.030 - 0.007 * id;
  return vec4(x, y, S, wav(0.85 + 0.07 * id, id * 2.0));
}
vec4 egretAt(vec2 q, float id, float mirror) {
  if (mirror > 0.5 ? (q.y < 0.24 || q.y > 0.36) : (q.y < 0.37 || q.y > 0.48)) return vec4(0.0);
  vec4 st = egretState(id);
  vec2 c = st.xy;
  if (mirror > 0.5) {
    // mirrored about the water surface below the bird (bird ~1.2 m up, at Z ~ 35 m)
    float yw = YH - CAMH * FOC / 35.0;
    c.y = 2.0 * yw - c.y;
  }
  vec2 l = (q - c) / st.z;
  if (abs(l.x) > 1.0 || abs(l.y) > 1.1) return vec4(0.0);
  if (mirror > 0.5) l.y = -l.y;
  vec2 eg = egretShape(l, st.w, AA / st.z);
  float m = eg.x;
  if (m <= 0.0) return vec4(0.0);
  float isLeg = step(0.9, eg.y) * step(eg.y, 1.1);
  float farW = step(1.9, eg.y);
  // white plumage in the shade of the low sun: cool on top, golden water light beneath,
  // the thin wing feathers glowing where the sun shines through them
  float wt = fract(eg.y) * 2.0;
  vec3 white = vec3(0.80, 0.78, 0.74) * (AMB * 1.25 + vec3(0.5, 0.32, 0.18) * 0.5 * smoothstep(0.2, -0.3, l.y));
  white += vec3(1.0, 0.8, 0.55) * SUNC * (0.25 + 1.4 * fwdSun(q)) * (0.3 + 0.7 * wt) * 0.5;
  white *= 1.0 - 0.35 * farW;
  vec3 c2 = mix(white, vec3(0.05, 0.04, 0.03), isLeg);
  return vec4(c2, 1.0) * m;
}
// fishing stakes and a kingfisher
vec4 stakes(vec2 q, float lod) {
  vec4 acc = vec4(0.0);
  if (q.x < 0.46 || q.x > 0.66 || q.y < 0.24 || q.y > 0.44) return acc;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float Z = 15.0 + 5.0 * fi;
    float X = (0.55 + 0.05 * fi) * Z / FOC - 1.0 * fi;
    float ss = FOC / Z;
    vec2 base = vec2(X * ss, YH - CAMH * ss);
    float ht = (1.6 - 0.25 * fi) * ss;
    float lean = 0.05 * (fi - 1.0);
    vec2 top = base + vec2(lean * ht, ht);
    float d = segD(q, base, top);
    float m = lineAA(d, 0.035 * ss) * step(base.y, q.y);
    if (m > 0.0) {
      vec3 c = vec3(0.10, 0.08, 0.05) * (AMB * 1.2 + vec3(0.4, 0.25, 0.12));
      c += SUNC * 1.2 * smoothstep(0.0, 0.035 * ss, (q.x - mix(base.x, top.x, sat((q.y - base.y) / ht)))) * 0.6;
      acc = over(acc, vec4(c, 1.0) * m);
    }
    if (i == 0) {
      // white-throated kingfisher: perched upright, bobbing its head, now and then a dive
      float kp = cyc(80.0);
      float dive = smoothstep(0.80, 0.84, kp) * (1.0 - smoothstep(0.90, 0.97, kp));
      vec2 kc = top + vec2(0.0, 0.11 * ss);
      kc += vec2(-0.6, -1.7) * ss * dive * sin(PI * sat((kp - 0.80) / 0.17));
      vec2 kl = (q - kc) / ss;   // metres
      if (abs(kl.x) < 0.3 && abs(kl.y) < 0.3) {
        float bob = step(0.5, cyc(2.25)) * (1.0 - dive);
        kl = rot(-0.25 - 1.1 * dive) * kl;
        float am = AA / ss;
        // dark-chestnut body, white bib, turquoise wings and tail, red dagger bill
        float body = smoothstep(am, -am, length(kl / vec2(0.045, 0.075)) - 1.0);
        vec2 hp = vec2(-0.012 - 0.008 * bob, 0.078);
        float headK = smoothstep(am, -am, length(kl - hp) - 0.036);
        vec2 b0 = hp + vec2(-0.025, -0.004), b1 = hp + vec2(-0.105, -0.022 + 0.01 * bob);
        float bill = smoothstep(am, -am, segD(kl, b0, b1) - mix(0.013, 0.002, sat(dot(kl - b0, b1 - b0) / dot(b1 - b0, b1 - b0))));
        float tail = smoothstep(am, -am, segD(kl, vec2(0.012, -0.05), vec2(0.03, -0.13)) - 0.016);
        float wing = smoothstep(am, -am, length((kl - vec2(0.016, -0.005)) / vec2(0.034, 0.062)) - 1.0);
        float km = max(max(body, headK), max(bill, tail));
        if (km > 0.0) {
          vec3 alb = vec3(0.22, 0.06, 0.02);                                       // chestnut
          alb = mix(alb, vec3(0.70, 0.68, 0.62), smoothstep(am, -am, length((kl - vec2(-0.022, 0.035)) / vec2(0.022, 0.04)) - 1.0) * (1.0 - wing));   // white bib
          alb = mix(alb, vec3(0.02, 0.30, 0.55), max(wing, tail));                 // turquoise
          alb = mix(alb, vec3(0.55, 0.03, 0.02), bill);
          vec3 c = alb * (AMB * 1.3 + vec3(0.5, 0.3, 0.15) * 0.35);
          c += alb * SUNC * 3.0 * rimSun(q, normalize(kl - vec2(0.0, 0.02))) * smoothstep(0.6, 1.0, length(kl / vec2(0.05, 0.09)));
          c += vec3(0.1, 0.5, 0.9) * 0.10 * wing;   // the iridescent sheen of the blue
          acc = over(acc, vec4(c, 1.0) * km);
        }
      }
    }
  }
  return acc;
}
vec4 hyacinthLayer(vec2 p) {
  if (p.y > 0.47) return vec4(0.0);
  vec4 acc = vec4(0.0);
  // far to near so nearer clumps cover farther ones
  float wlp = wlOf(p.x);
  for (int k = ZI + 7; k >= 0; k--) {
    float Z = clumpZ(k);
    float ss = FOC / Z;
    float yb = YH - CAMH * ss;
    if (p.y > yb + 0.9 * ss + 0.02 || p.y < yb - 0.5 * ss - 0.02) continue;
    vec3 cp = clumpPos(k);
    float dw = dWf(max(wlp - yb, 0.0));
    vec2 q = p + u_par * (dw * PK);
    vec2 base = vec2(cp.x * ss, yb);
    float mdep = CAMH * 0.55 * cp.z / (Z + 0.55 * cp.z);
    if (abs(q.x - base.x) > (cp.z * 0.5 + 0.35) * ss || q.y < yb - 0.45 * ss || q.y > yb + (0.75 + mdep) * ss) continue;
    vec4 c = clump(q, base, ss, cp.z, mdep, float(k) * 7.31 + 1.0, 0.0);
    // its reflection: a dark mirror image of the front leaves, broken by ripples
    if (q.y < yb) {
      float lx = (q.x - base.x) / ss + 0.025 * sin((yb - q.y) / ss * 40.0 + TM * TAU * (344.0 / TP));
      float dy = (yb - q.y) / ss;
      float lobes = 0.10 + 0.12 * vn(vec2(lx * 9.0, float(k))) + 0.07 * vn(vec2(lx * 23.0, float(k) + 5.0));
      float wx = smoothstep(cp.z * 0.5 + 0.04, cp.z * 0.5 - 0.10, abs(lx));
      float rm = smoothstep(lobes + 0.03, lobes - 0.06, dy) * wx;
      // ripples break the image into irregular slivers
      float br = vn(vec2(lx * 5.0 + 3.0 * float(k), dy * 34.0 - TM * TAU * (24.0 / TP)));
      rm *= 0.55 + 0.45 * smoothstep(0.25, 0.65, br);
      vec4 r = vec4(vec3(0.012, 0.022, 0.008) * (AMB + SUNC * 0.2), 1.0) * rm * 0.7;
      c = over(r, c);
    }
    acc = over(acc, c);
  }
  vec2 qs = p + u_par * (0.66 * PK);
  acc = over(acc, stakes(qs, 0.0));
  vec2 qe = p + u_par * (0.6 * PK);
  acc = over(acc, egretAt(qe, 1.0, 0.0));
  acc = over(acc, egretAt(qe, 0.0, 0.0));
  return acc;
}
// ---------------------------------------------------------------- the water
const vec4 WV[7] = vec4[7](
  vec4( 0.24, -0.97, 1.7, 0.0085),
  vec4(-0.38, -0.92, 2.8, 0.0046),
  vec4( 0.58, -0.81, 4.4, 0.0026),
  vec4(-0.12, -0.99, 7.1, 0.0010),
  vec4( 0.80, -0.60, 11.0, 0.00062),
  vec4(-0.62, -0.78, 17.0, 0.00042),
  vec4( 0.31, -0.95, 27.0, 0.00026));
float WT[7];
// one expanding ring at world centre c, age a (s); returns slope
vec2 ring(vec2 W, vec2 c, float a, float fz, float A0) {
  vec2 d = W - c;
  float r = length(d);
  float x = r - 0.38 * a - 0.05;
  float lam = 0.42;
  float fw = smoothstep(1.5, 4.0, lam / max(fz, 1e-5));
  float s = A0 * exp(-a * 0.40) * smoothstep(0.0, 0.2, a) * sin(x * TAU / lam) * exp(-x * x / 0.10) * fw;
  return s * d / max(r, 1e-3);
}
// slope (dh/dx, dh/dz) and unresolved slope variance at world point W; paw = cat's-paw roughness
vec3 waterSlope(vec2 W, vec2 fp, out float paw) {
  vec2 ps = vec2(W.x * 0.040 - TM * (12.0 / TP), W.y * 0.028 + 3.0);
  paw = smoothstep(0.52, 0.84, vnP(ps, 12.0)) * (0.6 + 0.4 * WIND);
  // a wind lane: a long band of ruffled water across the middle distance, wandering
  float zl = 62.0 + 14.0 * wav(1.0 / 144.0, 0.4) + 6.0 * wav(1.0 / 48.0, 1.7);
  float lane = exp(-sq((W.y - zl) / (5.0 + 0.06 * W.y))) * smoothstep(0.30, 0.75, vnP(vec2(W.x * 0.012 - TM * (8.0 / TP), 7.0), 8.0));
  paw = max(paw, lane * (0.55 + 0.45 * WIND));
  float rough = 0.5 + 3.5 * paw;
  vec2 g = vec2(0.0);
  float var = 0.00010 + 0.0014 * paw;
  float z2 = W.y * W.y / CAMH;
  for (int i = 0; i < 7; i++) {
    vec4 wv = WV[i];
    float amp = wv.w * (i >= 3 ? rough : 1.0);
    float lam = TAU / wv.z;
    float fw = smoothstep(3.0, 8.0, lam / max(length(wv.xy * fp), 1e-5));
    float fold = 2.0 * amp * wv.z * wv.z * abs(wv.y) * z2;
    float cap = min(1.0, (i >= 3 ? 1.2 : 2.5) / max(fold, 1e-6));
    var += 0.5 * sq(amp * wv.z) * (1.0 - fw * cap);
    if (fw <= 0.0) continue;
    float ph = wv.z * dot(wv.xy, W) - WT[i];
    g += fw * cap * amp * wv.z * cos(ph) * wv.xy;
  }
  float capR = min(1.0, 0.8 / (0.08 * z2 * 2.0 + 1e-4));
  // the houseboat's wake: a widening V of disturbed water behind her
  float bh = HBXW - W.x - 9.0;           // metres behind her stern
  float ar = abs(W.y - ZB);
  if (bh > -20.0 && bh < 160.0 && ar < 0.40 * max(bh, 0.0) + 5.0) {
    float sb = max(bh, 0.0);
    float arm = ar - 0.354 * sb - 2.0;
    float fade = exp(-sb / 70.0);
    float armM = exp(-sq(arm / (1.2 + 0.05 * sb))) * fade * smoothstep(-20.0, 0.0, bh);
    float inner = smoothstep(0.0, -3.0, arm) * fade * 0.35 * smoothstep(-3.0, 4.0, bh);
    // bow and quarter waves near the hull
    float hullZ = exp(-sq((ar - 2.0) / 1.5)) * smoothstep(-22.0, -2.0, bh) * smoothstep(2.0, -6.0, bh);
    float ph = 1.6 * (sb * 0.4 + ar) - TM * TAU * (300.0 / TP);
    float sz = (armM + 0.5 * hullZ) * 0.05 * cos(ph);
    g.y += sz * capR * sign(W.y - ZB);
    g.x += (armM + hullZ) * 0.03 * sin(ph * 1.3);
    var += (armM * 0.010 + inner * 0.004 + hullZ * 0.012);
  }
  // the canoe: a small bow wave and the rings where the pole goes in
  float cb = W.x - CNXW + 3.3;   // metres behind her (she heads -x)
  float cr = abs(W.y - ZC);
  if (cb > -4.0 && cb < 40.0 && cr < 0.40 * max(cb, 0.0) + 2.0) {
    float sb = max(cb, 0.0);
    float arm = cr - 0.354 * sb - 0.4;
    float armM = exp(-sq(arm / (0.3 + 0.04 * sb))) * exp(-sb / 14.0) * smoothstep(-4.0, 0.0, cb);
    float ph = 7.0 * (sb * 0.4 + cr) - TM * TAU * (500.0 / TP);
    g.y += armM * 0.03 * cos(ph) * sign(W.y - ZC) * capR;
    var += armM * 0.003;
  }
  // pole rings: one per stroke, where the pole was planted
  if (cr < 4.0 && W.y < 30.0) {
    for (int j = 0; j < 2; j++) {
      float age = (PPH + float(j)) * 6.0 - 0.3;
      if (age < 0.0) continue;
      float x0 = CNXW + 2.15 / 1.0 + CNV * age;   // planted beside the stern; the canoe has moved on since
      g += ring(W, vec2(x0, ZC + 0.35), age, fp.y, 0.035);
    }
  }
  // rings where a fish rises: one source per 10 m cell, now and then
  if (W.y < 60.0) {
    vec2 cc = floor(W / 10.0);
    vec4 hr = h42(cc + 13.0);
    float per = hr.z < 0.5 ? 45.0 : 60.0;
    float age = mod(TM + hr.w * per, per);
    if (hr.x < 0.40 && age < 9.0) g += ring(W, (cc + 0.25 + 0.5 * hr.yz) * 10.0, age, fp.y, 0.045);
  }
  // the kingfisher's splash
  {
    float kp = cyc(80.0);
    float age = (kp - 0.86) * 80.0;
    if (age > 0.0 && age < 9.0) g += ring(W, vec2((0.55 * 15.0 / FOC) - 0.6, 15.0 + 0.3), age, fp.y, 0.05);
  }
  return vec3(g, var);
}
vec4 waterLayer(vec2 p) {
  float wl0 = wlOf(p.x);
  if (p.y > wl0 + 0.003) return vec4(0.0);
  float dd = max(wl0 - p.y, 0.0);
  float dw = dWf(dd);
  vec2 q = p + u_par * (dw * PK);
  float wl = wlOf(q.x - u_par.x * (dw - 0.12) * PK);
  float alpha = smoothstep(AA, -AA, q.y - (wl + u_par.y * (dw - 0.12) * PK));
  if (alpha <= 0.0) return vec4(0.0);
  float dy = max(YH - q.y, 0.004);
  float Z = CAMH * FOC / dy;
  vec2 W = vec2(q.x * Z / FOC, Z);
  float fx = Z * PX / FOC, fz = fx * Z / CAMH;
  float paw;
  vec3 sl = waterSlope(W, vec2(fx, fz), paw);
  vec3 V = normalize(vec3(q.x, q.y - YH, FOC));
  vec3 N = normalize(vec3(-sl.x, 1.0, -sl.y));
  float cosv = max(-dot(V, N), 0.02);
  float F = 0.02 + 0.98 * pow(1.0 - cosv, 5.0);
  vec3 R = reflect(V, N);
  R.y = max(R.y, 0.0005);
  vec2 rs = vec2(FOC * R.x / R.z, YH + FOC * R.y / R.z);
  vec2 off = rs - vec2(q.x, 2.0 * YH - q.y);
  // reflections, nearest caster first, each mirrored in its own frame
  vec3 refl = vec3(0.0);
  float T = 1.0;
  // the vallam and its boatman
  {
    vec2 qc = p + u_par * (DCN * PK);
    vec2 m = vec2(qc.x, 2.0 * CNY - qc.y) + off * vec2(0.25, 0.9);
    vec2 l = (m - vec2(CNX, CNY)) / CNS;
    if (l.y > -0.1 && l.y < 5.6 && l.x > -4.0 && l.x < 6.0) {
      vec4 c = canoeRefl(l);
      refl += T * c.rgb; T *= 1.0 - c.a;
    }
  }
  // egrets
  {
    vec2 qe = p + u_par * (0.6 * PK);
    vec4 c = over(egretAt(qe + off * 0.6, 1.0, 1.0), egretAt(qe + off * 0.6, 0.0, 1.0));
    refl += T * c.rgb; T *= 1.0 - c.a;
  }
  // the houseboat (and her smoke)
  if (T > 0.01) {
    vec2 qb = p + u_par * (DHB * PK);
    vec2 m = vec2(qb.x, 2.0 * HBY - qb.y) + off * 0.9;
    vec4 c = houseboat(m, 1.0);
    refl += T * c.rgb; T *= 1.0 - c.a;
  }
  // the far bank, its haze and the sky
  if (T > 0.01) {
    vec2 pb = p + u_par * (0.12 * PK);
    float wlb = wlOf(pb.x);
    vec2 m = vec2(pb.x, 2.0 * wlb - pb.y) + off;
    float hh = max(m.y - wlb, 0.0);
    vec4 hz = vec4(hazeCol(m), 1.0) * sat((exp(-hh / 0.008) * 0.45 + exp(-hh / 0.045) * 0.07) * (0.6 + 0.7 * fwdSun(m)));
    vec4 c = bankL(m, 1.0);
    c = over(c, hz);
    refl += T * c.rgb; T *= 1.0 - c.a;
  }
  if (T > 0.01) refl += T * skyL(vec2(p.x, 2.0 * YH - p.y) + off, 3.2).rgb;
  // body: dark tea-coloured backwater, a little warm light scattered inside it
  vec3 body = vec3(0.016, 0.019, 0.011) * (AMB * 1.4 + SUNC * 0.5) + vec3(0.03, 0.022, 0.008) * exp(-abs(q.x - SUNP.x) / 0.3);
  vec3 col = mix(body, refl, F);
  // roughened patches blur the mirror: what they show drifts towards the average of the sky
  float sheen = sat(sl.z * 450.0 + paw * 0.5);
  vec3 skyAvg = skyBase(vec2(q.x * 0.7 + 0.3 * SUNP.x, YH + 0.05 + 0.6 * (YH - q.y))) * 0.8 + SUNC * 0.5 * exp(-abs(q.x - SUNP.x) / 0.12);
  col = mix(col, mix(refl, skyAvg, 0.45) * F + body * (1.0 - F), sheen * 0.65);
  // sun glitter from ripples too small to resolve
  vec3 L = normalize(vec3(SUNP.x, SUNP.y - YH, FOC));
  vec3 H = normalize(L - V);
  float cb = max(dot(H, N), 1e-3);
  float var = sl.z + 0.00002;
  float cb2 = cb * cb;
  float D = exp(-(1.0 - cb2) / (cb2 * var)) / (PI * var * cb2 * cb2);
  vec3 glit = SUNC * vec3(1.0, 0.9, 0.75) * min(0.0065 * D * F / (4.0 * cosv), 60.0) * T;
  // individual sparkles where the cells are resolved: facets flashing as ripples pass
  vec2 cs = vec2(0.30, 0.75);
  vec2 gcell = W / cs;
  vec2 gi = floor(gcell);
  vec4 gh = h42(gi + 31.0);
  float gres = smoothstep(0.004, 0.010, cs.y / fz * PX);
  float spark = 0.0;
  if (gres > 0.0 && D > 0.05) {
    vec2 gc = (0.25 + 0.5 * gh.xy);
    vec2 dpx = (fract(gcell) - gc) * cs / vec2(fx, fz) * PX;
    float rg = 0.0011 + 0.0007 * gh.z;
    float tw = pow(max(sin(TAU * fract(TM * floor((0.35 + 0.5 * gh.w) * TP) / TP + gh.z)), 0.0), 10.0);
    spark = smoothstep(rg + AA, rg - AA, length(dpx)) * tw * gres * step(0.55, gh.y);
  }
  col += glit * (1.0 + 4.0 * spark);
  col += SUNC * vec3(1.0, 0.85, 0.6) * spark * sat(D * 0.004) * 24.0 * T;
  // aerial perspective near the far shore, matching the haze over the bank
  float hzA = exp(-(wl - q.y) / 0.007) * 0.32 + exp(-(wl - q.y) / 0.04) * 0.06;
  if (hzA > 0.004) col = mix(col, hazeCol(vec2(q.x, wl)), sat(hzA * (0.7 + 0.6 * fwdSun(vec2(q.x, wl)))));
  return vec4(col, 1.0) * alpha;
}
// ---------------------------------------------------------------- leaning palms
// one frond: arched rachis S(t) = C + L (t d + t^2 g), leaflets hanging from both sides
// returns (coverage, shade, t, leaflet hash); shade < 0 on the rachis
vec4 frond(vec2 q, vec2 C, vec2 d, vec2 g, float L, float sd, float fl) {
  vec2 lq = (q - C) / L;
  vec2 ch = d + g;
  float hc = sat(dot(lq, ch) / dot(ch, ch));
  if (length(lq - ch * hc) > 0.30 * length(g) + 0.30 + AA / L) return vec4(0.0);
  float t = bezT(lq, d, g);
  vec2 P = (d + g * t) * t;
  vec2 tg = normalize(d + 2.0 * g * t);
  vec2 nr = vec2(-tg.y, tg.x);
  float e = dot(lq - P, nr) * L;
  float ae = abs(e);
  float side = e < 0.0 ? -1.0 : 1.0;
  float hang = sat(0.5 - 1.3 * side * nr.y);
  float env = pow(max(sin(PI * t), 0.0), 0.5) * smoothstep(0.02, 0.16, t) * (1.0 - 0.25 * t);
  float lmax = L * mix(0.12, 0.27, hang) * env;
  float rw = L * 0.0085 * (1.0 - 0.75 * t);
  float rach = lineAA(ae, rw) * step(t, 0.997) * step(0.001, t);
  if (ae > lmax + AA && rach <= 0.0) return vec4(0.0);
  float spc = L / 60.0;
  float u0 = ae / max(lmax, 1e-5);
  float cotp = mix(1.30, 0.55, hang) * (1.0 + 0.5 * t);
  // leaflets bend under their weight (towards the tip on a falling frond, back towards
  // the crown on a rising one), clump in the wind and fan unevenly
  float gA = -tg.y;
  float s0 = t * L - ae * cotp - ae * ae / L * (1.2 + 2.2 * hang) * (0.4 + 0.9 * gA);
  s0 += spc * 0.9 * (n1(s0 / spc * 0.17 + sd * 7.0 + side * 3.0) - 0.5);
  s0 += spc * 1.9 * u0 * (n1(s0 / spc * 0.45 + sd * 3.0 + side * 9.0) - 0.5);
  s0 += spc * fl * 0.5 * u0 * sin(TAU * fract(TM * floor(900.0 * (0.8 + 0.4 * h11(sd)) + 0.5) / TP) + t * 11.0 + sd * 3.0 + side);
  float kq = floor(s0 / spc);
  float f = s0 / spc - kq;
  float hk = h11(kq * 1.37 + sd * 11.0 + side * 3.1);
  // ragged: varied lengths, torn gaps of several leaflets
  float len = lmax * (0.55 + 0.55 * hk) * step(0.15, h11(floor(kq / 5.0) * 7.1 + sd * 5.0 + side * 2.0));
  float u = ae / max(len, 1e-5);
  float sinp = inversesqrt(1.0 + cotp * cotp);
  float across = spc * sinp;
  // a slender leaflet tapering to a point, some twisted edge-on to us
  float wl = pow(max(1.0 - u, 0.0), 0.75) * (0.35 + 0.65 * smoothstep(0.0, 0.18, u)) * (0.55 + 0.45 * h11(kq * 2.71 + sd + side));
  float hw = across * 0.40 * wl;
  float sharp = lineAA(abs(f - 0.5) * across, hw);
  float filt = smoothstep(0.25, 0.7, AA / across);
  float leaf = mix(sharp, 0.62 * wl, filt) * step(u, 1.0) * step(0.05, hk);
  float a = max(leaf, rach);
  // folded leaflet: the two halves catch the light differently; a fine midrib
  float mid = lineAA(abs(f - 0.5) * across, across * 0.05) * (1.0 - filt) * step(u, 0.95);
  float shade = rach > leaf ? -1.0 : (mix(f > 0.5 ? 1.0 : 0.9, 0.95, filt) * mix(1.0, 0.85, hang) * (0.75 + 0.25 * smoothstep(0.0, 0.5, u)) * (0.62 + 0.55 * hk) + 0.07 * mid);
  return vec4(a, shade, t, hk);
}
// palm k (0 near left, 1 behind it, 2 on the right): trunk P0 -> P1 -> crown
const vec4 PF0[42] = ${palmTable('f0')};
const vec4 PF1[42] = ${palmTable('f1')};
const vec4 PBOX[3] = vec4[3](${palmBox(0)}, ${palmBox(1)}, ${palmBox(2)});   // crown boxes (frond lengths)
const int PMASK[${PMASKS.length}] = int[${PMASKS.length}](${PMASKS.join(', ')});   // fronds per crown cell
float SW1, CW1, SW2, CW2;   // frond sway phases (set in main)
void palmDef(int k, out vec2 P0, out vec2 P1, out vec2 C, out float r0, out float r1, out float L) {
  if (k == 0) { P0 = vec2(-HW - 0.20, -0.10); P1 = vec2(-HW + 0.02, 0.42); C = vec2(-HW + 0.25, 0.855); r0 = 0.030; r1 = 0.017; L = 0.285; }
  else if (k == 1) { P0 = vec2(-HW + 0.14, -0.10); P1 = vec2(-HW + 0.06, 0.50); C = vec2(-HW - 0.05, 0.985); r0 = 0.022; r1 = 0.013; L = 0.235; }
  else { P0 = vec2(HW + 0.22, -0.10); P1 = vec2(HW + 0.06, 0.46); C = vec2(HW - 0.11, 0.935); r0 = 0.027; r1 = 0.016; L = 0.27; }
}
// shaded frond pixel (premultiplied)
vec4 frondCol(vec2 q, vec4 fr, float back, float dead, float fs, float inner, float fi) {
  bool rach = fr.y < 0.0;
  float sh = rach ? 0.6 : fr.y;
  vec3 alb = mix(vec3(0.026, 0.052, 0.010), vec3(0.070, 0.098, 0.017), sat(fr.w * 0.6 + 0.35 * fr.z));
  alb = mix(alb, vec3(0.15, 0.11, 0.04), smoothstep(0.84, 0.97, fr.w) * smoothstep(0.5, 0.9, fr.z));
  if (rach) alb = vec3(0.060, 0.065, 0.025);
  alb = mix(alb, vec3(0.16, 0.095, 0.04), dead);
  sh *= (1.0 - 0.55 * back) * (1.0 - 0.5 * inner);
  vec3 col = alb * (AMB * (0.50 + 0.55 * sh) + vec3(0.45, 0.30, 0.16) * 0.12);
  // light through the leaflets: a yellow-green glow, strongest towards the sun
  col += vec3(0.30, 0.42, 0.05) * SUNC * (0.04 + 1.5 * fs) * (rach ? 0.15 : 0.5 + 0.5 * sh) * (1.0 - 0.6 * back) * (1.0 - dead * 0.5);
  // waxy upper surfaces mirror the bright sky
  col += vec3(0.55, 0.38, 0.30) * 0.06 * sh * (1.0 - back);
  // leaflets catching the sun as they flutter
  if (!rach) col += SUNC * 1.4 * (1.0 - back) * pow(max(sin(TM * TAU * (1300.0 / TP) + fr.w * 60.0 + fi), 0.0), 40.0) * step(0.72, fr.w) * step(0.85, fr.y) * (0.3 + fs);
  return vec4(col, 1.0) * fr.x;
}
vec4 palm(vec2 q, int k) {
  vec2 P0, P1, C; float r0, r1, L;
  palmDef(k, P0, P1, C, r0, r1, L);
  {
    vec2 d0 = (q - C) / L;
    vec4 b0 = PBOX[k] + vec4(-0.08, -0.08, 0.08, 0.08);
    bool nearCrown = d0.x > b0.x && d0.y > b0.y && d0.x < b0.z && d0.y < b0.w;
    vec2 lo = min(min(P0, P1), C) - r0 * 1.5 - 0.02, hi = max(max(P0, P1), C) + r0 * 1.5 + 0.02;
    if (!nearCrown && (q.x < lo.x || q.x > hi.x || q.y > hi.y)) return vec4(0.0);
  }
  float fk = float(k);
  // the breeze: crown sways on two slow periods, the trunk bends with it
  vec2 sw = vec2(0.010 * wav(0.061 + 0.007 * fk, fk * 2.1) + 0.005 * wav(0.137, fk * 4.3 + 1.0) - 0.006 * WIND,
                 0.003 * wav(0.089 + 0.005 * fk, fk * 1.3));
  C += sw;
  P1 += sw * 0.45;
  vec2 dc = (q - C) / L;
  vec4 bx = PBOX[k];
  bool inCrown = dc.x > bx.x && dc.y > bx.y && dc.x < bx.z && dc.y < bx.w;
  // the trunk: a band round its chord, as wide as the bow of the curve
  vec2 ch = normalize(C - P0);
  float bow = 0.5 * abs(ch.x * (P1.y - P0.y) - ch.y * (P1.x - P0.x));
  float dch = ch.x * (q.y - P0.y) - ch.y * (q.x - P0.x);
  bool inTrunk = abs(dch - 0.5 * sign(ch.x * (P1.y - P0.y) - ch.y * (P1.x - P0.x)) * bow) < 0.5 * bow + r0 * 1.3 + AA && q.y < C.y + r1;
  if (!inCrown && !inTrunk) return vec4(0.0);
  vec4 acc = vec4(0.0);
  int mask = 0;
  if (inCrown) {
    vec2 gc = clamp(floor((dc - bx.xy) / (bx.zw - bx.xy) * ${PG}.0), 0.0, ${PG - 1}.0);
    mask = PMASK[k * ${PG * PG} + int(gc.y) * ${PG} + int(gc.x)];
  }
  float rc = length(q - C);
  if (mask == 0 && !inTrunk && rc > 0.09) return acc;
  float fs = -1.0;
  float inner = smoothstep(0.25 * L, 0.0, rc);
  float fl = 0.6 + 0.6 * WIND;
  // front to back: 7 front fronds, the crown's heart, the trunk, 7 back fronds
  for (int i = ZI; i < 16; i++) {
    if (acc.a > 0.996) break;
    if (i == 7) {
      if (inCrown && length(q - C) < 0.09) {
        vec4 hc = vec4(0.0);
        for (int n = 0; n < 7; n++) {
          float fn = float(n);
          vec2 cc = C + vec2(-0.032 + 0.011 * fn + 0.006 * h11(fn + fk * 7.0), -0.022 - 0.016 * h11(fn * 3.1 + fk) - 0.006 * mod(fn, 2.0));
          float rr = 0.0105 + 0.002 * h11(fn + 9.0);
          vec2 l = (q - cc) / rr;
          float ca = smoothstep(1.0 + AA / rr, 1.0 - AA / rr, length(l));
          if (ca > 0.0) {
            vec3 nn = vec3(l, sqrt(max(1.0 - dot(l, l), 0.0)));
            vec3 alb = mix(vec3(0.10, 0.12, 0.022), vec3(0.20, 0.10, 0.03), step(0.6, h11(fn * 5.3 + fk)));
            alb *= 0.85 + 0.3 * vn(l * 3.0 + fn * 7.0);
            vec3 c = alb * (AMB * (0.25 + 0.55 * sat(nn.y * 0.6 + nn.z * 0.6)) + vec3(0.4, 0.25, 0.1) * 0.12 * sat(-nn.y));
            c *= 0.55 + 0.45 * smoothstep(-0.9, 0.3, l.y);   // in the shade of each other and the fronds
            c += alb * SUNC * 4.0 * rimSun(cc, normalize(l + 1e-4)) * smoothstep(0.65, 1.0, length(l));
            c += vec3(0.55, 0.45, 0.40) * 0.05 * pow(sat(dot(nn, normalize(vec3(-0.3, 0.6, 0.75)))), 16.0);
            hc = over(hc, vec4(c, 1.0) * ca);
          }
        }
        float ha = smoothstep(AA, -AA, length((q - C - vec2(0.0, -0.004)) / vec2(1.0, 0.8)) - 0.030);
        hc = over(vec4(vec3(0.045, 0.042, 0.02) * (AMB + SUNC * 0.3 * vn((q - C) * 260.0)), 1.0) * ha, hc);
        acc += (1.0 - acc.a) * hc;
      }
      continue;
    }
    if (i == 8) {
      if (inTrunk) {
        vec2 b1 = 2.0 * (P1 - P0), b2 = P0 - 2.0 * P1 + C;
        float t = bezT(q - P0, b1, b2);
        vec2 pt = P0 + (b1 + b2 * t) * t;
        vec2 tg = normalize(b1 + 2.0 * t * b2);
        vec2 nr = vec2(tg.y, -tg.x);
        float hw = mix(r0, r1, sqrt(t)) * (1.0 + 0.25 * smoothstep(0.06, 0.0, t));
        float sd2 = dot(q - pt, nr);
        float ta = smoothstep(hw + AA, hw - AA, abs(sd2)) * step(t, 0.995);
        if (ta > 0.0) {
          float u = clamp(sd2 / hw, -1.0, 1.0);
          float arc = t * 11.0;   // metres along the trunk, roughly
          // leaf-scar rings, fissures, grey weathered bark, a little moss
          float ring = fract(arc / 0.075 + 0.12 * u * u + 0.15 * vn(vec2(u * 2.5, arc * 3.0)));
          float rres = smoothstep(0.7, 0.25, AA / (0.075 / 11.0 * length(b1 + 2.0 * t * b2)));
          float groove = mix(0.85, smoothstep(0.0, 0.22, ring) * (0.7 + 0.3 * smoothstep(1.0, 0.75, ring)), rres);
          float fis = vn(vec2(u * 7.0 + fk * 3.0, arc * 9.0));
          vec3 alb = mix(vec3(0.11, 0.085, 0.065), vec3(0.20, 0.18, 0.15), smoothstep(0.15, 0.85, t)) * (0.55 + 0.45 * groove) * (0.8 + 0.35 * fis);
          alb = mix(alb, vec3(0.08, 0.10, 0.04), smoothstep(0.62, 0.8, vn(vec2(u * 2.0, arc * 0.9) + 5.0 + fk)) * 0.5 * (1.0 - t));
          vec3 n3 = vec3(nr * u, sqrt(max(1.0 - u * u, 0.0)));
          vec3 c = alb * (AMB * (0.65 + 0.45 * n3.z) + vec3(0.55, 0.35, 0.18) * 0.30 * (1.0 - t));
          float rim = rimSun(pt, nr * sign(u)) * smoothstep(0.55, 1.0, abs(u));
          c += alb * SUNC * 7.0 * rim * (0.6 + 0.4 * groove);
          c *= 1.0 - 0.5 * smoothstep(0.75, 0.98, t);
          acc += (1.0 - acc.a) * vec4(c, 1.0) * ta;
        }
      }
      continue;
    }
    if (!inCrown) continue;
    int jj = i < 7 ? i : i - 2;
    if (((mask >> jj) & 1) == 0) continue;
    int j = k * 14 + jj;
    vec4 f0 = PF0[j];
    vec4 f1 = PF1[j];
    // sway: two global phases shifted per frond (angle-sum identities, no trig per frond)
    float s1 = SW1 * f1.x + CW1 * f1.y;
    float s2 = SW2 * (f1.x * f1.x - f1.y * f1.y) + CW2 * 2.0 * f1.x * f1.y;
    vec2 dd = f0.xy;
    dd = normalize(dd + WIND * (0.05 * s1 + 0.025 * s2) * vec2(-dd.y, dd.x));
    vec2 gv = vec2(-0.10 * WIND, -f0.w);
    float fi = float(j) + fk * 19.0;
    vec4 fr = frond(q, C + dd * (0.04 * L), dd * f0.z, gv * f0.z, L, fi, fl);
    if (fr.x <= 0.0) continue;
    if (fs < 0.0) fs = fwdSun(q);
    acc += (1.0 - acc.a) * frondCol(q, fr, f1.z, f1.w, fs, inner, fi);
  }
  return acc;
}
vec4 palmsLayer(vec2 p) {
  vec2 q = p + u_par * (1.1 * PK);
  if (abs(q.x) < HW - 0.66) return vec4(0.0);
  if (q.x > 0.0) return palm(q, 2);
  vec4 acc = palm(q, 0);
  if (acc.a < 0.996) acc += (1.0 - acc.a) * palm(q, 1);
  return acc;
}
// ---------------------------------------------------------------- motes and sun flare
vec4 motesLayer(vec2 p) {
  vec2 q = p + u_par * (1.3 * PK);
  vec4 acc = vec4(0.0);
  // veiling glare round the sun: bleeds over everything in front
  float r = length((p - SUNP) * vec2(1.0, 1.15));
  if (r < 0.42) {
    float glare = (0.22 * exp(-r / 0.035) + 0.075 * exp(-r / 0.12)) * smoothstep(0.42, 0.25, r);
    acc = vec4(SUNC * vec3(1.6, 1.25, 0.9), 1.0) * sat(glare);
  }
  // faint aperture ghosts along the line through the frame centre
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 gc = vec2(0.0, 0.5) + (SUNP - vec2(0.0, 0.5)) * (-0.45 - 0.55 * fi);
    float gr = 0.020 + 0.022 * fi;
    float gd = length(p - gc) / gr;
    if (gd > 1.0) continue;
    float ga = smoothstep(1.0, 0.85, gd) * (0.6 + 0.4 * smoothstep(0.4, 0.95, gd)) * 0.020;
    vec3 gcol = i == 0 ? vec3(0.9, 1.0, 0.5) : (i == 1 ? vec3(1.0, 0.6, 0.3) : vec3(0.6, 0.5, 1.0));
    acc = over(acc, vec4(gcol * 1.6, 1.0) * ga);
  }
  // motes and tiny insects drifting in the low sun, brighter towards it
  if (q.y > 0.62) return acc;
  float zone = smoothstep(0.62, 0.30, q.y) * (0.25 + 1.6 * fwdSun(q));
  if (zone < 0.03) return acc;
  float tt = cyc(180.0);
  for (int k = 0; k < 2; k++) {
    float cs = k == 0 ? 0.050 : 0.085;
    float per = k == 0 ? 40.0 : 24.0;
    float perY = k == 0 ? 12.0 : 8.0;
    vec2 qq = q - vec2(tt * per * cs, -tt * perY * cs * (k == 0 ? 1.0 : 2.0));
    vec2 ci = floor(qq / cs);
    vec2 cf = fract(qq / cs);
    vec4 h = h42(vec2(mod(ci.x, per), mod(ci.y, perY)) + float(k) * 17.0);
    if (h.z > 0.5) continue;
    // each mote wanders on a small loop and twinkles (one phase, no extra trig)
    float a = TAU * fract(TM * floor((0.11 + 0.1 * h.w) * TP + 0.5) / TP + h.x);
    vec2 pos = 0.5 + (h.xy - 0.5) * 0.5 + 0.14 * vec2(sin(a), cos(a * 1.0 + h.y));
    float d = length(cf - pos) * cs;
    float rad = (k == 0 ? 0.0006 : 0.0011) + 0.0009 * h.w;
    if (d > rad * 6.0 + AA) continue;
    float core = smoothstep(rad + AA, rad - AA, d);
    float glow = exp(-d * d / (rad * rad * 7.0)) * 0.4;
    float tw = 0.55 + 0.45 * abs(fract(a * 0.477 + h.y) * 2.0 - 1.0);
    float al = max(core, glow) * zone * tw * (k == 0 ? 0.7 : 0.55);
    vec3 pc = SUNC * vec3(1.6, 1.4, 1.1) * 1.8;
    acc = over(acc, vec4(pc, 1.0) * sat(al));
  }
  return acc;
}

// ---------------------------------------------------------------- output
vec3 toDisp(vec3 c) {
  c *= 0.92 * VIG;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}
vec4 finish(vec4 v) {
  if (v.a <= 0.0) return vec4(0.0);
  return vec4(toDisp(v.rgb / v.a) * v.a, v.a);
}
vec4 skyLayer(vec2 p) { return skyL(p, 0.0); }
vec4 bankLayer(vec2 p) { return bankL(p + u_par * (0.12 * PK), 0.0); }
vec4 hazeLayer(vec2 p) { return hazeL(p + u_par * (0.2 * PK)); }
vec4 layerLin(int k, vec2 p) {
  if (k == 0) return skyLayer(p);
  if (k == 1) return bankLayer(p);
  if (k == 2) return hazeLayer(p);
  if (k == 3) return waterLayer(p);
  if (k == 4) return boatLayer(p);
  if (k == 5) return hyacinthLayer(p);
  if (k == 6) return canoeLayer(p);
  if (k == 7) return palmsLayer(p);
  return motesLayer(p);
}

void main() {
  TM = mod(u_time, TP);
  ZI = int(min(u_res.x, 0.0));
  PX = 1.0 / u_res.y;
  AA = 0.75 * PX;
  HW = 0.5 * u_res.x / u_res.y;
  vec2 p = (gl_FragCoord.xy - vec2(0.5 * u_res.x, 0.0)) / u_res.y;
  VIG = 1.0 - 0.18 * pow(length((p - vec2(0.0, 0.5)) * vec2(0.62, 1.0)), 2.2);
  WIND = 0.55 + 0.25 * wav(1.0 / 48.0, 0.3) + 0.15 * wav(1.0 / 17.0, 1.9) + 0.05 * wav(1.0 / 6.5, 0.7);
  float ph1 = TAU * cyc(5.3), ph2 = TAU * cyc(2.3);
  SW1 = sin(ph1); CW1 = cos(ph1); SW2 = sin(ph2); CW2 = cos(ph2);
  for (int i = 0; i < 7; i++) {
    float k = WV[i].z;
    float om = sqrt(9.81 * k + 7.3e-5 * k * k * k);
    WT[i] = TAU * fract(floor(om / TAU * TP + 0.5) * TM / TP) + float(i) * 1.9;
  }
  // houseboat: crosses left to right every 240 s, rocking gently
  HBS = FOC / ZB;
  HBY = YH - CAMH * HBS;
  float span = 2.0 * HW + 0.62;
  HBX = -HW - 0.31 + cyc(240.0) * span;
  HBXW = HBX / HBS;
  HBH = 0.035 * wav(1.0 / 6.4, 0.0) + 0.015 * wav(1.0 / 2.9, 1.0);
  HBP = 0.0035 * wav(1.0 / 7.7, 2.0) + 0.0015 * wav(1.0 / 3.6, 0.4);
  HBR = rot(HBP);
  // canoe: poled right to left every 180 s, surging with each 6 s stroke
  CNS = FOC / ZC;
  CNY = YH - CAMH * CNS;
  PPH = cyc(6.0);
  float cspan = 2.0 * HW + 0.95;
  CNX = HW + 0.40 - cyc(180.0) * cspan - 0.010 * sin(TAU * PPH - 1.9);
  CNXW = CNX / CNS;
  CNV = cspan / 180.0 / CNS;
  CNY += 0.012 * CNS * wav(1.0 / 3.0, 0.5);
  poleePose();

  float dith = (h12(gl_FragCoord.xy) + h12(gl_FragCoord.xy + 17.31) - 1.0) / 255.0;
  if (u_layer >= 0.0) {
    vec4 c = finish(layerLin(int(u_layer + 0.5), p));
    fragColor = vec4(c.rgb + dith * c.a, c.a);
    return;
  }
  // front to back with early-out once opaque (identical to back-to-front "over")
  vec4 acc = finish(motesLayer(p));
  acc += (1.0 - acc.a) * finish(palmsLayer(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(canoeLayer(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(hyacinthLayer(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(boatLayer(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(waterLayer(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(hazeLayer(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(bankLayer(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(skyLayer(p));
  fragColor = vec4(acc.rgb / max(acc.a, 1e-4) + dith, 1.0);
}
`,
}
