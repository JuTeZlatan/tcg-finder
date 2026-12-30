// Scène 3D d'une carte, calculée pixel par pixel (shader Skia) : la carte est un vrai objet — deux faces, une tranche,
// des coins arrondis — éclairé par une lampe fixe, dans un décor fait de ses propres couleurs.
// - La carte s'éclaire quand elle fait face à la lampe et s'assombrit quand elle se détourne ; sa tranche accroche la
//   lumière, son ombre suit sa forme et une lueur de la couleur de chaque bord l'entoure.
// - Vernis : les deux panneaux lumineux du « studio » se reflètent dessus et glissent quand on l'incline (carte très
//   légèrement bombée, comme une vraie : le reflet la traverse au lieu de l'éclairer d'un bloc).
// - Finitions brillantes : la teinte dépend de l'angle entre la lampe, la carte et l'œil (comme un vrai film
//   holographique), dans la zone brillante de la carte seulement ; motif propre à chaque finition.
// - Décor : l'image de la carte, très floue, qui bouge à contresens ; poussières en suspension dans la lumière.
// Même repère que les transformations de React Native : x à droite, y en bas, z vers nous ; rotateX puis rotateY.

// Finitions (src/components/CardViewer3D.jsx → finishEffect) : n° du motif.
export const FOIL_KINDS = { none: 0, holo: 1, cosmos: 2, reverse: 3, secret: 4, textured: 5, gold: 6, etched: 7, galaxy: 8, foil: 9, starlight: 10 };
// Zone brillante : 0 aucune, 1 illustration, 2 tout sauf l'illustration, 3 toute la carte.
export const FOIL_ZONES = { none: 0, art: 1, reverse: 2, full: 3 };

