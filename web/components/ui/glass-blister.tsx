"use client"

import * as React from "react"

/*
 * Glass Blister: a blister pack of ten glass cavities on an aluminium card, floating above a round pedestal, each
 * cavity holding a tablet lit from inside by soft coloured light. Adapted from the Glass Cube component: the same
 * WebGL 2 ray tracer (no three.js), studio, pedestal, camera and pace keeping; the eight turning cubes are replaced by a
 * foil card and its cavities. While `scanning` is on, a bright sweep runs along the tablets; `verdict` tints them green
 * (conforming) or red (defective). It lowers its resolution on a slow GPU, never below 70%, and draws nothing while
 * off screen or in a hidden tab.
 */

type Vec3 = [number, number, number]

/** Ready colour sets: the tablets' light, from the left column to the right one, and the glass. */
export const GLASS_BLISTER_PALETTES = {
  pharma: { light: ["#1b7f72", "#22a594", "#4fc2b1", "#a8f0e2"], glass: "#e1f5f1" },
  fire: { light: ["#e6264d", "#ff4d33", "#ff8c26", "#ffcc4d"], glass: "#ffe6db" },
  blue: { light: ["#1a2acc", "#2140f0", "#3366ff", "#5c8cff"], glass: "#ccd6f5" },
  violet: { light: ["#3030ff", "#4a3cff", "#6a4cff", "#8c6cff"], glass: "#d9d6f5" },
  sunset: { light: ["#4057ff", "#b84df2", "#ff5c80", "#ff8f38"], glass: "#edd6ff" },
  ocean: { light: ["#3340e6", "#338cff", "#33d9f2", "#73ffbf"], glass: "#d6edff" },
  lavender: { light: ["#734dff", "#a659ff", "#d980ff", "#ff99d9"], glass: "#ebdbff" },
  aurora: { light: ["#8040ff", "#3380ff", "#1ae6b3", "#80ff66"], glass: "#dbf5f2" },
  ice: { light: ["#5a78ff", "#8fb4ff", "#cfe6ff", "#ffffff"], glass: "#e8f0ff" },
} as const satisfies Record<string, { light: readonly [string, string, string, string]; glass: string }>

export type GlassBlisterPalette = keyof typeof GLASS_BLISTER_PALETTES

