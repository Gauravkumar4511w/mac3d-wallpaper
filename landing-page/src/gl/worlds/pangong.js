// Pangong Lake — Pangong Tso in Ladakh (~4,250 m), the long brackish lake on
// the Changthang plateau, at midday in a stiff wind:
//   · a deep, thin-air sky, almost navy at the zenith, combed cirrus up high
//     and bright cumulus piling up over the ranges, all drifting downwind;
//   · a far range of snow peaks; low hazy hills where the lake runs out of
//     sight; barren, sharply eroded mountains in ochre, tan, rust, plum and
//     grey — spurs fanning down from the summits, gullies and crags, faint
//     tilted strata, talus cones at the water — with cloud shadows sliding
//     over the slopes and now and then a dust devil on the left headland;
//   · the lake in its famous bands — clear water over stones at the edge,
//     pale turquoise over the shelf, aquamarine at the drop-off, cobalt and
//     ultramarine beyond — with wind ripples, drifting cat's-paws, twinkling
//     sun glints, the ranges mirrored near the far shore and little waves
//     running up a pebble shore (swash, foam lace, wet stones, caustics);
//   · brown-headed gulls wheeling and a skein of bar-headed geese crossing;
//   · two lines of plain five-colour prayer flags tied to a weathered pole,
//     one running down to a cairn by the water, cracking in travelling gusts
//     (frayed hems, loose threads, visible weave, sunlight through the cloth),
//     weathered boulders with lichen and tussocks of dry grass.
//
// The lake and the shore are one ground plane seen from 1.6 m (Z = KW / depth
// below the horizon), so ripples, pebbles and swash share one scale; pebbles
// get a volume-corrected distance so they show their sides. The mountains are
// screen-space relief below crest lines (smooth envelopes with ridged detail),
// with lines radiating along the envelope slope.
//
// Every layer is rendered in linear light, tone-mapped and gamma-encoded on
// its own, so the full scene is exactly the back-to-front "over" composite of
// the isolated layers shown in the exploded view. All motion is folded into
// loops (TP for oscillators, CLOOP for cloud drift, 3600 s for the cloud
// shadows on the ranges), so u_time can grow for days without pops or
// precision loss.