export const SCENE = `
uniform shader front;  // recto, étiré sur 0..size (pixels de l'image)
uniform shader back;   // verso
uniform shader amb;    // recto très flou, 0..32 × 0..32
uniform float2 frontSize;
uniform float2 backSize;
uniform float2 res;    // taille de la scène
uniform float2 centre; // centre de la carte
uniform float2 hs;  // demi-largeur et demi-hauteur de la carte
uniform float2 ang;    // rotation (radians) autour de l'axe horizontal, puis vertical
uniform float px;      // taille d'un pixel de l'écran
uniform float time;    // secondes
uniform float4 zone;   // fenêtre de l'illustration (fractions de la carte)
uniform float mode;    // zone brillante (FOIL_ZONES)
uniform float kind;    // motif (FOIL_KINDS)
uniform float show;    // apparition, 0 à 1
uniform float roll;    // rotation de la carte dans son propre plan (radians)
uniform float turned;  // 1 : verso imprimé dans l'autre sens (Leaders : recto en largeur, verso en hauteur)

const float EYE = 1150.0;

float hash(float2 p) { return fract(sin(dot(p, float2(127.1, 311.7))) * 43758.5453); }
float noise(float2 p) {
  float2 i = floor(p);
  float2 f = fract(p);
  float2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + float2(1, 0)), u.x), mix(hash(i + float2(0, 1)), hash(i + float2(1, 1)), u.x), u.y);
}
// Couleurs du spectre, plus douces qu'un arc-en-ciel d'écran.
float3 spectrum(float h) { return 0.5 + 0.5 * cos(6.2832 * (h + float3(0.0, 0.33, 0.67))); }
float luma(float3 c) { return dot(c, float3(0.299, 0.587, 0.114)); }
float rrect(float2 p, float r) {
  float2 q = abs(p) - hs + r;
  return length(max(q, float2(0.0))) + min(max(q.x, q.y), 0.0) - r;
}
float box(float2 q, float2 c, float2 s, float soft) {
  float2 d = abs(q - c) - s;
  return smoothstep(soft, -soft, d.x) * smoothstep(soft, -soft, d.y);
}
// Panneaux lumineux du studio, vus dans la direction r (soft : flou du reflet).
float studio(float3 r, float soft) {
  float2 q = r.xy / max(r.z, 0.08);
  return box(q, float2(-0.62, -0.42), float2(0.20, 0.75), soft) + 0.65 * box(q, float2(0.78, 0.10), float2(0.12, 0.9), soft)
       + 0.35 * box(q, float2(0.05, -1.15), float2(0.8, 0.22), soft);
}
float3 ambient(float2 uv) { return float3(amb.eval(clamp(uv, 0.02, 0.98) * 32.0).rgb); }

// Distance (écran) à un quadrilatère convexe : négative dedans.
float quad(float2 p, float2 a, float2 b, float2 c, float2 e) {
  float2 v0 = b - a; float2 v1 = c - b; float2 v2 = e - c; float2 v3 = a - e;
  float2 w0 = p - a; float2 w1 = p - b; float2 w2 = p - c; float2 w3 = p - e;
  float2 q0 = w0 - v0 * clamp(dot(w0, v0) / max(dot(v0, v0), 1e-4), 0.0, 1.0);
  float2 q1 = w1 - v1 * clamp(dot(w1, v1) / max(dot(v1, v1), 1e-4), 0.0, 1.0);
  float2 q2 = w2 - v2 * clamp(dot(w2, v2) / max(dot(v2, v2), 1e-4), 0.0, 1.0);
  float2 q3 = w3 - v3 * clamp(dot(w3, v3) / max(dot(v3, v3), 1e-4), 0.0, 1.0);
  float o = v0.x * v3.y - v0.y * v3.x > 0.0 ? 1.0 : -1.0;
  float i0 = o * (w0.y * v0.x - w0.x * v0.y); float i1 = o * (w1.y * v1.x - w1.x * v1.y);
  float i2 = o * (w2.y * v2.x - w2.x * v2.y); float i3 = o * (w3.y * v3.x - w3.x * v3.y);
  float d = sqrt(min(min(dot(q0, q0), dot(q1, q1)), min(dot(q2, q2), dot(q3, q3))));
  float inside = max(max(i0, i1), max(i2, i3)) <= 0.0 || min(min(i0, i1), min(i2, i3)) >= 0.0 ? -1.0 : 1.0;
  return d * inside;
}
float2 seen(float3 p) { return p.xy * (EYE / (EYE - p.z)); }
// Ombre d'un point sur le mur du fond, vue de l'œil.
float2 onWall(float3 p, float3 l) { return seen(p - l * ((p.z + 90.0) / l.z)); }

float3 dust(float2 p, float3 tint) {
  float3 sum = float3(0.0);
  for (int i = 0; i < 3; i++) {
    float s = 62.0 + float(i) * 41.0;
    float2 q = p + float2(ang.y * (14.0 + 16.0 * float(i)) + time * (1.5 + float(i)), time * (4.0 + 3.0 * float(i)));
    float2 cell = floor(q / s);
    float r = hash(cell + float(i) * 17.0);
    float2 at = (cell + 0.2 + 0.6 * float2(hash(cell + 3.1), hash(cell + 7.7))) * s;
    float size = 0.5 + 1.1 * hash(cell + 11.0) + 0.35 * float(i);
    float d = length(q - at);
    float tw = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(time * (0.5 + r) + r * 40.0), 2.0);
    sum += step(0.52, r) * tw * (smoothstep(size, 0.0, d) + 0.16 * exp(-d * d / (size * size * 9.0)));
  }
  return sum * (0.35 + 0.65 * tint);
}

// Brillance d'une finition. uv : position sur la carte ; h : demi-angle lampe / œil dans le plan de la carte ;
// lobe : part de lumière renvoyée vers l'œil ; gloss : reflet flou des panneaux. Rend la lumière ajoutée, col modifié.
float3 foil(float2 uv, float2 p, float3 base, float2 h, float lobe, float gloss, inout float3 col, float m) {
  float l = luma(base);
  float k = kind;
  float phase = h.x * 3.4 + h.y * 2.6 + dot(uv, float2(0.35, 0.5));
  float lit = 0.18 + 0.95 * lobe + 0.55 * gloss;
  float2 t = h * 6.0;
  if (k < 1.5) { // holo
    float n = noise(uv * float2(3.0, 5.0) + t * 0.3);
    return spectrum(phase + n * 0.35) * (0.10 + 0.55 * lit) * (0.35 + 0.8 * l);
  }
  if (k < 2.5) { // nébuleuse
    float n = noise(uv * 7.0 + t * 0.5) * 0.7 + noise(uv * 23.0 - t * 0.6) * 0.3;
    float2 cell = floor(p / 13.0);
    float r = hash(cell);
    float2 at = (cell + 0.25 + 0.5 * float2(hash(cell + 2.0), hash(cell + 5.0))) * 13.0;
    float orb = smoothstep(1.0 + 3.6 * r, 0.2, length(p - at)) * step(0.45, r);
    float glow = pow(0.5 + 0.5 * sin(r * 40.0 + h.x * 26.0 + h.y * 22.0), 3.0);
    return spectrum(phase + n * 0.8) * (0.08 + 0.42 * lit) * (0.35 + n) * (0.4 + 0.7 * l) + spectrum(phase + r) * orb * glow * lit * 0.55;
  }
  if (k < 3.5) { // reverse
    float2 cell = floor(p / 3.0);
    float r = hash(cell);
    float tw = pow(max(0.0, sin(r * 50.0 + h.x * 38.0 + h.y * 34.0)), 22.0) * step(0.5, r);
    return spectrum(phase + r * 0.25) * (0.05 + 0.30 * lit) + (0.4 + 0.6 * spectrum(phase + r)) * tw * lit * 0.8;
  }
  if (k < 4.5) { // fines lignes (Secret Rare, ex, V)
    float w = 0.9;
    float lines = pow(0.5 + 0.5 * sin((p.x - p.y) * w), 6.0);
    float cross = pow(0.5 + 0.5 * sin((p.x + p.y) * w), 6.0);
    float r = hash(floor(p / 2.5));
    float glint = pow(max(0.0, sin(r * 40.0 + h.x * 34.0 - h.y * 38.0)), 28.0);
    return spectrum(phase * 1.3 + lines * 0.2) * (0.06 + 0.52 * lit) * (0.35 + 0.85 * max(lines, cross * 0.6)) + float3(glint) * 0.55 * lit;
  }
  if (k < 5.5) { // texturée : relief tiré du dessin
    float2 s = frontSize;
    float2 e = 1.8 / s;
    float gx = luma(float3(front.eval((uv + float2(e.x, 0)) * s).rgb)) - luma(float3(front.eval((uv - float2(e.x, 0)) * s).rgb));
    float gy = luma(float3(front.eval((uv + float2(0, e.y)) * s).rgb)) - luma(float3(front.eval((uv - float2(0, e.y)) * s).rgb));
    float ridge = sin(dot(p, float2(0.8, 0.45)) * 1.9 + noise(uv * 34.0) * 7.0);
    float2 slope = clamp(float2(gx, gy), -0.22, 0.22) * 1.1 + float2(0.085, 0.05) * ridge;
    float spec = exp(-dot(h + slope, h + slope) * 16.0);
    float fine = noise(p * 0.45) * 0.6 + noise(p * 0.12) * 0.4;
    return spectrum(phase + (gx + gy) * 0.8 + fine * 0.3) * (0.07 + 0.30 * lit) * (0.35 + 0.9 * spec) * (0.45 + 0.45 * l) + float3(1.0, 0.97, 0.9) * spec * lit * 0.10;
  }
  if (k < 6.5) { // or
    float3 gold = float3(1.0, 0.78, 0.34);
    col = mix(base, gold * (0.35 + 0.95 * l), 0.22 * m);
    float grain = noise(uv * 90.0);
    return gold * lit * (0.16 + 0.26 * grain) * (1.25 - 0.6 * l) + spectrum(phase) * 0.06 * lit;
  }
  if (k < 7.5) { // argent gravé
    float brushed = noise(float2(uv.x * 4.0, uv.y * 220.0));
    col = mix(base, float3(0.86, 0.88, 0.92) * (0.5 + 0.6 * l), 0.07 * m);
    return (float3(0.95, 0.97, 1.0) * (0.10 + 0.32 * brushed) + spectrum(phase + brushed * 0.5) * 0.2) * lit * (0.4 + 0.7 * l);
  }
  if (k < 8.5) { // étoiles
    float2 cell = floor(p / 4.0);
    float r = hash(cell);
    float star = step(0.975, r) * pow(0.5 + 0.5 * sin(r * 80.0 + (h.x + h.y) * 40.0), 2.0);
    return spectrum(phase) * (0.05 + 0.30 * lit) + float3(star) * (0.3 + lit);
  }
  if (k < 9.5) { // foil : métal imprimé, larges bandes douces
    col = mix(base, base * base * 1.3, 0.3 * m);
    return spectrum(phase * 0.85) * (0.05 + 0.44 * lit) * (0.35 + 0.75 * l);
  }
  float2 cell = floor(p / 2.4); // paillettes arc-en-ciel (Starlight)
  float r = hash(cell);
  float tw = pow(max(0.0, sin(r * 60.0 + h.x * 40.0 + h.y * 44.0)), 12.0);
  return spectrum(phase + r * 0.5) * (0.06 + 0.36 * lit) + spectrum(r + phase) * tw * (0.25 + 0.6 * lit);
}

half4 main(float2 xy) {
  float small = min(hs.x, hs.y);
  float R = small * 0.092;           // rayon des coins (63 mm de large, coin de 3 mm)
  float T = max(1.0, small * 0.0095); // demi-épaisseur
  float ca = cos(ang.x);
  float sa = sin(ang.x);
  float cb = cos(ang.y);
  float sb = sin(ang.y);
  // Axes de la carte dans la scène (droite, bas, normale du recto).
  float3 U0 = float3(cb, sb * sa, -sb * ca);
  float3 V0 = float3(0.0, ca, sa);
  float cr = cos(roll);
  float sr = sin(roll);
  float3 U = U0 * cr + V0 * sr;
  float3 V = V0 * cr - U0 * sr;
  float3 N = float3(sb, -cb * sa, cb * ca);
  float3 L = normalize(float3(-0.42, -0.70, 0.80));

  float2 s = xy - centre;
  float3 A0 = -U * hs.x - V * hs.y;
  float3 A1 = U * hs.x - V * hs.y;
  float3 A2 = U * hs.x + V * hs.y;
  float3 A3 = -U * hs.x + V * hs.y;

  // Distance (écran) au contour de la carte.
  float2 c0 = seen(A0);
  float2 c1 = seen(A1);
  float2 c2 = seen(A2);
  float2 c3 = seen(A3);
  float off = quad(s, c0, c1, c2, c3);

  // Rayon de l'œil, dans le repère de la carte.
  float3 O = float3(0.0, 0.0, EYE);
  float3 d = normalize(float3(s, -EYE));
  float3 o = float3(dot(O, U), dot(O, V), dot(O, N));
  float3 r = float3(dot(d, U), dot(d, V), dot(d, N));
  float rz = abs(r.z) < 0.002 ? (r.z < 0.0 ? -0.002 : 0.002) : r.z;
  float side = rz < 0.0 ? 1.0 : -1.0; // recto ou verso tourné vers nous
  float t0 = (T * side - o.z) / rz;
  float t1 = (-T * side - o.z) / rz;
  float2 p = o.xy + r.xy * t0;
  float sd = rrect(p, R);
  // Taille d'un pixel de l'écran sur la carte, dans la direction du bord.
  float3 dx = normalize(float3(s + float2(px, 0), -EYE));
  float3 dy = normalize(float3(s + float2(0, px), -EYE));
  float2 pX = o.xy + float2(dot(dx, U), dot(dx, V)) * ((T * side - o.z) / min(-0.002, dot(dx, N) * side) * side);
  float2 pY = o.xy + float2(dot(dy, U), dot(dy, V)) * ((T * side - o.z) / min(-0.002, dot(dy, N) * side) * side);
  float fw = max(0.0005, length(float2(rrect(pX, R) - sd, rrect(pY, R) - sd)));
  float face = clamp(0.5 - sd / fw, 0.0, 1.0);

  // Tranche : première rencontre du rayon avec le contour, entre les deux faces.
  float solid = face;
  float3 edge = float3(0.0);
  if (face < 1.0 && off < 4.0 * T + 4.0) {
    float2 inv = 1.0 / float2(abs(r.x) < 1e-5 ? 1e-5 : r.x, abs(r.y) < 1e-5 ? 1e-5 : r.y);
    float2 a = (-hs - o.xy) * inv;
    float2 b = (hs - o.xy) * inv;
    float2 lo = min(a, b);
    float2 hi = max(a, b);
    float t = clamp(max(lo.x, lo.y), t0, t1);
    float speed = max(1e-4, length(r.xy));
    float2 e = o.xy + r.xy * t;
    float se = rrect(e, R);
    for (int i = 0; i < 7; i++) {
      t = clamp(t + max(se, 0.0) / speed, t0, t1);
      e = o.xy + r.xy * t;
      se = min(se, rrect(e, R));
    }
    float cover = clamp(0.5 - se / min(fw, 1.5), 0.0, 1.0);
    solid = max(face, cover);
    float2 q = abs(e) - hs + R;
    float2 en = normalize((q.x > 0.0 && q.y > 0.0 ? q : (q.x > q.y ? float2(1.0, 0.0) : float2(0.0, 1.0))) * sign(e));
    float3 EN = U * en.x + V * en.y;
    float z = (o.z + r.z * t) / T; // place dans l'épaisseur : âme de papier entre deux couches imprimées
    float3 paper = mix(float3(0.82, 0.80, 0.77), ambient(0.5 + 0.5 * e / hs) * 1.1 + 0.12, smoothstep(0.35, 0.95, abs(z)));
    float ed = max(0.0, dot(EN, L));
    float3 er = reflect(d, EN);
    edge = paper * (0.22 + 0.95 * ed) + float3(1.0, 0.95, 0.86) * (0.9 * pow(max(0.0, dot(er, L)), 10.0) + 0.45 * ed * ed);
  }

  // Lueur autour de la carte, de la couleur du bord le plus proche.
  float away = max(0.0, off + min(R, 0.25 * abs(N.z) * R));
  float facing = abs(dot(N, L));
  float2 ext = max(max(abs(c0), abs(c1)), max(abs(c2), abs(c3))) + 1.0;
  float3 rim = ambient(0.5 + 0.47 * clamp(s / ext, -1.0, 1.0) * float2(N.z < 0.0 ? -1.0 : 1.0, 1.0));
  rim = mix(float3(luma(rim)), rim, 1.7) + 0.05;
  float3 scene = float3(0.0);
  if (solid < 0.999) {
    // Décor.
    float2 buv = xy / res;
    float3 bg = ambient(0.5 + (buv - 0.5) * 0.62 + float2(ang.y, -ang.x) * 0.05 + 0.015 * float2(sin(time * 0.13), cos(time * 0.11)));
    float g = luma(bg);
    bg = max(float3(0.0), mix(float3(g), bg, 1.75));
    float beam = exp(-pow(dot(buv - float2(0.12, 0.0), float2(0.80, -0.42)) * 2.6, 2.0));
    float vig = smoothstep(1.25, 0.25, length((buv - float2(0.5, 0.44)) * float2(1.05, 1.0)));
    bg = bg * (0.12 + 0.52 * vig + 0.30 * beam * vig) + float3(0.012, 0.013, 0.018);

    // Ombre portée sur un fond placé derrière la carte.
    float sh = quad(s, onWall(A0, L), onWall(A1, L), onWall(A2, L), onWall(A3, L));
    bg *= 1.0 - 0.62 * smoothstep(54.0, -34.0, sh);
    float3 halo = max(rim, float3(0.0)) * (0.62 * exp(-away / 7.0) + 0.34 * exp(-away / 34.0) + 0.10 * exp(-away / 95.0)) * (0.30 + 0.85 * facing);
    scene = bg + halo + dust(s, rim) * 0.42 * (0.35 + 0.65 * vig);
  }

  if (solid > 0.001) {
    float2 uv = 0.5 + 0.5 * p / hs;
    if (side < 0.0) uv = turned > 0.5 ? float2(uv.y, uv.x) : float2(1.0 - uv.x, uv.y);
    float2 cuv = clamp(uv, 0.0015, 0.9985);
    float3 base = side > 0.0 ? float3(front.eval(cuv * frontSize).rgb) : float3(back.eval(cuv * backSize).rgb);
    float3 col = base;

    // Normale : carte à peine bombée, bord biseauté.
    float2 b = p / hs;
    float bevel = smoothstep(-2.6, -0.2, sd);
    float2 q = abs(p) - hs + R;
    float2 en = normalize((q.x > 0.0 && q.y > 0.0 ? q : (q.x > q.y ? float2(1.0, 0.0) : float2(0.0, 1.0))) * sign(p) + 1e-5);
    float2 bend = b * float2(0.085, 0.055) + en * bevel * 0.55;
    float3 F = normalize(N * side + U * bend.x + V * bend.y);
    float3 E = -d;
    float3 H = normalize(L + E);
    float3 rf = reflect(d, F);
    float nd = max(0.0, dot(F, L));
    float fres = 0.05 + 0.95 * pow(1.0 - max(0.0, dot(F, E)), 5.0);
    float shade = 0.30 + 0.72 * smoothstep(0.0, 0.80, nd);

    float m = 0.0;
    if (side > 0.0 && mode > 0.5) {
      float2 za = zone.xy;
      float2 zb = zone.xy + zone.zw;
      float f = 0.012;
      float inside = smoothstep(za.x - f, za.x + f, uv.x) * smoothstep(zb.x + f, zb.x - f, uv.x)
                   * smoothstep(za.y - f, za.y + f, uv.y) * smoothstep(zb.y + f, zb.y - f, uv.y);
      m = mode < 1.5 ? inside : (mode < 2.5 ? 1.0 - inside : 1.0);
    }
    float3 shine = float3(0.0);
    if (kind > 0.5 && m > 0.001) {
      float2 h = float2(dot(H, U) - bend.x, dot(H, V) - bend.y);
      float lobe = pow(max(0.0, dot(F, H)), 14.0);
      shine = foil(uv, uv * hs * 2.0, base, h, lobe, studio(rf, 0.32), col, m) * m;
    }
    // Vernis : reflet doux sur une carte simple, plus net et plus vif sur une carte brillante.
    float glossy = m > 0.5 ? 1.0 : 0.0;
    float coat = studio(rf, mix(0.20, 0.10, glossy)) * mix(0.085, 0.125, glossy) + fres * 0.30;
    // (lumières ajoutées « en écran » : les zones claires gardent leurs couleurs au lieu de virer au blanc)
    float3 added = min(shine * (0.45 + 0.55 * shade), float3(0.82));
    col = 1.0 - (1.0 - min(col * shade, float3(1.0))) * (1.0 - added) * (1.0 - float3(1.0, 0.98, 0.95) * min(coat, 0.8));
    // Filet de lumière sur l'arête.
    col += (rim * 0.5 + 0.35) * bevel * (0.10 + 1.1 * pow(max(0.0, dot(F, H)), 6.0)) * 0.75;
    scene = mix(scene, mix(edge, col, face), solid);
    // Un peu de la lueur déborde sur la carte, près du bord.
    scene += rim * 0.10 * smoothstep(-16.0, 0.0, sd) * face;
  }
  // Grain très fin : pas de marches dans les dégradés sombres.
  scene += (hash(xy * 1.7 + fract(time)) - 0.5) / 255.0 * 1.6;
  scene *= show;
  return half4(half3(clamp(scene, 0.0, 1.0)), 1.0);
}
`;
