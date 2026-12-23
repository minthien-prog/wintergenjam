// WebGL2 / WebGL1 GLSL Multi-Pass FBO Gaussian Bloom, Winter Fog & Procedural GPU SDF VFX Engine
// Designed for Winter GenJam (960x540 logical arena, 1920x1080 backing canvas).
// Zero external dependencies, 60fps batched rendering, graceful fallback if WebGL is unavailable.

const ARENA_W = 960
const ARENA_H = 540
const BLOOM_W = 480
const BLOOM_H = 270
const MAX_SHOCKWAVES = 8
const MAX_LIGHTS = 16
const MAX_VFX_QUADS = 256
const FLOATS_PER_VERTEX = 16 // aPos(2), aLocal(2), aParams0(4), aParams1(4), aColor(4)
const VERTS_PER_QUAD = 6

const VFX_TYPE = {
  slash: 0,
  shockwave: 1,
  burst: 2,
  beam: 3,
  shield: 4,
  trail: 5,
  vortex: 6,
  wake: 7,
  rune: 8
}

// Crisp glacier-cyan / frost-white / winter-sapphire defaults for snow/ice attacks
const DEFAULT_COLORS = {
  slash: [0.58, 0.89, 1.0],
  shockwave: [0.56, 0.88, 1.0],
  burst: [0.78, 0.96, 1.0],
  beam: [0.60, 0.92, 1.0],
  shield: [0.46, 0.92, 1.0],
  trail: [0.74, 0.93, 1.0],
  rune: [0.42, 0.92, 1.0],
  damage: [1.0, 0.26, 0.34]
}

const DEFAULT_DURATIONS = {
  slash: 0.28,
  shockwave: 0.46,
  burst: 0.32,
  beam: 0.36,
  shield: 0.44,
  trail: 0.22,
  rune: 0.52
}

// ============================================================================
// Shaders (GLSL ES 1.00 — natively compatible with both WebGL2 and WebGL1)
// ============================================================================

const FULLSCREEN_VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`

// Pass 0a: Bright-Pass Emissive Extract + Tight Optical Light Cores -> FBO A (480x270)
const EXTRACT_FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 vUv;

uniform sampler2D uScene;
uniform vec2 uArenaSize;
uniform int uLightCount;
uniform vec4 uLightPos[${MAX_LIGHTS}]; // xy: logical pos, z: radius, w: intensity
uniform vec3 uLightCol[${MAX_LIGHTS}]; // rgb 0..1

void main() {
  vec3 c = texture2D(uScene, vUv).rgb;
  float hi = max(c.r, max(c.g, c.b));
  float lo = min(c.r, min(c.g, c.b));
  float sat = hi - lo;

  // Extract only genuinely saturated/emissive bright sources (flames, braziers, lanterns, ice magic)
  // Neutral white/pale-blue snowdrifts have low saturation and stay 0.0 here!
  float emissive = smoothstep(0.26, 0.56, sat) * smoothstep(0.56, 0.90, hi);
  vec3 outCol = c * emissive * 0.85;

  // Inject crisp compact emissive cores at active light sources so Gaussian blur
  // turns them into real optical bloom halos instead of flat radial blotches!
  vec2 arenaPos = vec2(vUv.x * uArenaSize.x, (1.0 - vUv.y) * uArenaSize.y);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= uLightCount) break;
    vec4 lp = uLightPos[i];
    vec3 lc = uLightCol[i];
    vec2 d = arenaPos - lp.xy;
    float distSq = dot(d, d);
    float rad = max(lp.z, 16.0);
    // Compact optical core + soft inner falloff for silky multi-pass blur
    float coreR = clamp(rad * 0.22, 8.0, 42.0);
    float haloR = clamp(rad * 0.52, 18.0, 96.0);
    float core = exp(-distSq / max(coreR * coreR, 1.0));
    float halo = exp(-distSq / max(haloR * haloR, 1.0)) * 0.34;
    outCol += lc * ((core + halo) * lp.w * 0.85);
  }

  gl_FragColor = vec4(clamp(outCol, 0.0, 1.0), 1.0);
}
`

// Pass 0b: Separable 9-Tap Gaussian Blur (Horizontal / Vertical ping-pong)
const BLUR_FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 vUv;

uniform sampler2D uTex;
uniform vec2 uDir; // (stepX, 0) or (0, stepY)

void main() {
  vec3 sum = texture2D(uTex, vUv).rgb * 0.227027;
  sum += texture2D(uTex, clamp(vUv + uDir * 1.0, vec2(0.001), vec2(0.999))).rgb * 0.1945946;
  sum += texture2D(uTex, clamp(vUv - uDir * 1.0, vec2(0.001), vec2(0.999))).rgb * 0.1945946;
  sum += texture2D(uTex, clamp(vUv + uDir * 2.0, vec2(0.001), vec2(0.999))).rgb * 0.1216216;
  sum += texture2D(uTex, clamp(vUv - uDir * 2.0, vec2(0.001), vec2(0.999))).rgb * 0.1216216;
  sum += texture2D(uTex, clamp(vUv + uDir * 3.0, vec2(0.001), vec2(0.999))).rgb * 0.054054;
  sum += texture2D(uTex, clamp(vUv - uDir * 3.0, vec2(0.001), vec2(0.999))).rgb * 0.054054;
  sum += texture2D(uTex, clamp(vUv + uDir * 4.0, vec2(0.001), vec2(0.999))).rgb * 0.016216;
  sum += texture2D(uTex, clamp(vUv - uDir * 4.0, vec2(0.001), vec2(0.999))).rgb * 0.016216;
  gl_FragColor = vec4(sum, 1.0);
}
`

// Pass 1: Final Post-Processing Composite (Shockwaves + FBO Bloom + Winter Fog + Weather + Frost Vignette)
const POST_FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 vUv;

uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec2 uArenaSize;
uniform float uTime;
uniform float uHpRatio;
uniform float uDamageFlash;
uniform float uHasBloom;
uniform vec2 uCandlePos;      // screen-space logical coords (0..960, 0..540) for warm flame fog-parting
uniform vec3 uCamera;         // xy: camera world center (0..960, 0..540), z: zoom (>= 1.0)
uniform vec3 uWeatherWeights; // x: powderfall, y: hard_crust, z: black_ice

uniform int uShockCount;
uniform vec4 uShockPos[${MAX_SHOCKWAVES}];   // xy: logical pos, z: current radius, w: ring width
uniform vec4 uShockParam[${MAX_SHOCKWAVES}]; // x: strength, y: progress (0..1), z: heavyFlag, w: unused

// Fast deterministic 2D hashes
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}

// Smooth 2D value noise for drifting winter fog
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// 3-octave fractal Brownian motion for layered winter mist
float fbmFog(vec2 p) {
  float v = 0.0;
  float amp = 0.54;
  for (int i = 0; i < 3; i++) {
    v += amp * vnoise(p);
    p = p * 2.03 + vec2(17.1, 31.7);
    amp *= 0.5;
  }
  return v;
}

// Cellular Voronoi returning (closest dist, edge dist) for crystalline low-HP frost
vec2 voronoiFrost(vec2 x) {
  vec2 n = floor(x);
  vec2 f = fract(x);
  float md = 8.0;
  float md2 = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md) {
        md2 = md;
        md = d;
      } else if (d < md2) {
        md2 = d;
      }
    }
  }
  return vec2(sqrt(md), sqrt(md2) - sqrt(md));
}

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

void main() {
  vec2 uv = vUv;
  // Convert GL UV (bottom-left origin) to logical arena coords (top-left origin 960x540)
  vec2 arenaPos = vec2(uv.x * uArenaSize.x, (1.0 - uv.y) * uArenaSize.y);

  // --------------------------------------------------------------------------
  // 1. Radial Shockwave & Frost Refraction Distortion (up to 8 active)
  // --------------------------------------------------------------------------
  vec2 uvOffset = vec2(0.0);
  float chromaAmount = 0.0;
  float ringSpecular = 0.0;

  for (int i = 0; i < ${MAX_SHOCKWAVES}; i++) {
    if (i >= uShockCount) break;
    vec4 sp = uShockPos[i];
    vec4 spr = uShockParam[i];
    vec2 delta = arenaPos - sp.xy;
    float dist = length(delta);
    float ringDist = dist - sp.z;
    float rw = max(sp.w, 6.0);
    float band = exp(-(ringDist * ringDist) / (rw * rw));
    float isHeavy = spr.z;
    // Heavy impacts add a trailing inner refractive echo ring
    float band2 = 0.0;
    float ringDist2 = dist - sp.z * 0.72;
    if (isHeavy > 0.5) {
      float rw2 = max(rw * 0.68, 4.5);
      band2 = exp(-(ringDist2 * ringDist2) / (rw2 * rw2)) * 0.65;
    }
    float totalBand = band + band2;
    float fade = (1.0 - spr.y);
    fade *= fade;
    if (totalBand > 0.002 && dist > 0.5) {
      vec2 dir = delta / dist;
      float waveSign = sin(clamp(ringDist / rw, -1.5, 1.5) * 2.094395);
      float dispPx = waveSign * band * spr.x * fade;
      if (band2 > 0.002) {
        float waveSign2 = sin(clamp(ringDist2 / max(rw * 0.68, 4.5), -1.5, 1.5) * 2.094395);
        dispPx += waveSign2 * band2 * spr.x * 0.75 * fade;
      }
      uvOffset += vec2(dir.x / uArenaSize.x, -dir.y / uArenaSize.y) * dispPx;
      float chromaMul = isHeavy > 0.5 ? 0.00046 : 0.00028;
      chromaAmount += totalBand * spr.x * fade * chromaMul;
      ringSpecular += totalBand * fade * clamp(spr.x * 0.018, 0.0, 0.34);
    }
  }

  // Damage chromatic edge jolt
  vec2 fromCenter = uv - 0.5;
  float centerDist = length(fromCenter);
  float dmgJolt = uDamageFlash * uDamageFlash;
  chromaAmount += dmgJolt * (0.002 + centerDist * 0.009);
  if (dmgJolt > 0.001) {
    uvOffset += fromCenter * (dmgJolt * 0.014 * sin(uTime * 55.0));
  }

  vec2 sampleUv = clamp(uv + uvOffset, vec2(0.001), vec2(0.999));

  // Sample scene with optional chromatic dispersion at shockwave rings / damage jolt
  vec3 sceneCol;
  if (chromaAmount > 0.00015) {
    vec2 cVec = fromCenter + uvOffset * 25.0;
    float cLen = length(cVec);
    vec2 chromaDir = cLen > 0.0001 ? (cVec / cLen) : vec2(1.0, 0.0);
    vec2 cOff = chromaDir * chromaAmount;
    float r = texture2D(uScene, clamp(sampleUv + cOff, vec2(0.001), vec2(0.999))).r;
    float g = texture2D(uScene, sampleUv).g;
    float b = texture2D(uScene, clamp(sampleUv - cOff, vec2(0.001), vec2(0.999))).b;
    sceneCol = vec3(r, g, b);
  } else {
    sceneCol = texture2D(uScene, sampleUv).rgb;
  }

  // Subtle crystalline specular glint on shockwave crest (soft-screen so snow never clips)
  sceneCol += vec3(0.68, 0.92, 1.0) * ringSpecular * 0.22 * (1.0 - clamp(sceneCol, 0.0, 1.0) * 0.65);

  // --------------------------------------------------------------------------
  // 2. Real Multi-Pass FBO Separable Gaussian Bloom Composite
  // --------------------------------------------------------------------------
  if (uHasBloom > 0.5) {
    vec3 bloomCol = texture2D(uBloom, sampleUv).rgb;
    float bloomMag = max(bloomCol.r, max(bloomCol.g, bloomCol.b));
    if (bloomMag > 0.002) {
      float baseLum = luma(sceneCol);
      // Warm/colored chromatic bounce tint on bright snow (replaces cheap flat circles!)
      vec3 bloomHue = bloomCol / max(bloomMag, 0.001);
      float bounceAmt = clamp(bloomMag * 0.28, 0.0, 0.28) * smoothstep(0.40, 0.94, baseLum);
      sceneCol = mix(sceneCol, sceneCol * mix(vec3(1.0), bloomHue * 1.06, 0.45), bounceAmt);

      // Filmic soft-screen optical glow: rich around flames/lanterns/braziers, zero snow clipping
      vec3 screenWeight = 1.0 - clamp(sceneCol, 0.0, 1.0) * 0.64;
      sceneCol += bloomCol * 0.46 * screenWeight;
    }
  }

  // --------------------------------------------------------------------------
  // 3. Weather-Reactive Atmospheric Grading & Volumetric Cold Light Shafts
  // --------------------------------------------------------------------------
  float shaftCoord = uv.x * 1.15 + uv.y * 0.62;
  float shaft1 = max(sin(shaftCoord * 9.0 - uTime * 0.22) * 0.5 + 0.5, 0.0001);
  float shaft2 = max(sin(shaftCoord * 16.5 + uTime * 0.14 + 1.7) * 0.5 + 0.5, 0.0001);
  float shafts = pow(shaft1, 3.0) * 0.65 + pow(shaft2, 4.0) * 0.35;
  shafts *= smoothstep(0.05, 0.95, uv.y) * (0.45 + 0.55 * smoothstep(0.0, 0.7, 1.0 - uv.x * 0.5));
  vec3 shaftAtten = 1.0 - clamp(sceneCol, 0.0, 1.0) * 0.68;

  // All weather multipliers <= 1.0 so snowdrifts & trenches retain rich depth
  vec3 powderCol = sceneCol * vec3(0.95, 0.975, 1.00) + vec3(0.008, 0.014, 0.022) * shafts * shaftAtten;
  vec3 hardContrast = mix(vec3(0.46), sceneCol, 1.05);
  vec3 hardCol = hardContrast * vec3(0.92, 0.96, 1.00) + vec3(0.006, 0.014, 0.030) * shafts * shaftAtten;
  float iceSheen = pow(max(0.0001, sin((uv.x * 5.0 - uv.y * 3.0) * 3.14159 + uTime * 0.45)), 6.0);
  vec3 iceCol = sceneCol * vec3(0.91, 0.975, 1.00) + vec3(0.010, 0.026, 0.036) * (shafts + iceSheen * 0.28) * shaftAtten;

  vec3 w = uWeatherWeights;
  float wSum = max(w.x + w.y + w.z, 0.001);
  sceneCol = (powderCol * w.x + hardCol * w.y + iceCol * w.z) / wSum;

  // --------------------------------------------------------------------------
  // 4. Layered Drifting Winter Fog / Mist with Warm Flame Fog-Parting
  //    Anchored in world coordinates so mist pans naturally with the camera!
  // --------------------------------------------------------------------------
  vec2 aspectUv = vec2(uv.x * (uArenaSize.x / uArenaSize.y), uv.y);
  float camZoom = max(uCamera.z, 0.1);
  vec2 worldPos = uCamera.xy + (arenaPos - uArenaSize * 0.5) / camZoom;
  vec2 worldUv = worldPos / uArenaSize;
  vec2 worldAspectUv = vec2(worldUv.x * (uArenaSize.x / uArenaSize.y), worldUv.y);

  // Two slow parallax fBm mist layers drifting across the world courtyard
  float fogA = fbmFog(worldAspectUv * 3.2 + vec2(uTime * 0.042, -uTime * 0.018));
  float fogB = fbmFog(worldAspectUv * 6.0 + vec2(-uTime * 0.026, uTime * 0.015) + vec2(4.2, 1.9));
  float mistPattern = clamp(fogA * 0.66 + fogB * 0.34, 0.0, 1.0);
  float wisp = smoothstep(0.28, 0.82, mistPattern);

  // Denser moody mist hugging courtyard perimeter & corners, light wisps across open arena
  vec2 worldEdge = abs(worldUv - 0.5) * 2.0; // 0 at arena center, 1 at courtyard fence
  float perimMask = smoothstep(0.42, 1.04, max(worldEdge.x, worldEdge.y)) * 0.72
                  + smoothstep(0.55, 1.25, length(worldEdge)) * 0.45;
  float fogDensity = (0.045 + perimMask * 0.24) * (0.55 + 0.65 * wisp);

  // Warm flame fog-parting around Candle Girl (measured in world pixels via screen delta / zoom)
  float distCandle = length(arenaPos - uCandlePos) / camZoom;
  float partFactor = smoothstep(52.0, 178.0, distCandle);
  float warmRim = exp(-pow(max(abs(distCandle - 108.0) / 52.0, 0.0001), 2.0)) * wisp;
  fogDensity *= (0.14 + 0.86 * partFactor);

  // Cool blue-slate winter mist with subtle warm golden flame scatter near the parting rim
  vec3 coldMistCol = mix(vec3(0.54, 0.69, 0.81), vec3(0.74, 0.86, 0.93), wisp);
  vec3 mistCol = mix(coldMistCol, vec3(0.96, 0.84, 0.64), clamp(warmRim * 0.42, 0.0, 0.42));
  sceneCol = mix(sceneCol, mistCol, clamp(fogDensity, 0.0, 0.32));

  // --------------------------------------------------------------------------
  // 5. Storybook Subtle Vignette + Low-HP Creeping Frost-Crystal Vignette
  // --------------------------------------------------------------------------
  vec2 vigUv = (uv - 0.5) * vec2(1.05, 1.12);
  float vigDist = length(vigUv);
  float baseVig = smoothstep(0.55, 0.96, vigDist);
  sceneCol *= (1.0 - baseVig * 0.14);

  // Creeping Voronoi frost crystals as hpRatio drops below 0.68
  float frostStrength = smoothstep(0.68, 0.10, uHpRatio);
  if (frostStrength > 0.005) {
    vec2 vor1 = voronoiFrost(aspectUv * 13.5);
    vec2 vor2 = voronoiFrost(aspectUv * 27.0 + vec2(3.7, 1.9));
    float crystalMask = smoothstep(0.46 - frostStrength * 0.24, 0.86 - frostStrength * 0.12, vigDist + (vor1.x - 0.45) * 0.22);
    float facetEdge = smoothstep(0.14, 0.01, vor1.y) * 0.65 + smoothstep(0.12, 0.01, vor2.y) * 0.35;
    float pulse = 0.88 + 0.12 * sin(uTime * (2.6 + (1.0 - uHpRatio) * 4.0));
    float fAlpha = clamp(crystalMask * frostStrength * 0.72 * pulse, 0.0, 0.78);
    vec3 frostBase = mix(vec3(0.46, 0.78, 0.96), vec3(0.86, 0.96, 1.0), clamp(facetEdge + vor1.x * 0.35, 0.0, 1.0));
    sceneCol = mix(sceneCol, frostBase, fAlpha * 0.58);
    sceneCol += vec3(0.65, 0.90, 1.0) * (facetEdge * crystalMask * frostStrength * 0.38);
  }

  // Brief crimson-frost flash on player damage
  if (uDamageFlash > 0.002) {
    float edgeMask = smoothstep(0.24, 0.82, vigDist);
    vec3 dmgTint = mix(vec3(0.95, 0.18, 0.28), vec3(1.0, 0.42, 0.48), edgeMask);
    sceneCol = mix(sceneCol, dmgTint, uDamageFlash * (0.14 + edgeMask * 0.34));
    sceneCol += vec3(0.95, 0.22, 0.30) * (uDamageFlash * edgeMask * 0.22);
  }

  gl_FragColor = vec4(clamp(sceneCol, 0.0, 1.0), 1.0);
}
`