export default {
  id: 'pangong',
  name: 'Pangong Lake',
  tag: 'Ladakh, India',
  accent: '#1c8fd8',
  accent2: '#e2a23a',
  ink: '#0c3c70',
  glow: '#b3ecf5',
  light: true,
  clockColor: '#0e2140',
  stillTime: 420, // geese crossing the far range, a cumulus tower over the snow peaks, flags spread in a gust
  sky: 'linear-gradient(180deg,#3567bd 0%,#4a82c0 8%,#5899d2 20%,#77a5ca 28%,#8f97a6 38%,#9a938f 48%,#5a7cbe 52%,#5189ca 58%,#4f9ac9 62%,#7fcad3 66%,#93bcc7 70%,#8c9fb0 74%,#939499 78%,#9b9690 88%,#646160 100%)',
  // back -> front; index = u_layer value
  layers: [
    { name: 'High-altitude sky', depth: 0 },
    { name: 'Cumulus', depth: 0.05 },
    { name: 'Snow ridges', depth: 0.12 },
    { name: 'Barren mountains', depth: 0.25 },
    { name: 'Pangong Tso', depth: 0.45 },
    { name: 'Gulls and geese', depth: 0.6 },
    { name: 'Pebble shore', depth: 0.85 },
    { name: 'Prayer flags', depth: 1.1 },
    { name: 'Boulders and grass', depth: 1.3 },
  ],
  clockAfter: 3,
  frag: /* glsl */ `
#define TAU 6.2831853
#define TP 600.0
#define CLOOP 2400.0
#define PK 0.030
#define YH 0.478
#define FL 1.2
#define KW 1.92

float TM;   // u_time folded into a 600 s loop; oscillators are quantised to it
float TC;   // u_time folded into the cloud-drift loop
float PX;   // one pixel in scene units (height-relative)
float AA;   // half-width of an anti-aliased edge
float VIG;  // lens vignette (same for every layer, so layers still composite exactly)
int ZI;     // a zero the compiler cannot see: keeps big loops as loops
float SHADE = 1.0;   // cloud-shadow factor on direct sun

// high midday sun, to the right
const vec3 SUNC = vec3(1.0, 0.94, 0.86);
const vec3 LDIR = vec3(0.552, 0.832, -0.050);   // screen frame (z towards the viewer)
const vec3 SUNW = vec3(0.552, 0.832, 0.050);    // ground frame (z away from the viewer)
const vec3 AMB = vec3(0.29, 0.41, 0.70);        // thin-air skylight: blue

float sat(float x) { return clamp(x, 0.0, 1.0); }
float sq(float x) { return x * x; }
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 h22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
vec4 h42(vec2 p) { vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099)); p4 += dot(p4, p4.wzxy + 33.33); return fract((p4.xxyz + p4.yzzw) * p4.zywx); }

// seamless oscillators: frequency snapped to the TP loop
float tph(float f) { return TAU * fract(floor(f * TP + 0.5) / TP * TM); }
float wav(float f, float ph) { return sin(tph(f) + ph); }

float n1(float x) { float i = floor(x), f = fract(x); return mix(h11(i), h11(i + 1.0), f * f * (3.0 - 2.0 * f)); }
float n1P(float x, float per) { float i = floor(x), f = fract(x); return mix(h11(mod(i, per)), h11(mod(i + 1.0, per)), f * f * (3.0 - 2.0 * f)); }
float g1(float x) {
  float i = floor(x), f = fract(x);
  float u = f * f * (3.0 - 2.0 * f);
  return 2.0 * mix((h11(i) * 2.0 - 1.0) * f, (h11(i + 1.0) * 2.0 - 1.0) * (f - 1.0), u);
}
// 1D gradient noise with its derivative
vec2 g1D(float x) {
  float i = floor(x), f = fract(x);
  float u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  float ga = h11(i) * 2.0 - 1.0, gb = h11(i + 1.0) * 2.0 - 1.0;
  float va = ga * f, vb = gb * (f - 1.0);
  return 2.0 * vec2(mix(va, vb, u), ga + (gb - ga) * u + (vb - va) * du);
}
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
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gq(i, f), gq(i + vec2(1.0, 0.0), f - vec2(1.0, 0.0)), u.x),
             mix(gq(i + vec2(0.0, 1.0), f - vec2(0.0, 1.0)), gq(i + 1.0, f - 1.0), u.x), u.y);
}
// gradient noise (optionally periodic in x) with its analytic gradient: (value, d/dx, d/dy)
vec3 gnPD(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  float x0 = mod(i.x, per), x1 = mod(i.x + 1.0, per);
  vec2 ga = h22(vec2(x0, i.y)) * 2.0 - 1.0, gb = h22(vec2(x1, i.y)) * 2.0 - 1.0;
  vec2 gc = h22(vec2(x0, i.y + 1.0)) * 2.0 - 1.0, gd = h22(vec2(x1, i.y + 1.0)) * 2.0 - 1.0;
  float va = dot(ga, f), vb = dot(gb, f - vec2(1.0, 0.0)), vc = dot(gc, f - vec2(0.0, 1.0)), vd = dot(gd, f - 1.0);
  float k = va - vb - vc + vd;
  return vec3(va + u.x * (vb - va) + u.y * (vc - va) + u.x * u.y * k,
              ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd) + du * (vec2(vb - va, vc - va) + u.yx * k));
}
vec3 gnD(vec2 p) { return gnPD(p, 1e6); }
// value-noise fbm in [0,1]; filtered octaves keep the mean
const mat2 RF = mat2(0.80, 0.60, -0.60, 0.80);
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
// ridged 1D sum for crest lines
float ridgeP(float x, float oct) {
  float h = 0.0, a = 0.5, f = 1.0;
  for (int i = 0; i < 11; i++) {
    float w = sat(oct - float(i));
    if (w <= 0.0) break;
    float n = 1.0 - abs(g1(x * f + float(i) * 3.71));
    h += w * a * n * n;
    f *= 2.07; a *= 0.48;
  }
  return h;
}
// ridged 2D relief with its gradient: crags and rills (crests positive)
vec3 ridDk(vec2 p, float oct, float gain) {
  vec3 s = vec3(0.0);
  float a = 0.5, m = 1.0;
  for (int i = 0; i < 7; i++) {
    float w = sat(oct - float(i));
    if (w <= 0.0) break;
    vec3 n = gnD(p);
    float r = 1.0 - abs(n.x) * 1.7;
    float sg = n.x >= 0.0 ? 1.0 : -1.0;
    s.x += w * a * (r * r - 0.42);
    s.yz += w * a * 2.0 * r * (-1.7 * sg) * n.yz * m;
    p = p * 2.03 + vec2(1.7, 9.2);
    m *= 2.03;
    a *= gain;
  }
  return s;
}
// billowy |noise| fbm, periodic in x, with a relief gradient (fine octaves weighted down).
// BLOW = the two largest octaves alone (big lobes and the creases between them).
float BLOW;
vec3 billowD(vec2 p, float per, float oct) {
  float s = 0.0, a = 0.5, gw = 1.0;
  vec2 g = vec2(0.0);
  mat2 J = mat2(1.0);
  BLOW = 0.54;
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    if (fi >= oct) break;
    float w = clamp(oct - fi, 0.0, 1.0);
    vec3 n = gnPD(p, per);
    float sa = sqrt(n.x * n.x + 0.003);
    s += a * mix(0.36, sa * 2.0, w);
    g += (a * w * gw * 2.0 * n.x / sa) * (transpose(J) * n.yz);
    if (i == 0) BLOW = s + 0.25 * 0.36;
    if (i == 1) BLOW = s;
    float sh = (i == 0 || i == 2 || i == 4) ? 0.61 : -0.61;
    p = vec2(2.0 * p.x + sh * p.y, 2.0 * p.y + 5.31);
    J = mat2(2.0, 0.0, sh, 2.0) * J;
    per *= 2.0;
    a *= 0.5;
    gw *= 0.6;
  }
  return vec3(s + a * 0.72, g);
}
vec4 over(vec4 b, vec4 f) { return f + b * (1.0 - f.a); }

// wind gusts running along the shore towards screen-right (0 lull .. 1 gust)
float gustAt(float x) {
  float s = TM * (384.0 / TP);
  float v = 0.62 * n1P(x * 2.2 - s, 384.0) + 0.38 * n1P(x * 5.3 - s * 2.0 + 13.0, 768.0);
  return smoothstep(0.22, 0.82, v);
}

// ---------------------------------------------------------------- sky
vec3 skyCol(vec2 p) {
  float h = max(p.y - YH, 0.0);
  vec3 c = mix(vec3(0.40, 0.56, 0.84), vec3(0.11, 0.29, 0.74), smoothstep(0.0, 0.17, h));
  c = mix(c, vec3(0.020, 0.072, 0.33), smoothstep(0.10, 0.62, h));
  c *= 1.0 + 0.16 * smoothstep(-0.5, 1.2, p.x) * (1.0 - 0.6 * smoothstep(0.0, 0.5, h));
  c = mix(c, vec3(0.64, 0.73, 0.88), 0.38 * exp(-h * 42.0));
  return c;
}
vec4 skyLin(vec2 p) { return vec4(skyCol(p), 1.0); }

// ---------------------------------------------------------------- cumulus
// Each cloud: a wide flat-based body crowned with domes that pile up towards an
// off-centre core, eroded by billowy lobes; billboards on rows that drift with
// the wind. Crisp, very white sunlit tops and blue-grey bases (thin air).
// One row period = 8 cells of 3 cloud units (S screen units each).
float JY, JW;
vec4 cuRow(vec2 p, float y0, float S, float cyc, float seed, float dens, float tall, float haze) {
  JY = 0.0; JW = 0.0;
  float ly = (p.y - y0) / S;
  if (ly < -0.75 || ly > 1.95 + 1.3 * tall) return vec4(0.0);
  float xs = p.x / S - fract(TC / CLOOP * cyc) * 24.0;
  float ci = floor(xs / 3.0);
  float dmin = 9.0, wsum = 0.0;
  vec3 nsum = vec3(0.0);
  for (int k = -1; k <= 1; k++) {   // clouds are under 3.4 units wide either side; outer cells are >= 4.15 away
    float c = ci + float(k);
    float id = mod(c, 8.0) + seed;
    if (h11(id * 7.31) > dens) continue;
    float sz = 0.62 + 0.55 * h11(id * 5.77);
    float cx = c * 3.0 + 1.5 + (h11(id * 3.13) - 0.5) * 0.7;
    float bw = sz * (1.05 + 0.45 * h11(id * 2.3));
    if (abs(xs - cx) > bw + sz * 0.55 * (1.0 + tall) + 0.45) continue;
    float core = (h11(id * 9.71) - 0.5) * 0.8;
    float jy = (h11(id * 4.13) - 0.5) * 0.9;   // clouds sit at different heights
    float lyc = ly - jy;
    if (lyc < -0.35 || lyc > sz * (1.15 + 1.5 * tall) + 0.45) continue;
    float dcell = 9.0;
    for (int j = ZI; j < 8; j++) {
      float fj = float(j);
      vec3 hh = vec3(h11(id * 13.1 + fj * 1.71), h11(id * 17.3 + fj * 2.93), h11(id * 11.9 + fj * 5.37));
      vec2 ce = vec2(cx, 0.22 * sz), rad = vec2(bw, 0.36 * sz);
      if (j > 0) {
        float u = (fj - 4.0) / 3.5 * 0.85 + (hh.y - 0.5) * 0.3;
        float pk = 1.0 - min(abs(u - core), 1.0);
        float rr = sz * (0.17 + 0.25 * hh.x) * (0.8 + 0.5 * pk) * (1.0 + tall * pk * pk);
        ce = vec2(cx + u * bw, 0.22 * sz + 0.36 * sz * sqrt(max(1.0 - u * u, 0.0)) - rr * 0.25 + tall * hh.z * 0.75 * sz * pk * pk);
        rad = vec2(rr);
      }
      vec2 dn = (vec2(xs, ly - jy) - ce) / rad;
      float L = length(dn), m = min(rad.x, rad.y);
      dmin = min(dmin, (L - 1.0) * m);
      dcell = min(dcell, (L - 1.0) * m);
      if (L < 1.0) {
        float qq = 1.0 - L * L;
        float w = qq * qq * (j == 0 ? 0.6 : 1.0 + 2.0 * hh.z);
        nsum += w * normalize(vec3(dn * m / rad * 0.75, sqrt(qq) + 0.25));
        wsum += w;
      }
    }
    float wc = exp(-max(dcell, 0.0) * 10.0) * (1.0 + 4.0 * smoothstep(0.0, -0.3, dcell));
    JY += wc * jy;
    JW += wc;
  }
  if (dmin > 0.35) return vec4(0.0);
  vec3 nrm = normalize(nsum + 0.04 * vec3(0.0, 0.35, 1.0));   // fades to a default outside the domes, no seam
  ly -= JY / max(JW, 1e-6);
  float pxs = PX / S;
  vec2 ev = 0.6 * vec2(cos(TAU * TC / CLOOP), sin(TAU * TC / CLOOP));   // slow boiling
  vec2 np = vec2(xs, ly) * 2.0 + ev + vec2(0.0, seed);
  float oct = clamp(log2(0.3 / (pxs * 2.0)), 1.0, 7.0);
  vec3 bn = billowD(np, 48.0, oct);
  float lower = smoothstep(0.45, -0.5, 0.7 * nrm.y + 0.8 * (ly - 0.30));   // ragged, thin flanks low on the cloud
  float edge = -dmin + mix(0.42, 0.50, lower) * (bn.x - 0.42);
  float soft = max(mix(0.03, 0.12, lower), 1.3 * pxs);
  float a = 1.0 - exp(-max(edge, 0.0) / soft);
  a *= smoothstep(-0.03 - pxs, 0.08 + pxs, ly + 0.07 * (bn.x - 0.4));
  if (a <= 0.002) return vec4(0.0);
  float flt = smoothstep(0.0, 0.3, ly);
  vec3 n = normalize(nrm + vec3(-bn.yz * 0.3 * (0.35 + 0.65 * flt), 0.0));
  float sun = smoothstep(-0.25, 1.0, dot(n, LDIR));
  float ao = mix(0.60, 1.0, smoothstep(0.12, 0.5, BLOW));
  float body = mix(0.38, 1.0, flt) * mix(0.82, 1.0, smoothstep(0.2, 1.1, ly));
  vec3 col = SUNC * 2.7 * sun * ao * body
           + vec3(0.27, 0.37, 0.62) * (0.70 + 0.30 * n.y) * mix(0.72, 1.0, ao) * mix(0.78, 1.0, flt);
  col += SUNC * 0.9 * (1.0 - a) * sun;   // bright, thin rims
  col = mix(col, skyCol(p), haze);
  return vec4(col, 1.0) * a;
}
// thin cirrus combed out by the high winds
vec4 cirrus(vec2 q) {
  if (q.y < 0.70) return vec4(0.0);
  float dr = fract(TC / CLOOP) * 16.0;
  vec2 c = vec2(q.x * 1.4 - dr + 0.35 * q.y, q.y * 9.0);
  float band = smoothstep(0.70, 0.86, q.y) * (0.55 + 0.45 * vnP(vec2(c.x * 0.5, 2.0), 8.0));
  float oct = clamp(log2(0.4 / (PX * 30.0)), 2.0, 6.0);
  float n = 0.0, a = 0.5;
  vec2 s0 = vec2(c.x * 3.0, c.y * 1.2);
  float per = 48.0;
  for (int i = 0; i < 6; i++) {
    float w = sat(oct - float(i));
    if (w <= 0.0) break;
    n += w * a * vnP(s0, per);
    s0 = vec2(s0.x * 2.0, s0.y * 2.6 + 3.1);
    per *= 2.0;
    a *= 0.5;
  }
  float d = smoothstep(0.50, 0.80, n + 0.25 * band - 0.12) * band * 0.40;
  if (d <= 0.0) return vec4(0.0);
  vec3 col = SUNC * 1.9 + vec3(0.28, 0.38, 0.62) * 0.6;
  return vec4(col, 1.0) * d;
}
vec4 cuLin(vec2 p) {
  vec2 q = p + u_par * (0.05 * PK);
  if (q.y < 0.56) return vec4(0.0);
  vec4 acc = cuRow(q, 0.585, 0.115, 1.0, 11.0, 0.80, 1.25, 0.08);
  if (acc.a < 0.999) acc = over(cuRow(q, 0.76, 0.064, 2.0, 31.0, 0.5, 0.35, 0.04), acc);
  if (acc.a < 0.999) acc = over(cuRow(q, 0.905, 0.078, 3.0, 57.0, 0.42, 0.15, 0.0), acc);
  if (acc.a < 0.999) acc = over(cirrus(q), acc);
  return acc;
}

// ---------------------------------------------------------------- mountains
float bump(float x, float x0, float w) { return exp(-sq((x - x0) / w)); }
// crest lines: a smooth envelope where the ranges stand, ridged detail on top
// (scaled by the envelope, so the feet stay low and the summits get jagged)
float envSnow(float x) {
  float e = 0.040 * bump(x, 0.08, 0.32) + 0.03 * bump(x, 0.75, 0.3) + 0.03 * bump(x, -0.6, 0.3);
  e += 0.075 * bump(x, 0.075, 0.075) + 0.055 * bump(x, -0.10, 0.065) + 0.048 * bump(x, -0.27, 0.07)
     + 0.060 * bump(x, 0.26, 0.07) + 0.066 * bump(x, 0.43, 0.08) + 0.045 * bump(x, 0.62, 0.08)
     + 0.040 * bump(x, -0.48, 0.09) + 0.05 * bump(x, 0.88, 0.1) + 0.04 * bump(x, -0.95, 0.1);
  return 0.490 + e;
}
float silSnow(float x, float oct) { float e = envSnow(x); return e + (0.008 + 0.30 * (e - 0.490)) * (ridgeP(x * 9.0 + 3.3, oct) - 0.40); }
// low, hazy hills at the far end of the lake, between the two massifs
float envMid(float x) { return 0.474 + 0.026 * bump(x, 0.02, 0.22) + 0.016 * bump(x, 0.28, 0.14) + 0.012 * bump(x, -0.22, 0.1); }
float silMid(float x, float oct) { return envMid(x) + 0.010 * (ridgeP(x * 12.0 + 8.1, oct) - 0.40); }
float envBack(float x) {
  return 0.462 + 0.26 * bump(x, -0.78, 0.30) + 0.11 * bump(x, -0.40, 0.13) + 0.035 * bump(x, -0.19, 0.08)
       + 0.20 * bump(x, 0.68, 0.24) + 0.07 * bump(x, 0.36, 0.09) + 0.16 * bump(x, 1.10, 0.25);
}
float silBack(float x, float oct) { float e = envBack(x); return e + (0.010 + 0.40 * (e - 0.462)) * (ridgeP(x * 3.6 + 1.1, oct) - 0.40); }
float envFront(float x) {
  float l = sat((-0.21 - x) / 0.72);
  float r = sat((x - 0.45) / 0.55);
  return 0.466 + 0.155 * pow(l, 0.80) + 0.095 * pow(r, 0.85);
}
float silFront(float x, float oct) { float e = envFront(x); return e + (0.006 + 0.30 * (e - 0.466)) * (ridgeP(x * 8.0 + 5.5, oct) - 0.40); }

// strata colours: pal 0 warm ochre/rust massif, 1 tan/plum spurs, 2 grey-brown far range
vec3 strataCol(float v, float w, float pal) {
  vec3 c;
  if (pal < 0.5) {
    c = mix(vec3(0.46, 0.31, 0.15), vec3(0.39, 0.30, 0.19), smoothstep(0.25, 0.40, v));
    c = mix(c, vec3(0.40, 0.18, 0.08), smoothstep(0.52, 0.62, v));
    c = mix(c, vec3(0.50, 0.41, 0.28), smoothstep(0.74, 0.86, v));
    c = mix(c, vec3(0.27, 0.17, 0.14), smoothstep(0.60, 0.90, w) * 0.60);
    c = mix(c, vec3(0.26, 0.24, 0.21), smoothstep(0.32, 0.08, w) * 0.50);
  } else if (pal < 1.5) {
    c = mix(vec3(0.33, 0.24, 0.15), vec3(0.24, 0.16, 0.14), smoothstep(0.30, 0.45, v));
    c = mix(c, vec3(0.25, 0.23, 0.20), smoothstep(0.55, 0.68, v));
    c = mix(c, vec3(0.40, 0.29, 0.16), smoothstep(0.78, 0.90, v));
    c = mix(c, vec3(0.32, 0.15, 0.08), smoothstep(0.6, 0.9, w) * 0.6);
  } else {
    c = mix(vec3(0.20, 0.18, 0.17), vec3(0.25, 0.21, 0.18), smoothstep(0.3, 0.6, v));
    c = mix(c, vec3(0.18, 0.16, 0.17), smoothstep(0.65, 0.85, w) * 0.6);
  }
  return c;
}
vec3 hazeCol(vec2 q) { return vec3(0.46, 0.57, 0.80) + vec3(0.05, 0.04, 0.02) * smoothstep(-0.4, 0.9, q.x); }

// Screen-space mountain face below a crest H. sEnv: slope of the crest
// envelope (spurs radiate down from the summits along it). Relief: broad
// sharp-crested spurs whose facets catch or miss the sun, and gullies, rills
// and crags from ridged noise stretched down the fall line; rock on the crests
// and upper faces, smooth scree below, talus cones at the foot; faint strata.
vec4 mtnShade(vec2 q, float H, float sEnv, float base, float sc, float seed, float haze, float snowL, float pal, float fanK) {
  float d = max(H - q.y, 0.0);
  float rel = sat((q.y - base) / max(H - base, 0.01));
  float xb = q.x + d * clamp(sEnv, -1.4, 1.4) * 0.5 + 0.010 * gn(vec2(q.x * 6.0, q.y * 11.0) * sc + seed);
  float wid = 1.0 / (1.0 + d * 2.5);
  // spurs fanning down from the summits: sharp crests, one side in the sun
  float nx = 0.0, S = 0.0;
  float spk = pal > 1.5 ? 0.55 : 1.0;
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    float f = (i == 0 ? 8.0 : 21.0) * sc * wid;
    vec2 a = g1D(xb * f + seed * 3.1 + fi * 7.7);
    float r = 1.0 - abs(a.x);
    float k = (i == 0 ? 0.34 : 0.20) * spk;
    nx += k * (a.x >= 0.0 ? 1.0 : -1.0) * a.y * 0.5;
    S += (i == 0 ? 0.62 : 0.38) * r;
  }
  nx *= smoothstep(0.0, 0.015, d);
  // crags, gullies and rills: ridged noise drawn out a little down the fall line
  float go = clamp(log2(0.45 / (42.0 * sc * PX)), 1.0, 6.5);
  vec3 G = ridDk(vec2(xb * 42.0, q.y * 24.0) * sc + seed * 7.0, go, 0.45);
  float F = sat(0.65 * S + 0.35 * (G.x * 1.4 + 0.55));
  float rock = smoothstep(0.42, 0.85, rel + 0.45 * (S - 0.55) + 0.45 * G.x);
  float topw = 1.0 - smoothstep(0.0, 0.03, d);
  float kr = 0.11 * smoothstep(0.0, 0.01, d) * (0.6 + 0.4 * rock) * (pal > 1.5 ? 1.6 : 1.0);
  float sb = q.y + 0.28 * q.x * (seed > 5.0 ? -1.0 : 1.0) + 0.020 * gn(vec2(q.x * 4.0, q.y * 2.0) * sc + seed) + 0.006 * G.x;
  float lw = sat(0.30 / (90.0 * sc * PX) - 1.0);
  vec3 N = normalize(vec3(nx - G.y * kr - clamp(sEnv, -2.0, 2.0) * 0.55 * topw, mix(0.56, 0.30, rel) - G.z * kr * 0.57, 0.90));
  // talus cones fanning out of the gullies at the foot
  float fanTop = base - 1.0, apexY = base, fxc = 0.0;
  float fF = 7.0 * sc;
  float cx0 = floor(q.x * fF);
  for (int i = -1; i <= 1; i++) {
    float c = cx0 + float(i);
    vec2 hh = h22(vec2(c, seed));
    float xc = (c + 0.5 + 0.40 * (hh.x - 0.5)) / fF;
    float ht = (0.004 + 0.011 * hh.y) * fanK;
    float tp = base + ht - sq(abs(q.x - xc) * 4.0) * 0.08 - abs(q.x - xc) * 0.12;
    if (tp > fanTop) { fanTop = tp; apexY = base + ht; fxc = xc; }
  }
  float fan = smoothstep(fanTop + 0.003, fanTop - 0.003, q.y) * step(0.0005, fanK);
  // albedo
  float v = 0.62 * n1(sb * 34.0 * sc + seed) + 0.38 * mix(0.5, n1(sb * 105.0 * sc + seed * 2.0), lw);
  float zone = vn(vec2(q.x * 2.4, q.y * 4.5) * sc + seed * 1.7);
  float zone2 = vn(vec2(q.x * 9.0, q.y * 14.0) * sc + seed * 2.9);
  vec3 alb = mix(strataCol(v, zone, pal), strataCol(0.3, zone, pal), pal > 0.5 ? 0.6 : 0.35) * (0.86 + 0.28 * zone2);
  vec3 scr = mix(alb, vec3(0.44, 0.36, 0.26), 0.45) * (1.08 - 0.18 * F);
  alb = mix(scr, alb * 0.78 * (0.78 + 0.34 * sat(G.x * 1.5 + 0.5)), rock);
  float vw = sat(0.3 / (300.0 * sc * PX) - 1.0);
  alb *= 1.0 - 0.18 * vw * rock * smoothstep(0.60, 0.88, vn(vec2(xb * 300.0, q.y * 40.0) * sc + seed)) * smoothstep(0.4, 0.8, F);   // varnish streaks
  float gw = sat(0.3 / (520.0 * sc * PX) - 1.0);
  alb *= 1.0 + 0.16 * gw * (vn(vec2(xb * 520.0, q.y * 440.0) * sc) - 0.5);   // grit
  // scree fans: a little lighter, radial runnels from the apex
  if (fan > 0.0) {
    float ang = (q.x - fxc) / max(apexY - q.y, 0.002);
    float rw = sat(0.3 / (500.0 * sc * PX) - 1.0);
    float run = mix(0.5, vn(vec2(ang * 22.0 + seed, (apexY - q.y) * 260.0 * sc)), rw);
    vec3 sf = mix(scr, vec3(0.48, 0.41, 0.31), 0.25) * (0.88 + 0.24 * run);
    vec3 Nf = normalize(vec3(clamp((q.x - fxc) / max(apexY - q.y, 0.002) * 0.4, -0.3, 0.3) + (run - 0.5) * 0.25, 0.62, 0.74));
    alb = mix(alb, sf, fan);
    N = normalize(mix(N, Nf, fan));
  }
  // snow: lies on the gentler upper slopes and in couloirs; rock ribs and steep faces stay bare
  float sn = 0.0;
  if (snowL < 0.6) {
    sn = smoothstep(snowL - 0.010, snowL + 0.008, q.y + 0.03 * (N.y - 0.45) - 0.018 * (F - 0.5) + 0.006 * gn(q * 60.0 + seed));
    sn *= 1.0 - 0.92 * smoothstep(0.58, 0.80, F) * smoothstep(0.25, 0.70, abs(N.x));
    alb = mix(alb, vec3(0.86, 0.89, 0.94), sn);
  } else if (snowL < 1.0) {
    sn = smoothstep(snowL - 0.006, snowL + 0.006, q.y + 0.022 * (0.5 - F) + 0.004 * gn(q * 90.0 + seed));
    sn *= smoothstep(1.5, 0.6, abs(N.x) / max(N.z, 0.2)) * smoothstep(0.85, 0.55, F + 0.25 * rock - 0.1);
    alb = mix(alb, vec3(0.86, 0.89, 0.94), sn);
  }
  // cloud shadows sliding over the slopes (with the wind, to screen-right)
  float cs = sc > 1.5 ? 1.8 : 1.0;   // far ranges: the same clouds cast smaller patches
  vec2 cq = vec2(q.x * 2.4 * cs - mod(u_time, 3600.0) * (32.0 / 3600.0) * cs, q.y * 7.0 * cs + seed);
  float csd = vnP(cq, 32.0) * 0.75 + vnP(cq * 2.0 + 5.0, 64.0) * 0.25;
  SHADE = 1.0 - 0.72 * smoothstep(0.54, 0.64, csd);
  float dl = dot(N, LDIR);
  float dif = smoothstep(-0.03, 0.10, dl) * max(dl, 0.0) * 1.1;
  float occ = 0.45 + 0.55 * sat(F * 1.4 + 0.10);
  vec3 c = alb * (SUNC * 2.45 * dif * SHADE * mix(1.0, occ, 0.5) + AMB * 0.35 * occ * (0.55 + 0.45 * N.y));
  c = mix(c, hazeCol(q), haze + 0.04 * smoothstep(base + 0.02, base, q.y));
  return vec4(c, 1.0);
}

vec4 snowLin(vec2 p) {
  vec2 q = p + u_par * (0.12 * PK);
  if (q.y > 0.66 || q.y < 0.43) return vec4(0.0);
  float oct = clamp(log2(0.4 / (6.5 * PX)), 3.0, 10.0);
  float H = silSnow(q.x, oct);
  float a = smoothstep(AA, -AA, q.y - H);
  if (a <= 0.0) return vec4(0.0);
  float sEnv = (envSnow(q.x + 0.006) - envSnow(q.x - 0.006)) / 0.012;
  return mtnShade(q, H, sEnv, 0.478, 1.8, 3.0, 0.28, 0.522, 2.0, 0.0) * a;
}

// a dust devil wandering over the lower slopes of the left headland now and then
vec4 dustDevil(vec2 q) {
  float ph = fract(TM / 300.0);
  float vis = smoothstep(0.02, 0.10, ph) * smoothstep(0.56, 0.42, ph);
  if (vis <= 0.0) return vec4(0.0);
  float yb = 0.4805 + 0.004 * ph;
  float hgt = 0.050;
  float t = (q.y - yb) / hgt;
  if (t < -0.1 || t > 1.25) return vec4(0.0);
  float xc0 = -0.47 + 0.11 * ph;
  float xc = xc0 + 0.0035 * t * sin(t * 5.0 + TM * 1.7) + 0.002 * t * t * sin(TM * 0.6);
  float w = 0.0016 + 0.0075 * t * t + 0.0010 * t;
  float dx = (q.x - xc) / w;
  if (abs(dx) > 3.0) return vec4(0.0);
  float sw = vn(vec2(dx * 1.6 + t * 9.0 - TM * 4.0, t * 16.0 - TM * 2.5));
  float dens = exp(-dx * dx * 0.8) * (0.30 + 0.70 * sw) * smoothstep(1.2, 0.55, t) * smoothstep(-0.1, 0.06, t) * vis;
  dens += exp(-sq(t / 0.12)) * exp(-dx * dx * 0.12) * 0.35 * vis;   // dust skirt at the foot
  dens = sat(dens * 0.42);
  vec3 col = vec3(0.50, 0.40, 0.28) * (SUNC * 1.5 * (0.60 + 0.40 * sat(dx * 0.5 + 0.5)) + AMB * 0.50);
  col = mix(col, hazeCol(q), 0.12);
  return vec4(col, 1.0) * dens;
}

vec4 mtnLin(vec2 p) {
  vec2 q = p + u_par * (0.25 * PK);
  if (q.y > 0.82 || q.y < 0.45) return vec4(0.0);
  float oq = clamp(log2(0.4 / (8.0 * PX)), 3.0, 10.0);
  vec4 acc = vec4(0.0);
  // nearer spurs running down to the water
  float Hf = silFront(q.x, oq);
  if (q.y < Hf + AA) {
    float af = smoothstep(AA, -AA, q.y - Hf);
    float s = (envFront(q.x + 0.006) - envFront(q.x - 0.006)) / 0.012;
    acc = mtnShade(q, Hf, s, 0.4755, 1.3, 9.0, 0.0, 2.0, 1.0, 1.0) * af;
    acc.rgb *= vec3(0.82, 0.78, 0.74);
    acc = over(acc, dustDevil(q) * af);
  }
  if (acc.a < 0.999) {
    float oc = clamp(log2(0.4 / (3.6 * PX)), 3.0, 10.0);
    float Hb = silBack(q.x, oc);
    float ab = smoothstep(AA, -AA, q.y - Hb);
    if (ab > 0.0) {
      float s = (envBack(q.x + 0.006) - envBack(q.x - 0.006)) / 0.012;
      acc = over(mtnShade(q, Hb, s, 0.4765, 1.0, 2.0, 0.075, 0.705, 0.0, 0.8) * ab, acc);
    }
  }
  if (acc.a < 0.999 && q.y < 0.52) {
    float om = clamp(log2(0.4 / (12.0 * PX)), 3.0, 10.0);
    float Hm = silMid(q.x, om);
    float am = smoothstep(AA, -AA, q.y - Hm);
    if (am > 0.0) {
      float s = (envMid(q.x + 0.006) - envMid(q.x - 0.006)) / 0.012;
      acc = over(mtnShade(q, Hm, s, 0.477, 2.2, 13.0, 0.30, 2.0, 1.0, 0.5) * am, acc);
    }
  }
  return acc;
}

// ---------------------------------------------------------------- the lake
vec3 pebAlb(float h) {
  if (h < 0.30) return vec3(0.31, 0.30, 0.28);      // grey granite
  if (h < 0.46) return vec3(0.42, 0.41, 0.38);      // pale grey
  if (h < 0.53) return vec3(0.56, 0.55, 0.51);      // quartz
  if (h < 0.63) return vec3(0.35, 0.25, 0.18);      // rust-brown
  if (h < 0.72) return vec3(0.25, 0.21, 0.21);      // plum-grey
  if (h < 0.82) return vec3(0.26, 0.27, 0.23);      // green-grey
  if (h < 0.91) return vec3(0.12, 0.12, 0.12);      // basalt
  return vec3(0.44, 0.37, 0.27);                    // buff sandstone
}
// ground plane: Z = KW / (YH - y) metres away, X = x * Z / FL metres across
float shoreZ(float x) {
  return 7.6 + 0.9 * sin(x * 2.3 + 0.5) + 0.35 * g1(x * 6.0 + 2.0) + 0.12 * g1(x * 17.0) + 13.0 * sq(smoothstep(0.30, 1.25, x));
}
// slow cloud shadows on the ground (g in metres), filtered with distance
float groundShadow(vec2 g, float fz) {
  float d = TM * (16.0 / TP);
  float n = vnP(vec2(g.x * 0.0045 - d, g.y * 0.0060), 16.0);
  float s = smoothstep(0.50, 0.72, n);
  s = mix(s, 0.22, sat(fz * 0.006 * 2.0 - 0.3));
  return 1.0 - 0.5 * s;
}
// what the water mirrors: sky above, the ranges near the horizon (cheap silhouettes)
float RHS, RHB;   // mirrored crest heights at this pixel (set once by reflSetup)
float RW = 0.003; // softness of the mirrored skylines (wider where ripples blur them)
void reflSetup(float x) { RHS = envSnow(x) + 0.006; RHB = max(envBack(x), envFront(x)); }
vec3 reflCol(float x, float y) {
  vec3 c = skyCol(vec2(x, y));
  float hs = RHS, hb = RHB;
  float ms = smoothstep(hs + RW, hs - RW, y);
  vec3 snc = mix(vec3(0.36, 0.42, 0.56), vec3(0.78, 0.83, 0.92), smoothstep(0.508, 0.535, y));
  c = mix(c, snc, ms);
  float mb = smoothstep(hb + RW, hb - RW, y);
  vec3 bc = mix(vec3(0.10, 0.09, 0.09), vec3(0.24, 0.19, 0.15), sat((y - 0.477) / 0.12)) * (0.8 + 0.4 * n1(x * 30.0 + 3.0));
  return mix(c, mix(bc, c, 0.20), mb);
}
// wind ripples: directional deep-water waves spread about the wind, filtered by
// the pixel footprint (fx across, fz along the view), plus irregular chop.
// Returns the surface slope and (in RGH) the roughness that was filtered away.
float RGH;
vec2 waveSl(vec2 g, float fx, float fz, float rough) {
  vec2 s = vec2(0.0);
  RGH = 0.0;
  // a static warp bends the crests so they never line up into stripes
  float ww = smoothstep(1.2, 0.5, max(fx, fz));
  g += ww * 1.0 * vec2(gn(g * 0.25 + 3.0), gn(g * 0.25 + 11.0));
  for (int i = ZI; i < 9; i++) {
    float fi = float(i);
    float lam = 3.2 * pow(0.68, fi);
    float ang = -0.50 + 0.95 * (h11(fi * 7.3 + 1.0) - 0.5);
    vec2 dir = vec2(cos(ang), sin(ang));
    float fp = length(dir * vec2(fx, fz));
    float amp = (0.040 + 0.022 * h11(fi * 5.1)) * (fi > 3.0 ? rough : 1.0);
    float w = smoothstep(2.6, 6.0, lam / fp);
    RGH += amp * (1.0 - w);
    if (w <= 0.0) continue;
    float k = TAU / lam;
    float ph = k * dot(dir, g) - tph(1.25 / sqrt(lam)) + h11(fi * 3.1) * TAU;
    s += dir * (amp * w * cos(ph));
  }
  // irregular chop drifting downwind
  float cw = smoothstep(2.4, 5.0, 0.8 / max(fx, fz));
  if (cw > 0.0) {
    vec3 n = gnPD(vec2(g.x * 1.3 - TM * (96.0 / TP), g.y * 1.5), 96.0);
    s += n.yz * 0.085 * cw * rough;
    float cw2 = smoothstep(2.4, 5.0, 0.3 / max(fx, fz));
    if (cw2 > 0.0) {
      vec3 n2 = gnPD(vec2(g.x * 3.4 - TM * (384.0 / TP), g.y * 3.8 + 9.0), 384.0);
      s += n2.yz * 0.045 * cw2 * rough;
    }
    RGH += 0.045 * (1.0 - cw2) * rough;
  }
  RGH += 0.085 * (1.0 - cw) * rough;
  return s;
}
vec3 waterBody(float zo, vec2 g, float fz) {
  float w = 2.6 * (vn(g * vec2(0.07, 0.10) + 4.0) - 0.5) + 1.0 * (vn(g * 0.35) - 0.5) * smoothstep(1.2, 0.5, fz);
  float z = zo + w;
  vec3 c = vec3(0.17, 0.42, 0.36);                                   // clear water over stones
  c = mix(c, vec3(0.13, 0.54, 0.56), smoothstep(0.6, 2.6, z));       // pale turquoise over the shelf
  c = mix(c, vec3(0.045, 0.36, 0.55), smoothstep(4.5, 7.5, z));      // aquamarine at the drop-off
  c = mix(c, vec3(0.012, 0.11, 0.40), smoothstep(7.0, 12.0, z));     // cobalt
  c = mix(c, vec3(0.005, 0.045, 0.24), smoothstep(13.0, 45.0, z));   // deep ultramarine
  return c;
}
float caustic(vec2 g) {
  vec2 p = g * 3.2;
  float t1 = tph(0.31), t2 = tph(0.23);
  vec2 w = p + 0.65 * vec2(sin(p.y * 1.3 + t1), sin(p.x * 1.1 - t2));
  w += 0.40 * vec2(sin(w.y * 2.1 - t2), sin(w.x * 1.9 + t1));
  float v = sin(w.x * 2.0) * sin(w.y * 2.0);
  return pow(1.0 - abs(v), 7.0);
}
// sun glints: twinkling sparkles on wave facets tilted towards the sun
vec3 glints(vec2 q, float Z, vec3 n, float cp) {
  vec3 acc = vec3(0.0);
  float lz = log(Z);
  float fac = sat(0.25 + 3.0 * (n.x * 0.75 - n.z * 0.55));
  float lobe = smoothstep(-0.7, 0.6, q.x) * (0.35 + 0.65 * smoothstep(60.0, 12.0, Z));
  for (int k = 0; k < 2; k++) {
    float fk = float(k);
    float rowk = k == 0 ? 0.050 : 0.12;
    float colk = k == 0 ? 0.30 : 0.80;
    float rr = lz / rowk + fk * 0.37;
    float ri = floor(rr);
    float Zr = exp((ri + 0.5 - fk * 0.37) * rowk);
    float cw = colk * FL / Zr;
    float off = h11(ri + fk * 31.0) * 17.0;
    float u = q.x / cw + off;
    float ui = floor(u);
    vec4 h = h42(vec2(ui, ri) + fk * 57.0);
    float prob = (k == 0 ? 0.14 : 0.10) * lobe * (0.35 + 1.3 * cp);
    if (h.z > prob) continue;
    float gx = (ui + 0.2 + 0.6 * h.x - off) * cw;
    float gz = exp((ri + 0.15 + 0.7 * h.y - fk * 0.37) * rowk);
    float gy = YH - KW / gz;
    vec2 dp = (q - vec2(gx, gy)) / PX;
    float f = 0.5 + 1.8 * h.w;
    float tw = fract(TM * floor(f * TP + 0.5) / TP + h.x * 7.0);
    float pulse = sq(sat(1.0 - abs(tw - 0.5) / 0.09));
    if (pulse <= 0.0) continue;
    float rt = (k == 0 ? 0.012 : 0.022) * FL / gz / PX;   // true glint radius in pixels
    float rp = max(0.7, rt);
    float g = exp(-dot(dp, dp) / (rp * rp));
    g += 0.18 * exp(-abs(dp.x) / (rp * 3.0)) * exp(-dp.y * dp.y / (rp * rp * 0.2));
    acc += SUNC * (k == 0 ? 16.0 : 22.0) * pulse * g * fac * min(1.0, sq(rt / 0.7));   // sub-pixel glints keep their energy, not their size
  }
  return acc;
}
vec4 lakeLin(vec2 p) {
  vec2 q = p + u_par * (0.45 * PK);
  float top = YH - 0.0010;
  if (q.y > top + AA) return vec4(0.0);
  float a = smoothstep(AA, -AA, q.y - top);
  float D = max(YH - q.y, 0.0004);
  float Z = KW / D;
  float X = q.x * Z / FL;
  vec2 g = vec2(X, Z);
  float fx = PX * Z / FL, fz = PX * Z * Z / KW;
  float zw = shoreZ(q.x);
  float zo = Z - zw;
  if (zo < -2.2) return vec4(0.0);
  a *= smoothstep(-2.2, -1.6, zo);
  SHADE = groundShadow(g, fz);
  // cat's-paws: gust patches drifting downwind, rougher and darker
  float cpn = vnP(vec2(X * 0.05 - TM * (96.0 / TP), Z * 0.07), 96.0) * 0.65 + vnP(vec2(X * 0.13 - TM * (192.0 / TP), Z * 0.19 + 7.0), 192.0) * 0.35;
  float cp = smoothstep(0.50, 0.78, cpn);
  cp = mix(cp, 0.22, sat(max(fx * 0.05, fz * 0.07) * 4.0 - 0.3));
  vec2 sl = waveSl(g, fx, fz, 1.0 + 1.9 * cp);
  // little waves running in to the shore
  if (zo < 9.0) {
    float ps = zo / 1.9 + fract(TM * (130.0 / TP)) + q.x * 1.1 + 0.6 * n1(q.x * 2.5);
    float cr = 0.5 + 0.5 * cos(TAU * ps);
    float env = exp(-max(zo, 0.0) / 3.5) * smoothstep(1.0, 4.0, 1.9 / fz);
    sl.y += env * 0.22 * 3.0 * cr * cr * sin(TAU * ps) * (TAU / 1.9) * 0.08;
  }
  vec3 n = normalize(vec3(-sl.x, 1.0, -sl.y));
  vec3 rd = normalize(vec3(q.x, q.y - YH, FL));
  vec3 r = reflect(rd, n);
  float rz = max(r.z, 0.05);
  float ry = YH + FL * max(r.y, 0.0005) / rz;
  float rx = q.x + FL * r.x / rz;
  float spread = RGH * 0.7;
  reflSetup(rx);
  RW = 0.006 + spread * 1.5 + 0.10 * D;
  vec3 refl = 0.5 * reflCol(rx, ry + spread * 0.4) + 0.3 * reflCol(rx, ry + spread * 1.3) + 0.2 * reflCol(rx, ry + spread * 2.6);
  float cosi = sat(dot(-rd, n));
  float fres = 0.02 + 0.98 * pow(1.0 - cosi, 5.0);
  fres = mix(fres, min(fres, 0.30 + 0.45 * smoothstep(0.03, 0.004, D)), 0.85);   // wind-roughened: grazing glare is spread out
  vec3 lit = SUNC * 1.55 * SHADE + AMB * 0.55;
  vec3 body = waterBody(zo, g, fz) * lit * (1.0 - 0.30 * cp);
  // clear shallows: the stony bottom under refracting ripples, caustics dancing on it
  if (zo < 4.0) {
    vec2 gb = g + sl * (0.10 + 0.05 * max(zo, 0.0));
    float pw = smoothstep(1.2, 0.4, max(fx, fz) / 0.05);
    vec3 bot = vec3(0.28, 0.26, 0.23) * (0.80 + 0.25 * vn(gb * vec2(4.0, 3.0)) + 0.2 * pw * (vn(gb * 13.0) - 0.5));
    float cs = caustic(gb) * smoothstep(1.5, 0.5, max(fx, fz) * 3.2);
    float dep = 0.004 + 0.07 * max(zo, 0.0);
    vec3 att = exp(-vec3(1.6, 0.45, 0.32) * dep * 2.2);
    vec3 bc = bot * (SUNC * 1.55 * SHADE * (0.75 + 1.5 * cs) + AMB * 0.55) * att + body * (1.0 - att);
    body = mix(bc, body, smoothstep(0.8, 4.0, zo));
  }
  vec3 c = body * (1.0 - fres) + refl * fres;
  c += glints(q, Z, n, cp) * SHADE;
  // the far shore: a thin bright line where the scree meets the water
  c += vec3(0.35, 0.32, 0.28) * exp(-sq((top - q.y) / (1.6 * PX + 0.0004))) * 0.6;
  return vec4(c, 1.0) * a;
}

// ---------------------------------------------------------------- gulls and geese
float segT(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}
// a bird in units of its half-span: bent wings (flap -1..1), body, tail; outputs a wingtip mask
float TIPM;
float birdD(vec2 g, float flap, float neck) {
  vec2 a = vec2(abs(g.x), g.y);
  vec2 w = vec2(0.40, 0.08 + 0.26 * flap);
  vec2 tip = vec2(1.0, -0.05 + 0.62 * flap);
  float d1 = segT(a, vec2(0.0, 0.0), w, 0.085, 0.060);
  float d2 = segT(a, w, tip, 0.060, 0.010);
  TIPM = smoothstep(0.62, 0.80, a.x) * step(d2, d1 + 0.02);
  float d = min(d1, d2);
  d = min(d, segT(g, vec2(0.0, 0.16 + 0.22 * neck), vec2(0.0, -0.22), 0.045 + 0.01 * neck, 0.030));
  return d;
}
// a goose seen from the side (units of its half-span, flying towards +x):
// long body, outstretched neck and head, the near wing beating up and down
float gooseD(vec2 g, float flap) {
  float d = segT(g, vec2(-0.42, 0.0), vec2(0.22, 0.02), 0.085, 0.07);
  d = min(d, segT(g, vec2(0.22, 0.03), vec2(0.66, 0.07), 0.034, 0.028));
  d = min(d, length(g - vec2(0.72, 0.075)) - 0.055);
  d = min(d, segT(g, vec2(0.76, 0.07), vec2(0.86, 0.06), 0.022, 0.012));                       // bill
  vec2 wb = vec2(-0.02, 0.03), wt = vec2(-0.22 - 0.10 * abs(flap), 0.95 * flap);
  float dw = segT(g, wb, mix(wb, wt, 0.5) + vec2(0.06, 0.0), 0.10, 0.07);
  dw = min(dw, segT(g, mix(wb, wt, 0.5) + vec2(0.06, 0.0), wt, 0.07, 0.015));
  TIPM = smoothstep(0.55, 0.9, dot(g - wb, wt - wb) / dot(wt - wb, wt - wb)) * step(dw, d);
  d = min(d, dw);
  d = min(d, segT(g, vec2(-0.40, 0.0), vec2(-0.56, 0.03), 0.05, 0.02));                         // tail
  return d;
}
vec4 birdsLin(vec2 p) {
  vec2 q = p + u_par * (0.6 * PK);
  if (q.y < 0.24 || q.y > 0.80) return vec4(0.0);
  vec4 acc = vec4(0.0);
  // brown-headed gulls wheeling over the water: flap, then glide
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 c = vec2(-0.10 + 0.42 * fi - 0.30 * float(i == 2), 0.40 + 0.06 * fi)
           + vec2(0.20 * wav(0.0085 + 0.0021 * fi, fi * 2.1) + 0.07 * wav(0.031, fi * 4.0), 0.055 * wav(0.0127 + 0.0017 * fi, fi * 1.3) + 0.018 * wav(0.047, fi));
    float span = 0.022 + 0.008 * fi - 0.007 * float(i == 2);
    vec2 gg = (q - c) / span;
    if (dot(gg, gg) > 2.2) continue;
    float vx = cos(tph(0.0085 + 0.0021 * fi) + fi * 2.1);
    float bank = 0.25 * vx * wav(0.0127, fi);
    gg = mat2(cos(bank), sin(bank), -sin(bank), cos(bank)) * gg;
    float flapOn = smoothstep(-0.2, 0.3, wav(0.11 + 0.03 * fi, fi * 3.0));
    float flap = mix(0.12, sin(tph(3.1 + 0.4 * fi) + fi), flapOn);
    float d = birdD(gg, flap, 0.0);
    float m = smoothstep(PX / span, -PX / span, d);
    if (m <= 0.0) continue;
    float tip = TIPM;
    float under = sat(0.5 - 0.6 * flap);
    vec3 wc = mix(vec3(0.80, 0.81, 0.82), vec3(0.62, 0.64, 0.68), under) * (SUNC * 1.9 * (0.6 + 0.4 * (1.0 - under)) + AMB * 0.6);
    vec3 col = mix(wc, vec3(0.03, 0.03, 0.035), tip * 0.9);
    float head = smoothstep(0.10, 0.04, length(gg - vec2(0.0, 0.15)));
    col = mix(col, vec3(0.10, 0.07, 0.05) * (SUNC + AMB * 0.4), head * 0.85);
    acc = over(acc, vec4(col, 1.0) * m);
  }
  // a skein of bar-headed geese crossing high over the far shore every few minutes
  float ph = fract(TM / 200.0);
  if (ph < 0.42) {
    float tt = ph / 0.42;
    vec2 lead = vec2(mix(1.15, -1.15, tt), 0.585 + 0.03 * sin(tt * 3.0));
    for (int j = 0; j < 7; j++) {
      float fj = float(j);
      float side = mod(fj, 2.0) * 2.0 - 1.0;
      float rank = floor((fj + 1.0) * 0.5);
      vec2 c = lead + vec2(0.034 * rank, -0.010 * rank * side - 0.003 * rank) + 0.002 * vec2(wav(0.21 + 0.03 * fj, fj), wav(0.17 + 0.02 * fj, fj * 2.0));
      float span = 0.0125;
      vec2 gg = (q - c) / span;
      if (dot(gg, gg) > 1.6) continue;
      gg.x = -gg.x;
      float flap = sin(tph(2.6) + fj * 0.9);
      float d = gooseD(gg, flap * 0.8 + 0.1);
      float m = smoothstep(PX / span, -PX / span, d);
      if (m <= 0.0) continue;
      vec3 col = mix(vec3(0.40, 0.40, 0.41), vec3(0.15, 0.15, 0.17), TIPM) * (SUNC * 1.5 * (0.7 + 0.3 * flap) + AMB * 0.6);
      col = mix(col, vec3(0.82, 0.82, 0.80) * (SUNC * 1.6 + AMB * 0.5), smoothstep(0.07, 0.04, length(gg - vec2(0.72, 0.075))));   // the white head
      col = mix(col, hazeCol(q), 0.22);
      acc = over(acc, vec4(col, 1.0) * m);
    }
  }
  return acc;
}

// ---------------------------------------------------------------- pebble shore
// little waves run up the stones (metres beyond the mean waterline)
float RUNF;   // foam on the leading edge: strong on the uprush, thinning as it drains
float runup(float x) {
  float r = 0.0;
  RUNF = 0.0;
  for (int j = 0; j < 2; j++) {
    float fj = float(j);
    float ph = fract(TM * ((j == 0 ? 130.0 : 83.0) / TP) + x * (j == 0 ? 1.1 : -1.4) + fj * 0.41 + 0.6 * n1(x * 2.5 + fj * 7.0));
    float up = smoothstep(0.0, 0.20, ph);
    float back = 1.0 - smoothstep(0.20, 0.97, ph);
    float rj = (j == 0 ? 0.55 : 0.38) * up * back * (0.70 + 0.6 * n1(x * 6.0 + fj * 5.0));
    if (rj > r) { r = rj; RUNF = (1.0 - smoothstep(0.15, 0.75, ph)) * smoothstep(0.0, 0.05, ph); }
  }
  return r - 0.12;
}
// One grid of pebbles lying on the ground (g in metres, g.y volume-corrected).
// pebHit finds the pebble at this pixel and its coverage (cheap); pebShade
// lights it. Only the top two pebbles of all the grids are ever shaded.
struct Peb { float m; float rho; float lw; float cs; vec2 l; vec2 rad; vec2 cr; vec4 h; vec4 h2; };
// pebble grids, top-most first: (cell size m, -, -, seed)
const vec4 PGR[5] = vec4[5](vec4(0.48, 0.0, 0.0, 19.0), vec4(0.17, 0.0, 0.0, 11.0), vec4(0.10, 0.0, 0.0, 5.0), vec4(0.064, 0.0, 0.0, 7.0), vec4(0.048, 0.0, 0.0, 3.0));
Peb pebHit(vec2 g, float cs, vec2 off, float seed, float dens, float fx, float fz, inout float aoG, inout float shd) {
  Peb P;
  P.m = 0.0; P.rho = 2.0; P.cs = cs; P.l = vec2(0.0); P.rad = vec2(0.3); P.cr = vec2(1.0, 0.0); P.h = vec4(0.5); P.h2 = vec4(0.5);
  // too small to resolve: only their average tone, at their average coverage
  P.lw = smoothstep(0.35, 0.8, cs * 0.3 / max(fx, fz));
  if (P.lw <= 0.0) { P.m = 0.55 * dens; return P; }
  vec2 u = g / cs + off;
  vec2 ci = floor(u), cf = fract(u) - 0.5;
  vec4 h = h42(ci + seed);
  if (h.w > dens) return P;
  vec4 h2 = h42(ci + seed + 17.0);
  vec2 c = (h.xy - 0.5) * 0.28;
  float ang = h.z * 3.14159;
  float ca = cos(ang), sa = sin(ang);
  vec2 d = cf - c;
  vec2 w = vec2(ca * d.x + sa * d.y, -sa * d.x + ca * d.y);
  float room = 0.5 - max(abs(c.x), abs(c.y));
  vec2 rad = min(vec2(0.36 + 0.12 * h2.x, 0.28 + 0.16 * h2.y) * (0.80 + 0.20 * h2.w), vec2(room));
  vec2 l = w / rad;
  float rho = length(l);
  // irregular outline: cos/sin of 3θ and 2θ without atan
  vec2 cs1 = l / max(rho, 1e-4);
  float c3 = cs1.x * (4.0 * cs1.x * cs1.x - 3.0), s3 = cs1.y * (3.0 - 4.0 * cs1.y * cs1.y);
  float c2 = cs1.x * cs1.x - cs1.y * cs1.y, s2 = 2.0 * cs1.x * cs1.y;
  rho *= 1.0 + 0.045 * (c3 * cos(h2.z * 6.0) - s3 * sin(h2.z * 6.0)) + 0.035 * (c2 * cos(h2.w * 6.0) + s2 * sin(h2.w * 6.0));
  // screen-space AA: gradient of rho in pixels
  vec2 gw = l / max(rho * rad, 1e-4);
  vec2 gd = vec2(ca * gw.x - sa * gw.y, sa * gw.x + ca * gw.y) / cs;
  float aa = length(gd * vec2(fx, fz)) * 0.9 + 1e-4;
  // contact darkening around it and its shadow to the left, away from the sun
  aoG *= 1.0 - 0.45 * smoothstep(1.45, 1.0, rho) * step(1.0, rho);
  vec2 ds = d + vec2(0.20 * rad.x, -0.05);
  vec2 ws = vec2(ca * ds.x + sa * ds.y, -sa * ds.x + ca * ds.y) / (rad * vec2(1.05, 1.0));
  shd = max(shd, smoothstep(1.05, 0.75, length(ws)) * step(1.0, rho));
  P.m = smoothstep(1.0 + aa, 1.0 - aa, rho) * P.lw + (1.0 - P.lw) * 0.55 * dens;
  P.rho = rho; P.l = l; P.rad = rad; P.cr = vec2(ca, sa); P.h = h; P.h2 = h2;
  return P;
}
vec3 pebAvg(float wet) { return vec3(0.33, 0.30, 0.27) * mix(1.0, 0.55, wet) * (SUNC * 2.0 * SHADE * 0.72 + AMB * 0.5); }
vec3 pebShade(Peb P, float fx, float wet, vec3 V) {
  vec3 avg = pebAvg(wet);
  if (P.lw <= 0.0) return avg;
  vec2 l = P.l, rad = P.rad;
  float ca = P.cr.x, sa = P.cr.y, rho = P.rho;
  vec4 h = P.h, h2 = P.h2;
  // a flattened dome: normal in ground space
  float hz = sqrt(max(1.0 - rho * rho, 0.0));
  vec2 nl = (l / rad) * (P.cs > 0.3 ? 0.75 : 0.42) / (hz + 0.40);
  vec2 nw = vec2(ca * nl.x - sa * nl.y, sa * nl.x + ca * nl.y);
  vec3 n = normalize(vec3(nw.x, 1.0, nw.y));
  vec3 alb = pebAlb(h2.z) * (0.78 + 0.42 * h2.w);
  float px = P.cs * rad.x / fx;   // pebble radius in pixels
  float tw = smoothstep(3.0, 9.0, px);
  if (tw > 0.0) {
    float gr = vn(l * 7.0 + h.xy * 40.0) * 0.6 + vn(l * 19.0 + h.yx * 30.0) * 0.4;
    alb *= 1.0 + tw * 0.40 * (gr - 0.5);
    float tw2 = smoothstep(6.0, 18.0, px);
    if (tw2 > 0.0) {
      vec3 gd2 = gnD(l * 26.0 + h.zw * 50.0);
      n = normalize(n + vec3(gd2.y, 0.0, gd2.z) * 0.10 * tw2);
      alb *= 1.0 + tw2 * 0.35 * (vn(l * 60.0 + h.xy * 70.0) - 0.5);
    }
    if (h2.x > 0.86) alb = mix(alb, vec3(0.62, 0.61, 0.58), 0.7 * tw * smoothstep(0.11, 0.05, abs(l.x * 0.8 + l.y * 0.6 - (h2.y - 0.5) * 0.8)));
    if (h2.y > 0.88) alb = mix(alb, vec3(0.52, 0.36, 0.12), tw * 0.65 * smoothstep(0.60, 0.72, vn(l * 3.0 + h.zw * 20.0) * 0.6 + vn(l * 11.0) * 0.4) * smoothstep(-0.2, 0.5, l.y));
  }
  alb *= mix(1.0, 0.52, wet);
  float dif = max(dot(n, SUNW), 0.0);
  float ao = mix(0.40, 1.0, smoothstep(1.0, 0.45, rho));
  vec3 pc = alb * (SUNC * 2.1 * dif * SHADE + AMB * 0.55 * (0.55 + 0.45 * n.y)) * ao;
  if (wet > 0.0) {
    vec3 hv = normalize(SUNW + V);
    pc += SUNC * wet * 3.0 * pow(max(dot(n, hv), 0.0), 120.0) * SHADE;
    pc += AMB * 0.35 * wet * pow(1.0 - max(dot(n, V), 0.0), 3.0);
  }
  return mix(avg, pc, P.lw);
}
// Seen from eye height the stones show their sides as well as their tops: a
// volume-corrected distance Zs (dZs = dZ / (1 + a Z)) stretches them on screen.
vec3 beachCol(vec2 g, float fx, float fz, float wet, vec3 V) {
  float av = 0.13;
  float st = 1.0 + av * g.y;
  vec2 gs = vec2(g.x, log(st) / av);
  float fzs = fz / st;
  // gravel between the stones
  float gw = smoothstep(1.2, 0.4, max(fx, fzs) / 0.012);
  float gv = vn(gs * vec2(9.0, 9.0)) * 0.5 + 0.5 * mix(0.5, vn(gs * 70.0), gw);
  vec3 alb = mix(vec3(0.09, 0.085, 0.08), vec3(0.22, 0.20, 0.18), gv);
  // fine gravel grains in the gaps
  float gsw = smoothstep(1.2, 3.0, 0.018 / max(fx, fzs));
  if (gsw > 0.0) {
    vec2 gu = gs / 0.018;
    vec4 hg = h42(floor(gu) + 41.0);
    float gr = smoothstep(0.42, 0.22, length(fract(gu) - 0.5 - (hg.xy - 0.5) * 0.3));
    alb = mix(alb, pebAlb(hg.z) * (0.55 + 0.4 * hg.w), gr * gsw * 0.85);
  }
  float sandy = smoothstep(0.62, 0.82, vn(gs * vec2(0.55, 1.0) + 5.0));
  alb = mix(alb, vec3(0.34, 0.30, 0.25) * (0.85 + 0.3 * gv), 0.45 * sandy);
  alb *= mix(1.0, 0.55, wet);
  vec3 col = alb * (SUNC * 2.0 * SHADE * 0.55 + AMB * 0.42);
  float cob = smoothstep(0.30, 0.70, vn(gs * vec2(0.7, 1.1) + 11.0));
  float pf = smoothstep(1.5, 0.5, fzs / 0.07);
  vec3 avg = pebAvg(wet);
  if (pf > 0.0) {
    float aoG = 1.0, shd = 0.0;
    float dn = 1.0 - 0.35 * sandy;
    // grids from the top down: big stones, cobbles, pebbles; stop once something covers the pixel
    Peb T, U;
    bool ht = false, hu = false;
    for (int i = ZI; i < 5; i++) {
      vec4 pg = PGR[i];
      float dens = i == 0 ? 0.07 : (i == 1 ? 0.10 + 0.55 * cob : (i == 2 ? (0.40 + 0.45 * cob) * dn : (i == 3 ? 0.94 * dn : 0.97 * dn)));
      Peb P = pebHit(gs, pg.x, vec2(fract(pg.w * 0.37), fract(pg.w * 0.71)), pg.w, dens, fx, fzs, aoG, shd);
      if (P.m <= 0.0) continue;
      if (!ht) { T = P; ht = true; if (T.m >= 0.999) break; }
      else { U = P; hu = true; break; }
    }
    vec3 pc = col * mix(0.55, 1.0, aoG) * (1.0 - 0.42 * shd * SHADE);
    if (hu) pc = mix(pc, pebShade(U, fx, wet, V) * mix(0.75, 1.0, aoG), U.m);
    if (ht) pc = mix(pc, pebShade(T, fx, wet, V), T.m);
    col = mix(avg, pc, pf);
  } else col = avg;
  col *= 0.86 + 0.28 * vn(gs * vec2(0.22, 0.45) + 23.0);
  return col;
}
vec4 tuft(vec2 q, vec2 b, float H, float W, float seed, int nb);
vec4 shoreLin(vec2 p) {
  vec2 q = p + u_par * (0.85 * PK);
  float zw = shoreZ(q.x);
  float zTop = zw + 2.6;
  float yTop = YH - KW / zTop;
  if (q.y > yTop + 2.0 * AA) return vec4(0.0);
  float D = max(YH - q.y, 1e-3);
  float Z = KW / D;
  float X = q.x * Z / FL;
  vec2 g = vec2(X, Z);
  float fx = PX * Z / FL, fz = PX * Z * Z / KW;
  SHADE = groundShadow(g, fz);
  vec3 rd = normalize(vec3(q.x, q.y - YH, FL));
  vec3 V = vec3(-rd.x, -rd.y, -rd.z);
  float ru = runup(q.x);
  float ze = zw - ru;              // where the water reaches now (m)
  float dz = ze - Z;               // > 0 exposed stones, < 0 under the swash
  float wetMax = 0.75;
  float wet = smoothstep(zw - wetMax - 0.25, zw - wetMax + 0.15, Z);
  wet = max(wet, smoothstep(0.0, -0.05, dz));
  float sub = smoothstep(fz * 0.8, -fz * 0.8, dz);
  // the shallow water: ripples refract the stones and scatter caustics over them
  vec2 wsl = vec2(0.0);
  float dep = max(-dz, 0.0) * 0.07 + 0.004;
  if (sub > 0.0) {
    float rw = smoothstep(1.5, 4.0, 0.5 / max(fx, fz));
    vec3 r1 = gnPD(vec2(X * 2.0 - TM * (192.0 / TP), Z * 2.4), 192.0);
    vec3 r2 = gnPD(vec2(X * 5.1 - TM * (384.0 / TP), Z * 5.8 + 3.0), 384.0);
    wsl = (r1.yz * 0.06 + r2.yz * 0.03 * rw) * rw * smoothstep(0.0, 0.5, -dz);
  }
  vec3 col = beachCol(g + wsl * (0.4 + 6.0 * dep) * sub, fx, fz, wet, V);
  // a low storm berm: its lakeward face catches more of the high sun
  float bz = zw - 2.6 + 0.35 * g1(X * 0.5 + 3.0);
  float bf = smoothstep(bz - 0.9, bz, Z) * smoothstep(bz + 0.9, bz + 0.2, Z);
  col *= 1.0 + 0.10 * bf * SHADE - 0.06 * smoothstep(bz + 0.2, bz - 0.6, Z) * smoothstep(bz - 2.0, bz - 0.6, Z);
  // strandline: a faint line of finer, darker debris where the lake last stood higher
  float sz = zw - 1.9 + 0.25 * g1(X * 0.8);
  col *= 1.0 - 0.18 * exp(-sq((Z - sz) / max(0.10, fz * 1.5)));
  // the swash and the shallows: clear water over the stones, foam at its edge
  if (sub > 0.0) {
    vec3 att = exp(-vec3(1.6, 0.45, 0.32) * dep * 4.5);
    vec3 tint = vec3(0.13, 0.46, 0.44) * (SUNC * 1.55 * SHADE + AMB * 0.55);
    float cs = caustic(g + wsl * 2.0) * smoothstep(1.5, 0.5, max(fx, fz) * 3.2) * smoothstep(0.0, 0.4, -dz);
    vec3 wc = col * att * (1.0 + 1.1 * cs * SHADE) + tint * (1.0 - att);
    vec3 n = normalize(vec3(-wsl.x, 1.0, -wsl.y));
    vec3 rr = reflect(rd, n);
    float fres = 0.02 + 0.98 * pow(1.0 - sat(dot(V, n)), 5.0);
    reflSetup(q.x);
    RW = 0.03;
    wc = mix(wc, reflCol(q.x + FL * rr.x / max(rr.z, 0.1), YH + FL * max(rr.y, 0.0) / max(rr.z, 0.1)), min(fres, 0.35));
    col = mix(col, wc, sub);
  }
  // foam: a lacy line at the leading edge, trailing bubbles as it drains
  float fw = 0.05 + 0.05 * n1(X * 3.0 + 7.0);
  float fl = exp(-sq(dz / max(fw, fz * 1.2)));
  float lace = vn(vec2(X * 9.0, Z * 9.0 + ru * 3.0)) * 0.6 + vn(vec2(X * 23.0, Z * 21.0 - ru * 5.0)) * 0.4;
  float bub = vn(vec2(X * 40.0, Z * 34.0)) * 0.5 + vn(vec2(X * 90.0, Z * 80.0) + 3.0) * 0.5;
  float foam = fl * (0.05 + 0.95 * RUNF) * smoothstep(0.42, 0.72, lace + 0.30 * RUNF) * mix(1.0, smoothstep(0.35, 0.6, bub), smoothstep(2.0, 6.0, 0.05 / fx));
  foam += smoothstep(0.0, -0.30, dz) * smoothstep(-0.9, -0.30, dz) * smoothstep(0.62, 0.82, lace) * smoothstep(0.4, 0.6, bub) * 0.40 * (1.0 - RUNF);
  col = mix(col, vec3(0.84, 0.86, 0.88) * (SUNC * 1.8 * SHADE + AMB * 0.6), sat(foam) * 0.80);
  float a = smoothstep(zTop + fz, zTop - 1.3, Z);
  vec4 res = vec4(col, 1.0) * a;
  // a few small tussocks scattered over the stones
  if (q.y < 0.24) {
    res = over(res, tuft(q, vec2(-0.31, 0.128), 0.040, 0.016, 21.0, 16));
    res = over(res, tuft(q, vec2(0.235, 0.098), 0.050, 0.020, 23.0, 18));
    res = over(res, tuft(q, vec2(-0.06, 0.064), 0.055, 0.022, 27.0, 20));
    res = over(res, tuft(q, vec2(0.58, 0.215), 0.030, 0.012, 29.0, 14));
  }
  return res;
}

// ---------------------------------------------------------------- prayer flags
const vec2 PT = vec2(-0.598, 0.922);     // top of the pole, where both lines are tied
const vec2 PA = vec2(0.020, 0.205);      // line A ends on a cairn by the water
const vec2 PB = vec2(-1.50, 0.800);      // line B runs off to a pole out of frame
// blue, white, red, green, yellow
vec3 flagCol(float k) {
  float i = mod(k, 5.0);
  if (i < 0.5) return vec3(0.022, 0.13, 0.60);
  if (i < 1.5) return vec3(0.78, 0.78, 0.74);
  if (i < 2.5) return vec3(0.66, 0.035, 0.028);
  if (i < 3.5) return vec3(0.022, 0.33, 0.09);
  return vec3(0.88, 0.60, 0.025);
}
float ropeY(float lam, vec2 P0, vec2 P1, float sag) { float l = sat(lam); return mix(P0.y, P1.y, l) - sag * 4.0 * l * (1.0 - l); }
// a line of flags from P0 to P1 (zr: how much further away P1 is than P0)
vec4 flagLine(vec2 q, vec2 P0, vec2 P1, float sag0, float zr, float NF, float k1, float seed, float h0, float rw0) {
  float dx = P1.x - P0.x;
  float lam = (q.x - P0.x) / dx;
  float marg = h0 * 0.9 / abs(dx);
  if (lam < -marg || lam > 1.0 + marg) return vec4(0.0);
  float sag = sag0 * (1.0 + 0.10 * wav(0.071, seed)) + 0.005 * wav(0.13, seed * 2.0) + 0.003 * wav(0.29, seed);
  float yr0 = ropeY(lam, P0, P1, sag);
  if (q.y > yr0 + 0.02 || q.y < yr0 - h0 * 1.4) return vec4(0.0);
  vec4 acc = vec4(0.0);
  float dir = sign(dx);
  float g = gustAt(q.x);
  float sh = 0.10 + 0.42 * g;
  float v = yr0 - q.y;
  float la = lam;
  for (int it = 0; it < 2; it++) {
    float xa = q.x - sh * max(v, 0.0);
    la = (xa - P0.x) / dx;
    v = ropeY(la, P0, P1, sag) - q.y;
  }
  float sc = 1.0 / mix(1.0, zr, sat(la));
  float ellT = 1.0 + (zr - 1.0) * 0.5;
  float fpos = (la + (zr - 1.0) * la * la * 0.5) / ellT * NF;
  float k = floor(fpos);
  if (k >= 0.0 && k <= k1 && v > -0.003) {
    float s = (fract(fpos) - 0.05) / 0.90;
    vec4 hk = h42(vec2(k, seed));
    float gk = gustAt(P0.x + dx * (k + 0.5) / NF);
    float phi0 = 0.12 + 0.60 * gk + 0.10 * (hk.x - 0.5);
    float A = 0.18 + 0.26 * gk;
    float sd = dir > 0.0 ? s : 1.0 - s;
    float t1 = tph(2.3 + 0.2 * hk.y) + hk.y * TAU, t2 = tph(3.7 + 0.3 * hk.z) + hk.z * TAU;
    float hp0 = h0 * sc;
    float t = v / hp0;
    float phi = phi0;
    for (int it = 0; it < 2; it++) {
      float tc = sat(t);
      phi = phi0 + A * (0.25 + 0.75 * tc) * sin(TAU * (0.8 * sd + 0.5 * tc) - t1) + 0.35 * A * tc * sin(TAU * (1.9 * sd - 0.3 * tc) - t2);
      t = v / (hp0 * max(cos(phi0 + 0.5 * (phi - phi0)), 0.15));
    }
    float fw = 0.90 * abs(dx) * ellT / NF * sc;
    float hpx = hp0 * max(cos(phi0 + 0.5 * (phi - phi0)), 0.15);
    float as = AA / fw, at = AA / hpx;
    float fr = 0.04 + 0.11 * hk.w;
    float te = 1.0 - fr * (0.55 * n1(sd * 19.0 + k * 7.3) + 0.45 * n1(sd * 53.0 + k * 3.1)) - 0.07 * sd * sd * g;
    float se = 1.0 - fr * 0.6 * n1(t * 23.0 + k * 5.0);
    float m = smoothstep(-as, as, sd) * smoothstep(as, -as, sd - se) * smoothstep(-at, at, t) * smoothstep(at, -at, t - te);
    // loose threads hanging from the frayed hem
    if (t > te - 0.02 && t < te + 0.16) {
      float tn = sd * 60.0;
      vec4 ht = h42(vec2(floor(tn), k + seed * 7.0));
      if (ht.x < 0.22) {
        float tl = 0.015 + 0.05 * ht.y;
        float tx = abs(fract(tn) - 0.5 - 0.3 * (ht.z - 0.5) - 0.15 * (t - te) * sin(t1 + ht.w * 6.0)) * fw / 60.0;
        float thw = 0.0007 * sc;
        float tm = smoothstep(thw + AA, thw - AA, tx) * min(1.0, thw / AA) * step(t, te + tl) * step(te - 0.02, t);
        m = max(m, tm * 0.9);
      }
    }
    if (m > 0.0) {
      float slope = (P1.y - P0.y) / dx - sag * 4.0 * (1.0 - 2.0 * sat(la)) / dx;
      vec2 R = normalize(vec2(1.0, slope));
      vec2 H0 = normalize(vec2(sh, -1.0));
      float phs = phi0 + 0.35 * (phi - phi0);
      float sp = sin(phs), cp = cos(phs);
      vec3 N = vec3(-R.y * sp, R.x * sp, -cp * (R.x * H0.y - R.y * H0.x));
      float tc = sat(t);
      float th1 = TAU * (1.25 * sd + 0.65 * tc) - t1;
      float th2 = TAU * (2.4 * sd + 1.0 * tc) - t2 + 1.3;
      float fold = sin(th1) + 0.45 * sin(2.0 * th1 + 0.8) + 0.18 * sin(3.0 * th1 + 2.1);
      float wt = A * (0.45 + 0.55 * tc) * (1.0 * fold + 0.30 * tc * sin(th2));
      wt += 0.12 * sin(TAU * (6.0 * sd + 9.0 * tc) - t2 * 1.3) * smoothstep(0.25, 0.0, tc) * A;   // small wrinkles by the hem
      N.xy += R * wt * dir;
      N = normalize(N);
      vec3 alb = flagCol(k + seed);
      // sun-bleached, dusty, double-thick at the hem where it is sewn to the tape
      float fade = 0.15 + 0.45 * hk.w;
      alb = mix(alb, vec3(0.78, 0.76, 0.70), fade * (0.35 + 0.65 * tc) * 0.55);
      alb *= 0.90 + 0.18 * vn(vec2(sd * 6.0, tc * 5.0) + k * 3.0);
      alb *= 0.94 + 0.12 * vn(vec2(sd * 1.5, tc * 40.0) + k * 5.0);   // uneven dye along the weft
      float hem = smoothstep(0.075, 0.06, tc);
      alb *= 1.0 - 0.18 * hem;
      // the weave, where threads are big enough to see
      float th = fw / 46.0 / PX;
      float ww = smoothstep(1.3, 3.0, th);
      if (ww > 0.0) {
        float wx = sin(TAU * sd * 46.0), wy = sin(TAU * tc * 54.0);
        float slub = vn(vec2(sd * 46.0, tc * 3.0) + k) * 0.6 + vn(vec2(sd * 2.0, tc * 54.0) + k * 2.0) * 0.4;
        alb *= 1.0 + ww * (0.12 * wx * wy + 0.12 * (slub - 0.5));
        float stitch = smoothstep(0.012, 0.004, abs(tc - 0.062)) * step(0.5, fract(sd * 30.0));
        alb *= 1.0 - ww * 0.25 * stitch;
      }
      float fl = dot(N, LDIR);
      float trough = 0.80 + 0.20 * sat(0.6 + 1.6 * wt);
      vec3 col = alb * (SUNC * 1.95 * max(fl, 0.0) * trough + AMB * 0.50 * (0.6 + 0.4 * N.y) * trough)
               + alb * SUNC * 1.5 * max(-fl, 0.0) * (1.0 - 0.6 * hem) * (0.5 + 0.5 * alb.r + 0.3 * alb.g);
      acc = vec4(col, 1.0) * m;
    }
  }
  // the rope: twisted strands
  float slope0 = (P1.y - P0.y) / dx - sag * 4.0 * (1.0 - 2.0 * sat(lam)) / dx;
  float cs0 = inversesqrt(1.0 + slope0 * slope0);
  float dr = (q.y - yr0) * cs0;
  float rw = rw0 / mix(1.0, zr, sat(lam));
  float rm = smoothstep(rw + AA, rw - AA, abs(dr)) * smoothstep(-0.002, 0.0, lam) * smoothstep(1.002, 1.0, lam);
  if (rm > 0.0) {
    float along = (q.x + q.y * slope0) * cs0;
    float tw = fract(along / (rw * 2.4) + dr / rw * 0.45);
    float strand = smoothstep(0.0, 0.3, tw) * smoothstep(1.0, 0.55, tw);
    float cyl = sqrt(max(1.0 - sq(dr / rw), 0.0));
    float li = sat(0.30 + 0.55 * (dr / rw) * 0.8 + 0.35 * cyl);
    vec3 rc = vec3(0.62, 0.56, 0.46) * (0.55 + 0.45 * strand) * (SUNC * 2.0 * li + AMB * 0.45);
    acc = over(acc, vec4(rc, 1.0) * rm);
  }
  return acc;
}
// weathered wooden pole, cloth strips tied at the top
vec4 ribbon(vec2 q, vec2 o, float len, float w0, float seed, vec3 alb) {
  float u = (q.x - o.x) / len;
  if (u < -0.02 || u > 1.05 || abs(q.y - o.y + 0.25 * len * u * u) > 0.12 * len + 3.0 * w0) return vec4(0.0);
  float g = gustAt(o.x);
  float t1 = tph(2.9 + seed * 0.3) + seed;
  float yc = o.y - len * (0.55 - 0.40 * g) * u * u + len * 0.07 * u * sin(TAU * 1.6 * u - t1) + len * 0.03 * u * sin(TAU * 3.1 * u - t1 * 1.7);
  float hw = w0 * (1.0 - 0.45 * u) * (0.7 + 0.3 * abs(cos(TAU * 1.6 * u - t1)));
  float dy = abs(q.y - yc);
  float end = 1.0 - 0.10 * n1(q.y / w0 * 3.0 + seed);
  float m = smoothstep(hw + AA, hw - AA, dy) * smoothstep(-0.01, 0.0, u) * smoothstep(end + AA / len, end - AA / len, u);
  if (m <= 0.0) return vec4(0.0);
  float sh = 0.75 + 0.25 * sin(TAU * 1.6 * u - t1 + 1.2);
  vec3 col = alb * (SUNC * 2.1 * sh + AMB * 0.55);
  return vec4(col, 1.0) * m;
}
vec4 poleL(vec2 q) {
  float yb = 0.035, yt = PT.y + 0.018;
  if (q.y < yb - 0.01 || q.y > yt + 0.01 || abs(q.x - PT.x) > 0.03) return vec4(0.0);
  float t = (q.y - yb) / (yt - yb);
  float xc = PT.x - 0.006 * (1.0 - t) + 0.0012 * sin(t * 7.0);
  float hw = mix(0.0105, 0.0068, t);
  float dx = (q.x - xc) / hw;
  float top = yt - 0.002 * dx * dx;
  float m = smoothstep(1.0 + AA / hw, 1.0 - AA / hw, abs(dx)) * smoothstep(top + AA, top - AA, q.y);
  if (m <= 0.0) return vec4(0.0);
  float gw = smoothstep(0.8, 2.5, hw / PX * 0.25);
  float gr = vn(vec2(dx * 5.0 + 3.0, q.y * 140.0)) * 0.6 + 0.4 * mix(0.5, vn(vec2(dx * 14.0, q.y * 420.0)), gw);
  vec3 alb = mix(vec3(0.30, 0.24, 0.17), vec3(0.56, 0.49, 0.40), gr);
  alb *= 1.0 - 0.45 * gw * smoothstep(0.03, 0.0, abs(fract(dx * 1.7 + 0.3 * vn(vec2(0.0, q.y * 30.0))) - 0.5) - 0.44);
  vec3 nrm = normalize(vec3(dx, 0.0, sqrt(max(1.0 - dx * dx, 0.0))));
  float dif = max(dot(nrm, LDIR), 0.0);
  vec3 col = alb * (SUNC * 2.3 * dif + AMB * 0.55 * (0.5 + 0.5 * nrm.z));
  // binding of the lines at the top
  float bind = smoothstep(0.006, 0.004, abs(q.y - PT.y)) ;
  col = mix(col, vec3(0.60, 0.54, 0.44) * (SUNC * 2.0 * (0.4 + 0.6 * sat(dx * 0.5 + 0.6)) + AMB * 0.5), bind * 0.9);
  return vec4(col, 1.0) * m;
}
// a cairn of rounded stones where line A is tied off
const vec4 CST[7] = vec4[7](vec4(-0.030, 0.168, 0.034, 0.020), vec4(0.026, 0.166, 0.030, 0.018), vec4(-0.004, 0.170, 0.030, 0.021),
                            vec4(-0.014, 0.186, 0.026, 0.016), vec4(0.014, 0.187, 0.022, 0.014), vec4(0.000, 0.199, 0.018, 0.012),
                            vec4(0.004, 0.210, 0.011, 0.008));
vec4 cairn(vec2 q) {
  vec2 c0 = vec2(PA.x, 0.0);
  vec2 l0 = q - c0;
  if (abs(l0.x) > 0.09 || q.y < 0.13 || q.y > 0.225) return vec4(0.0);
  // its shadow on the stones, falling to the left
  vec2 ls = (l0 - vec2(-0.022, 0.160)) / vec2(0.075, 0.016);
  vec4 acc = vec4(0.0, 0.0, 0.0, 0.50 * smoothstep(1.0, 0.35, length(ls)));
  for (int i = ZI; i < 7; i++) {
    vec4 s = CST[i];
    vec2 l = (l0 - s.xy) / s.zw;
    float r = length(l) * (1.0 + 0.05 * sin(atan(l.y, l.x) * 3.0 + float(i) * 2.0));
    float aa = AA / s.w;
    float m = smoothstep(1.0 + aa, 1.0 - aa, r);
    if (m <= 0.0) continue;
    vec3 n = normalize(vec3(l.x * 0.8, l.y * 0.8 + 0.30, sqrt(max(1.0 - r * r, 0.0)) + 0.25));
    vec3 alb = mix(pebAlb(h11(float(i) * 3.7 + 1.0)), vec3(0.40, 0.38, 0.35), 0.4) * (0.85 + 0.35 * vn(l * 6.0 + float(i) * 9.0));
    float tw = smoothstep(4.0, 14.0, s.z / PX * 0.1);
    alb *= 1.0 + tw * 0.35 * (vn(l * 40.0 + float(i) * 5.0) - 0.5);
    if (i == 6) alb = vec3(0.62, 0.60, 0.56) * (0.9 + 0.2 * vn(l * 20.0));
    vec3 gd = gnD(l * 9.0 + float(i) * 3.0);
    n = normalize(n + vec3(gd.y, gd.z, 0.0) * 0.08);
    float dif = max(dot(n, LDIR), 0.0);
    float ao = mix(0.55, 1.0, smoothstep(-0.9, -0.2, l.y));
    vec3 col = alb * (SUNC * 2.2 * dif + AMB * 0.55 * (0.55 + 0.45 * n.y)) * ao;
    acc = over(acc, vec4(col, 1.0) * m);
  }
  return acc;
}
vec4 flagsLin(vec2 p) {
  vec2 q = p + u_par * (1.1 * PK);
  if (q.y < 0.02 || q.x > 0.12) return vec4(0.0);
  vec4 acc = poleL(q);
  acc = over(acc, ribbon(q, PT + vec2(0.004, 0.010), 0.085, 0.0050, 1.0, vec3(0.82, 0.82, 0.78)));
  acc = over(acc, ribbon(q, PT + vec2(0.004, 0.004), 0.070, 0.0042, 2.0, vec3(0.86, 0.66, 0.06)));
  acc = over(acc, flagLine(q, PT, PB, 0.035, 1.0, 14.0, 13.0, 3.0, 0.078, 0.0026));
  acc = over(acc, cairn(q));
  acc = over(acc, flagLine(q, PT, PA, 0.050, 1.42, 14.0, 12.0, 0.0, 0.096, 0.0028));
  return acc;
}

// ---------------------------------------------------------------- boulders and grass
// a weathered granite boulder: rounded with planar fractures, speckled grain,
// dark weathering streaks, orange and grey-green lichen rosettes
vec4 boulder(vec2 q, vec2 c, vec2 r, float seed) {
  vec2 l = (q - c) / r;
  float rr = length(l);
  if (rr > 1.3) return vec4(0.0);
  vec2 dirv = l / max(rr, 1e-4);
  float oct = clamp(log2(0.5 / (6.0 * PX / r.x)), 2.0, 6.5);
  float e = 1.0 + 0.11 * (fbm(dirv * 2.2 + seed, oct) - 0.5) * 2.0 + 0.10 * gn(dirv * 1.1 + seed) + 0.05 * abs(gn(dirv * 3.0 + seed * 2.0));
  e *= 1.0 - 0.10 * smoothstep(0.2, 0.9, dirv.y) * (0.5 + 0.5 * dirv.x);   // a flatter top on the sunward side
  float m = smoothstep(e + AA / r.y, e - AA / r.y, rr);
  // contact shadow: the stones around its foot, mostly on the side away from the sun
  float cshd = smoothstep(e + 0.20, e, rr) * smoothstep(0.5, -0.7, l.x * 0.85 + l.y * 0.45) * 0.55;
  if (m <= 0.0) return vec4(0.0, 0.0, 0.0, cshd);
  float u = rr / e;
  float hz = sqrt(max(1.0 - u * u, 0.0));
  // planar fractures: a few big facets, then rough grain
  vec3 Fz = gnD(l * 1.3 + seed * 1.7);
  float bo = clamp(log2(0.5 / (10.0 * PX / r.x)), 1.0, 6.0);
  vec3 R = ridDk(l * vec2(2.6, 3.4) + seed, bo, 0.42);
  vec3 n = normalize(vec3(l.x / e * 1.15 - Fz.y * 0.30 - R.y * 0.05, l.y / e * 1.05 + 0.22 - Fz.z * 0.30 - R.z * 0.05, hz + 0.10));
  float A = fbm(l * 2.6 + seed * 2.0, min(oct, 5.0));
  vec3 alb = mix(vec3(0.15, 0.145, 0.14), vec3(0.30, 0.285, 0.26), A) * (0.85 + 0.30 * sat(R.x + 0.5));
  // speckled grain: dark mica and pale feldspar, where it can be resolved
  float sw = smoothstep(1.5, 4.0, r.x / PX * 0.012);
  if (sw > 0.0) {
    float m1 = vn(l * r.x * 420.0 + seed), m2 = vn(l * r.x * 950.0 + seed * 2.0);
    alb *= 1.0 - 0.45 * sw * smoothstep(0.62, 0.80, m1 * 0.55 + m2 * 0.45);
    alb *= 1.0 + 0.40 * sw * smoothstep(0.66, 0.84, vn(l * r.x * 700.0 + 7.0));
    alb *= 1.0 + 0.16 * sw * (vn(l * r.x * 220.0) - 0.5);
  }
  // weathering streaks down the face
  alb *= 1.0 - 0.28 * smoothstep(0.55, 0.85, vn(vec2(l.x * 9.0, l.y * 1.2) + seed * 3.0)) * smoothstep(0.8, 0.0, l.y);
  // lichen: rosettes with lobed, fuzzy edges
  float ln = fbm(l * 4.2 + seed * 4.0, min(oct, 5.0)) + 0.10 * (vn(l * r.x * 260.0) - 0.5);
  float li = smoothstep(0.655, 0.685, ln) * smoothstep(-0.3, 0.6, l.y + 0.4 * n.y);
  vec3 lc = vec3(0.44, 0.21, 0.05) * (0.75 + 0.45 * vn(l * r.x * 180.0 + 5.0)) * mix(0.7, 1.0, smoothstep(0.64, 0.70, ln));
  alb = mix(alb, lc, li * 0.85);
  float lg = smoothstep(0.66, 0.70, fbm(l * 6.0 + seed * 5.0 + 3.0, min(oct, 5.0)) + 0.10 * (vn(l * r.x * 300.0 + 9.0) - 0.5));
  alb = mix(alb, vec3(0.42, 0.45, 0.36) * (0.85 + 0.3 * vn(l * r.x * 200.0)), lg * 0.75);
  // fine cracks
  float ck = abs(gn(l * vec2(2.5, 1.6) + seed * 6.0) + 0.15 * gn(l * 9.0 + seed));
  alb *= 1.0 - 0.55 * smoothstep(0.03, 0.0, ck) * smoothstep(0.3, 0.7, A);
  float dl = dot(n, LDIR);
  float dif = smoothstep(-0.05, 0.15, dl) * max(dl, 0.0);
  float ao = mix(0.30, 1.0, smoothstep(-0.95, -0.30, l.y)) * (0.75 + 0.25 * sat(R.x * 2.0 + 0.6));
  vec3 col = alb * (SUNC * 2.4 * dif + AMB * 0.42 * (0.45 + 0.55 * n.y)) * ao;
  col += alb * vec3(0.30, 0.27, 0.23) * 0.35 * sat(-n.y + 0.2) * smoothstep(-1.0, -0.4, l.y);   // light bounced up from the stones
  return over(vec4(0.0, 0.0, 0.0, cshd), vec4(col, 1.0) * m);
}
// a tussock of dry grass: blades fanning from a dark root clump, swaying in the gusts
vec4 tuft(vec2 q, vec2 b, float H, float W, float seed, int nb) {
  if (abs(q.x - b.x) > W * 1.5 + H * 0.6 || q.y < b.y - 0.012 || q.y > b.y + H * 1.05) return vec4(0.0);
  float g = gustAt(b.x);
  vec4 acc = vec4(0.0);
  // the root clump
  vec2 lc = (q - b - vec2(0.0, 0.001)) / vec2(W * 0.55, 0.007);
  float cm = smoothstep(1.0, 0.3, length(lc) + 0.25 * gn(q * 400.0 + seed));
  acc = vec4(vec3(0.05, 0.045, 0.03) * (SUNC * 1.2 + AMB * 0.5) * (0.7 + 0.6 * vn(q * 900.0)), 1.0) * cm * 0.85;
  for (int j = ZI; j < 34; j++) {
    if (j >= nb) break;
    float fj = float(j);
    vec4 h = h42(vec2(fj, seed));
    vec4 h2 = h42(vec2(fj, seed + 7.0));
    float rx = (h.x - 0.5) * W;
    float by = b.y + (h2.x - 0.5) * 0.010;
    float L = H * (0.35 + 0.65 * h.y) * (1.0 - 0.45 * abs(rx) / W);
    float t = (q.y - by) / L;
    if (t < 0.0 || t > 1.0) continue;
    if (abs(q.x - b.x - rx) > 2.2 * L * t * t + 0.004) continue;
    float lean = rx / W * 1.1 + (h.z - 0.5) * 0.40 + g * 0.55 * (0.6 + 0.6 * h2.y) + 0.10 * wav(0.9 + 0.7 * h.w, fj) * (0.4 + g);
    float droop = h2.z > 0.75 ? 0.6 : 0.0;   // some old blades bend over
    float bx = b.x + rx + lean * L * t * t * 0.9 + droop * L * t * t * t * sign(lean);
    float sl = 1.8 * lean * t + droop * 3.0 * t * t * sign(lean);
    float dxb = (q.x - bx) / sqrt(1.0 + sl * sl);
    float hw = (0.0010 + 0.0006 * h2.w) * (1.0 - t * 0.9) * (H / 0.1) + 0.00015;
    float m = smoothstep(hw + AA, hw - AA, abs(dxb)) * min(1.0, (hw + 0.3 * AA) / AA);
    if (m <= 0.0) continue;
    vec3 tip = h2.y < 0.25 ? vec3(0.32, 0.24, 0.13) : mix(vec3(0.64, 0.55, 0.32), vec3(0.40, 0.43, 0.22), h.w);
    vec3 alb = mix(vec3(0.16, 0.14, 0.07), tip, sat(t * 1.6));
    float side = dxb / hw;
    float li = mix(0.45, 1.15, smoothstep(-0.8, 0.8, side));
    vec3 col = alb * (SUNC * 2.1 * li * (0.30 + 0.70 * t) + AMB * 0.5 * (0.4 + 0.6 * t));
    acc = over(acc, vec4(col, 1.0) * m);
  }
  return acc;
}
vec4 fgLin(vec2 p) {
  vec2 q = p + u_par * (1.3 * PK);
  if (q.y > 0.24) return vec4(0.0);
  vec4 acc = vec4(0.0);
  acc = over(acc, tuft(q, vec2(-0.52, 0.040), 0.10, 0.040, 5.0, 28));
  acc = over(acc, boulder(q, vec2(-0.75, 0.020), vec2(0.15, 0.085), 3.0));
  acc = over(acc, tuft(q, vec2(0.40, 0.030), 0.13, 0.055, 9.0, 32));
  acc = over(acc, boulder(q, vec2(0.69, 0.030), vec2(0.20, 0.105), 7.0));
  acc = over(acc, tuft(q, vec2(0.86, 0.095), 0.09, 0.045, 13.0, 26));
  acc = over(acc, tuft(q, vec2(-0.88, 0.070), 0.10, 0.045, 17.0, 26));
  return acc;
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
  if (k == 1) return cuLin(p);
  if (k == 2) return snowLin(p);
  if (k == 3) return mtnLin(p);
  if (k == 4) return lakeLin(p);
  if (k == 5) return birdsLin(p);
  if (k == 6) return shoreLin(p);
  if (k == 7) return flagsLin(p);
  return fgLin(p);
}

void main() {
  TM = mod(u_time, TP);
  TC = mod(u_time, CLOOP);
  ZI = int(min(u_res.x, 0.0));
  PX = 1.0 / u_res.y;
  AA = 0.75 * PX;
  vec2 p = (gl_FragCoord.xy - vec2(0.5 * u_res.x, 0.0)) / u_res.y;
  VIG = 1.0 - 0.18 * pow(length((p - vec2(0.0, 0.50)) * vec2(0.66, 1.0)), 2.2);
  float dith = (h12(gl_FragCoord.xy) + h12(gl_FragCoord.xy + 17.31) - 1.0) / 255.0;
  if (u_layer >= 0.0) {
    vec4 c = finish(layerLin(int(u_layer + 0.5), p));
    fragColor = vec4(c.rgb + dith * c.a, c.a);
    return;
  }
  // front-to-back with early-out once opaque (identical to back-to-front "over")
  vec4 acc = finish(fgLin(p));
  acc += (1.0 - acc.a) * finish(flagsLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(shoreLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(birdsLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(lakeLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(mtnLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(snowLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(cuLin(p));
  if (acc.a < 0.999) acc += (1.0 - acc.a) * finish(skyLin(p));
  fragColor = vec4(acc.rgb / max(acc.a, 1e-4) + dith, 1.0);
}
`,
}