export interface GlassBlisterProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "children"> {
  /** A ready colour set. Default "pharma". */
  palette?: GlassBlisterPalette
  /** Your own tablet colours, left column to right: overrides the palette's. */
  lightColors?: [string, string, string, string]
  /** Your own glass colour: overrides the palette's. */
  glassColor?: string
  /** 0 frosted, 1 clear. Default 0.6. */
  clarity?: number
  /** How bright the tablets' light is. Default 1.9. */
  glow?: number
  /** How dark the card's shadow on the pedestal is, 0 to 1.6. Default 1. */
  shadow?: number
  /** The camera flies around and the card sways. With reduced motion everything stays still. Default true. */
  autoplay?: boolean
  /** Drag, pinch, arrow keys, + / − and Home move the camera. Default true. */
  interactive?: boolean
  /** The mouse wheel zooms. Set false when the blister sits in a scrolling page. Default true. */
  wheelZoom?: boolean
  /** The light studio (default), the dark "dusk" one, or "auto" to follow the page's light or dark theme. */
  theme?: "light" | "dark" | "auto"
  /** A light sweeps along the tablets, as while a photo is being analysed. Default false. */
  scanning?: boolean
  /** Tints the tablets: "ok" green, "defect" red, null the palette. Default null. */
  verdict?: "ok" | "defect" | null
  /** Where the blister sits across the frame, 0 left edge to 1 right edge. Default 0.5. */
  centerX?: number
  /** Where the blister sits up the frame, 0 bottom edge to 1 top edge. Default 0.45. */
  centerY?: number
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Shaders                                                                                                            */
/* ------------------------------------------------------------------------------------------------------------------ */

// shared by the picture and the light on the pedestal: the foil card and its ten cavities, in the blister's own frame
// (card in the xz plane, cavities on its +y face)
const BLISTER = /* glsl */ `
uniform vec3 uCube;
uniform mat3 uOrient;
uniform vec3 uColors[10];
uniform vec3 uLight;
uniform vec3 uGlowColors[10];
uniform float uGlowSize;

const float PITCH_X = 0.72;
const float PITCH_Z = 0.78;
const float DOME_R = 0.27;
const float DOME_H = 0.15;
const float DOME_ROUND = 0.11;
const vec3 PILL = vec3(0.19, 0.055, 0.19);
const float PILL_Y = 0.06;
const vec3 CARD = vec3(1.88, 0.028, 0.84);
const float CORNER = 0.16;
const float REACH = 2.15;
const float IOR = 1.5;

vec3 toCube(vec3 p) { return transpose(uOrient) * (p - uCube); }
vec3 toCubeDir(vec3 d) { return transpose(uOrient) * d; }
vec3 fromCube(vec3 p) { return uOrient * p + uCube; }
vec3 fromCubeDir(vec3 d) { return uOrient * d; }

// a cavity's own frame has its floor on the foil at y = 0
vec3 cellCentre(int i) {
  return vec3((float(i % 5) - 2.0) * PITCH_X, CARD.y, (float(i / 5) - 0.5) * PITCH_Z);
}

// a cavity: a round dome, a cylinder from the foil up to DOME_H with its top edge rounded
float domeSdf(vec3 p) {
  vec2 d = vec2(length(p.xz) - (DOME_R - DOME_ROUND), abs(p.y) - (DOME_H - DOME_ROUND));
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)) - DOME_ROUND;
}

vec3 domeNormal(vec3 p) {
  if (p.y < 0.002) return vec3(0.0, -1.0, 0.0);
  float rho = length(p.xz);
  vec2 radial = rho > 1e-6 ? p.xz / rho : vec2(1.0, 0.0);
  vec2 d = vec2(rho - (DOME_R - DOME_ROUND), p.y - (DOME_H - DOME_ROUND));
  vec2 m = max(d, 0.0);
  vec2 n = dot(m, m) > 1e-12 ? normalize(m) : (d.x > d.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
  return vec3(radial.x * n.x, n.y, radial.y * n.x);
}

// from inside a cavity along d to its surface, as a plain cylinder (the floor is the foil)
float domeExit(vec3 l, vec3 d) {
  float ty = d.y > 1e-6 ? (DOME_H - l.y) / d.y : (d.y < -1e-6 ? -l.y / d.y : 1e9);
  float tr = 1e9;
  float a = dot(d.xz, d.xz);
  if (a > 1e-10) {
    float b = dot(l.xz, d.xz);
    float c = dot(l.xz, l.xz) - DOME_R * DOME_R;
    tr = (-b + sqrt(max(b * b - a * c, 0.0))) / a;
  }
  return max(min(ty, tr), 0.0);
}

// where a ray from outside enters a cavity: the cylinder exactly, the rounded top edge by a few steps
float domeEnter(vec3 o, vec3 d) {
  float t0 = -1e9;
  float t1 = 1e9;
  if (abs(d.y) > 1e-6) {
    float ta = -o.y / d.y;
    float tb = (DOME_H - o.y) / d.y;
    t0 = min(ta, tb);
    t1 = max(ta, tb);
  } else if (o.y < 0.0 || o.y > DOME_H) return -1.0;
  float a = dot(d.xz, d.xz);
  float b = dot(o.xz, d.xz);
  float c = dot(o.xz, o.xz) - DOME_R * DOME_R;
  if (a > 1e-10) {
    float disc = b * b - a * c;
    if (disc < 0.0) return -1.0;
    float s = sqrt(disc);
    t0 = max(t0, (-b - s) / a);
    t1 = min(t1, (-b + s) / a);
  } else if (c > 0.0) return -1.0;
  if (t0 > t1 || t0 <= 0.0) return -1.0;
  vec3 p = o + d * t0;
  if (length(p.xz) < DOME_R - DOME_ROUND || p.y < DOME_H - DOME_ROUND) return t0;
  float t = t0;
  for (int i = 0; i < 10; i++) {
    float s = domeSdf(o + d * t);
    if (s < 0.0002) return t;
    t += s;
    if (t > t1) return -1.0;
  }
  return t;
}

// the first cavity along a ray (blister frame): its distance or -1, and its index
float hitCells(vec3 o, vec3 d, out float id) {
  id = -1.0;
  float b = dot(o, d);
  if (b * b - dot(o, o) + REACH * REACH < 0.0) return -1.0;
  float best = 1e9;
  for (int i = 0; i < 10; i++) {
    float t = domeEnter(o - cellCentre(i), d);
    if (t > 0.0 && t < best) {
      best = t;
      id = float(i);
    }
  }
  return id < 0.0 ? -1.0 : best;
}

// the card: a thin slab with rounded corners
float cardSdf(vec3 p) {
  vec2 q = abs(p.xz) - (CARD.xz - CORNER);
  float flat2 = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - CORNER;
  vec2 w = vec2(flat2, abs(p.y) - CARD.y);
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0));
}

float hitCard(vec3 o, vec3 d) {
  vec3 side = vec3(d.x < 0.0 ? -1.0 : 1.0, d.y < 0.0 ? -1.0 : 1.0, d.z < 0.0 ? -1.0 : 1.0);
  vec3 slow = max(abs(d), vec3(1e-6));
  vec3 near = (-CARD - o * side) / slow;
  vec3 far = (CARD - o * side) / slow;
  float enter = max(near.x, max(near.y, near.z));
  float leave = min(far.x, min(far.y, far.z));
  if (enter > leave || enter <= 0.0) return -1.0;
  vec2 q = abs((o + d * enter).xz) - (CARD.xz - CORNER);
  if (q.x <= 0.0 || q.y <= 0.0) return enter;
  float t = enter;
  for (int i = 0; i < 16; i++) {
    float s = cardSdf(o + d * t);
    if (s < 0.0003) return t;
    t += s;
    if (t > leave) return -1.0;
  }
  return -1.0;
}

vec3 cardNormal(vec3 p) {
  if (abs(p.y) > CARD.y - 0.002) return vec3(0.0, sign(p.y), 0.0);
  vec2 q = abs(p.xz) - (CARD.xz - CORNER);
  vec2 m = max(q, 0.0);
  vec2 n = dot(m, m) > 1e-10 ? normalize(m) : (q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
  return normalize(vec3(n.x * sign(p.x), 0.0, n.y * sign(p.z)));
}
`

// the round pedestal, drawn analytically
const STAGE = /* glsl */ `
const float STAGE_TOP = -1.06;
const float STAGE_SHOULDER = STAGE_TOP - 0.05;
const float STAGE_HEEL = STAGE_TOP - 0.55;
const float STAGE_BOTTOM = STAGE_TOP - 0.575;
const float STAGE_RADIUS = 2.42;
const float STAGE_TOP_RADIUS = 2.354;
const float STAGE_BOTTOM_RADIUS = 2.384;
const float STAGE_FLOOR = STAGE_BOTTOM - 0.004;

uniform vec3 uStageLow;
uniform vec3 uStageHigh;
uniform vec3 uStageLine;
uniform vec3 uStageShade;

vec3 stageTopLight(vec3 p, vec3 color);

struct StageHit {
  float depth;
  vec3 normal;
  bool isTop;
};

void stageDisk(vec3 origin, vec3 direction, float height, float radius, bool top, inout StageHit hit) {
  if (abs(direction.y) < 0.00001) return;
  float t = (height - origin.y) / direction.y;
  if (t <= 0.0 || t >= hit.depth) return;
  vec2 point = origin.xz + t * direction.xz;
  if (dot(point, point) > radius * radius) return;
  hit = StageHit(t, vec3(0.0, top ? 1.0 : -1.0, 0.0), top);
}

void stageSideHit(vec3 origin, vec3 direction, float t, vec2 heights, float slope, inout StageHit hit) {
  if (t <= 0.0 || t >= hit.depth) return;
  vec3 p = origin + t * direction;
  if (p.y < heights.x || p.y > heights.y) return;
  vec2 outward = normalize(p.xz);
  hit = StageHit(t, normalize(vec3(outward.x, -slope, outward.y)), false);
}

void stageSide(vec3 origin, vec3 direction, vec2 heights, vec2 radii, inout StageHit hit) {
  float slope = (radii.y - radii.x) / (heights.y - heights.x);
  float base = radii.x + slope * (origin.y - heights.x);
  float change = slope * direction.y;
  float a = dot(direction.xz, direction.xz) - change * change;
  float b = dot(origin.xz, direction.xz) - base * change;
  float c = dot(origin.xz, origin.xz) - base * base;
  if (abs(a) < 0.00001) {
    if (abs(b) > 0.00001) stageSideHit(origin, direction, -0.5 * c / b, heights, slope, hit);
    return;
  }
  float discriminant = b * b - a * c;
  if (discriminant < 0.0) return;
  float radical = sqrt(discriminant);
  float root = 1.0 / a;
  stageSideHit(origin, direction, (-b - radical) * root, heights, slope, hit);
  stageSideHit(origin, direction, (-b + radical) * root, heights, slope, hit);
}

float stageBand(float distance, float halfWidth) {
  return 1.0 - smoothstep(0.28 * halfWidth, halfWidth, abs(distance));
}

vec3 stageFinish(vec3 p, vec3 normal, bool top) {
  const vec3 light = vec3(-0.48, 0.77, 0.42);
  float key = max(dot(normal, light), 0.0);
  float sky = max(normal.y, 0.0);
  float fill = clamp(0.80 - 0.12 * p.x + 0.03 * p.z, 0.34, 1.0);
  float lit = clamp(0.52 * key + 0.36 * sky + 0.22 * fill, 0.0, 1.0);
  vec3 color = mix(uStageLow, uStageHigh, lit);
  float foot = 1.0 - smoothstep(STAGE_BOTTOM, STAGE_HEEL + 0.034, p.y);
  color = mix(color, color * uStageShade, foot * 0.34);
  if (top) {
    float radius = length(p.xz);
    float groove = stageBand(radius - 2.249, 0.021);
    float outerLip = stageBand(radius - 2.270, 0.014);
    float axial = min(abs(p.x), abs(p.z));
    float ticks = stageBand(axial, 0.036) * smoothstep(2.065, 2.095, radius) * (1.0 - smoothstep(2.214, 2.245, radius));
    float indexSpan = step(0.0, p.z) * smoothstep(0.32, 0.37, p.x) * (1.0 - smoothstep(0.82, 0.87, p.x));
    float indexMark = stageBand(radius - 2.113, 0.056) * indexSpan;
    float indexLip = stageBand(radius - 2.155, 0.026) * indexSpan;
    color = mix(color, mix(uStageHigh, vec3(1.0), 0.45), 0.55 * outerLip + 0.28 * indexLip);
    color = mix(color, uStageLine, 0.20 * groove + 0.42 * ticks + 0.58 * indexMark);
    color = stageTopLight(p, color);
  }
  return color;
}

vec4 stageFloorShadow(vec3 origin, vec3 direction, out float depth) {
  depth = 100.0;
  if (direction.y >= -0.00001) return vec4(0.0);
  float t = (STAGE_FLOOR - origin.y) / direction.y;
  if (t <= 0.0) return vec4(0.0);
  vec2 p = origin.xz + t * direction.xz;
  float radius = length(p - vec2(0.18, -0.15));
  float skirt = 1.0 - smoothstep(2.24, 3.14, radius);
  float contact = 1.0 - smoothstep(2.40, 2.63, length(p));
  float alpha = 0.25 * skirt + 0.18 * contact;
  if (alpha <= 0.0) return vec4(0.0);
  depth = t;
  return vec4(uStageLine * 0.62 * alpha, alpha);
}

vec4 renderStage(vec3 origin, vec3 direction, out float depth) {
  StageHit hit = StageHit(100.0, vec3(0.0), false);
  stageDisk(origin, direction, STAGE_TOP, STAGE_TOP_RADIUS, true, hit);
  stageDisk(origin, direction, STAGE_BOTTOM, STAGE_BOTTOM_RADIUS, false, hit);
  stageSide(origin, direction, vec2(STAGE_SHOULDER, STAGE_TOP), vec2(STAGE_RADIUS, STAGE_TOP_RADIUS), hit);
  stageSide(origin, direction, vec2(STAGE_HEEL, STAGE_SHOULDER), vec2(STAGE_RADIUS), hit);
  stageSide(origin, direction, vec2(STAGE_BOTTOM, STAGE_HEEL), vec2(STAGE_BOTTOM_RADIUS, STAGE_RADIUS), hit);
  depth = hit.depth;
  if (depth < 100.0) return vec4(stageFinish(origin + direction * depth, hit.normal, hit.isTop), 1.0);
  return stageFloorShadow(origin, direction, depth);
}
`

// the picture: room, pedestal, floor, the foil card and the glass; two passes (the second smooths the edges)
const VIEW = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

in vec2 vUv;
out vec4 fragColor;

uniform float uAspect;
uniform float uViewHeight;
uniform float uCameraDistance;
uniform float uYaw;
uniform float uPitch;
uniform vec3 uLookAt;
uniform float uCenterX;
uniform float uCenterY;
uniform sampler2D uFloorLight;
uniform float uLightExtent;
uniform float uLightScale;
uniform int uPass;
uniform sampler2D uDrawn;
uniform float uDark;
uniform vec3 uBackLow;
uniform vec3 uBackHigh;
uniform vec3 uStudioLow;
uniform vec3 uStudioHigh;
uniform vec3 uBand;
uniform vec3 uFloorColor;
uniform vec3 uFoil;
uniform vec3 uPill;
uniform float uVignette;
uniform float uSpill;
uniform vec3 uHalo;
uniform vec3 uGlass;
uniform float uShadow;
uniform float uMilk;

${BLISTER}

${STAGE}

vec3 orbit(vec3 p, vec2 yaw, vec2 pitch) {
  vec3 q = vec3(p.x, pitch.x * p.y - pitch.y * p.z, pitch.y * p.y + pitch.x * p.z);
  return vec3(yaw.x * q.x + yaw.y * q.z, q.y, yaw.x * q.z - yaw.y * q.x);
}

vec3 background(vec3 d) {
  return mix(uBackLow, uBackHigh, smoothstep(-0.35, 0.55, d.y));
}

// the studio as the glass and the foil see it (blur softens it)
vec3 studio(vec3 r, float blur) {
  vec3 c = mix(uStudioLow, uStudioHigh, smoothstep(-0.3 - 0.3 * blur, 0.55 + 0.3 * blur, r.y));
  float band = (0.45 - 0.22 * blur) * (1.0 - smoothstep(0.0, 0.16 + 0.4 * blur, abs(r.y + 0.04)));
  c = mix(c, uBand, band * (1.0 - uDark));
  float soft = 0.2 * blur;
  float glow = smoothstep(0.93 - soft, 0.97, dot(r, normalize(vec3(-0.6, 0.6, 0.5))));
  c += mix(1.3, 0.5, uDark) * (1.0 - 0.5 * blur) * glow;
  return c;
}

float softbox(vec3 r, vec3 c, vec3 up, vec2 size, float softness) {
  float facing = dot(r, c);
  if (facing <= 0.0) return 0.0;
  vec3 side = normalize(cross(up, c));
  vec3 top = cross(c, side);
  vec2 q = abs(vec2(dot(r, side), dot(r, top)) / facing);
  vec2 inside = 1.0 - smoothstep(size - softness, size, q);
  return inside.x * inside.y;
}

// the lamps the glass mirrors: warm and cool boxes behind, a white one above, a strip in front, the sun's sparkle
vec3 lamps(vec3 r) {
  vec3 l = vec3(1.0, 0.8, 0.9) * 2.8 * softbox(r, normalize(vec3(-0.78, 0.4, -0.48)), vec3(0.0, 1.0, 0.0), vec2(0.45, 0.3), 0.1);
  l += vec3(0.74, 0.84, 1.0) * 2.4 * softbox(r, normalize(vec3(0.78, 0.4, -0.48)), vec3(0.0, 1.0, 0.0), vec2(0.45, 0.3), 0.1);
  l += vec3(1.0) * 1.8 * softbox(r, normalize(vec3(-0.2, 0.9, 0.38)), vec3(0.0, 0.0, -1.0), vec2(0.5, 0.36), 0.16);
  l += vec3(1.0, 0.92, 0.95) * 1.6 * softbox(r, normalize(vec3(0.1, 0.25, 0.97)), vec3(0.0, 1.0, 0.0), vec2(0.6, 0.1), 0.05);
  l += vec3(24.0 * pow(max(dot(r, uLight), 0.0), 1500.0));
  return l * (1.0 + 0.6 * uDark);
}

// the tablets' light on the pedestal and the floor
vec3 glowOn(vec3 p) {
  vec3 e = vec3(0.0);
  for (int i = 0; i < 10; i++) {
    vec3 v = fromCube(cellCentre(i)) - p;
    float d2 = dot(v, v);
    e += uGlowColors[i] * max(v.y, 0.0) * inversesqrt(d2) / (d2 + 1.2);
  }
  return e * 0.6;
}

vec3 stageTopLight(vec3 p, vec3 color) {
  vec2 uv = p.xz / (2.0 * uLightExtent) + 0.5;
  vec2 texel = 1.0 / vec2(textureSize(uFloorLight, 0));
  vec3 light = texture(uFloorLight, uv).rgb * 0.4;
  light += texture(uFloorLight, uv + vec2(texel.x, texel.y)).rgb * 0.15;
  light += texture(uFloorLight, uv + vec2(-texel.x, texel.y)).rgb * 0.15;
  light += texture(uFloorLight, uv + vec2(texel.x, -texel.y)).rgb * 0.15;
  light += texture(uFloorLight, uv + vec2(-texel.x, -texel.y)).rgb * 0.15;
  float direct = mix(0.45, 0.3, uDark) * uShadow;
  return color * (1.0 - direct + direct * light * uLightScale) + glowOn(p) * uSpill;
}

vec3 floorAt(vec3 p) {
  float r2 = dot(p.xz, p.xz);
  return uFloorColor * mix(0.8, 1.0, exp(-r2 / 30.0)) + glowOn(p) * uSpill;
}

// brushed aluminium (blister frame): mirrors the studio, perforations between the cavities, lit by the tablets
vec3 foil(vec3 p, vec3 n, vec3 d) {
  vec3 r = fromCubeDir(reflect(d, n));
  float grain = 0.975 + 0.025 * sin(p.x * 90.0 + 2.0 * sin(p.z * 7.0));
  vec3 base = uFoil * grain;
  vec3 c = base * (0.2 + mix(0.55, 0.8, uDark) * studio(r, 0.45)) + base * 0.25 * lamps(r);
  if (n.y > 0.5) {
    float seamX = abs(fract(p.x / PITCH_X) - 0.5) * PITCH_X;
    float inner = step(abs(p.x), 2.5 * PITCH_X - 0.03) * step(abs(p.z), PITCH_Z - 0.03);
    float seam = max(1.0 - smoothstep(0.004, 0.012, seamX), 1.0 - smoothstep(0.004, 0.012, abs(p.z))) * inner;
    c *= 1.0 - 0.3 * seam;
    vec3 g = vec3(0.0);
    for (int i = 0; i < 10; i++) {
      vec3 v = cellCentre(i) + vec3(0.0, PILL_Y, 0.0) - p;
      g += uGlowColors[i] * 0.009 / (dot(v, v) + 0.015);
    }
    c += g * uFoil;
  } else if (n.y < -0.5) {
    c *= 0.8;
  }
  return c;
}

vec3 world(vec3 o, vec3 d) {
  float depth;
  vec4 stage = renderStage(o, d, depth);
  vec3 oc = toCube(o);
  vec3 dc = toCubeDir(d);
  float tc = hitCard(oc, dc);
  if (tc > 0.0 && tc < depth) {
    vec3 p = oc + dc * tc;
    return foil(p, cardNormal(p), dc);
  }
  if (stage.a > 0.999) return stage.rgb;
  vec3 back = background(d) + uHalo * exp(-22.0 * (1.0 - dot(d, normalize(uCube - o))));
  if (d.y < -0.0001) {
    float t = (STAGE_FLOOR - o.y) / d.y;
    if (t > 0.0) return stage.rgb + (1.0 - stage.a) * mix(floorAt(o + d * t), back, smoothstep(24.0, 90.0, t));
  }
  return stage.rgb + (1.0 - stage.a) * back;
}

vec3 roomInside(vec3 s, vec3 sun) {
  float depth = max(-domeSdf(s), 0.0);
  float toSun = domeExit(s, sun);
  vec3 fill = 0.5 * pow(uGlass, vec3(depth * 1.5)) * exp(-1.1 * depth);
  vec3 lit = 0.9 * pow(uGlass, vec3(toSun * 1.5)) * exp(-1.1 * toSun);
  return (fill + lit) * mix(0.48, 0.3, uDark);
}

// the tablet in a cavity (cavity frame): a round biconvex tablet lying on the foil
float hitTablet(vec3 o, vec3 d) {
  vec3 oc = (o - vec3(0.0, PILL_Y, 0.0)) / PILL;
  vec3 dc = d / PILL;
  float a = dot(dc, dc);
  float b = dot(oc, dc);
  float c = dot(oc, oc) - 1.0;
  float disc = b * b - a * c;
  if (disc < 0.0) return -1.0;
  float t = (-b - sqrt(disc)) / a;
  return t > 0.0 ? t : -1.0;
}

vec3 tabletNormal(vec3 p) {
  return normalize((p - vec3(0.0, PILL_Y, 0.0)) / (PILL * PILL));
}

// its matte body, its score line, and the coloured light it gives off
vec3 tablet(vec3 p, vec3 n, vec3 d, vec3 glowColor, vec3 sun) {
  float lit = 0.4 + 0.6 * max(dot(n, sun), 0.0);
  float rim = pow(1.0 - clamp(dot(-d, n), 0.0, 1.0), 2.0);
  float score = (1.0 - smoothstep(0.005, 0.013, abs(p.x))) * smoothstep(0.5, 0.9, n.y);
  vec3 body = uPill * lit * (1.0 - 0.4 * score);
  return body * 0.55 + glowColor * (0.42 + 0.4 * rim);
}

// the soft light around the tablet, in the glass
vec3 tabletHalo(vec3 l, vec3 color) {
  vec3 s = (l - vec3(0.0, PILL_Y, 0.0)) / vec3(uGlowSize, uGlowSize * 0.6, uGlowSize);
  return color * exp(-dot(s, s)) * 1.2;
}

// how much a dome's normal lies in its rounded edge (0 on the flat top and the straight side)
float edgeness(vec3 n) {
  return 1.0 - max(abs(n.y), length(n.xz));
}

// one glass cavity: its tablet and the tablet's light, what is behind bent through it (the foil below), the gloss
vec3 glassCell(vec3 o, vec3 d, float t, int id) {
  vec3 c = cellCentre(id);
  vec3 own = o + d * t - c;
  vec3 n = domeNormal(own);
  vec3 inside = refract(d, n, 1.0 / IOR);
  vec3 sun = toCubeDir(uLight);
  vec3 q = own - n * 0.003;
  float chord = domeExit(q, inside);
  float tp = hitTablet(q, inside);
  bool onTablet = tp > 0.0 && tp < chord;
  float span = onTablet ? tp : chord;
  vec3 glowColor = uGlowColors[id];
  float dt = span / 6.0;
  float scattered = 1.0 - exp(-uMilk * dt);
  vec3 pass = pow(uGlass, vec3(dt * 1.5)) * exp(-uMilk * dt);
  vec3 seen = vec3(0.0);
  vec3 through = vec3(1.0);
  for (int i = 0; i < 6; i++) {
    vec3 s = q + inside * (dt * (float(i) + 0.5));
    seen += through * (scattered * roomInside(s, sun) * uGlass + tabletHalo(s, glowColor) * dt);
    through *= pass;
  }
  vec3 behind;
  if (onTablet) {
    vec3 p = q + inside * tp;
    behind = tablet(p, tabletNormal(p), inside, glowColor, sun);
  } else {
    vec3 far = q + inside * chord;
    vec3 nFar = domeNormal(far);
    if (nFar.y < -0.5) {
      behind = foil(far + c, vec3(0.0, 1.0, 0.0), inside) + glowColor * 0.1;
    } else {
      vec3 leaving = refract(inside, -nFar, IOR);
      behind = dot(leaving, leaving) > 1e-6
        ? world(fromCube(far + c + nFar * 0.004), fromCubeDir(leaving))
        : studio(fromCubeDir(reflect(inside, nFar)), 0.7);
    }
    seen += through * smoothstep(0.006, 0.03, edgeness(nFar)) * mix(uGlass, vec3(1.0), 0.5) * 0.3;
  }
  seen += through * behind * uGlass;
  vec3 r = fromCubeDir(reflect(d, n));
  float f = 0.04 + 0.96 * pow(1.0 - clamp(dot(-d, n), 0.0, 1.0), 5.0);
  return mix(seen, studio(r, 0.0), f) + f * lamps(r);
}

vec3 shade(vec3 origin, vec3 direction) {
  vec3 o = toCube(origin);
  vec3 d = toCubeDir(direction);
  float id;
  float t = hitCells(o, d, id);
  float tc = hitCard(o, d);
  if (tc > 0.0 && (t < 0.0 || tc < t)) {
    vec3 p = o + d * tc;
    return foil(p, cardNormal(p), d);
  }
  if (t < 0.0) return world(origin, direction);
  return glassCell(o, d, t, int(id + 0.5));
}

vec3 render(vec2 uv) {
  vec2 screen = (uv - vec2(uCenterX, uCenterY)) * vec2(uAspect, 1.0) * uViewHeight;
  vec2 yaw = vec2(cos(uYaw), sin(uYaw));
  vec2 pitch = vec2(cos(uPitch), sin(uPitch));
  vec3 origin = orbit(vec3(0.0, 0.0, uCameraDistance), yaw, pitch) + uLookAt;
  vec3 direction = normalize(orbit(vec3(screen, 0.0), yaw, pitch) + uLookAt - origin);
  vec3 color = shade(origin, direction);
  vec2 edge = (uv - vec2(0.5, 0.5)) * vec2(uAspect * 0.8, 1.0);
  color *= 1.0 - uVignette * smoothstep(0.3, 1.05, length(edge));
  color = color / (1.0 + 0.14 * max(color - 1.0, 0.0));
  return min(color, vec3(1.0));
}

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

void main() {
  if (uPass == 0) {
    fragColor = vec4(render(vUv), 1.0);
    return;
  }
  ivec2 size = textureSize(uDrawn, 0);
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 c = texelFetch(uDrawn, p, 0).rgb;
  float l0 = luma(c);
  float l1 = luma(texelFetch(uDrawn, clamp(p + ivec2(1, 0), ivec2(0), size - 1), 0).rgb);
  float l2 = luma(texelFetch(uDrawn, clamp(p - ivec2(1, 0), ivec2(0), size - 1), 0).rgb);
  float l3 = luma(texelFetch(uDrawn, clamp(p + ivec2(0, 1), ivec2(0), size - 1), 0).rgb);
  float l4 = luma(texelFetch(uDrawn, clamp(p - ivec2(0, 1), ivec2(0), size - 1), 0).rgb);
  float lo = min(l0, min(min(l1, l2), min(l3, l4)));
  float hi = max(l0, max(max(l1, l2), max(l3, l4)));
  if (hi - lo < 0.07) {
    fragColor = vec4(c, 1.0);
    return;
  }
  vec2 texel = 1.0 / vec2(size);
  vec3 sum = c;
  sum += render(vUv + vec2(-0.125, -0.375) * texel);
  sum += render(vUv + vec2(0.375, -0.125) * texel);
  sum += render(vUv + vec2(0.125, 0.375) * texel);
  sum += render(vUv + vec2(-0.375, 0.125) * texel);
  fragColor = vec4(sum / 5.0, 1.0);
}
`

// the sun's light on the pedestal's top: the card's shadow, tinted where it passes through glass, soft-edged
const FLOOR = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

in vec2 vUv;
out vec4 outColor;

uniform float uExtent;
uniform float uStageTop;
uniform float uScale;
uniform float uShadowTint;

${BLISTER}

const int SAMPLES = 12;
const float SUN_SIZE = 0.045;
const float COLOUR = 1.7;

vec3 throughGlass(vec3 o, vec3 d) {
  if (hitCard(o, d) > 0.0) return vec3(0.16);
  vec3 tint = vec3(1.0);
  float crossed = 0.0;
  float bright = 1.0;
  for (int e = 0; e < 2; e++) {
    float id;
    float t = hitCells(o, d, id);
    if (t < 0.0) break;
    int i = int(id + 0.5);
    vec3 q = o + d * t;
    float chord = domeExit(q - cellCentre(i), d);
    vec3 glow = uGlowColors[i];
    vec3 hue = glow / max(max(glow.r, glow.g), max(glow.b, 0.001));
    tint *= mix(pow(uColors[i], vec3(COLOUR)), mix(vec3(1.0), hue, 0.7), uShadowTint);
    crossed += 1.0;
    bright *= 0.85;
    o = q + d * (chord + 0.006);
  }
  if (crossed < 0.5) return vec3(1.0);
  return pow(tint, vec3(1.0 / crossed)) * bright;
}

void main() {
  vec2 xz = (vUv * 2.0 - 1.0) * uExtent;
  vec3 o = toCube(vec3(xz.x, uStageTop, xz.y));
  vec3 L = uLight;
  vec3 u = normalize(cross(L, vec3(0.0, 1.0, 0.0)));
  vec3 v = cross(L, u);
  float turn = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 sum = vec3(0.0);
  for (int k = 0; k < SAMPLES; k++) {
    float r = sqrt((float(k) + 0.5) / float(SAMPLES)) * SUN_SIZE;
    float a = float(k) * 2.39996 + turn;
    sum += throughGlass(o, toCubeDir(normalize(L + (u * cos(a) + v * sin(a)) * r)));
  }
  outColor = vec4(sum / float(SAMPLES) / uScale, 1.0);
}
`

const VERTEX = /* glsl */ `#version 300 es
out vec2 vUv;
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = corner;
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}
`

/* ------------------------------------------------------------------------------------------------------------------ */
/* Renderer                                                                                                           */
/* ------------------------------------------------------------------------------------------------------------------ */

interface Room {
  dark: number
  back: [Vec3, Vec3]
  floor: Vec3
  studio: [Vec3, Vec3]
  band: Vec3
  stage: [Vec3, Vec3, Vec3, Vec3]
  foil: Vec3
  pill: Vec3
  vignette: number
  spill: number
  halo: Vec3
}

const ROOMS: Record<"light" | "dark", Room> = {
  light: {
    dark: 0,
    back: [
      [0.79, 0.8, 0.8],
      [0.9, 0.91, 0.91],
    ],
    floor: [0.82, 0.83, 0.83],
    studio: [
      [0.72, 0.73, 0.74],
      [0.96, 0.965, 0.97],
    ],
    band: [0.5, 0.52, 0.55],
    stage: [
      [0.62, 0.63, 0.635],
      [0.82, 0.83, 0.83],
      [0.55, 0.56, 0.565],
      [0.74, 0.75, 0.76],
    ],
    foil: [0.8, 0.82, 0.85],
    pill: [0.97, 0.97, 0.95],
    vignette: 0.3,
    spill: 0.3,
    halo: [0, 0, 0],
  },
  dark: {
    dark: 0.5,
    back: [
      [0.1, 0.14, 0.155],
      [0.18, 0.24, 0.26],
    ],
    floor: [0.13, 0.18, 0.2],
    studio: [
      [0.08, 0.11, 0.12],
      [0.4, 0.47, 0.5],
    ],
    band: [0.06, 0.08, 0.09],
    stage: [
      [0.14, 0.19, 0.21],
      [0.28, 0.35, 0.38],
      [0.1, 0.13, 0.15],
      [0.66, 0.72, 0.74],
    ],
    foil: [0.58, 0.62, 0.66],
    pill: [0.82, 0.85, 0.86],
    vignette: 0.3,
    spill: 0.26,
    halo: [0.04, 0.11, 0.1],
  },
}

interface Look {
  light: readonly [string, string, string, string]
  glass: string
  glow: number
  clarity: number
  shadow: number
}

interface Frame {
  yaw: number
  pitch: number
  distance: number
  look: number
  centerX: number
  centerY: number
  centre: Vec3
  orient: Float32Array
}

const SUN: Vec3 = (() => {
  const raw: Vec3 = [-0.22, 1, -0.2]
  const length = Math.hypot(...raw)
  return raw.map((v) => v / length) as Vec3
})()
const LIGHT_SIZE = 384
const LIGHT_EXTENT = 2.6
const STAGE_TOP = -1.06
const PIXEL_BUDGET = 5_000_000
const CELLS = 10

function hexToRgb(value: string): Vec3 {
  const hex = value.replace("#", "")
  const full = hex.length === 3 ? hex.replace(/./g, (c) => c + c) : hex
  const n = Number.parseInt(full.slice(0, 6), 16)
  if (!Number.isFinite(n)) return [1, 1, 1]
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

function createRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "high-performance" })
  if (!gl) return null

  function compile(type: number, source: string) {
    const shader = gl!.createShader(type)!
    gl!.shaderSource(shader, source)
    gl!.compileShader(shader)
    if (!gl!.getShaderParameter(shader, gl!.COMPILE_STATUS)) throw new Error(gl!.getShaderInfoLog(shader) ?? "shader")
    return shader
  }

  function program(fragment: string) {
    const p = gl!.createProgram()!
    gl!.attachShader(p, compile(gl!.VERTEX_SHADER, VERTEX))
    gl!.attachShader(p, compile(gl!.FRAGMENT_SHADER, fragment))
    gl!.linkProgram(p)
    if (!gl!.getProgramParameter(p, gl!.LINK_STATUS)) throw new Error(gl!.getProgramInfoLog(p) ?? "program")
    const cache = new Map<string, WebGLUniformLocation | null>()
    const at = (name: string) => {
      if (!cache.has(name)) cache.set(name, gl!.getUniformLocation(p, name))
      return cache.get(name)!
    }
    return { p, at }
  }

  function texture(filter: number) {
    const t = gl!.createTexture()!
    gl!.bindTexture(gl!.TEXTURE_2D, t)
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, filter)
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, filter)
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE)
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE)
    return t
  }

  let view: ReturnType<typeof program>
  let floor: ReturnType<typeof program>
  try {
    view = program(VIEW)
    floor = program(FLOOR)
  } catch (error) {
    console.error("GlassBlister: the shaders did not build on this GPU.", error)
    return null
  }

  // the sun's light on the pedestal: half floats where the GPU can draw into them, otherwise bytes holding half of it
  gl.activeTexture(gl.TEXTURE0)
  const light = texture(gl.LINEAR)
  let lightScale = 1
  if (gl.getExtension("EXT_color_buffer_float")) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, LIGHT_SIZE, LIGHT_SIZE, 0, gl.RGBA, gl.HALF_FLOAT, null)
  } else {
    lightScale = 2
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, LIGHT_SIZE, LIGHT_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  }
  const lightTarget = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, lightTarget)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, light, 0)

  // the first pass's picture, which the second pass reads to smooth the edges
  gl.activeTexture(gl.TEXTURE1)
  const drawn = texture(gl.NEAREST)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  const drawnTarget = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, drawnTarget)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, drawn, 0)
  gl.bindTexture(gl.TEXTURE_2D, null)
  gl.activeTexture(gl.TEXTURE0)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)

  gl.useProgram(view.p)
  gl.uniform1i(view.at("uFloorLight"), 0)
  gl.uniform1i(view.at("uDrawn"), 1)
  gl.uniform1f(view.at("uLightExtent"), LIGHT_EXTENT)
  gl.uniform1f(view.at("uLightScale"), lightScale)
  gl.uniform3fv(view.at("uLight"), SUN)
  gl.useProgram(floor.p)
  gl.uniform1f(floor.at("uExtent"), LIGHT_EXTENT)
  gl.uniform1f(floor.at("uStageTop"), STAGE_TOP)
  gl.uniform1f(floor.at("uScale"), lightScale)
  gl.uniform3fv(floor.at("uLight"), SUN)
  gl.uniform1f(floor.at("uShadowTint"), 0.8)
  for (const target of [view, floor]) {
    gl.useProgram(target.p)
    gl.uniform1f(target.at("uGlowSize"), 0.24)
  }

  gl.bindVertexArray(gl.createVertexArray())

  let quality = 1
  let viewHeight = 8.1

  function resize() {
    const width = Math.max(1, canvas.clientWidth)
    const height = Math.max(1, canvas.clientHeight)
    const scale = Math.min(window.devicePixelRatio || 1, Math.sqrt(PIXEL_BUDGET / (width * height))) * quality
    const w = Math.max(1, Math.floor(width * scale))
    const h = Math.max(1, Math.floor(height * scale))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
      gl!.activeTexture(gl!.TEXTURE1)
      gl!.bindTexture(gl!.TEXTURE_2D, drawn)
      gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA8, w, h, 0, gl!.RGBA, gl!.UNSIGNED_BYTE, null)
      gl!.bindTexture(gl!.TEXTURE_2D, null)
      gl!.activeTexture(gl!.TEXTURE0)
    }
    const aspect = width / height
    viewHeight = Math.max(8.1, 8.4 / aspect)
    gl!.useProgram(view.p)
    gl!.uniform1f(view.at("uAspect"), aspect)
  }

  function setQuality(next: number) {
    if (Math.abs(next - quality) < 0.01) return
    quality = next
    resize()
  }

  function setRoom(room: Room) {
    gl!.useProgram(view.p)
    gl!.uniform1f(view.at("uDark"), room.dark)
    gl!.uniform3fv(view.at("uBackLow"), room.back[0])
    gl!.uniform3fv(view.at("uBackHigh"), room.back[1])
    gl!.uniform3fv(view.at("uStudioLow"), room.studio[0])
    gl!.uniform3fv(view.at("uStudioHigh"), room.studio[1])
    gl!.uniform3fv(view.at("uBand"), room.band)
    gl!.uniform3fv(view.at("uFloorColor"), room.floor)
    gl!.uniform3fv(view.at("uFoil"), room.foil)
    gl!.uniform3fv(view.at("uPill"), room.pill)
    gl!.uniform1f(view.at("uVignette"), room.vignette)
    gl!.uniform1f(view.at("uSpill"), room.spill)
    gl!.uniform3fv(view.at("uHalo"), room.halo)
    gl!.uniform3fv(view.at("uStageLow"), room.stage[0])
    gl!.uniform3fv(view.at("uStageHigh"), room.stage[1])
    gl!.uniform3fv(view.at("uStageLine"), room.stage[2])
    gl!.uniform3fv(view.at("uStageShade"), room.stage[3])
  }

  const glassData = new Float32Array(3 * CELLS)
  function setLook(look: Look) {
    const glass = hexToRgb(look.glass)
    for (let i = 0; i < CELLS; i++) glassData.set(glass, 3 * i)
    gl!.useProgram(floor.p)
    gl!.uniform3fv(floor.at("uColors"), glassData)
    gl!.useProgram(view.p)
    gl!.uniform3fv(view.at("uGlass"), glass)
    gl!.uniform1f(view.at("uShadow"), look.shadow)
    gl!.uniform1f(view.at("uMilk"), 0.5 * 10 ** (1 - Math.min(1, Math.max(0, look.clarity))))
  }

  // the tablets' light, one colour per cavity, set every frame
  function setGlow(colors: Float32Array) {
    for (const target of [view, floor]) {
      gl!.useProgram(target.p)
      gl!.uniform3fv(target.at("uGlowColors"), colors)
    }
  }

  function setCube(target: ReturnType<typeof program>, frame: Frame) {
    gl!.uniform3fv(target.at("uCube"), frame.centre)
    gl!.uniformMatrix3fv(target.at("uOrient"), false, frame.orient)
  }

  function draw(frame: Frame) {
    if (gl!.isContextLost()) return
    // the sun's light on the pedestal
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, lightTarget)
    gl!.viewport(0, 0, LIGHT_SIZE, LIGHT_SIZE)
    gl!.useProgram(floor.p)
    setCube(floor, frame)
    gl!.drawArrays(gl!.TRIANGLES, 0, 3)
    // the picture, into a texture (not bound for reading while drawn into), then onto the screen with smooth edges
    gl!.viewport(0, 0, canvas.width, canvas.height)
    gl!.useProgram(view.p)
    setCube(view, frame)
    gl!.uniform1f(view.at("uYaw"), frame.yaw)
    gl!.uniform1f(view.at("uPitch"), frame.pitch)
    gl!.uniform1f(view.at("uCameraDistance"), frame.distance)
    gl!.uniform1f(view.at("uViewHeight"), (viewHeight * frame.distance) / 17.15)
    gl!.uniform3f(view.at("uLookAt"), 0, frame.look, 0)
    gl!.uniform1f(view.at("uCenterX"), frame.centerX)
    gl!.uniform1f(view.at("uCenterY"), frame.centerY)
    gl!.activeTexture(gl!.TEXTURE0)
    gl!.bindTexture(gl!.TEXTURE_2D, light)
    gl!.activeTexture(gl!.TEXTURE1)
    gl!.bindTexture(gl!.TEXTURE_2D, null)
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, drawnTarget)
    gl!.uniform1i(view.at("uPass"), 0)
    gl!.drawArrays(gl!.TRIANGLES, 0, 3)
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null)
    gl!.bindTexture(gl!.TEXTURE_2D, drawn)
    gl!.uniform1i(view.at("uPass"), 1)
    gl!.drawArrays(gl!.TRIANGLES, 0, 3)
    gl!.activeTexture(gl!.TEXTURE0)
  }

  function dispose() {
    gl!.getExtension("WEBGL_lose_context")?.loseContext()
  }

  return { draw, resize, setQuality, setRoom, setLook, setGlow, dispose }
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Motion: the blister's stance, the tablets' light, the camera                                                       */
/* ------------------------------------------------------------------------------------------------------------------ */