// ============================================================================
// Pass 2: Batched Procedural SDF VFX Shader (Premultiplied Alpha + Additive)
// ============================================================================

const VFX_VERT = `
attribute vec2 aPos;     // logical arena coords (0..960, 0..540)
attribute vec2 aLocal;   // local pixel coords relative to effect origin/axis
attribute vec4 aParams0; // x: type, y: progress (0..1), z: angle/length, w: halfAngle/width
attribute vec4 aParams1; // x: radius, y: count/heavy, z: intensity, w: seed
attribute vec4 aColor;   // rgb 0..1, a: base opacity

uniform vec2 uArenaSize;

varying vec2 vLocal;
varying vec4 vParams0;
varying vec4 vParams1;
varying vec4 vColor;

void main() {
  vLocal = aLocal;
  vParams0 = aParams0;
  vParams1 = aParams1;
  vColor = aColor;

  // Logical (0..960, 0..540, top-left origin) -> Clip space (-1..1, bottom-left origin)
  vec2 clip = vec2(
    (aPos.x / uArenaSize.x) * 2.0 - 1.0,
    1.0 - (aPos.y / uArenaSize.y) * 2.0
  );
  gl_Position = vec4(clip, 0.0, 1.0);
}
`

const VFX_FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

uniform float uTime;

varying vec2 vLocal;
varying vec4 vParams0;
varying vec4 vParams1;
varying vec4 vColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Hexagonal grid distance to nearest hex edge (0 at edge, ~0.5 at hex center)
float hexEdgeDist(vec2 p) {
  vec2 r = vec2(1.0, 1.7320508);
  vec2 h = r * 0.5;
  vec2 a = mod(p, r) - h;
  vec2 b = mod(p - h, r) - h;
  vec2 gv = dot(a, a) < dot(b, b) ? a : b;
  float x = abs(gv.x);
  float y = abs(gv.y);
  return 0.5 - max(dot(vec2(x, y), normalize(r)), x);
}