// the card's face (+y) tilted toward the camera (+z), then a turn around the vertical
const TILT = 1.02

function orientation(spin: number, out: Float32Array) {
  const c = Math.cos(spin)
  const s = Math.sin(spin)
  const ct = Math.cos(TILT)
  const st = Math.sin(TILT)
  const turn = [c, 0, s, 0, 1, 0, -s, 0, c]
  const tilt = [1, 0, 0, 0, ct, -st, 0, st, ct]
  for (let r = 0; r < 3; r++) {
    for (let col = 0; col < 3; col++) {
      let v = 0
      for (let k = 0; k < 3; k++) v += turn[r * 3 + k] * tilt[k * 3 + col]
      out[col * 3 + r] = v
    }
  }
  return out
}

const OK_LIGHT: Vec3 = [0.16, 0.92, 0.6]
const DEFECT_LIGHT: Vec3 = [1, 0.18, 0.16]

// the page's theme: the shadcn .dark class, else the colour of its background, else the system setting
function pageIsDark(probe: HTMLElement) {
  if (document.documentElement.classList.contains("dark")) return true
  const color = getComputedStyle(probe).backgroundColor
  const paint = document.createElement("canvas").getContext("2d")
  if (paint && color && color !== "rgba(0, 0, 0, 0)" && color !== "transparent") {
    paint.fillStyle = color
    paint.fillRect(0, 0, 1, 1)
    const [r, g, b] = paint.getImageData(0, 0, 1, 1).data
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 110
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Component                                                                                                          */
/* ------------------------------------------------------------------------------------------------------------------ */

const HERO = { distance: 11, look: 0.7 }
const WHOLE = 17.15
const FAR = 25
const CENTRE_Y = 0.75

export function GlassBlister({
  palette = "pharma",
  lightColors,
  glassColor,
  clarity = 0.6,
  glow = 1.9,
  shadow = 1,
  autoplay = true,
  interactive = true,
  wheelZoom = true,
  theme = "light",
  scanning = false,
  verdict = null,
  centerX = 0.5,
  centerY = 0.45,
  className,
  style,
  "aria-label": ariaLabel = "Plaquette de médicaments en verre, éclairée de l'intérieur, au-dessus d'un socle rond",
  ...rest
}: GlassBlisterProps) {
  const rootRef = React.useRef<HTMLDivElement>(null)
  const orbitRef = React.useRef<HTMLButtonElement>(null)
  const probeRef = React.useRef<HTMLSpanElement>(null)
  const rendererRef = React.useRef<ReturnType<typeof createRenderer>>(null)
  const kickRef = React.useRef<() => void>(() => {})
  const [failed, setFailed] = React.useState(false)
  const hintId = React.useId()

  const base = GLASS_BLISTER_PALETTES[palette] ?? GLASS_BLISTER_PALETTES.pharma
  const look: Look = {
    light: lightColors ?? base.light,
    glass: glassColor ?? base.glass,
    glow,
    clarity,
    shadow,
  }
  const lookKey = JSON.stringify(look)
  const lookRef = React.useRef(look)
  const options = React.useRef({ autoplay, interactive, wheelZoom, scanning, verdict, centerX, centerY })
  React.useLayoutEffect(() => {
    lookRef.current = look
    options.current = { autoplay, interactive, wheelZoom, scanning, verdict, centerX, centerY }
  })

  // the renderer and the motion live as long as the component; props reach them through refs
  React.useEffect(() => {
    const root = rootRef.current
    const orbit = orbitRef.current
    if (!root) return
    // a fresh canvas each time (a context once lost cannot be had again from the same canvas)
    const canvas = document.createElement("canvas")
    canvas.setAttribute("aria-hidden", "true")
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block"
    root.prepend(canvas)
    const renderer = createRenderer(canvas)
    if (!renderer) {
      canvas.remove()
      // WebGL 2 is only known to be missing once mounted: shows the fallback message, once
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFailed(true)
      return
    }
    rendererRef.current = renderer

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")
    const still = () => reduced.matches || !options.current.autoplay
    const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
    const clampPitch = (v: number) => clamp(v, -0.6, 0.025)
    const clampDistance = (v: number) => clamp(v, HERO.distance, FAR)
    const front = { yaw: 0, pitch: -0.3, distance: HERO.distance }
    const pose = { ...front }
    const target = { ...front }
    const orient = new Float32Array(9)
    let elapsed = 0
    // the first frame holds a moment, then the camera flies
    const AUTO_AFTER = 3
    let idle = AUTO_AFTER - 1.6
    let flight = 0
    let flightClock = 0
    let frame = 0
    let previous: number | null = null
    let onScreen = true
    const framed = (() => {
      try {
        return window.self !== window.top
      } catch {
        return true
      }
    })()

    // the tablets' light: the palette across the columns, a sweep while scanning, the verdict's colour over it all
    const glowData = new Float32Array(3 * CELLS)
    let verdictMix = 0
    let verdictLight: Vec3 = OK_LIGHT
    let scanClock = 0
    let scanLevel = 0
    const columnLight = (ramp: Vec3[], col: number): Vec3 => {
      const x = (col / 4) * 3
      const i = Math.min(2, Math.floor(x))
      const f = x - i
      return [0, 1, 2].map((k) => ramp[i][k] + (ramp[i + 1][k] - ramp[i][k]) * f) as Vec3
    }
    // settled once the colours have reached their goal; the sweep keeps drawing, except with reduced motion where it
    // is shown as a still brightening
    const lightSettled = () => {
      const goal = options.current.verdict ? 1 : 0
      const scanGoal = options.current.scanning ? 1 : 0
      const reached = Math.abs(verdictMix - goal) < 0.002 && Math.abs(scanLevel - scanGoal) < 0.002
      return reached && (still() || !options.current.scanning)
    }
    const updateLight = (delta: number) => {
      const { verdict: v, scanning: scan } = options.current
      if (v) verdictLight = v === "ok" ? OK_LIGHT : DEFECT_LIGHT
      const quiet = still()
      const ease = quiet ? 1 : 1 - Math.exp(-delta * 4)
      verdictMix += ((v ? 1 : 0) - verdictMix) * ease
      scanLevel += ((scan ? 1 : 0) - scanLevel) * ease
      if (scan) scanClock += delta
      const sweep = ((scanClock * 4.2) % 7) - 1
      const ramp = lookRef.current.light.map(hexToRgb)
      for (let i = 0; i < CELLS; i++) {
        const col = i % 5
        const own = columnLight(ramp, col)
        const lift = 1 + scanLevel * (quiet ? 0.5 : 1.8 * Math.exp(-((col - sweep) ** 2) * 1.6) - 0.35)
        const breathe = quiet ? 1 : 1 + 0.06 * Math.sin(elapsed * 1.4 + i * 0.7)
        for (let k = 0; k < 3; k++) {
          const c = own[k] + (verdictLight[k] - own[k]) * verdictMix
          glowData[3 * i + k] = c * lookRef.current.glow * lift * breathe
        }
      }
      renderer.setGlow(glowData)
    }

    const render = (delta = 0) => {
      const close = clamp((WHOLE - pose.distance) / (WHOLE - HERO.distance), 0, 1)
      const moving = !still()
      updateLight(delta)
      renderer.draw({
        yaw: pose.yaw,
        pitch: pose.pitch,
        distance: pose.distance,
        look: HERO.look * close * (2 - close),
        centerX: clamp(options.current.centerX, 0, 1),
        centerY: clamp(options.current.centerY, 0, 1),
        centre: [0, CENTRE_Y + (moving ? 0.05 * Math.sin(elapsed * 0.6) : 0), 0],
        orient: orientation(-0.22 + (moving ? 0.2 * Math.sin(elapsed * 0.32) : 0), orient),
      })
    }

    // Keeping the pace. When frames come slow for about a second, try fewer pixels; if frames do not get faster with
    // them (the page around is what is slow), go straight back and leave it for a while, twice as long each time.
    // Fast again for a few seconds: more pixels. Never below 0.7.
    let quality = 1
    const recent: number[] = []
    let slowFor = 0
    let fastFor = 0
    let trial: { from: number; before: number; left: number; after: number[] } | null = null
    let calmUntil = 0
    let calmFor = 60
    let holdUntil = 0
    const median = (values: number[]) => {
      const sorted = [...values].sort((a, b) => a - b)
      return sorted[Math.floor(sorted.length / 2)] ?? 0
    }
    const keepPace = (seconds: number, now: number) => {
      if (seconds > 0.25) return
      recent.push(seconds)
      if (recent.length > 30) recent.shift()
      if (trial) {
        trial.after.push(seconds)
        trial.left -= seconds
        if (trial.left > 0) return
        if (median(trial.after) > trial.before * 0.85) {
          quality = trial.from
          renderer.setQuality(quality)
          calmUntil = now + calmFor
          calmFor = Math.min(600, calmFor * 2)
        } else holdUntil = now + 30
        trial = null
        slowFor = 0
        fastFor = 0
        return
      }
      if (seconds > 1 / 45) {
        slowFor += seconds
        fastFor = 0
      } else {
        fastFor += seconds
        slowFor = Math.max(0, slowFor - seconds * 0.5)
      }
      if (slowFor > 1 && quality > 0.7 && now > calmUntil && recent.length >= 20) {
        trial = { from: quality, before: median(recent), left: 1.5, after: [] }
        quality = Math.max(0.7, quality * 0.8)
        renderer.setQuality(quality)
        slowFor = 0
      } else if (fastFor > 4 && quality < 1 && now > holdUntil) {
        quality = Math.min(1, quality * 1.1)
        renderer.setQuality(quality)
        fastFor = 0
      }
    }

    const pointers = new Map<number, { x: number; y: number }>()
    let drag: { id: number; x: number; y: number; width: number } | null = null
    let pinch: { span: number; distance: number } | null = null

    const tick = (now: number) => {
      frame = 0
      if (document.hidden || !onScreen) return
      // inside a frame (a preview window), two pictures are never drawn less than 10 ms apart
      if (framed && previous !== null && now - previous < 10) {
        frame = requestAnimationFrame(tick)
        return
      }
      const raw = previous === null ? null : (now - previous) / 1000
      const delta = raw === null ? 1 / 60 : Math.min(0.1, raw)
      previous = now
      if (raw !== null) keepPace(raw, now / 1000)
      const quiet = still()
      if (!drag && !pinch) idle += delta
      flight = !quiet && idle >= AUTO_AFTER ? Math.min(1, flight + delta / 1.5) : 0
      if (flight > 0) {
        flightClock += delta
        const w = flight * flight * (3 - 2 * flight)
        const k = 1 - Math.exp(-delta * 1.8 * w)
        target.yaw += 0.3 * w * delta
        target.pitch += (-0.27 + 0.14 * Math.sin(flightClock * 0.62 - 0.216) - target.pitch) * k
        target.distance += (14 + 4 * Math.sin(flightClock * 0.48 - Math.PI / 2) - target.distance) * k
      }
      const ease = quiet || drag ? 1 : 1 - Math.exp(-delta * 22)
      pose.yaw += (target.yaw - pose.yaw) * ease
      pose.pitch += (target.pitch - pose.pitch) * ease
      pose.distance += (target.distance - pose.distance) * (quiet || pinch ? 1 : 1 - Math.exp(-delta * 14))
      if (!quiet) elapsed += delta
      render(delta)
      const settling = Math.abs(target.yaw - pose.yaw) + Math.abs(target.pitch - pose.pitch) > 0.0005 || Math.abs(target.distance - pose.distance) > 0.002
      if (!quiet || settling || !lightSettled()) request()
      else previous = null
    }
    const request = () => {
      if (!frame && !document.hidden && onScreen) frame = requestAnimationFrame(tick)
    }
    kickRef.current = request
    const touched = () => {
      idle = 0
      flight = 0
    }

    // theme: follows the page unless set
    const applyRoom = () => {
      const mode = root.dataset.theme
      const dark = mode === "dark" || (mode !== "light" && probeRef.current !== null && pageIsDark(probeRef.current))
      renderer.setRoom(dark ? ROOMS.dark : ROOMS.light)
      request()
    }
    const themeWatch = new MutationObserver(applyRoom)
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] })
    const scheme = window.matchMedia("(prefers-color-scheme: dark)")
    scheme.addEventListener("change", applyRoom)
    root.addEventListener("glassblister:theme", applyRoom)

    const sizeWatch = new ResizeObserver(() => {
      renderer.resize()
      render()
    })
    sizeWatch.observe(root)
    const sight = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting
      previous = null
      if (onScreen) request()
      else if (frame) {
        cancelAnimationFrame(frame)
        frame = 0
      }
    })
    sight.observe(root)
    const onVisibility = () => {
      previous = null
      if (!document.hidden) request()
    }
    document.addEventListener("visibilitychange", onVisibility)
    reduced.addEventListener("change", request)

    // camera by hand: one pointer turns it, two pinch to zoom; wheel, keys
    const span = () => {
      const [a, b] = [...pointers.values()]
      return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
    }
    const startDrag = (id: number, x: number, y: number) => {
      drag = { id, x, y, width: clamp(root.clientWidth * 0.76, 320, 760) }
      root.dataset.dragging = ""
    }
    const finish = (event?: PointerEvent) => {
      if (event && !pointers.has(event.pointerId)) return
      for (const id of event ? [event.pointerId] : [...pointers.keys()]) {
        pointers.delete(id)
        if (orbit?.hasPointerCapture(id)) orbit.releasePointerCapture(id)
      }
      pose.yaw = target.yaw
      pose.pitch = target.pitch
      drag = null
      pinch = null
      if (pointers.size === 1) {
        const [[id, point]] = pointers
        startDrag(id, point.x, point.y)
      } else delete root.dataset.dragging
      request()
    }
    const onDown = (event: PointerEvent) => {
      if (!options.current.interactive || event.button !== 0 || pointers.size >= 2 || !orbit) return
      touched()
      orbit.setPointerCapture(event.pointerId)
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
      if (pointers.size === 1) {
        target.yaw = pose.yaw
        target.pitch = pose.pitch
        startDrag(event.pointerId, event.clientX, event.clientY)
      } else {
        drag = null
        pinch = { span: span(), distance: target.distance }
      }
      request()
    }
    const onMove = (event: PointerEvent) => {
      const point = pointers.get(event.pointerId)
      if (!point) return
      point.x = event.clientX
      point.y = event.clientY
      idle = 0
      if (pinch) {
        target.distance = clampDistance((pinch.distance * pinch.span) / span())
        request()
        return
      }
      if (!drag || event.pointerId !== drag.id) return
      target.yaw += ((event.clientX - drag.x) * 2 * Math.PI) / drag.width
      target.pitch = clampPitch(target.pitch + (event.clientY - drag.y) * 0.008)
      drag.x = event.clientX
      drag.y = event.clientY
      request()
    }
    const onKey = (event: KeyboardEvent) => {
      if (!options.current.interactive || drag || event.altKey || event.ctrlKey || event.metaKey) return
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-0.3, 0], ArrowRight: [0.3, 0], ArrowUp: [0, -0.17], ArrowDown: [0, 0.17] }
      if (event.key === "Home") {
        pose.yaw = Math.atan2(Math.sin(pose.yaw), Math.cos(pose.yaw))
        Object.assign(target, front)
      } else if (["+", "=", "-", "_"].includes(event.key)) {
        const closer = event.key === "+" || event.key === "="
        target.distance = clampDistance(target.distance * (closer ? 1 / 1.15 : 1.15))
      } else if (arrows[event.key]) {
        target.yaw += arrows[event.key][0]
        target.pitch = clampPitch(target.pitch + arrows[event.key][1])
      } else return
      event.preventDefault()
      touched()
      request()
    }
    const onWheel = (event: WheelEvent) => {
      if (!options.current.interactive || (!options.current.wheelZoom && !event.ctrlKey)) return
      const unit = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? root.clientHeight : 1
      const next = clampDistance(target.distance * Math.exp(event.deltaY * unit * (event.ctrlKey ? 0.012 : 0.0016)))
      // at the closest or farthest the wheel goes back to scrolling the page
      if (Math.abs(next - target.distance) < 1e-4 && !event.ctrlKey) return
      event.preventDefault()
      touched()
      target.distance = next
      request()
    }
    const onBlur = () => finish()
    orbit?.addEventListener("pointerdown", onDown)
    orbit?.addEventListener("pointermove", onMove)
    orbit?.addEventListener("pointerup", finish)
    orbit?.addEventListener("pointercancel", finish)
    orbit?.addEventListener("lostpointercapture", finish)
    orbit?.addEventListener("keydown", onKey)
    root.addEventListener("wheel", onWheel, { passive: false })
    window.addEventListener("blur", onBlur)

    renderer.setLook(lookRef.current)
    applyRoom()
    renderer.resize()
    render()
    request()

    return () => {
      cancelAnimationFrame(frame)
      themeWatch.disconnect()
      sizeWatch.disconnect()
      sight.disconnect()
      scheme.removeEventListener("change", applyRoom)
      reduced.removeEventListener("change", request)
      root.removeEventListener("glassblister:theme", applyRoom)
      document.removeEventListener("visibilitychange", onVisibility)
      orbit?.removeEventListener("pointerdown", onDown)
      orbit?.removeEventListener("pointermove", onMove)
      orbit?.removeEventListener("pointerup", finish)
      orbit?.removeEventListener("pointercancel", finish)
      orbit?.removeEventListener("lostpointercapture", finish)
      orbit?.removeEventListener("keydown", onKey)
      root.removeEventListener("wheel", onWheel)
      window.removeEventListener("blur", onBlur)
      renderer.dispose()
      rendererRef.current = null
      kickRef.current = () => {}
      canvas.remove()
    }
  }, [])

  // colours and glass follow the props
  React.useEffect(() => {
    rendererRef.current?.setLook(lookRef.current)
    kickRef.current()
  }, [lookKey])

  // a theme set by prop takes effect at once; autoplay, scanning, verdict and framing changes wake the drawing up
  React.useEffect(() => {
    rootRef.current?.dispatchEvent(new Event("glassblister:theme"))
  }, [theme])
  React.useEffect(() => {
    kickRef.current()
  }, [autoplay, scanning, verdict, centerX, centerY])

  return (
    <div
      ref={rootRef}
      data-theme={theme === "auto" ? undefined : theme}
      role="group"
      aria-label={ariaLabel}
      className={["group relative isolate h-full min-h-80 w-full overflow-hidden select-none", className].filter(Boolean).join(" ")}
      style={{ background: "#c9cbcc", ...style }}
      {...rest}
    >
      <span ref={probeRef} aria-hidden="true" className="bg-background pointer-events-none absolute size-0 opacity-0" />
      {interactive && !failed ? (
        <button
          ref={orbitRef}
          type="button"
          aria-label="Tourner la caméra autour de la plaquette"
          aria-describedby={hintId}
          className="absolute inset-0 z-10 cursor-grab touch-none bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset group-data-[dragging]:cursor-grabbing"
        />
      ) : null}
      <p id={hintId} className="sr-only">
        Faites glisser pour tourner la caméra, ou utilisez les flèches. Pincez, ou appuyez sur plus et moins pour zoomer. Origine ramène la caméra.
      </p>
      {failed ? (
        <p className="absolute inset-x-6 bottom-8 z-10 text-center text-sm text-neutral-700">Ce navigateur ne peut pas afficher la plaquette 3D (WebGL 2 désactivé).</p>
      ) : null}
    </div>
  )
}

export default GlassBlister