void main() {
  float vfxType = vParams0.x;
  float progress = clamp(vParams0.y, 0.0, 1.0);
  vec3 baseCol = vColor.rgb;
  float alphaMul = vColor.a;
  float intensity = vParams1.z;
  float seed = vParams1.w;

  // Premultiplied output:
  // rgb = inkCol * inkAlpha + additiveGlow
  // a   = inkAlpha (0.0 => pure additive glow, >0 => ink contrast under glow)
  vec3 outGlow = vec3(0.0);
  vec3 outInk = vec3(0.0);
  float outInkAlpha = 0.0;

  // --------------------------------------------------------------------------
  // TYPE 0: SLASH (glacier frost-cyan / snow-crystal curved SDF crescent arc)
  // --------------------------------------------------------------------------
  if (vfxType < 0.5) {
    float angle = vParams0.z;
    float halfAngle = max(vParams0.w, 0.25);
    float range = max(vParams1.x, 12.0);

    float r = length(vLocal);
    float theta = atan(vLocal.y, vLocal.x + 1e-6);
    float dAng = mod(theta - angle + PI, TAU) - PI;

    // Sweeping arc head moves from -halfAngle to +halfAngle
    float sweepEase = 1.0 - pow(max(1.0 - progress, 0.0001), 2.4);
    float headAng = mix(-halfAngle * 0.92, halfAngle * 1.05, sweepEase);
    float tailAng = mix(-halfAngle * 1.15, halfAngle * 0.45, smoothstep(0.18, 1.0, progress));

    // Normalized position along the active blade arc
    float angSpan = max(headAng - tailAng, 0.08);
    float arcT = (dAng - tailAng) / angSpan;
    float inArc = smoothstep(0.0, 0.22, arcT) * (1.0 - smoothstep(0.86, 1.0, arcT));
    float boundsMask = 1.0 - smoothstep(halfAngle * 0.92, halfAngle * 1.12, abs(dAng));
    inArc *= boundsMask;

    // Crescent radius profile: tapers to sharp points at tail & tip
    float taper = sin(clamp(arcT, 0.0, 1.0) * PI);
    float thickness = range * (0.13 + 0.16 * taper) * (1.0 - progress * 0.42);
    float outerR = range * (0.92 + 0.08 * sweepEase);
    float midR = outerR - thickness * 0.45;
    float radialDist = abs(r - midR) / max(thickness, 2.0);

    float coreMask = exp(-radialDist * radialDist * 3.8) * inArc;
    float outerGlow = exp(-radialDist * radialDist * 1.15) * inArc;
    float leadD = (r - (outerR - 2.0)) / max(thickness * 0.26, 1.8);
    float leadEdge = exp(-(leadD * leadD)) * smoothstep(0.45, 0.98, arcT) * inArc;

    // Crystalline snow-sparkle flecks riding along the frost slash
    float streak = 0.78 + 0.22 * sin(r * 0.42 - progress * 14.0 + dAng * 6.0 + seed);
    float sparkle = step(0.86, hash12(floor(vLocal * 0.28 + vec2(seed, progress * 12.0)))) * outerGlow;
    float fade = smoothstep(0.0, 0.10, progress) * (1.0 - smoothstep(0.52, 1.0, progress));

    // Deep winter-sapphire ink rim so snow-frost slashes pop crisply against bright snow
    float inkBand = smoothstep(0.88, 0.35, radialDist) * inArc * fade;
    outInk = mix(vec3(0.09, 0.18, 0.32), baseCol * 0.26, 0.35);
    outInkAlpha = inkBand * 0.48 * alphaMul;

    vec3 frostWhite = mix(baseCol, vec3(0.94, 0.99, 1.0), 0.80);
    outGlow = (baseCol * outerGlow * 0.82 + frostWhite * (coreMask * 0.92 + leadEdge * 1.12 + sparkle * 0.95)) * streak * fade * intensity * alphaMul;
  }

  // --------------------------------------------------------------------------
  // TYPE 1: SHOCKWAVE (expanding refractive frost ring + crystalline starburst)
  //         vParams1.y > 0.5 => Heavy double-ring + 12-point frost-nova!
  // --------------------------------------------------------------------------
  else if (vfxType < 1.5) {
    float maxR = max(vParams1.x, 16.0);
    float heavy = vParams1.y;
    float r = length(vLocal);
    float theta = atan(vLocal.y, vLocal.x + 1e-6);

    float ease = 1.0 - pow(max(1.0 - progress, 0.0001), 2.6);
    float curR = maxR * (0.12 + 0.88 * ease);
    float ringW = mix(maxR * 0.13, maxR * 0.035, progress);
    ringW = max(ringW, 2.5);

    float d1 = (r - curR) / ringW;
    float d2 = (r - curR * 0.72) / (ringW * 0.68);
    float ring1 = exp(-(d1 * d1));
    float ring2 = exp(-(d2 * d2)) * (heavy > 0.5 ? 0.82 : 0.45);

    // Crystalline radial starburst (8-point standard, 12-point frost-nova when heavy!)
    float rayFreq = heavy > 0.5 ? 6.0 : 4.0;
    float starRays = pow(max(abs(cos(theta * rayFreq + seed)), 0.0001), 6.0) * 0.72
                   + pow(max(abs(cos(theta * rayFreq * 2.0 - seed)), 0.0001), 10.0) * 0.35;
    float starEnv = exp(-r / max(curR * (heavy > 0.5 ? 0.95 : 0.85), 8.0)) * (1.0 - smoothstep(0.05, 0.66, progress));
    float star = starRays * starEnv;

    // Snow-crystal glints scattered along the shockwave ring
    float snowGlint = step(0.88, hash12(floor(vLocal * 0.24 + vec2(seed * 3.1, progress * 8.0)))) * (ring1 + ring2);

    float fade = (1.0 - progress) * (1.0 - progress * 0.35);
    // Preserve warm golden-amber hue for Kindled Hearth / warm shocks, frost-white for ice shocks
    float warmth = clamp(baseCol.r - baseCol.b, 0.0, 1.0);
    vec3 rimTarget = mix(vec3(0.95, 0.99, 1.0), vec3(1.0, 0.92, 0.68), warmth);
    vec3 rimCol = mix(baseCol, rimTarget, 0.56);

    // High-contrast ink ring on snow (deep slate for frost, dark plum-umber for warm ember)
    vec3 inkBase = mix(vec3(0.10, 0.20, 0.36), vec3(0.28, 0.12, 0.08), warmth);
    outInk = mix(inkBase, baseCol * 0.22, 0.4);
    outInkAlpha = clamp((ring1 + ring2 * 0.45 * heavy) * 0.26 * fade * alphaMul, 0.0, 0.46);

    outGlow = (baseCol * (ring1 * 0.92 + ring2) + rimCol * (ring1 * ring1 * 0.82 + star * (heavy > 0.5 ? 1.4 : 1.15) + snowGlint * 0.85)) * fade * intensity * alphaMul;
  }

  // --------------------------------------------------------------------------
  // TYPE 2: BURST (high-energy crystalline frost/snow starburst flash)
  //         vParams0.z > 0.5 => Heavy 12-point crystalline frost-nova!
  // --------------------------------------------------------------------------
  else if (vfxType < 2.5) {
    float maxR = max(vParams1.x, 12.0);
    float heavy = vParams0.z;
    float rays = clamp(vParams1.y, 4.0, 16.0);
    float r = length(vLocal);
    float theta = atan(vLocal.y, vLocal.x + 1e-6);

    float ease = 1.0 - pow(max(1.0 - progress, 0.0001), 2.2);
    float normR = r / max(maxR * (0.35 + 0.75 * ease), 4.0);

    // Alternating spiky frost-crystal rays
    float rayA = pow(max(0.5 + 0.5 * cos(theta * rays + seed), 0.0001), heavy > 0.5 ? 6.0 : 5.0);
    float rayB = pow(max(0.5 + 0.5 * cos(theta * rays * 0.5 - seed * 1.3), 0.0001), 7.0);
    float rayShape = (rayA * 0.68 + rayB * 0.55);
    float rayLen = (heavy > 0.5 ? 0.48 : 0.42) + 0.65 * rayShape;
    float starBody = smoothstep(rayLen, 0.0, normR) * (0.45 + 0.55 * rayShape);

    // Hot frost-white core flash
    float coreFlash = exp(-normR * normR * 9.0) * (1.0 - smoothstep(0.0, 0.55, progress));

    // Expanding ice-shard sparks (double staggered shard ring when heavy)
    float sparkRingR = maxR * (0.2 + 0.88 * ease);
    float sd = (r - sparkRingR) / max(maxR * 0.12, 3.0);
    float sparkBand = exp(-(sd * sd));
    float sparkDots = pow(max(0.5 + 0.5 * cos(theta * (rays + 4.0) + seed * 2.1 + progress * 1.4), 0.0001), 10.0);
    float sparks = sparkBand * sparkDots * (1.0 - progress);
    if (heavy > 0.5) {
      float sd2 = (r - sparkRingR * 0.65) / max(maxR * 0.10, 2.5);
      float sparkDots2 = pow(max(0.5 + 0.5 * cos(theta * rays - seed * 1.1 - progress * 2.0), 0.0001), 9.0);
      sparks += exp(-(sd2 * sd2)) * sparkDots2 * (1.0 - progress) * 0.8;
    }

    float fade = (1.0 - smoothstep(0.15, 1.0, progress));
    outInk = vec3(0.10, 0.22, 0.36);
    outInkAlpha = starBody * (heavy > 0.5 ? 0.24 : 0.15) * fade * alphaMul;

    vec3 hotCore = mix(baseCol, vec3(0.95, 0.99, 1.0), 0.82);
    outGlow = (baseCol * starBody * 0.92 + hotCore * (coreFlash * 1.2 + sparks * 1.1)) * fade * intensity * alphaMul;
  }

  // --------------------------------------------------------------------------
  // TYPE 3: BEAM (shimmering animated frost/heal energy ribbon with sine waves)
  // --------------------------------------------------------------------------
  else if (vfxType < 3.5) {
    float beamLen = max(vParams0.z, 2.0);
    float halfW = max(vParams0.w, 4.0);

    float along = clamp(vLocal.x, 0.0, beamLen);
    float dSeg = length(vec2(vLocal.x - along, vLocal.y));

    float lifeEnv = smoothstep(0.0, 0.12, progress) * (1.0 - smoothstep(0.45, 1.0, progress));
    float wNow = halfW * (0.55 + 0.45 * lifeEnv);

    // Flowing dual sine wave ribbons
    float wave1 = sin(vLocal.x * 0.075 - uTime * 22.0 + seed) * wNow * 0.34;
    float wave2 = sin(vLocal.x * 0.13 + uTime * 15.0 - seed * 1.7) * wNow * 0.22;
    float w1d = (vLocal.y - wave1) / max(wNow * 0.28, 1.4);
    float w2d = (vLocal.y - wave2) / max(wNow * 0.24, 1.2);
    float ribbon1 = exp(-(w1d * w1d));
    float ribbon2 = exp(-(w2d * w2d)) * 0.75;

    float segSpanMask = smoothstep(-wNow, wNow * 0.5, vLocal.x) * (1.0 - smoothstep(beamLen - wNow * 0.5, beamLen + wNow, vLocal.x));
    float c1 = dSeg / max(wNow * 0.32, 1.5);
    float a1 = dSeg / max(wNow * 1.05, 3.0);
    float core = exp(-(c1 * c1));
    float aura = exp(-(a1 * a1));

    // Endpoint flares
    float flare0 = exp(-dot(vLocal, vLocal) / max(wNow * wNow * 2.2, 12.0));
    vec2 dEnd1 = vec2(vLocal.x - beamLen, vLocal.y);
    float flare1 = exp(-dot(dEnd1, dEnd1) / max(wNow * wNow * 2.2, 12.0));

    outInk = baseCol * 0.20;
    outInkAlpha = aura * 0.18 * lifeEnv * alphaMul;

    vec3 hotCore = mix(baseCol, vec3(0.96, 1.0, 1.0), 0.78);
    float energy = aura * 0.65 + (ribbon1 + ribbon2) * segSpanMask * 0.6 + (flare0 + flare1) * 0.75;
    outGlow = (baseCol * energy + hotCore * (core * 1.05 + (flare0 + flare1) * 0.45)) * lifeEnv * intensity * alphaMul;
  }

  // --------------------------------------------------------------------------
  // TYPE 4: SHIELD (crystalline cyan-gold hexagonal frost-barrier ripple)
  // --------------------------------------------------------------------------
  else if (vfxType < 4.5) {
    float angle = vParams0.z;
    float radius = max(vParams1.x, 16.0);

    float r = length(vLocal);
    float theta = atan(vLocal.y, vLocal.x + 1e-6);
    float dAng = mod(theta - angle + PI, TAU) - PI;

    float arcMask = smoothstep(1.48, 0.55, abs(dAng));
    float shellR = radius * (0.86 + 0.22 * progress);
    float sb = (r - shellR) / max(radius * 0.26, 5.0);
    float orim = (r - shellR) / max(radius * 0.08, 2.2);
    float shellBand = exp(-(sb * sb));
    float outerRim = exp(-(orim * orim));

    float hexD = hexEdgeDist(vLocal * 0.14 + vec2(seed, seed * 0.7));
    float hexLines = smoothstep(0.11, 0.015, hexD);

    vec2 apex = vec2(cos(angle), sin(angle)) * (radius * 0.75);
    float apexDist = length(vLocal - apex);
    float rippleR = radius * 1.65 * progress;
    float rd = (apexDist - rippleR) / max(radius * 0.22, 4.0);
    float ripple = exp(-(rd * rd));

    float fade = smoothstep(0.0, 0.08, progress) * (1.0 - smoothstep(0.45, 1.0, progress));
    float warmth = clamp(baseCol.r - baseCol.b, 0.0, 1.0);
    // Golden-cyan prism flare for Ricochet Glaze bank shots, crisp ice highlight for Rook shield
    vec3 prismHighlight = mix(vec3(0.88, 0.97, 1.0), vec3(0.70, 0.96, 1.0), warmth);
    vec3 col = mix(baseCol, prismHighlight, clamp(ripple * 0.72 + outerRim * 0.38, 0.0, 1.0));

    outInk = mix(vec3(0.06, 0.18, 0.30), vec3(0.24, 0.16, 0.06), warmth * 0.65);
    outInkAlpha = shellBand * arcMask * 0.26 * fade * alphaMul;

    float shieldVal = (shellBand * (0.38 + hexLines * 0.85) + outerRim * 0.95 + ripple * (0.4 + hexLines * 0.9)) * arcMask;
    outGlow = col * shieldVal * fade * intensity * alphaMul;
  }

  // --------------------------------------------------------------------------
  // TYPE 5: TRAIL (smooth additive frost-wind comet streak)
  //         vParams1.y > 0.5 => Big Snowball intense icy-gold frost-comet wake!
  // --------------------------------------------------------------------------
  else if (vfxType < 5.5) {
    float tailLen = max(vParams0.z, 12.0);
    float rad = max(vParams1.x, 4.0);
    float isBig = vParams1.y;

    float headT = clamp(-vLocal.x / tailLen, 0.0, 1.0);
    float aheadMask = 1.0 - smoothstep(0.0, rad * 1.15, vLocal.x);
    float behindMask = 1.0 - smoothstep(0.0, 1.0, headT);

    float wAtX = rad * mix(1.0, 0.14, headT);
    float wisp = sin(vLocal.x * 0.14 + uTime * 18.0 + seed) * wAtX * 0.18 * headT;
    float perpDist = abs(vLocal.y - wisp) / max(wAtX, 1.2);

    float body = exp(-perpDist * perpDist * 2.2) * aheadMask * behindMask;
    float core = exp(-perpDist * perpDist * 6.5) * aheadMask * pow(max(behindMask, 0.0001), 1.6);
    float headGlow = exp(-dot(vLocal, vLocal) / max(rad * rad * 1.2, 4.0));

    float fade = (1.0 - progress);
    vec3 hotCol = isBig > 0.5
      ? vec3(1.0, 0.92, 0.68)
      : mix(baseCol, vec3(0.95, 0.99, 1.0), 0.58);

    if (isBig > 0.5) {
      float ribOff = wAtX * 0.62;
      float r1d = (abs(vLocal.y) - ribOff + sin(vLocal.x * 0.11 - uTime * 24.0 + seed) * wAtX * 0.14) / max(wAtX * 0.22, 1.8);
      float ribbons = exp(-(r1d * r1d)) * aheadMask * behindMask;
      outInk = vec3(0.10, 0.24, 0.38);
      outInkAlpha = body * 0.22 * fade * alphaMul;
      outGlow = (baseCol * (body * 0.62 + ribbons * 0.85) + hotCol * (core * 0.78 + headGlow * 0.45)) * fade * intensity * alphaMul;
    } else {
      outInk = vec3(0.14, 0.28, 0.44);
      outInkAlpha = body * 0.14 * fade * alphaMul;
      outGlow = (baseCol * body * 0.68 + hotCol * (core * 0.62 + headGlow * 0.50)) * fade * intensity * alphaMul;
    }
  }

  // --------------------------------------------------------------------------
  // TYPE 6: VORTEX (swirling procedural frost-vortex aura / cold air-slipstream
  //         vParams1.y > 0.5 => Blizzard Vortex upgrade: wide inward-pulling spiral!)
  // --------------------------------------------------------------------------
  else if (vfxType < 6.5) {
    float rad = max(vParams1.x, 20.0);
    float speedFactor = clamp(vParams0.z, 0.0, 1.0);
    float punched = clamp(vParams0.w, 0.0, 1.0);
    float pullMode = vParams1.y;

    float r = length(vLocal);
    float theta = atan(vLocal.y, vLocal.x + 1e-6);

    if (pullMode > 0.5) {
      // Blizzard Vortex upgrade: wide unmistakable inward-suction cold spiral
      float normR = r / rad;
      float env = smoothstep(0.16, 0.42, normR) * (1.0 - smoothstep(0.76, 1.06, normR));
      float spin = uTime * (6.2 + speedFactor * 4.5);
      float logR = log(max(normR, 0.14));
      // Negative logR + positive spin pulls visual waves INWARD toward the snowball!
      float arm1 = 0.5 + 0.5 * sin(theta * 4.0 + spin + logR * 9.5 + seed);
      float arm2 = 0.5 + 0.5 * sin(theta * 6.0 - spin * 0.6 + logR * 6.0 - seed);
      float arms = pow(max(arm1, 0.0001), 3.0) * 0.78 + pow(max(arm2, 0.0001), 4.0) * 0.42;

      float outerD = (normR - 0.92) / 0.08;
      float outerRing = exp(-(outerD * outerD)) * (0.4 + 0.6 * arm1);
      float innerD = (normR - 0.52) / 0.09;
      float innerRing = exp(-(innerD * innerD)) * 0.55;

      vec3 vortexCol = mix(vec3(0.46, 0.84, 1.0), vec3(0.88, 0.97, 1.0), outerRing * 0.55);
      outInk = vec3(0.08, 0.20, 0.36);
      outInkAlpha = clamp((env * arms * 0.26 + outerRing * 0.18) * alphaMul, 0.0, 0.36);
      outGlow = vortexCol * (env * arms * 0.62 + outerRing * 0.68 + innerRing * 0.45) * intensity * alphaMul;
    } else {
      float innerR = rad * 0.82;
      float outerR = rad * (1.42 + 0.18 * speedFactor);
      float ringBand = smoothstep(innerR * 0.78, rad * 1.04, r) * (1.0 - smoothstep(rad * 1.12, outerR, r));

      float spin = uTime * (4.8 + speedFactor * 6.5);
      float logR = log(max(r / rad, 0.25));
      float spiral1 = 0.5 + 0.5 * sin(theta * 3.0 - spin + logR * 7.5 + seed);
      float spiral2 = 0.5 + 0.5 * sin(theta * 5.0 + spin * 0.75 - logR * 5.0 - seed);
      float ribbons = pow(max(spiral1, 0.0001), 3.0) * 0.72 + pow(max(spiral2, 0.0001), 4.0) * 0.45;

      float slipD = (r - rad * 1.15) / max(rad * 0.12, 2.5);
      float slipRing = exp(-(slipD * slipD)) * (0.45 + 0.55 * spiral1);

      vec3 goldTint = vec3(1.0, 0.90, 0.62);
      vec3 auraCol = mix(baseCol, goldTint, punched * 0.42 + speedFactor * 0.20);

      outInk = vec3(0.10, 0.22, 0.36);
      outInkAlpha = (ringBand * ribbons * 0.28 + slipRing * 0.20) * alphaMul;

      outGlow = (auraCol * (ringBand * ribbons * 0.68 + slipRing * 0.75)) * intensity * alphaMul;
    }
  }

  // --------------------------------------------------------------------------
  // TYPE 7: WAKE (soft GPU frost-mist / cold-air motion wake behind moving
  //         enemies; intensifies into directional speed-streak on charge/leap)
  // --------------------------------------------------------------------------
  else if (vfxType < 7.5) {
    float tailLen = max(vParams0.z, 16.0);
    float boost = clamp(vParams0.w, 0.0, 1.0);
    float rad = max(vParams1.x, 10.0);

    float headT = clamp(-vLocal.x / tailLen, 0.0, 1.0);
    float aheadMask = 1.0 - smoothstep(-rad * 0.1, rad * 0.85, vLocal.x);
    float behindMask = 1.0 - smoothstep(0.0, 1.0, headT);

    float wAtX = rad * mix(0.82, 0.26, headT) * (1.0 + boost * 0.25);
    float curl = sin(vLocal.x * 0.16 + uTime * (8.5 + boost * 14.0) + seed) * wAtX * (0.28 - boost * 0.12) * headT;
    float perpD = abs(vLocal.y - curl) / max(wAtX, 2.0);

    float mistBody = exp(-perpD * perpD * (boost > 0.5 ? 2.6 : 1.85)) * aheadMask * behindMask;
    float mistPuffs = 0.65 + 0.35 * sin(vLocal.x * 0.22 + uTime * 10.0 + seed * 1.7) * cos(vLocal.y * 0.25 - seed);

    float streaks = 0.0;
    if (boost > 0.05) {
      float sd1 = (vLocal.y - wAtX * 0.52) / max(wAtX * 0.14, 1.3);
      float sd2 = (vLocal.y + wAtX * 0.52) / max(wAtX * 0.14, 1.3);
      float s1 = exp(-(sd1 * sd1));
      float s2 = exp(-(sd2 * sd2));
      float sCenter = exp(-perpD * perpD * 7.5);
      streaks = (s1 + s2 + sCenter * 0.8) * aheadMask * behindMask * boost;
    }

    outInk = mix(vec3(0.24, 0.32, 0.48), vec3(0.14, 0.24, 0.42), boost);
    outInkAlpha = clamp(mistBody * mistPuffs * (0.14 + boost * 0.14) * alphaMul, 0.0, 0.34);

    vec3 streakCol = mix(baseCol, vec3(0.95, 0.99, 1.0), 0.58);
    outGlow = (baseCol * mistBody * mistPuffs * (0.16 + boost * 0.32) + streakCol * streaks * 0.72) * intensity * alphaMul;
  }

  // --------------------------------------------------------------------------
  // TYPE 8: RUNE (pulsing 360° cyan hexagonal cryo-rune aura for Cryo Landmines
  //         & one-shot rune flashes; vParams0.w = pulse 0..1)
  // --------------------------------------------------------------------------
  else {
    float rad = max(vParams1.x, 12.0);
    float pulse = clamp(vParams0.w, 0.0, 1.0);
    float isOneShot = vParams1.y;

    float r = length(vLocal);
    float theta = atan(vLocal.y, vLocal.x + 1e-6);
    float curR = isOneShot > 0.5 ? rad * (0.35 + 0.85 * progress) : rad;
    float normR = r / max(curR, 4.0);

    // Outer hexagonal cryo-rune ring + inner concentric ring
    float hexAngle = mod(theta + uTime * 0.65 + seed, PI / 3.0) - PI / 6.0;
    float hexR = normR * cos(hexAngle) / 0.8660254;
    float dHex = (hexR - 0.92) / 0.085;
    float hexRing = exp(-(dHex * dHex));

    float dCirc = (normR - 0.66) / 0.075;
    float innerRing = exp(-(dCirc * dCirc)) * 0.7;

    // Rotating 6-point cryo-crystal spokes + hex lattice inside the rune
    float spokes = pow(max(abs(cos(theta * 3.0 - uTime * 0.9 + seed)), 0.0001), 10.0)
                 * smoothstep(0.96, 0.25, normR) * smoothstep(0.12, 0.35, normR);
    float hexD = hexEdgeDist(vLocal * 0.16 + vec2(seed, -seed));
    float hexGrid = smoothstep(0.11, 0.015, hexD) * smoothstep(0.98, 0.55, hexR) * 0.65;

    // Pulsing core crystal
    float core = exp(-normR * normR * 11.0) * (0.55 + 0.45 * pulse);

    float env = isOneShot > 0.5
      ? smoothstep(0.0, 0.1, progress) * (1.0 - smoothstep(0.35, 1.0, progress))
      : (0.68 + 0.32 * pulse);

    vec3 hiCol = mix(baseCol, vec3(0.92, 0.99, 1.0), 0.62);
    outInk = vec3(0.06, 0.18, 0.32);
    outInkAlpha = clamp((hexRing * 0.32 + innerRing * 0.20 + spokes * 0.18) * env * alphaMul, 0.0, 0.42);

    float runeGlow = hexRing * (0.85 + 0.35 * pulse) + innerRing * 0.65 + spokes * 0.72 + hexGrid * (0.45 + 0.35 * pulse);
    outGlow = (baseCol * runeGlow + hiCol * (core * 1.1 + hexRing * hexRing * 0.45)) * env * intensity * alphaMul;
  }

  float totalAlpha = max(outInkAlpha, max(outGlow.r, max(outGlow.g, outGlow.b)));
  if (totalAlpha < 0.002) discard;

  gl_FragColor = vec4(outInk * outInkAlpha + outGlow, outInkAlpha);
}
`

// ============================================================================
// Helpers
// ============================================================================

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

function parseColor(color, fallback) {
  if (!color) return fallback
  if (Array.isArray(color) && color.length >= 3) {
    const scale = (color[0] > 1 || color[1] > 1 || color[2] > 1) ? 1 / 255 : 1
    return [
      clamp(color[0] * scale, 0, 1),
      clamp(color[1] * scale, 0, 1),
      clamp(color[2] * scale, 0, 1)
    ]
  }
  if (typeof color === 'string') {
    const hex = color.trim().replace(/^#/, '')
    if (hex.length === 3) {
      const r = parseInt(hex[0] + hex[0], 16)
      const g = parseInt(hex[1] + hex[1], 16)
      const b = parseInt(hex[2] + hex[2], 16)
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        return [r / 255, g / 255, b / 255]
      }
    } else if (hex.length === 6) {
      const r = parseInt(hex.slice(0, 2), 16)
      const g = parseInt(hex.slice(2, 4), 16)
      const b = parseInt(hex.slice(4, 6), 16)
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        return [r / 255, g / 255, b / 255]
      }
    }
  }
  return fallback
}

function compileShader(gl, type, source, label) {
  const shader = gl.createShader(type)
  if (!shader) {
    console.error(`[shader-vfx] Failed to create shader (${label})`)
    return null
  }
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader)
    console.error(`[shader-vfx] Shader compile error (${label}):\n${log}`)
    gl.deleteShader(shader)
    return null
  }
  return shader
}

function createProgram(gl, vertSrc, fragSrc, label) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc, `${label}:vert`)
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc, `${label}:frag`)
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs)
    if (fs) gl.deleteShader(fs)
    return null
  }
  const program = gl.createProgram()
  if (!program) {
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    return null
  }
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program)
    console.error(`[shader-vfx] Program link error (${label}):\n${log}`)
    gl.deleteProgram(program)
    return null
  }
  return program
}

function createBloomTarget(gl, width, height) {
  const tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)

  const fbo = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)

  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteFramebuffer(fbo)
    gl.deleteTexture(tex)
    return null
  }
  return { fbo, tex, width, height }
}

function initGlResources(vfx) {
  const gl = vfx.gl
  if (!gl) return false

  const postProg = createProgram(gl, FULLSCREEN_VERT, POST_FRAG, 'post')
  const vfxProg = createProgram(gl, VFX_VERT, VFX_FRAG, 'vfx')
  if (!postProg || !vfxProg) {
    if (postProg) gl.deleteProgram(postProg)
    if (vfxProg) gl.deleteProgram(vfxProg)
    return false
  }

  // Optional multi-pass FBO bloom programs & ping-pong targets (gracefully skipped if unsupported)
  const extractProg = createProgram(gl, FULLSCREEN_VERT, EXTRACT_FRAG, 'bloom-extract')
  const blurProg = createProgram(gl, FULLSCREEN_VERT, BLUR_FRAG, 'bloom-blur')
  let bloomA = null
  let bloomB = null
  if (extractProg && blurProg && typeof gl.createFramebuffer === 'function') {
    bloomA = createBloomTarget(gl, BLOOM_W, BLOOM_H)
    bloomB = bloomA ? createBloomTarget(gl, BLOOM_W, BLOOM_H) : null
    if (!bloomA || !bloomB) {
      if (bloomA) { gl.deleteFramebuffer(bloomA.fbo); gl.deleteTexture(bloomA.tex) }
      if (bloomB) { gl.deleteFramebuffer(bloomB.fbo); gl.deleteTexture(bloomB.tex) }
      bloomA = null
      bloomB = null
    }
  }

  // Fullscreen quad buffer shared by extract, blur, and composite passes
  const quadBuf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf)
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW
  )

  // Dynamic batched quad buffer for Pass 2
  const vfxBuf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, vfxBuf)
  gl.bufferData(gl.ARRAY_BUFFER, vfx.vfxData.byteLength, gl.DYNAMIC_DRAW)

  // Scene texture for uploading sourceCanvas
  const sceneTex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, sceneTex)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)

  vfx.bloom = (extractProg && blurProg && bloomA && bloomB)
    ? {
        extractProg,
        blurProg,
        targetA: bloomA,
        targetB: bloomB,
        exAPos: gl.getAttribLocation(extractProg, 'aPos'),
        exScene: gl.getUniformLocation(extractProg, 'uScene'),
        exArenaSize: gl.getUniformLocation(extractProg, 'uArenaSize'),
        exLightCount: gl.getUniformLocation(extractProg, 'uLightCount'),
        exLightPos: gl.getUniformLocation(extractProg, 'uLightPos[0]') || gl.getUniformLocation(extractProg, 'uLightPos'),
        exLightCol: gl.getUniformLocation(extractProg, 'uLightCol[0]') || gl.getUniformLocation(extractProg, 'uLightCol'),
        blAPos: gl.getAttribLocation(blurProg, 'aPos'),
        blTex: gl.getUniformLocation(blurProg, 'uTex'),
        blDir: gl.getUniformLocation(blurProg, 'uDir')
      }
    : null

  vfx.post = {
    program: postProg,
    quadBuf,
    aPos: gl.getAttribLocation(postProg, 'aPos'),
    uScene: gl.getUniformLocation(postProg, 'uScene'),
    uBloom: gl.getUniformLocation(postProg, 'uBloom'),
    uArenaSize: gl.getUniformLocation(postProg, 'uArenaSize'),
    uTime: gl.getUniformLocation(postProg, 'uTime'),
    uHpRatio: gl.getUniformLocation(postProg, 'uHpRatio'),
    uDamageFlash: gl.getUniformLocation(postProg, 'uDamageFlash'),
    uHasBloom: gl.getUniformLocation(postProg, 'uHasBloom'),
    uCandlePos: gl.getUniformLocation(postProg, 'uCandlePos'),
    uCamera: gl.getUniformLocation(postProg, 'uCamera'),
    uWeatherWeights: gl.getUniformLocation(postProg, 'uWeatherWeights'),
    uShockCount: gl.getUniformLocation(postProg, 'uShockCount'),
    uShockPos: gl.getUniformLocation(postProg, 'uShockPos[0]') || gl.getUniformLocation(postProg, 'uShockPos'),
    uShockParam: gl.getUniformLocation(postProg, 'uShockParam[0]') || gl.getUniformLocation(postProg, 'uShockParam')
  }

  vfx.batch = {
    program: vfxProg,
    vfxBuf,
    aPos: gl.getAttribLocation(vfxProg, 'aPos'),
    aLocal: gl.getAttribLocation(vfxProg, 'aLocal'),
    aParams0: gl.getAttribLocation(vfxProg, 'aParams0'),
    aParams1: gl.getAttribLocation(vfxProg, 'aParams1'),
    aColor: gl.getAttribLocation(vfxProg, 'aColor'),
    uArenaSize: gl.getUniformLocation(vfxProg, 'uArenaSize'),
    uTime: gl.getUniformLocation(vfxProg, 'uTime')
  }

  vfx.sceneTex = sceneTex
  return true
}

function pushQuad(data, offset, x0, y0, lx0, ly0, x1, y1, lx1, ly1, x2, y2, lx2, ly2, x3, y3, lx3, ly3, p0x, p0y, p0z, p0w, p1x, p1y, p1z, p1w, r, g, b, a) {
  const verts = [
    [x0, y0, lx0, ly0],
    [x1, y1, lx1, ly1],
    [x2, y2, lx2, ly2],
    [x0, y0, lx0, ly0],
    [x2, y2, lx2, ly2],
    [x3, y3, lx3, ly3]
  ]
  for (let i = 0; i < 6; i++) {
    const v = verts[i]
    data[offset++] = v[0]
    data[offset++] = v[1]
    data[offset++] = v[2]
    data[offset++] = v[3]
    data[offset++] = p0x
    data[offset++] = p0y
    data[offset++] = p0z
    data[offset++] = p0w
    data[offset++] = p1x
    data[offset++] = p1y
    data[offset++] = p1z
    data[offset++] = p1w
    data[offset++] = r
    data[offset++] = g
    data[offset++] = b
    data[offset++] = a
  }
  return offset
}

function pushAxisAlignedQuad(data, offset, cx, cy, halfSize, p0x, p0y, p0z, p0w, p1x, p1y, p1z, p1w, r, g, b, a) {
  return pushQuad(
    data, offset,
    cx - halfSize, cy - halfSize, -halfSize, -halfSize,
    cx + halfSize, cy - halfSize,  halfSize, -halfSize,
    cx + halfSize, cy + halfSize,  halfSize,  halfSize,
    cx - halfSize, cy + halfSize, -halfSize,  halfSize,
    p0x, p0y, p0z, p0w,
    p1x, p1y, p1z, p1w,
    r, g, b, a
  )
}

function pushOrientedQuad(data, offset, ox, oy, ux, uy, minAlong, maxAlong, halfPerp, p0x, p0y, p0z, p0w, p1x, p1y, p1z, p1w, r, g, b, a) {
  const px = -uy
  const py = ux
  const x0 = ox + ux * minAlong - px * halfPerp
  const y0 = oy + uy * minAlong - py * halfPerp
  const x1 = ox + ux * maxAlong - px * halfPerp
  const y1 = oy + uy * maxAlong - py * halfPerp
  const x2 = ox + ux * maxAlong + px * halfPerp
  const y2 = oy + uy * maxAlong + px * halfPerp
  const x3 = ox + ux * minAlong + px * halfPerp
  const y3 = oy + uy * minAlong + px * halfPerp
  return pushQuad(
    data, offset,
    x0, y0, minAlong, -halfPerp,
    x1, y1, maxAlong, -halfPerp,
    x2, y2, maxAlong,  halfPerp,
    x3, y3, minAlong,  halfPerp,
    p0x, p0y, p0z, p0w,
    p1x, p1y, p1z, p1w,
    r, g, b, a
  )
}

// ============================================================================
// Public Exported API
// ============================================================================

export function createShaderVfx(sourceCanvas) {
  const vfx = {
    enabled: false,
    contextLost: false,
    sourceCanvas: sourceCanvas || null,
    canvas: null,
    gl: null,
    bloom: null,
    post: null,
    batch: null,
    sceneTex: null,
    time: 0,
    hpRatio: 1,
    damageFlash: 0,
    candleX: ARENA_W * 0.5,
    candleY: ARENA_H * 0.5,
    weatherWeights: [1, 0, 0], // powderfall, hard_crust, black_ice
    shockwaves: [],
    effects: [],
    seedCounter: 1,
    // Pre-allocated uniform & vertex typed arrays (zero per-frame GC)
    shockPosArr: new Float32Array(MAX_SHOCKWAVES * 4),
    shockParamArr: new Float32Array(MAX_SHOCKWAVES * 4),
    lightPosArr: new Float32Array(MAX_LIGHTS * 4),
    lightColArr: new Float32Array(MAX_LIGHTS * 3),
    vfxData: new Float32Array(MAX_VFX_QUADS * VERTS_PER_QUAD * FLOATS_PER_VERTEX)
  }

  if (!sourceCanvas || typeof document === 'undefined') {
    return vfx
  }

  const overlay = document.createElement('canvas')
  overlay.className = 'shader-vfx-overlay'
  overlay.setAttribute('aria-hidden', 'true')
  overlay.width = sourceCanvas.width || ARENA_W * 2
  overlay.height = sourceCanvas.height || ARENA_H * 2
  overlay.style.position = 'absolute'
  overlay.style.inset = '0'
  overlay.style.width = '100%'
  overlay.style.height = '100%'
  overlay.style.pointerEvents = 'none'
  overlay.style.display = 'block'

  const ctxOpts = {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance'
  }

  const gl =
    overlay.getContext('webgl2', ctxOpts) ||
    overlay.getContext('webgl', ctxOpts) ||
    overlay.getContext('experimental-webgl', ctxOpts)

  if (!gl) {
    console.warn('[shader-vfx] WebGL unavailable; falling back to 2D canvas.')
    return vfx
  }

  vfx.canvas = overlay
  vfx.gl = gl

  if (!initGlResources(vfx)) {
    console.warn('[shader-vfx] Shader initialization failed; falling back to 2D canvas.')
    vfx.canvas = null
    vfx.gl = null
    return vfx
  }

  if (sourceCanvas.parentElement) {
    sourceCanvas.insertAdjacentElement('afterend', overlay)
  }

  overlay.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    vfx.contextLost = true
    overlay.style.display = 'none'
  })

  overlay.addEventListener('webglcontextrestored', () => {
    if (initGlResources(vfx)) {
      vfx.contextLost = false
      overlay.style.display = 'block'
    }
  })

  vfx.enabled = true
  return vfx
}

export function resetShaderVfx(vfx) {
  if (!vfx) return
  vfx.shockwaves.length = 0
  vfx.effects.length = 0
  vfx.damageFlash = 0
  vfx.hpRatio = 1
}

export function triggerVfx(vfx, event) {
  if (!vfx || !vfx.enabled || !event || !event.type) return

  const type = event.type
  const seed = (vfx.seedCounter++ * 1.6180339) % 100.0

  if (type === 'damage') {
    const intensity = clamp(event.intensity ?? 0.85, 0.1, 1.5)
    vfx.damageFlash = Math.min(1.2, Math.max(vfx.damageFlash, intensity))
    if (Number.isFinite(event.x) && Number.isFinite(event.y)) {
      pushShockwave(vfx, {
        x: event.x,
        y: event.y,
        maxRadius: event.radius ?? 115,
        strength: 14 * intensity,
        ringWidth: 18,
        duration: 0.36
      })
    }
    return
  }

  const fallbackCol = DEFAULT_COLORS[type] || DEFAULT_COLORS.burst
  const color = parseColor(event.color, fallbackCol)
  const duration = Math.max(0.05, event.duration ?? DEFAULT_DURATIONS[type] ?? 0.3)
  const intensity = event.intensity ?? 1.0
  const alpha = clamp(event.alpha ?? 1.0, 0.05, 1.0)

  if (type === 'shockwave') {
    const radius = Math.max(16, event.radius ?? 90)
    const isHeavy = Boolean(event.heavy) || radius >= 55
    if (event.distort !== false) {
      pushShockwave(vfx, {
        x: event.x ?? ARENA_W * 0.5,
        y: event.y ?? ARENA_H * 0.5,
        maxRadius: radius * (isHeavy ? 1.28 : 1.15),
        strength: event.strength ?? clamp(radius * (isHeavy ? 0.22 : 0.16), isHeavy ? 14 : 8, isHeavy ? 32 : 26),
        ringWidth: event.ringWidth ?? clamp(radius * 0.2, 12, 32),
        duration: duration * (isHeavy ? 1.16 : 1.05),
        heavy: isHeavy
      })
    }
    pushEffect(vfx, {
      type: VFX_TYPE.shockwave,
      x: event.x ?? ARENA_W * 0.5,
      y: event.y ?? ARENA_H * 0.5,
      radius,
      heavy: isHeavy,
      color,
      intensity: isHeavy ? Math.max(intensity, 1.12) : intensity,
      alpha,
      age: 0,
      duration: isHeavy ? duration * 1.12 : duration,
      seed,
      lightFlash: true
    })
    return
  }

  if (type === 'slash') {
    pushEffect(vfx, {
      type: VFX_TYPE.slash,
      x: event.x ?? ARENA_W * 0.5,
      y: event.y ?? ARENA_H * 0.5,
      angle: event.angle ?? 0,
      range: Math.max(18, event.range ?? event.radius ?? 68),
      halfAngle: clamp(event.halfAngle ?? 0.85, 0.2, Math.PI),
      color,
      intensity,
      alpha,
      age: 0,
      duration,
      seed
    })
    return
  }

  if (type === 'burst') {
    const radius = Math.max(12, event.radius ?? 48)
    const isHeavy = Boolean(event.heavy) || radius >= 55
    pushEffect(vfx, {
      type: VFX_TYPE.burst,
      x: event.x ?? ARENA_W * 0.5,
      y: event.y ?? ARENA_H * 0.5,
      radius,
      heavy: isHeavy,
      count: clamp(event.count ?? (isHeavy ? 12 : 8), 4, 16),
      color,
      intensity: isHeavy ? Math.max(intensity, 1.12) : intensity,
      alpha,
      age: 0,
      duration: isHeavy ? duration * 1.15 : duration,
      seed,
      lightFlash: true
    })
    return
  }

  if (type === 'beam') {
    const x0 = event.x0 ?? event.x ?? ARENA_W * 0.5
    const y0 = event.y0 ?? event.y ?? ARENA_H * 0.5
    const x1 = event.x1 ?? x0 + 80
    const y1 = event.y1 ?? y0
    pushEffect(vfx, {
      type: VFX_TYPE.beam,
      x0,
      y0,
      x1,
      y1,
      width: Math.max(4, event.width ?? 14),
      color,
      intensity,
      alpha,
      age: 0,
      duration,
      seed
    })
    return
  }

  if (type === 'shield') {
    pushEffect(vfx, {
      type: VFX_TYPE.shield,
      x: event.x ?? ARENA_W * 0.5,
      y: event.y ?? ARENA_H * 0.5,
      angle: event.angle ?? 0,
      radius: Math.max(16, event.radius ?? 42),
      color,
      intensity,
      alpha,
      age: 0,
      duration,
      seed,
      lightFlash: true
    })
    return
  }

  if (type === 'trail') {
    const vx = event.vx ?? 0
    const vy = event.vy ?? 0
    pushEffect(vfx, {
      type: VFX_TYPE.trail,
      x: event.x ?? ARENA_W * 0.5,
      y: event.y ?? ARENA_H * 0.5,
      vx,
      vy,
      radius: Math.max(4, event.radius ?? 12),
      color,
      intensity,
      alpha,
      age: 0,
      duration,
      seed
    })
    return
  }

  if (type === 'rune') {
    pushEffect(vfx, {
      type: VFX_TYPE.rune,
      x: event.x ?? ARENA_W * 0.5,
      y: event.y ?? ARENA_H * 0.5,
      radius: Math.max(14, event.radius ?? 34),
      color,
      intensity,
      alpha,
      age: 0,
      duration,
      seed,
      lightFlash: true
    })
  }
}

function pushShockwave(vfx, sw) {
  if (vfx.shockwaves.length >= MAX_SHOCKWAVES) {
    vfx.shockwaves.shift()
  }
  vfx.shockwaves.push({
    x: sw.x,
    y: sw.y,
    maxRadius: sw.maxRadius,
    strength: sw.strength,
    ringWidth: sw.ringWidth,
    heavy: Boolean(sw.heavy),
    age: 0,
    duration: Math.max(0.08, sw.duration)
  })
}

function pushEffect(vfx, fx) {
  if (vfx.effects.length >= MAX_VFX_QUADS - 24) {
    vfx.effects.shift()
  }
  vfx.effects.push(fx)
}

export function updateShaderVfx(vfx, dt) {
  if (!vfx || !vfx.enabled) return
  const step = Math.min(Math.max(dt || 0, 0), 0.1)
  vfx.time += step

  if (vfx.damageFlash > 0) {
    vfx.damageFlash = Math.max(0, vfx.damageFlash - step * 3.1)
  }

  for (let i = vfx.shockwaves.length - 1; i >= 0; i--) {
    const sw = vfx.shockwaves[i]
    sw.age += step
    if (sw.age >= sw.duration) {
      vfx.shockwaves.splice(i, 1)
    }
  }

  for (let i = vfx.effects.length - 1; i >= 0; i--) {
    const fx = vfx.effects[i]
    fx.age += step
    if (fx.age >= fx.duration) {
      vfx.effects.splice(i, 1)
    }
  }
}

export function renderShaderVfx(vfx, state = {}) {
  if (!vfx || !vfx.enabled || vfx.contextLost || !vfx.gl || !vfx.sourceCanvas) return

  const gl = vfx.gl
  const src = vfx.sourceCanvas
  const dst = vfx.canvas

  // Keep overlay backing resolution synced with sourceCanvas
  if (src.width > 0 && src.height > 0 && (dst.width !== src.width || dst.height !== src.height)) {
    dst.width = src.width
    dst.height = src.height
  }

  const time = Number.isFinite(state.time) ? state.time : vfx.time
  const targetHp = Number.isFinite(state.hpRatio) ? clamp(state.hpRatio, 0, 1) : 1
  vfx.hpRatio += (targetHp - vfx.hpRatio) * 0.18

  // Smooth weather weights (powderfall, hard_crust, black_ice)
  const wId = state.weatherId || 'powderfall'
  const tw0 = wId === 'powderfall' ? 1 : 0
  const tw1 = wId === 'hard_crust' ? 1 : 0
  const tw2 = wId === 'black_ice' ? 1 : 0
  vfx.weatherWeights[0] += (tw0 - vfx.weatherWeights[0]) * 0.12
  vfx.weatherWeights[1] += (tw1 - vfx.weatherWeights[1]) * 0.12
  vfx.weatherWeights[2] += (tw2 - vfx.weatherWeights[2]) * 0.12

  // Camera transform: world (0..960, 0..540) -> logical screen (0..960, 0..540)
  const cam = state.camera
  const camX = (cam && Number.isFinite(cam.x)) ? cam.x : ARENA_W * 0.5
  const camY = (cam && Number.isFinite(cam.y)) ? cam.y : ARENA_H * 0.5
  const camZoom = (cam && Number.isFinite(cam.zoom) && cam.zoom > 0.1) ? cam.zoom : 1.0
  const toSx = (wx) => ARENA_W * 0.5 + (wx - camX) * camZoom
  const toSy = (wy) => ARENA_H * 0.5 + (wy - camY) * camZoom

  // Track Candle Girl position (world) for warm flame fog-parting
  const lights = state.lights
  if (state.candlePos && Number.isFinite(state.candlePos.x) && Number.isFinite(state.candlePos.y)) {
    vfx.candleX = state.candlePos.x
    vfx.candleY = state.candlePos.y
  } else if (Array.isArray(lights) && lights[0] && Number.isFinite(lights[0].x) && Number.isFinite(lights[0].y)) {
    vfx.candleX = lights[0].x
    vfx.candleY = lights[0].y
  }
  const candleScreenX = toSx(vfx.candleX)
  const candleScreenY = toSy(vfx.candleY)

  // Upload 2D source canvas into scene texture (unit 0)
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, vfx.sceneTex)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src)

  // Pack active shockwaves (world -> screen)
  const swCount = Math.min(vfx.shockwaves.length, MAX_SHOCKWAVES)
  for (let i = 0; i < swCount; i++) {
    const sw = vfx.shockwaves[i]
    const p = clamp(sw.age / sw.duration, 0, 1)
    const ease = 1 - Math.pow(1 - p, 2.4)
    const curR = sw.maxRadius * (0.08 + 0.92 * ease) * camZoom
    vfx.shockPosArr[i * 4] = toSx(sw.x)
    vfx.shockPosArr[i * 4 + 1] = toSy(sw.y)
    vfx.shockPosArr[i * 4 + 2] = curR
    vfx.shockPosArr[i * 4 + 3] = sw.ringWidth * (1 - p * 0.35) * camZoom
    vfx.shockParamArr[i * 4] = sw.strength * Math.min(camZoom, 1.5)
    vfx.shockParamArr[i * 4 + 1] = p
    vfx.shockParamArr[i * 4 + 2] = sw.heavy ? 1 : 0
    vfx.shockParamArr[i * 4 + 3] = 0
  }

  // Pack emissive light sources (world -> screen) for the FBO Gaussian Bloom extract pass
  // Gentle zoom-normalized intensity keeps bloom silky & balanced at zoom ~1.45 without clipping
  const zoomLightAtten = 1 / (1 + Math.max(0, camZoom - 1) * 0.22)
  let lightCount = 0
  if (Array.isArray(lights)) {
    for (let i = 0; i < lights.length && lightCount < MAX_LIGHTS; i++) {
      const l = lights[i]
      if (!l || !Number.isFinite(l.x) || !Number.isFinite(l.y)) continue
      const col = l.color
        ? parseColor(l.color, [1.0, 0.78, 0.45])
        : [
            clamp((l.r ?? 1.0) > 1 ? l.r / 255 : (l.r ?? 1.0), 0, 1),
            clamp((l.g ?? 0.78) > 1 ? l.g / 255 : (l.g ?? 0.78), 0, 1),
            clamp((l.b ?? 0.45) > 1 ? l.b / 255 : (l.b ?? 0.45), 0, 1)
          ]
      const sx = toSx(l.x)
      const sy = toSy(l.y)
      const sRad = Math.max(12, (l.radius ?? 110) * camZoom)
      if (sx + sRad < -40 || sx - sRad > ARENA_W + 40 || sy + sRad < -40 || sy - sRad > ARENA_H + 40) continue
      vfx.lightPosArr[lightCount * 4] = sx
      vfx.lightPosArr[lightCount * 4 + 1] = sy
      vfx.lightPosArr[lightCount * 4 + 2] = sRad
      vfx.lightPosArr[lightCount * 4 + 3] = Math.max(0, (l.intensity ?? 0.85) * zoomLightAtten)
      vfx.lightColArr[lightCount * 3] = col[0]
      vfx.lightColArr[lightCount * 3 + 1] = col[1]
      vfx.lightColArr[lightCount * 3 + 2] = col[2]
      lightCount++
    }
  }

  // Add transient impact flash cores into the bloom extract pass
  for (let i = vfx.effects.length - 1; i >= 0 && lightCount < MAX_LIGHTS; i--) {
    const fx = vfx.effects[i]
    if (!fx.lightFlash) continue
    const p = clamp(fx.age / fx.duration, 0, 1)
    const fade = (1 - p) * (1 - p)
    if (fade < 0.05) continue
    vfx.lightPosArr[lightCount * 4] = toSx(fx.x)
    vfx.lightPosArr[lightCount * 4 + 1] = toSy(fx.y)
    vfx.lightPosArr[lightCount * 4 + 2] = Math.max(48, (fx.radius || 50) * 1.9 * camZoom)
    vfx.lightPosArr[lightCount * 4 + 3] = fade * 0.92 * fx.intensity * zoomLightAtten
    vfx.lightColArr[lightCount * 3] = fx.color[0]
    vfx.lightColArr[lightCount * 3 + 1] = fx.color[1]
    vfx.lightColArr[lightCount * 3 + 2] = fx.color[2]
    lightCount++
  }

  // Add subtle emissive cores for glowing projectiles & big snowballs
  const projectiles = state.projectiles
  if (Array.isArray(projectiles)) {
    for (let i = 0; i < projectiles.length && lightCount < MAX_LIGHTS; i++) {
      const pr = projectiles[i]
      if (!pr || !Number.isFinite(pr.x) || !Number.isFinite(pr.y)) continue
      const col = parseColor(pr.color, DEFAULT_COLORS.trail)
      vfx.lightPosArr[lightCount * 4] = toSx(pr.x)
      vfx.lightPosArr[lightCount * 4 + 1] = toSy(pr.y)
      vfx.lightPosArr[lightCount * 4 + 2] = Math.max(36, (pr.radius ?? 10) * 4.2 * camZoom)
      vfx.lightPosArr[lightCount * 4 + 3] = (pr.intensity ?? 0.42) * zoomLightAtten
      vfx.lightColArr[lightCount * 3] = col[0]
      vfx.lightColArr[lightCount * 3 + 1] = col[1]
      vfx.lightColArr[lightCount * 3 + 2] = col[2]
      lightCount++
    }
  }

  const bigBalls = state.bigBalls
  if (Array.isArray(bigBalls)) {
    for (let i = 0; i < bigBalls.length && lightCount < MAX_LIGHTS; i++) {
      const bb = bigBalls[i]
      if (!bb || !Number.isFinite(bb.x) || !Number.isFinite(bb.y)) continue
      const rad = bb.radius ?? bb.size ?? 0
      const hasVortex = (bb.vortexRadius > 0) || Boolean(bb.upgradeVortex)
      if (rad < 22 && !hasVortex) continue
      const sizeT = clamp((rad - 22) / 28, 0, 1)
      const isPunched = Boolean(bb.punched)
      const col = bb.color
        ? parseColor(bb.color, [0.56, 0.88, 1.0])
        : (isPunched ? [0.94, 0.92, 0.72] : [0.56, 0.88, 1.0])
      vfx.lightPosArr[lightCount * 4] = toSx(bb.x)
      vfx.lightPosArr[lightCount * 4 + 1] = toSy(bb.y)
      vfx.lightPosArr[lightCount * 4 + 2] = Math.max(rad * (isPunched ? 3.2 : 2.4), bb.vortexRadius ? bb.vortexRadius * 0.9 : 0) * camZoom
      vfx.lightPosArr[lightCount * 4 + 3] = (0.28 + 0.34 * sizeT) * (isPunched ? 1.25 : 0.8) * zoomLightAtten
      vfx.lightColArr[lightCount * 3] = col[0]
      vfx.lightColArr[lightCount * 3 + 1] = col[1]
      vfx.lightColArr[lightCount * 3 + 2] = col[2]
      lightCount++
    }
  }

  // Add subtle cyan emissive bloom cores for armed Cryo Landmines
  const mines = state.mines
  if (Array.isArray(mines)) {
    for (let i = 0; i < mines.length && lightCount < MAX_LIGHTS; i++) {
      const mn = mines[i]
      if (!mn || !Number.isFinite(mn.x) || !Number.isFinite(mn.y)) continue
      const rad = Math.max(12, mn.r ?? mn.radius ?? 22)
      const pulse = Number.isFinite(mn.pulse) ? clamp(mn.pulse, 0, 1) : (0.5 + 0.5 * Math.sin(time * 5.2 + i * 1.7))
      const sx = toSx(mn.x)
      const sy = toSy(mn.y)
      const sRad = rad * 2.4 * camZoom
      if (sx + sRad < -30 || sx - sRad > ARENA_W + 30 || sy + sRad < -30 || sy - sRad > ARENA_H + 30) continue
      const col = mn.color ? parseColor(mn.color, DEFAULT_COLORS.rune) : DEFAULT_COLORS.rune
      vfx.lightPosArr[lightCount * 4] = sx
      vfx.lightPosArr[lightCount * 4 + 1] = sy
      vfx.lightPosArr[lightCount * 4 + 2] = sRad
      vfx.lightPosArr[lightCount * 4 + 3] = (0.36 + 0.24 * pulse) * zoomLightAtten
      vfx.lightColArr[lightCount * 3] = col[0]
      vfx.lightColArr[lightCount * 3 + 1] = col[1]
      vfx.lightColArr[lightCount * 3 + 2] = col[2]
      lightCount++
    }
  }

  // Add subtle ice-needle bloom cores for active Icicle Volley shards
  const shards = state.shards
  if (Array.isArray(shards)) {
    for (let i = 0; i < shards.length && lightCount < MAX_LIGHTS; i++) {
      const sh = shards[i]
      if (!sh || !Number.isFinite(sh.x) || !Number.isFinite(sh.y)) continue
      const col = parseColor(sh.color, [0.61, 0.94, 1.0])
      vfx.lightPosArr[lightCount * 4] = toSx(sh.x)
      vfx.lightPosArr[lightCount * 4 + 1] = toSy(sh.y)
      vfx.lightPosArr[lightCount * 4 + 2] = Math.max(28, (sh.radius ?? sh.r ?? 6) * 4.5 * camZoom)
      vfx.lightPosArr[lightCount * 4 + 3] = (sh.intensity ?? 0.36) * zoomLightAtten
      vfx.lightColArr[lightCount * 3] = col[0]
      vfx.lightColArr[lightCount * 3 + 1] = col[1]
      vfx.lightColArr[lightCount * 3 + 2] = col[2]
      lightCount++
    }
  }

  const post = vfx.post
  gl.disable(gl.BLEND)
  gl.bindBuffer(gl.ARRAY_BUFFER, post.quadBuf)

  // --------------------------------------------------------------------------
  // Pass 0: Multi-Pass FBO Separable Gaussian Bloom (480x270 ping-pong)
  // --------------------------------------------------------------------------
  const bl = vfx.bloom
  if (bl) {
    gl.viewport(0, 0, BLOOM_W, BLOOM_H)

    // 0a. Bright-pass extract + emissive light cores -> targetA
    gl.bindFramebuffer(gl.FRAMEBUFFER, bl.targetA.fbo)
    gl.useProgram(bl.extractProg)
    if (bl.exAPos >= 0) {
      gl.enableVertexAttribArray(bl.exAPos)
      gl.vertexAttribPointer(bl.exAPos, 2, gl.FLOAT, false, 0, 0)
    }
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, vfx.sceneTex)
    gl.uniform1i(bl.exScene, 0)
    gl.uniform2f(bl.exArenaSize, ARENA_W, ARENA_H)
    gl.uniform1i(bl.exLightCount, lightCount)
    if (lightCount > 0) {
      gl.uniform4fv(bl.exLightPos, vfx.lightPosArr)
      gl.uniform3fv(bl.exLightCol, vfx.lightColArr)
    }
    gl.drawArrays(gl.TRIANGLES, 0, 6)
    if (bl.exAPos >= 0) gl.disableVertexAttribArray(bl.exAPos)

    // 0b. Two separable H/V Gaussian blur iterations (tight + wide optical halo)
    gl.useProgram(bl.blurProg)
    if (bl.blAPos >= 0) {
      gl.enableVertexAttribArray(bl.blAPos)
      gl.vertexAttribPointer(bl.blAPos, 2, gl.FLOAT, false, 0, 0)
    }
    gl.uniform1i(bl.blTex, 0)

    // Iteration 1: Tight Gaussian (1.0x texel step)
    gl.bindFramebuffer(gl.FRAMEBUFFER, bl.targetB.fbo)
    gl.bindTexture(gl.TEXTURE_2D, bl.targetA.tex)
    gl.uniform2f(bl.blDir, 1.0 / BLOOM_W, 0.0)
    gl.drawArrays(gl.TRIANGLES, 0, 6)

    gl.bindFramebuffer(gl.FRAMEBUFFER, bl.targetA.fbo)
    gl.bindTexture(gl.TEXTURE_2D, bl.targetB.tex)
    gl.uniform2f(bl.blDir, 0.0, 1.0 / BLOOM_H)
    gl.drawArrays(gl.TRIANGLES, 0, 6)

    // Iteration 2: Wide silky optical halo (1.85x texel step)
    gl.bindFramebuffer(gl.FRAMEBUFFER, bl.targetB.fbo)
    gl.bindTexture(gl.TEXTURE_2D, bl.targetA.tex)
    gl.uniform2f(bl.blDir, 1.85 / BLOOM_W, 0.0)
    gl.drawArrays(gl.TRIANGLES, 0, 6)

    gl.bindFramebuffer(gl.FRAMEBUFFER, bl.targetA.fbo)
    gl.bindTexture(gl.TEXTURE_2D, bl.targetB.tex)
    gl.uniform2f(bl.blDir, 0.0, 1.85 / BLOOM_H)
    gl.drawArrays(gl.TRIANGLES, 0, 6)

    if (bl.blAPos >= 0) gl.disableVertexAttribArray(bl.blAPos)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  // --------------------------------------------------------------------------
  // Pass 1: Full-Screen Post-Processing Composite (Scene + FBO Bloom + Fog)
  // --------------------------------------------------------------------------
  gl.viewport(0, 0, dst.width, dst.height)
  gl.useProgram(post.program)
  gl.bindBuffer(gl.ARRAY_BUFFER, post.quadBuf)
  if (post.aPos >= 0) {
    gl.enableVertexAttribArray(post.aPos)
    gl.vertexAttribPointer(post.aPos, 2, gl.FLOAT, false, 0, 0)
  }

  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, vfx.sceneTex)
  gl.uniform1i(post.uScene, 0)

  gl.activeTexture(gl.TEXTURE1)
  gl.bindTexture(gl.TEXTURE_2D, bl ? bl.targetA.tex : vfx.sceneTex)
  gl.uniform1i(post.uBloom, 1)

  gl.uniform2f(post.uArenaSize, ARENA_W, ARENA_H)
  gl.uniform1f(post.uTime, time)
  gl.uniform1f(post.uHpRatio, vfx.hpRatio)
  gl.uniform1f(post.uDamageFlash, vfx.damageFlash)
  gl.uniform1f(post.uHasBloom, bl ? 1.0 : 0.0)
  gl.uniform2f(post.uCandlePos, candleScreenX, candleScreenY)
  gl.uniform3f(post.uCamera, camX, camY, camZoom)
  gl.uniform3f(post.uWeatherWeights, vfx.weatherWeights[0], vfx.weatherWeights[1], vfx.weatherWeights[2])

  gl.uniform1i(post.uShockCount, swCount)
  if (swCount > 0) {
    gl.uniform4fv(post.uShockPos, vfx.shockPosArr)
    gl.uniform4fv(post.uShockParam, vfx.shockParamArr)
  }

  gl.drawArrays(gl.TRIANGLES, 0, 6)
  if (post.aPos >= 0) gl.disableVertexAttribArray(post.aPos)

  // --------------------------------------------------------------------------
  // Pass 2: Batched GPU Procedural SDF VFX Quads
  // --------------------------------------------------------------------------
  let quadCount = 0
  let offset = 0
  const data = vfx.vfxData

  // 2a. Enemy movement frost-mist wakes & charge/leap speed-streaks (drawn first under impacts)
  const enemies = state.enemies
  if (Array.isArray(enemies)) {
    for (let i = 0; i < enemies.length && quadCount < MAX_VFX_QUADS; i++) {
      const en = enemies[i]
      if (!en || !Number.isFinite(en.x) || !Number.isFinite(en.y)) continue
      const vx = en.vx ?? en.vxRender ?? 0
      const vy = en.vy ?? en.vyRender ?? 0
      const speed = Math.hypot(vx, vy)
      const boosted = Boolean(en.charging || en.leaping)
      if (speed < 18 && !boosted) continue
      const ux = speed > 1e-3 ? vx / speed : 1
      const uy = speed > 1e-3 ? vy / speed : 0
      const rad = Math.max(10, en.r ?? en.radius ?? 16)
      const sRad = rad * camZoom
      const speedT = clamp((speed - 18) / 140, 0, 1)
      const tailLen = clamp(rad * (boosted ? 2.4 : 1.35) + speed * (boosted ? 0.16 : 0.11), 20, boosted ? 118 : 68) * camZoom
      const halfPerp = (rad * (boosted ? 1.45 : 1.15) + 6) * camZoom
      const sx = toSx(en.x)
      const sy = toSy(en.y + rad * 0.22)
      const col = en.charging
        ? [0.58, 0.86, 1.0]
        : en.leaping
          ? [0.64, 0.92, 1.0]
          : en.boss
            ? [0.74, 0.88, 1.0]
            : [0.66, 0.84, 0.98]
      const alpha = boosted ? 0.88 : (0.38 + 0.36 * speedT)
      const inten = boosted ? 0.92 : (0.55 + 0.35 * speedT)
      offset = pushOrientedQuad(
        data, offset, sx, sy, ux, uy, -tailLen - 6 * camZoom, sRad * 0.9 + 4 * camZoom, halfPerp,
        VFX_TYPE.wake, 0.0, tailLen, boosted ? 1.0 : 0.0,
        sRad, 0, inten, (i * 3.17) % 10.0,
        col[0], col[1], col[2], alpha
      )
      quadCount++
    }
  }

  // 2a-bis. Armed Cryo Landmine pulsing hexagonal cryo-rune auras (world -> screen)
  if (Array.isArray(mines)) {
    for (let i = 0; i < mines.length && quadCount < MAX_VFX_QUADS; i++) {
      const mn = mines[i]
      if (!mn || !Number.isFinite(mn.x) || !Number.isFinite(mn.y)) continue
      const rad = Math.max(12, mn.r ?? mn.radius ?? 22)
      const pulse = Number.isFinite(mn.pulse) ? clamp(mn.pulse, 0, 1) : (0.5 + 0.5 * Math.sin(time * 5.2 + i * 1.7))
      const sx = toSx(mn.x)
      const sy = toSy(mn.y)
      const sRad = rad * camZoom
      const halfSize = sRad * 1.28 + 10 * camZoom
      const col = mn.color ? parseColor(mn.color, DEFAULT_COLORS.rune) : DEFAULT_COLORS.rune
      offset = pushAxisAlignedQuad(
        data, offset, sx, sy, halfSize,
        VFX_TYPE.rune, 0.0, 0.0, pulse,
        sRad, 0.0, 0.88 + 0.28 * pulse, (i * 2.13) % 10.0,
        col[0], col[1], col[2], 0.92
      )
      quadCount++
    }
  }

  // 2b. Big snowball swirling frost-vortex auras, Blizzard Vortex pull spirals & comet wakes
  if (Array.isArray(bigBalls)) {
    for (let i = 0; i < bigBalls.length && quadCount < MAX_VFX_QUADS; i++) {
      const bb = bigBalls[i]
      if (!bb || !Number.isFinite(bb.x) || !Number.isFinite(bb.y)) continue
      const rad = bb.radius ?? bb.size ?? 0
      const vortexR = bb.vortexRadius > 0 ? bb.vortexRadius : (bb.upgradeVortex ? Math.max(rad * 2.4, 58) : 0)
      if (rad < 22 && vortexR <= 0) continue
      const vx = bb.vx ?? 0
      const vy = bb.vy ?? 0
      const speed = Math.hypot(vx, vy)
      const sizeT = clamp((rad - 22) / 28, 0, 1)
      const speedT = clamp(speed / 320, 0, 1)
      const punched = Boolean(bb.punched)
      const sx = toSx(bb.x)
      const sy = toSy(bb.y)
      const sRad = Math.max(12, rad) * camZoom
      const ballCol = bb.color ? parseColor(bb.color, [0.58, 0.90, 1.0]) : [0.58, 0.90, 1.0]

      // Blizzard Vortex upgrade: wide unmistakable inward-pulling spiral
      if (vortexR > 0 && quadCount < MAX_VFX_QUADS) {
        const sVortexR = vortexR * camZoom
        const halfSize = sVortexR * 1.12 + 8 * camZoom
        offset = pushAxisAlignedQuad(
          data, offset, sx, sy, halfSize,
          VFX_TYPE.vortex, 0.0, speedT, punched ? 1.0 : 0.0,
          sVortexR, 1.0, 0.78 + 0.30 * sizeT, (i * 2.31) % 10.0,
          ballCol[0], ballCol[1], ballCol[2], 0.84
        )
        quadCount++
      }

      // Standard big snowball tight frost-vortex aura (radius >= 22)
      if (rad >= 22 && quadCount < MAX_VFX_QUADS) {
        const halfSize = (rad * (1.55 + 0.18 * speedT) + 8) * camZoom
        offset = pushAxisAlignedQuad(
          data, offset, sx, sy, halfSize,
          VFX_TYPE.vortex, 0.0, speedT, punched ? 1.0 : 0.0,
          sRad, 0.0, 0.65 + 0.45 * sizeT + (punched ? 0.22 : 0.0), (i * 1.91) % 10.0,
          ballCol[0], ballCol[1], ballCol[2], 0.65 + 0.30 * sizeT
        )
        quadCount++
      }

      // Intense frost-comet wake (uses custom bb.color e.g. golden-cyan #ffe08a for Ricochet Glaze!)
      if ((punched || speed >= 65) && (rad >= 22 || bb.color) && quadCount < MAX_VFX_QUADS) {
        const ux = speed > 1e-3 ? vx / speed : 1
        const uy = speed > 1e-3 ? vy / speed : 0
        const tailLen = clamp(speed * 0.18 + rad * 2.2, 42, 165) * camZoom
        const halfPerp = (rad * 1.45 + 10) * camZoom
        offset = pushOrientedQuad(
          data, offset, sx, sy, ux, uy, -tailLen - 8 * camZoom, sRad * 1.35 + 6 * camZoom, halfPerp,
          VFX_TYPE.trail, 0.08, tailLen, sRad,
          sRad * 0.88, 1.0, 0.78 + 0.42 * sizeT, (i * 2.71) % 10.0,
          ballCol[0], ballCol[1], ballCol[2], 0.88
        )
        quadCount++
      }
    }
  }

  // 2c. Explicit triggered effects (world -> screen)
  for (let i = 0; i < vfx.effects.length && quadCount < MAX_VFX_QUADS; i++) {
    const fx = vfx.effects[i]
    const p = clamp(fx.age / fx.duration, 0, 1)
    const r = fx.color[0], g = fx.color[1], b = fx.color[2], a = fx.alpha

    if (fx.type === VFX_TYPE.slash) {
      const sRange = fx.range * camZoom
      const halfSize = sRange * 1.24 + 14 * camZoom
      offset = pushAxisAlignedQuad(
        data, offset, toSx(fx.x), toSy(fx.y), halfSize,
        VFX_TYPE.slash, p, fx.angle, fx.halfAngle,
        sRange, 0, fx.intensity, fx.seed,
        r, g, b, a
      )
      quadCount++
    } else if (fx.type === VFX_TYPE.shockwave) {
      const sRad = fx.radius * camZoom
      const halfSize = sRad * (fx.heavy ? 1.42 : 1.32) + 18 * camZoom
      offset = pushAxisAlignedQuad(
        data, offset, toSx(fx.x), toSy(fx.y), halfSize,
        VFX_TYPE.shockwave, p, 0, 0,
        sRad, fx.heavy ? 1 : 0, fx.intensity, fx.seed,
        r, g, b, a
      )
      quadCount++
    } else if (fx.type === VFX_TYPE.burst) {
      const sRad = fx.radius * camZoom
      const halfSize = sRad * (fx.heavy ? 1.46 : 1.38) + 14 * camZoom
      offset = pushAxisAlignedQuad(
        data, offset, toSx(fx.x), toSy(fx.y), halfSize,
        VFX_TYPE.burst, p, fx.heavy ? 1 : 0, 0,
        sRad, fx.count, fx.intensity, fx.seed,
        r, g, b, a
      )
      quadCount++
    } else if (fx.type === VFX_TYPE.beam) {
      const sx0 = toSx(fx.x0)
      const sy0 = toSy(fx.y0)
      const sx1 = toSx(fx.x1)
      const sy1 = toSy(fx.y1)
      const dx = sx1 - sx0
      const dy = sy1 - sy0
      const len = Math.hypot(dx, dy)
      const ux = len > 1e-4 ? dx / len : 1
      const uy = len > 1e-4 ? dy / len : 0
      const sWidth = fx.width * camZoom
      const pad = sWidth * 2.1 + 10 * camZoom
      offset = pushOrientedQuad(
        data, offset, sx0, sy0, ux, uy, -pad, len + pad, pad,
        VFX_TYPE.beam, p, len, sWidth,
        sWidth, 0, fx.intensity, fx.seed,
        r, g, b, a
      )
      quadCount++
    } else if (fx.type === VFX_TYPE.shield) {
      const sRad = fx.radius * camZoom
      const halfSize = sRad * 1.38 + 16 * camZoom
      offset = pushAxisAlignedQuad(
        data, offset, toSx(fx.x), toSy(fx.y), halfSize,
        VFX_TYPE.shield, p, fx.angle, 0,
        sRad, 0, fx.intensity, fx.seed,
        r, g, b, a
      )
      quadCount++
    } else if (fx.type === VFX_TYPE.trail) {
      const speed = Math.hypot(fx.vx, fx.vy)
      const ux = speed > 1e-3 ? fx.vx / speed : 1
      const uy = speed > 1e-3 ? fx.vy / speed : 0
      const sRad = fx.radius * camZoom
      const tailLen = clamp(speed * 0.12 + fx.radius * 2.2, 16, 95) * camZoom
      const halfPerp = (fx.radius * 1.65 + 6) * camZoom
      offset = pushOrientedQuad(
        data, offset, toSx(fx.x), toSy(fx.y), ux, uy, -tailLen - 6 * camZoom, sRad * 1.5 + 4 * camZoom, halfPerp,
        VFX_TYPE.trail, p, tailLen, sRad,
        sRad, 0, fx.intensity, fx.seed,
        r, g, b, a
      )
      quadCount++
    } else if (fx.type === VFX_TYPE.rune) {
      const sRad = fx.radius * camZoom
      const halfSize = sRad * 1.38 + 14 * camZoom
      offset = pushAxisAlignedQuad(
        data, offset, toSx(fx.x), toSy(fx.y), halfSize,
        VFX_TYPE.rune, p, 0.0, 1.0 - p,
        sRad, 1.0, fx.intensity, fx.seed,
        r, g, b, a
      )
      quadCount++
    }
  }

  // 2d. Live smooth comet trails for active moving projectiles (world -> screen)
  if (Array.isArray(projectiles)) {
    for (let i = 0; i < projectiles.length && quadCount < MAX_VFX_QUADS; i++) {
      const pr = projectiles[i]
      if (!pr || !Number.isFinite(pr.x) || !Number.isFinite(pr.y)) continue
      const vx = pr.vx ?? 0
      const vy = pr.vy ?? 0
      const speed = Math.hypot(vx, vy)
      if (speed < 25) continue
      const ux = vx / speed
      const uy = vy / speed
      const rad = Math.max(4, pr.radius ?? 9)
      const sRad = rad * camZoom
      const tailLen = clamp(speed * 0.11 + rad * 1.8, 16, 86) * camZoom
      const halfPerp = (rad * 1.6 + 5) * camZoom
      const col = parseColor(pr.color, DEFAULT_COLORS.trail)
      offset = pushOrientedQuad(
        data, offset, toSx(pr.x), toSy(pr.y), ux, uy, -tailLen - 4 * camZoom, sRad * 1.4 + 3 * camZoom, halfPerp,
        VFX_TYPE.trail, 0.12, tailLen, sRad,
        sRad, 0, pr.intensity ?? 0.62, (i * 2.37) % 10.0,
        col[0], col[1], col[2], 0.85
      )
      quadCount++
    }
  }

  // 2e. Crisp glowing Icicle Volley needle comet trails (if passed via state.shards)
  if (Array.isArray(shards)) {
    for (let i = 0; i < shards.length && quadCount < MAX_VFX_QUADS; i++) {
      const sh = shards[i]
      if (!sh || !Number.isFinite(sh.x) || !Number.isFinite(sh.y)) continue
      const vx = sh.vx ?? 0
      const vy = sh.vy ?? 0
      const speed = Math.hypot(vx, vy)
      if (speed < 20) continue
      const ux = vx / speed
      const uy = vy / speed
      const rad = Math.max(3.5, sh.radius ?? sh.r ?? 5.5)
      const sRad = rad * camZoom
      const tailLen = clamp(speed * 0.11 + rad * 3.2, 22, 74) * camZoom
      const halfPerp = (rad * 1.45 + 4) * camZoom
      const col = parseColor(sh.color, [0.61, 0.94, 1.0])
      offset = pushOrientedQuad(
        data, offset, toSx(sh.x), toSy(sh.y), ux, uy, -tailLen - 3 * camZoom, sRad * 1.8 + 3 * camZoom, halfPerp,
        VFX_TYPE.trail, 0.08, tailLen, sRad,
        sRad, 0, sh.intensity ?? 0.85, (i * 1.73) % 10.0,
        col[0], col[1], col[2], 0.92
      )
      quadCount++
    }
  }

  if (quadCount > 0) {
    const batch = vfx.batch
    const stride = FLOATS_PER_VERTEX * 4
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.useProgram(batch.program)
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.vfxBuf)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, offset))

    gl.enableVertexAttribArray(batch.aPos)
    gl.vertexAttribPointer(batch.aPos, 2, gl.FLOAT, false, stride, 0)
    gl.enableVertexAttribArray(batch.aLocal)
    gl.vertexAttribPointer(batch.aLocal, 2, gl.FLOAT, false, stride, 8)
    gl.enableVertexAttribArray(batch.aParams0)
    gl.vertexAttribPointer(batch.aParams0, 4, gl.FLOAT, false, stride, 16)
    gl.enableVertexAttribArray(batch.aParams1)
    gl.vertexAttribPointer(batch.aParams1, 4, gl.FLOAT, false, stride, 32)
    gl.enableVertexAttribArray(batch.aColor)
    gl.vertexAttribPointer(batch.aColor, 4, gl.FLOAT, false, stride, 48)

    gl.uniform2f(batch.uArenaSize, ARENA_W, ARENA_H)
    gl.uniform1f(batch.uTime, time)

    gl.drawArrays(gl.TRIANGLES, 0, quadCount * VERTS_PER_QUAD)

    if (batch.aPos >= 0) gl.disableVertexAttribArray(batch.aPos)
    if (batch.aLocal >= 0) gl.disableVertexAttribArray(batch.aLocal)
    if (batch.aParams0 >= 0) gl.disableVertexAttribArray(batch.aParams0)
    if (batch.aParams1 >= 0) gl.disableVertexAttribArray(batch.aParams1)
    if (batch.aColor >= 0) gl.disableVertexAttribArray(batch.aColor)
  }
}
