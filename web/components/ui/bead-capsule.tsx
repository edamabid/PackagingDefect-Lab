'use client'

/**
 * Bead Capsule: a 3D glass capsule holding two layers of beads that pour, slosh and mix under real (Verlet) physics.
 * It rocks gently, tips toward the pointer, turns when dragged or with the arrow keys, and shakes on a tap, Enter or Space.
 * The WebGL canvas is transparent, builds the first time it comes on screen and pauses off screen or in a hidden tab.
 *
 * Dependencies: three, @react-three/fiber, @react-three/drei, cn
 *
 * Usage:
 *   <BeadCapsule fastColor='var(--color-primary)' mix={42} className='h-[600px]' />
 */

import { Component, Suspense, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ComponentProps, KeyboardEvent, MouseEvent, ReactNode, RefObject } from 'react'

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import type { RootState } from '@react-three/fiber'
import { Environment, Lightformer } from '@react-three/drei'
import {
  BackSide,
  CapsuleGeometry,
  Color,
  CustomBlending,
  Euler,
  FrontSide,
  Matrix4,
  NeutralToneMapping,
  OneFactor,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  ZeroFactor
} from 'three'
import type { Group, InstancedMesh, ShaderMaterial, Side } from 'three'
import { cn } from 'cn'

/** Round beads or long rice-like grains */
export type BeadCapsuleShape = 'sphere' | 'grain'

export interface BeadCapsuleProps extends Omit< ComponentProps< 'div' >, 'children' | 'ref' | 'draggable' > {
  /** Accessible name of the capsule. Default: 'A glass capsule filled with two layers of beads' */
  label?: string

  /** Screen-reader hint describing the keyboard controls, read when the capsule is focused. Default: describes Enter/Space and the arrow keys */
  keyboardHint?: string

  /** Surface behind the capsule, filling its container; any CSS colour or theme token. Keep it dark so the clear glass shows. Default: '#0b0f0d' */
  backgroundColor?: string

  /** Colour of the fast layer's beads; the glass takes a pale tint of it. Any CSS colour, including `var(--color-primary)`. Default: '#1fbf75' */
  fastColor?: string

  /** Colour of the other (pearl) layer's beads. Any CSS colour or theme token. Default: '#f2ede4' */
  pearlColor?: string

  /** The dim surround the glass reflects; brighter gives a brighter rim. Any CSS colour or theme token. Default: '#2a2f36' */
  reflectionColor?: string

  /** Colour of the soft light on the floor under the capsule; any CSS colour or theme token. Default: '#ffffff' */
  floorColor?: string

  /** Strength of the floor light, in % of `floorColor`; 0 hides it. Default: 12 */
  floorOpacity?: number

  /** Width and height of the capsule's square stage, in px; never wider than its parent. Default: 520 */
  size?: number

  /** Also keep the stage shorter than the viewport (less a 48px margin), so it never overflows a short screen. Default: true */
  fitViewport?: boolean

  /** The capsule's length, in % of the stage's side. Default: 76 */
  capsuleSize?: number

  /** How wide the pill is for its length (its radius in scene units, the straight part being 2.5); the beads follow. Default: 0.95 */
  thickness?: number

  /** A bead's diameter, in % of the capsule's width; smaller gives more, finer beads. Default: 8.5 */
  beadSize?: number

  /** What each bead looks like; all pour and settle the same way, each turned at its own angle. Default: 'sphere' */
  beadShape?: BeadCapsuleShape

  /** How full the capsule is, in % of its inside. Default: 58 */
  fill?: number

  /** Share of beads in the fast layer, in %; a change refills the capsule like a level rising or falling. Default: 42 */
  mix?: number

  /** Resting angle in degrees; negative leans the top to the right, 0 stands it upright. Default: -50 */
  tilt?: number

  /** How far the top end leans toward the viewer, in degrees. Default: 16 */
  lean?: number

  /** Idle rocking either way, in degrees; 0 holds it still. Default: 10 */
  rock?: number

  /** How long one rock takes, in seconds. Default: 10 */
  rockPeriod?: number

  /** Slow turn around its own long axis, in degrees per second; above 0 the turning pile slowly mixes the layers. Default: 0 */
  spin?: number

  /** How far it tips toward a mouse pointer, in degrees; 0 ignores the pointer. Default: 7 */
  hover?: number

  /** Rotation per 100px of drag, in degrees; also scales how far an arrow key turns it. Default: 70 */
  drag?: number

  /** Seconds a flung capsule coasts before it drifts back to its resting angle. Default: 1.2 */
  coast?: number

  /** Pull of gravity on the beads; higher pours and settles them faster. Default: 15 */
  gravity?: number

  /** How hard a tap (or Enter/Space) throws the beads around. Default: 0.05 */
  shake?: number

  /** Dragging the capsule (or the arrow keys) turns it, and the beads pour and mix. Default: true */
  draggable?: boolean

  /** A quick tap on the capsule (or Enter/Space) shakes its beads. Default: true */
  tapToShake?: boolean

  /** How strongly the glass is tinted where you look straight through it, 0–1. Default: 0.14 */
  tint?: number

  /** How strongly the glass is tinted along its edges, 0–1. Default: 0.6 */
  tintEdge?: number

  /** Strength of the reflections on the glass, × the default. Default: 1.1 */
  shine?: number

  /** Force reduced motion on (`true`) or off (`false`); unset follows the user's `prefers-reduced-motion`. Default: undefined */
  reducedMotion?: boolean
}

type SceneSettingsType = Required<
  Pick<
    BeadCapsuleProps,
    | 'fastColor'
    | 'pearlColor'
    | 'capsuleSize'
    | 'thickness'
    | 'beadSize'
    | 'beadShape'
    | 'fill'
    | 'mix'
    | 'tilt'
    | 'lean'
    | 'rock'
    | 'rockPeriod'
    | 'spin'
    | 'hover'
    | 'drag'
    | 'coast'
    | 'gravity'
    | 'shake'
    | 'draggable'
    | 'tapToShake'
    | 'tint'
    | 'tintEdge'
    | 'shine'
  >
>

// What the keyboard can do to the scene from outside the canvas
type CapsuleControlsType = {
  shake: () => void
  nudge: (x: number, y: number) => void
}

type SceneProps = {
  settings: SceneSettingsType

  // Fewer, larger beads for phones and weaker devices, so each frame stays short
  lowPower: boolean
  reduce: boolean
  controlsRef: RefObject< CapsuleControlsType | null >
}

// The beads, simulated in the capsule's own frame with position-based (Verlet) dynamics
type BeadWorldType = {
  count: number
  radius: number

  // Half the length of the capsule's straight part, and the furthest a bead centre may sit from its axis
  half: number
  reach: number

  pos: Float32Array
  prev: Float32Array

  // 0 for a pearl bead, 1 for a fast one
  tone: Uint8Array

  cell: number
  nx: number
  ny: number
  nz: number
  cellStart: Int32Array
  cellCursor: Int32Array
  cellItems: Int32Array
  cellOf: Int32Array
}

const DEG = Math.PI / 180

// Room left above and below the component on a screen shorter than it, together, px
const SCREEN_MARGIN = 48

// Half the straight part of the shell and its glass wall, in scene units; the radius is the `thickness` prop
const HALF = 1.25
const WALL = 0.04

// The camera's field of view and distance, and the height it sees at the capsule's depth, in scene units
const FOV = 30
const DISTANCE = 10
const VIEW_HEIGHT = 2 * DISTANCE * Math.tan((FOV / 2) * DEG)

// Physics runs in fixed steps, whatever the display's frame rate
const STEP = 1 / 120
const MAX_STEPS = 4

// Share of velocity kept each step; lower settles the beads sooner
const DAMPING = 0.994

// Share of a bead's sliding speed the wall takes away on contact; this is what lets the capsule drag beads round
const WALL_GRIP = 0.35

// Constraint passes per step; more keeps a deep pile from sinking into itself
const ITERATIONS = 3

// How much larger the beads are on a phone or a modest laptop, so there are fewer of them
const LOW_POWER_BEADS = 11 / 8.5

// How fast the line between the layers moves, in share of all beads per second
const MIX_SPEED = 0.9

// How far the glass's body and edge are lightened from the fast beads' colour (0 = the same, 1 = white)
const GLASS_LIFT = 0.6
const GLASS_EDGE_LIFT = 0.8

// A press shorter than this, moving less than this, is a tap: ms and px
const TAP_TIME = 320

// Under reduced motion the scene draws only on demand: seconds it keeps drawing after a touch or a change, and the steps
// that settle a new set of beads before its first frame
const WAKE = 3
const SETTLE_STEPS = 360
const TAP_DISTANCE = 6

// An arrow key flings the capsule like a drag of this many px in one second
const KEY_NUDGE = 45

// Canvas pixel ratio on a capable device, and on a phone or a modest laptop
const MAX_PIXEL_RATIO = 1.5
const LOW_PIXEL_RATIO = 1.25

// The glass's body colour: thin and clear where you look straight through it, deeper toward its edges where the light
// crosses more glass, so the capsule reads as one solid pill while the beads still show inside
const TINT_VERTEX = `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec4 position = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = -position.xyz;
    gl_Position = projectionMatrix * position;
  }
`

const TINT_FRAGMENT = `
  uniform vec3 uColor;
  uniform vec3 uEdge;
  uniform float uCentre;
  uniform float uRim;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float edge = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 1.6);
    gl_FragColor = vec4(mix(uColor, uEdge, edge), mix(uCentre, uRim, edge));
    #if defined( TONE_MAPPING )
    gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );
    #endif
    gl_FragColor = linearToOutputTexel( gl_FragColor );
  }
`

const mediaStore = (query: string) => ({
  subscribe: (onChange: () => void) => {
    const list = window.matchMedia(query)

    list.addEventListener('change', onChange)

    return () => list.removeEventListener('change', onChange)
  },
  get: () => window.matchMedia(query).matches
})

const reducedMotionStore = mediaStore('(prefers-reduced-motion: reduce)')
const coarsePointerStore = mediaStore('(pointer: coarse)')

// A touch screen, or four cores or fewer, marks a phone or a modest laptop
const getLowPower = () => coarsePointerStore.get() || (navigator.hardwareConcurrency ?? 8) <= 4

const subscribeVisibility = (onChange: () => void) => {
  document.addEventListener('visibilitychange', onChange)

  return () => document.removeEventListener('visibilitychange', onChange)
}

const getFalse = () => false

// Lightens `from` toward white in sRGB, as a designer mixes colours, and writes it to `target`
const liftColor = (target: Color, from: Color, amount: number) => {
  from.getRGB(target, SRGBColorSpace)

  return target.setRGB(
    target.r + (1 - target.r) * amount,
    target.g + (1 - target.g) * amount,
    target.b + (1 - target.b) * amount,
    SRGBColorSpace
  )
}

// Resting pose: tipped by `tilt` in the screen's plane, then its top end leaned toward the viewer
const restPose = (target: Quaternion, scratch: Quaternion, euler: Euler, tilt: number, lean: number) =>
  target.setFromEuler(euler.set(lean * DEG, 0, 0)).multiply(scratch.setFromEuler(euler.set(0, 0, tilt * DEG)))

// Seeded, so the beads start in the same places on every load
const createRandom = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647

  return (seed - 1) / 2147483646
}

type CreateOptionsType = {
  count: number
  radius: number
  half: number
  reach: number
  fastShare: number

  // Gravity's direction in the capsule's frame at rest, so the beads start settled at the bottom
  down: [number, number, number]
}

const createBeadWorld = ({ count, radius, half, reach, fastShare, down }: CreateOptionsType): BeadWorldType => {
  const random = createRandom(7)
  const spacing = radius * 2.04
  const top = half + reach
  const spots: [number, number, number, number][] = []

  for (let y = -top; y <= top; y += spacing) {
    for (let x = -reach; x <= reach; x += spacing) {
      for (let z = -reach; z <= reach; z += spacing) {
        const cy = Math.max(-half, Math.min(half, y))

        if (x * x + (y - cy) * (y - cy) + z * z <= reach * reach) {
          spots.push([x, y, z, x * down[0] + y * down[1] + z * down[2]])
        }
      }
    }
  }

  // Lowest spots first, so the capsule starts with its beads already resting at the bottom
  spots.sort((a, b) => b[3] - a[3])

  const total = Math.min(count, spots.length)
  const pos = new Float32Array(total * 3)
  const tone = new Uint8Array(total)

  // The two colours start as two layers, fast settled under pearl, and only mix when the capsule is shaken or turned
  const fast = Math.round(total * fastShare)

  for (let i = 0; i < total; i++) {
    const [x, y, z] = spots[i]

    pos[i * 3] = x + (random() - 0.5) * radius * 0.04
    pos[i * 3 + 1] = y
    pos[i * 3 + 2] = z + (random() - 0.5) * radius * 0.04
    tone[i] = i < fast ? 1 : 0
  }

  const cell = radius * 2
  const nx = Math.ceil((reach * 2) / cell) + 1
  const ny = Math.ceil((top * 2) / cell) + 1

  return {
    count: total,
    radius,
    half,
    reach,
    pos,
    prev: pos.slice(),
    tone,
    cell,
    nx,
    ny,
    nz: nx,
    cellStart: new Int32Array(nx * ny * nx + 1),
    cellCursor: new Int32Array(nx * ny * nx),
    cellItems: new Int32Array(total),
    cellOf: new Int32Array(total)
  }
}

// The beads ordered from lowest to highest along `down`, wherever they lie now; runs when the mix changes, not per frame
const rankBeads = (world: BeadWorldType, dx: number, dy: number, dz: number) => {
  const { pos, count } = world
  const depth = new Float32Array(count)

  for (let i = 0; i < count; i++) depth[i] = pos[i * 3] * dx + pos[i * 3 + 1] * dy + pos[i * 3 + 2] * dz

  return Int32Array.from({ length: count }, (_, i) => i).sort((a, b) => depth[b] - depth[a])
}

const clampIndex = (value: number, size: number) => (value < 0 ? 0 : value >= size ? size - 1 : value)

const buildGrid = (world: BeadWorldType) => {
  const { pos, count, cell, nx, ny, nz, cellStart, cellCursor, cellItems, cellOf, reach, half } = world
  const top = half + reach

  cellStart.fill(0)

  for (let i = 0; i < count; i++) {
    const ix = clampIndex(Math.floor((pos[i * 3] + reach) / cell), nx)
    const iy = clampIndex(Math.floor((pos[i * 3 + 1] + top) / cell), ny)
    const iz = clampIndex(Math.floor((pos[i * 3 + 2] + reach) / cell), nz)
    const index = (iy * nz + iz) * nx + ix

    cellOf[i] = index
    cellStart[index + 1]++
  }

  for (let c = 1; c < cellStart.length; c++) cellStart[c] += cellStart[c - 1]

  for (let c = 0; c < cellCursor.length; c++) cellCursor[c] = cellStart[c]

  for (let i = 0; i < count; i++) cellItems[cellCursor[cellOf[i]]++] = i
}

const solvePairs = (world: BeadWorldType) => {
  const { pos, count, nx, ny, nz, cellStart, cellItems, cellOf, radius } = world
  const minimum = radius * 2
  const minimumSq = minimum * minimum

  for (let i = 0; i < count; i++) {
    const index = cellOf[i]
    const ix = index % nx
    const iz = Math.floor(index / nx) % nz
    const iy = Math.floor(index / (nx * nz))

    for (let dy = -1; dy <= 1; dy++) {
      const y = iy + dy

      if (y < 0 || y >= ny) continue

      for (let dz = -1; dz <= 1; dz++) {
        const z = iz + dz

        if (z < 0 || z >= nz) continue

        for (let dx = -1; dx <= 1; dx++) {
          const x = ix + dx

          if (x < 0 || x >= nx) continue

          const neighbour = (y * nz + z) * nx + x

          for (let k = cellStart[neighbour]; k < cellStart[neighbour + 1]; k++) {
            const j = cellItems[k]

            if (j <= i) continue

            const ex = pos[j * 3] - pos[i * 3]
            const ey = pos[j * 3 + 1] - pos[i * 3 + 1]
            const ez = pos[j * 3 + 2] - pos[i * 3 + 2]
            const distSq = ex * ex + ey * ey + ez * ez

            if (distSq >= minimumSq || distSq < 1e-12) continue

            const dist = Math.sqrt(distSq)
            const push = ((minimum - dist) / dist) * 0.5

            pos[i * 3] -= ex * push
            pos[i * 3 + 1] -= ey * push
            pos[i * 3 + 2] -= ez * push
            pos[j * 3] += ex * push
            pos[j * 3 + 1] += ey * push
            pos[j * 3 + 2] += ez * push
          }
        }
      }
    }
  }
}

const solveWalls = (world: BeadWorldType, grip: boolean) => {
  const { pos, prev, count, half, reach } = world

  for (let i = 0; i < count; i++) {
    const x = pos[i * 3]
    const y = pos[i * 3 + 1]
    const z = pos[i * 3 + 2]
    const cy = y < -half ? -half : y > half ? half : y
    const ny = y - cy
    const dist = Math.sqrt(x * x + ny * ny + z * z)

    if (dist <= reach || dist < 1e-9) continue

    const nx = x / dist
    const nyn = ny / dist
    const nz = z / dist

    pos[i * 3] = nx * reach
    pos[i * 3 + 1] = cy + nyn * reach
    pos[i * 3 + 2] = nz * reach

    if (!grip) continue

    // Take away part of the sliding speed along the wall; the wall is still in this frame, so this is friction
    const vx = pos[i * 3] - prev[i * 3]
    const vy = pos[i * 3 + 1] - prev[i * 3 + 1]
    const vz = pos[i * 3 + 2] - prev[i * 3 + 2]
    const along = vx * nx + vy * nyn + vz * nz

    prev[i * 3] += (vx - along * nx) * WALL_GRIP
    prev[i * 3 + 1] += (vy - along * nyn) * WALL_GRIP
    prev[i * 3 + 2] += (vz - along * nz) * WALL_GRIP
  }
}

/**
 * One fixed step. `turn` is a column-major 4×4 rotation (three.js `Matrix4.elements`) that carries the beads from the
 * capsule's previous orientation into its current one; gravity is in the capsule's frame. Carrying the beads the
 * opposite way keeps their place in the world while the wall's friction drags them along: that is what makes them pour
 */
const stepBeads = (world: BeadWorldType, dt: number, gx: number, gy: number, gz: number, turn: ArrayLike< number >) => {
  const { pos, prev, count } = world

  for (let i = 0; i < count * 3; i += 3) {
    const x = pos[i]
    const y = pos[i + 1]
    const z = pos[i + 2]
    const px = prev[i]
    const py = prev[i + 1]
    const pz = prev[i + 2]

    pos[i] = turn[0] * x + turn[4] * y + turn[8] * z
    pos[i + 1] = turn[1] * x + turn[5] * y + turn[9] * z
    pos[i + 2] = turn[2] * x + turn[6] * y + turn[10] * z
    prev[i] = turn[0] * px + turn[4] * py + turn[8] * pz
    prev[i + 1] = turn[1] * px + turn[5] * py + turn[9] * pz
    prev[i + 2] = turn[2] * px + turn[6] * py + turn[10] * pz
  }

  const ax = gx * dt * dt
  const ay = gy * dt * dt
  const az = gz * dt * dt

  for (let i = 0; i < count * 3; i += 3) {
    const vx = (pos[i] - prev[i]) * DAMPING
    const vy = (pos[i + 1] - prev[i + 1]) * DAMPING
    const vz = (pos[i + 2] - prev[i + 2]) * DAMPING

    prev[i] = pos[i]
    prev[i + 1] = pos[i + 1]
    prev[i + 2] = pos[i + 2]
    pos[i] += vx + ax
    pos[i + 1] += vy + ay
    pos[i + 2] += vz + az
  }

  buildGrid(world)

  for (let pass = 0; pass < ITERATIONS; pass++) {
    solvePairs(world)
    solveWalls(world, pass === ITERATIONS - 1)
  }
}

// Throws every bead in a random direction, biased against gravity so the pile lifts before it falls back
const shakeBeads = (world: BeadWorldType, strength: number, ux: number, uy: number, uz: number) => {
  const { prev, count } = world

  for (let i = 0; i < count * 3; i += 3) {
    const lift = strength * (0.6 + Math.random() * 0.8)

    prev[i] -= ux * lift + (Math.random() - 0.5) * strength
    prev[i + 1] -= uy * lift + (Math.random() - 0.5) * strength
    prev[i + 2] -= uz * lift + (Math.random() - 0.5) * strength
  }
}

// Scratch objects and motion state, created once so the frame loop allocates nothing
const createMotion = (settings: SceneSettingsType) => {
  const rest = new Quaternion()

  restPose(rest, new Quaternion(), new Euler(), settings.tilt, settings.lean)

  const fast = new Color(settings.fastColor)

  return {
    rest,
    q: rest.clone(),
    from: rest.clone(),
    target: new Quaternion(),
    a: new Quaternion(),
    b: new Quaternion(),
    tmp: new Quaternion(),
    euler: new Euler(),
    spin: new Quaternion(),
    turn: new Matrix4(),
    axis: new Vector3(),
    gravity: new Vector3(),
    up: new Vector3(),
    velocity: new Vector3(),
    point: new Vector3(),
    end: new Vector3(),
    clock: 0,
    carry: 0,
    releasedAt: -10,
    dragging: false,
    dragX: 0,
    dragY: 0,
    hoverX: 0,
    hoverY: 0,
    kick: 0,
    busyUntil: 0,

    // The fast share, the bead colours, and the glass's body and edge colours it is easing toward
    share: settings.mix / 100,
    fast,
    pearl: new Color(settings.pearlColor),
    shell: liftColor(new Color(), fast, GLASS_LIFT),
    shellEdge: liftColor(new Color(), fast, GLASS_EDGE_LIFT),

    // The beads ranked lowest first, and how many of them are fast now and are heading to be
    mixOrder: null as Int32Array | null,
    mixShown: 0,
    mixTarget: 0
  }
}

type MotionType = ReturnType< typeof createMotion >

// Writes each bead's colour from its tone
const paintBeads = (mesh: InstancedMesh, world: BeadWorldType, motion: MotionType) => {
  for (let i = 0; i < world.count; i++) mesh.setColorAt(i, world.tone[i] ? motion.fast : motion.pearl)

  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
}

// Colours the first `fast` beads of `order` (or of the beads as they are numbered) fast and the rest pearl
const layerTones = (world: BeadWorldType, fast: number, order: Int32Array | null) => {
  for (let rank = 0; rank < world.count; rank++) world.tone[order ? order[rank] : rank] = rank < fast ? 1 : 0
}

// Moves the line between the layers from rank `from` to rank `to`, repainting only the beads that change colour
const moveLine = (world: BeadWorldType, mesh: InstancedMesh, motion: MotionType, from: number, to: number) => {
  const order = motion.mixOrder

  if (!order) return

  for (let rank = Math.min(from, to); rank < Math.max(from, to); rank++) {
    const bead = order[rank]

    world.tone[bead] = rank < to ? 1 : 0
    mesh.setColorAt(bead, world.tone[bead] ? motion.fast : motion.pearl)
  }

  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
}

// On top of its colour the glass adds only its reflections to what is behind it, as glass does on a dark page, and
// leaves the canvas's alpha alone so the surface behind the component shows through everywhere it isn't reflecting
const Glass = ({ side, intensity }: { side: Side; intensity: number }) => (
  <meshPhysicalMaterial
    color='#000000'
    side={side}
    roughness={0.14}
    clearcoat={1}
    clearcoatRoughness={0.04}
    envMapIntensity={intensity}
    transparent
    depthWrite={false}
    blending={CustomBlending}
    blendSrc={OneFactor}
    blendDst={OneFactor}
    blendSrcAlpha={ZeroFactor}
    blendDstAlpha={OneFactor}
  />
)

// Without WebGL, or if the scene fails, the component stays empty rather than breaking the page
class SceneBoundary extends Component< { children: ReactNode }, { failed: boolean } > {
  state = { failed: false }

  static getDerivedStateFromError = () => ({ failed: true })

  render = () => (this.state.failed ? null : this.props.children)
}

// One bead's shape, sized to the sphere the physics treats it as; a grain's tips may touch its neighbours a little
const BeadGeometry = ({ shape, radius, lowPower }: { shape: BeadCapsuleShape; radius: number; lowPower: boolean }) =>
  shape === 'grain' ? (
    <capsuleGeometry args={[radius * 0.5, radius * 1.2, 4, lowPower ? 8 : 12]} />
  ) : (
    <sphereGeometry args={[radius * 0.97, lowPower ? 12 : 16, lowPower ? 8 : 12]} />
  )

const Capsule = ({ settings, lowPower, reduce, controlsRef }: SceneProps) => {
  const { thickness, beadSize, beadShape, fill, mix, fastColor, pearlColor, capsuleSize, shine } = settings

  // States
  const [start] = useState(() => ({ settings, tint: settings.tint, tintEdge: settings.tintEdge }))

  // Refs
  const groupRef = useRef< Group >(null)
  const beadsRef = useRef< InstancedMesh >(null)
  const tintRef = useRef< ShaderMaterial >(null)
  const motionRef = useRef< MotionType | null >(null)
  const settingsRef = useRef(settings)
  const reduceRef = useRef(reduce)

  // Hooks
  const { gl, size, camera, invalidate } = useThree()

  // Vars
  const radius = thickness
  const length = (capsuleSize / 100) * Math.min(size.width, size.height)
  const scale = length / ((size.height / VIEW_HEIGHT) * (HALF * 2 + radius * 2))

  const world = useMemo(() => {
    const bead = ((beadSize * (lowPower ? LOW_POWER_BEADS : 1)) / 100) * radius
    const inner = radius - WALL
    const volume = Math.PI * inner * inner * HALF * 2 + (4 / 3) * Math.PI * inner ** 3
    const count = Math.round(((fill / 100) * volume * 0.58) / ((4 / 3) * Math.PI * bead ** 3))
    const rest = restPose(new Quaternion(), new Quaternion(), new Euler(), start.settings.tilt, start.settings.lean)
    const down = new Vector3(0, -1, 0).applyQuaternion(rest.invert())

    return createBeadWorld({
      count,
      radius: bead,
      half: HALF,
      reach: inner - bead,
      fastShare: start.settings.mix / 100,
      down: [down.x, down.y, down.z]
    })
  }, [beadSize, fill, lowPower, radius, start])

  const shell = useMemo(() => new CapsuleGeometry(radius, HALF * 2, 32, 72), [radius])

  const tintShader = useMemo(() => {
    const fast = new Color(start.settings.fastColor)

    return {
      vertexShader: TINT_VERTEX,
      fragmentShader: TINT_FRAGMENT,
      uniforms: {
        uColor: { value: liftColor(new Color(), fast, GLASS_LIFT) },
        uEdge: { value: liftColor(new Color(), fast, GLASS_EDGE_LIFT) },
        uCentre: { value: start.tint },
        uRim: { value: start.tintEdge }
      }
    }
  }, [start])

  useEffect(() => {
    settingsRef.current = settings
    reduceRef.current = reduce

    const tint = tintRef.current

    if (tint) {
      tint.uniforms.uCentre.value = settings.tint
      tint.uniforms.uRim.value = settings.tintEdge
    }

    const motion = motionRef.current

    // A change after the first frame redraws for a while; mounting alone doesn't
    if (motion && motion.clock > 0) motion.busyUntil = motion.clock + WAKE

    invalidate()
  }, [settings, reduce, invalidate])

  useLayoutEffect(() => {
    motionRef.current = createMotion(start.settings)
  }, [start])

  useLayoutEffect(() => {
    const mesh = beadsRef.current
    const motion = motionRef.current

    if (!mesh || !motion) return

    // Each bead keeps its own turn for good (only the position is written each frame), so shaped beads lie at random
    // angles instead of lining up
    const turn = new Matrix4()
    const angle = new Euler()
    const q = new Quaternion()

    for (let i = 0; i < world.count; i++) {
      angle.set(Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, Math.random() * Math.PI * 2)
      mesh.setMatrixAt(i, turn.makeRotationFromQuaternion(q.setFromEuler(angle)))
    }

    // A new set of beads (a new size or fill) keeps the mix chosen so far
    layerTones(world, Math.round(world.count * motion.share), null)
    motion.mixOrder = null
    motion.mixShown = motion.mixTarget = 0
    paintBeads(mesh, world, motion)

    // With reduced motion the beads are settled before they are first seen, so nothing moves on its own
    if (reduceRef.current) {
      const g = motion.gravity
        .set(0, -settingsRef.current.gravity, 0)
        .applyQuaternion(motion.tmp.copy(motion.q).invert())

      const still = motion.turn.identity().elements

      for (let s = 0; s < SETTLE_STEPS; s++) stepBeads(world, STEP, g.x, g.y, g.z, still)
    }

    invalidate()
  }, [world, invalidate])

  // New colours repaint the beads at once; the glass eases toward its new tint in the frame loop
  useEffect(() => {
    const mesh = beadsRef.current
    const motion = motionRef.current

    if (!mesh || !motion) return

    motion.fast.set(fastColor)
    motion.pearl.set(pearlColor)
    liftColor(motion.shell, motion.fast, GLASS_LIFT)
    liftColor(motion.shellEdge, motion.fast, GLASS_EDGE_LIFT)
    paintBeads(mesh, world, motion)
    invalidate()
  }, [fastColor, pearlColor, world, invalidate])

  // A new mix sorts the beads into two layers where they lie, then moves the line between them
  useEffect(() => {
    const mesh = beadsRef.current
    const motion = motionRef.current
    const share = mix / 100

    if (!mesh || !motion || share === motion.share) return

    const down = motion.up.set(0, -1, 0).applyQuaternion(motion.tmp.copy(motion.q).invert())
    const order = rankBeads(world, down.x, down.y, down.z)
    const target = Math.round(world.count * share)
    const current = reduce ? target : Math.round(world.count * motion.share)

    layerTones(world, current, order)
    paintBeads(mesh, world, motion)
    motion.mixOrder = order
    motion.mixShown = current
    motion.mixTarget = target
    motion.share = share
    motion.busyUntil = motion.clock + WAKE
    invalidate()
  }, [mix, reduce, world, invalidate])

  // Drag turns it, a tap shakes it, and on a mouse it tips toward the pointer; only over the capsule itself
  useEffect(() => {
    const element = gl.domElement
    const motion = motionRef.current

    if (!motion) return

    const canHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches
    let pressed = false
    let startX = 0
    let startY = 0
    let lastX = 0
    let lastY = 0
    let startedAt = 0

    // The capsule's axis projected to the screen, and the pointer's distance from it against its radius on screen
    const isOnCapsule = (event: PointerEvent) => {
      const group = groupRef.current

      if (!group) return false

      const frame = element.getBoundingClientRect()
      const s = group.scale.x
      const r = settingsRef.current.thickness
      const a = motion.point.set(0, HALF, 0).applyQuaternion(group.quaternion).multiplyScalar(s).project(camera)
      const b = motion.end.set(0, -HALF, 0).applyQuaternion(group.quaternion).multiplyScalar(s).project(camera)
      const ax = ((a.x + 1) / 2) * frame.width
      const ay = ((1 - a.y) / 2) * frame.height
      const bx = ((b.x + 1) / 2) * frame.width
      const by = ((1 - b.y) / 2) * frame.height
      const px = event.clientX - frame.left
      const py = event.clientY - frame.top
      const dx = bx - ax
      const dy = by - ay
      const along = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)))
      const reach = r * s * (frame.height / VIEW_HEIGHT)

      return Math.hypot(px - (ax + dx * along), py - (ay + dy * along)) <= reach
    }

    // Keeps the scene drawing while it settles, when reduced motion draws it only on demand
    const wake = (seconds: number) => {
      motion.busyUntil = motion.clock + seconds
      invalidate()
    }

    const handleDown = (event: PointerEvent) => {
      const { draggable, tapToShake } = settingsRef.current

      if ((!draggable && !tapToShake) || !isOnCapsule(event)) return

      pressed = true
      startX = lastX = event.clientX
      startY = lastY = event.clientY
      startedAt = performance.now()
      motion.dragging = draggable
      wake(WAKE)

      element.setPointerCapture(event.pointerId)

      if (draggable) element.style.cursor = 'grabbing'
    }

    const handleMove = (event: PointerEvent) => {
      if (pressed) {
        if (motion.dragging) {
          motion.dragX += event.clientX - lastX
          motion.dragY += event.clientY - lastY
        }

        lastX = event.clientX
        lastY = event.clientY
        wake(WAKE)

        return
      }

      const { draggable, tapToShake } = settingsRef.current

      element.style.cursor = isOnCapsule(event) ? (draggable ? 'grab' : tapToShake ? 'pointer' : '') : ''

      if (!canHover || reduceRef.current) return

      motion.hoverX = (event.offsetX / element.clientWidth - 0.5) * 2
      motion.hoverY = (event.offsetY / element.clientHeight - 0.5) * 2
    }

    const handleUp = (event: PointerEvent) => {
      if (!pressed) return

      pressed = false

      if (motion.dragging) {
        motion.dragging = false
        motion.releasedAt = motion.clock
      }

      element.style.cursor = ''

      const isTap =
        Math.hypot(event.clientX - startX, event.clientY - startY) < TAP_DISTANCE &&
        performance.now() - startedAt < TAP_TIME

      if (isTap && settingsRef.current.tapToShake) motion.kick = 1

      wake(settingsRef.current.coast + WAKE)
    }

    const handleLeave = () => {
      motion.hoverX = 0
      motion.hoverY = 0
    }

    element.addEventListener('pointerdown', handleDown)
    element.addEventListener('pointermove', handleMove)
    element.addEventListener('pointerup', handleUp)
    element.addEventListener('pointercancel', handleUp)
    element.addEventListener('pointerleave', handleLeave)

    return () => {
      element.removeEventListener('pointerdown', handleDown)
      element.removeEventListener('pointermove', handleMove)
      element.removeEventListener('pointerup', handleUp)
      element.removeEventListener('pointercancel', handleUp)
      element.removeEventListener('pointerleave', handleLeave)
    }
  }, [gl, camera, invalidate])

  // Keyboard: Enter/Space shakes the beads, an arrow key flings the capsule a little, then it drifts back
  useEffect(() => {
    const motion = motionRef.current

    if (!motion) return

    controlsRef.current = {
      shake: () => {
        motion.kick = 1
        motion.busyUntil = motion.clock + WAKE
        invalidate()
      },
      nudge: (x, y) => {
        const k = (settingsRef.current.drag / 100) * DEG * KEY_NUDGE

        motion.velocity.x += y * k
        motion.velocity.y += x * k
        motion.releasedAt = motion.clock
        motion.busyUntil = motion.clock + settingsRef.current.coast + WAKE
        invalidate()
      }
    }

    return () => {
      controlsRef.current = null
    }
  }, [controlsRef, invalidate])

  useEffect(() => () => shell.dispose(), [shell])

  useFrame((_, delta) => {
    const group = groupRef.current
    const mesh = beadsRef.current
    const m = motionRef.current
    const c = settingsRef.current
    const still = reduceRef.current

    if (!group || !mesh || !m) return

    const dt = Math.min(delta, 1 / 30)

    m.clock += dt

    // The pose it drifts toward: resting angle, idle rock and spin, and a lean toward the pointer
    const t = still ? 0 : m.clock
    const period = Math.max(0.1, c.rockPeriod)
    const rock = Math.sin((t / period) * Math.PI * 2) * c.rock * DEG
    const nod = Math.sin((t / (period * 0.77)) * Math.PI * 2) * c.rock * 0.45 * DEG

    restPose(m.rest, m.tmp, m.euler, c.tilt, c.lean)
    m.euler.set(nod + m.hoverY * c.hover * DEG, m.hoverX * c.hover * DEG, rock)
    m.target.setFromEuler(m.euler).multiply(m.rest)
    m.spin.setFromAxisAngle(m.axis.set(0, 1, 0), t * c.spin * DEG)
    m.target.multiply(m.spin)

    if (m.dragging) {
      const k = (c.drag / 100) * DEG

      m.euler.set(m.dragY * k, m.dragX * k, 0)
      m.tmp.setFromEuler(m.euler)
      m.q.premultiply(m.tmp)
      m.axis.set(m.dragY * k, m.dragX * k, 0).divideScalar(dt)
      m.velocity.multiplyScalar(0.5).addScaledVector(m.axis, 0.5)
      m.dragX = 0
      m.dragY = 0
    } else {
      // A spring back to the target pose, switched off while a fling coasts and faded in after it
      const blend = Math.min(1, Math.max(0, (m.clock - m.releasedAt) / Math.max(0.01, c.coast)))
      const stiffness = 10 * blend
      const damping = 1.2 + 3.6 * blend

      m.tmp.copy(m.target).multiply(m.a.copy(m.q).invert())

      if (m.tmp.w < 0) m.tmp.set(-m.tmp.x, -m.tmp.y, -m.tmp.z, -m.tmp.w)

      const sine = Math.hypot(m.tmp.x, m.tmp.y, m.tmp.z)
      const angle = 2 * Math.atan2(sine, m.tmp.w)
      const pull = sine > 1e-6 ? (angle / sine) * stiffness : 0

      m.velocity.x += (m.tmp.x * pull - m.velocity.x * damping) * dt
      m.velocity.y += (m.tmp.y * pull - m.velocity.y * damping) * dt
      m.velocity.z += (m.tmp.z * pull - m.velocity.z * damping) * dt

      const speed = m.velocity.length()

      if (speed > 1e-5) {
        m.tmp.setFromAxisAngle(m.axis.copy(m.velocity).divideScalar(speed), speed * dt)
        m.q.premultiply(m.tmp)
      }
    }

    m.q.normalize()
    group.quaternion.copy(m.q)

    // Fixed physics steps, each carrying the beads through its share of this frame's turn; with reduced motion the
    // settled beads rest untouched until someone moves them
    const awake = !still || m.dragging || m.clock < m.busyUntil

    m.carry = awake ? m.carry + dt : 0

    const steps = Math.min(MAX_STEPS, Math.floor(m.carry / STEP))

    m.carry = steps === MAX_STEPS ? 0 : m.carry - steps * STEP

    for (let s = 0; s < steps; s++) {
      m.a.slerpQuaternions(m.from, m.q, s / steps)
      m.b.slerpQuaternions(m.from, m.q, (s + 1) / steps)
      m.tmp.copy(m.b).invert()
      m.gravity.set(0, -c.gravity, 0).applyQuaternion(m.tmp)

      if (s === 0 && m.kick > 0) {
        m.up.copy(m.gravity).normalize().negate()
        shakeBeads(world, c.shake * m.kick, m.up.x, m.up.y, m.up.z)
        m.kick = 0
      }

      m.turn.makeRotationFromQuaternion(m.tmp.multiply(m.a))
      stepBeads(world, STEP, m.gravity.x, m.gravity.y, m.gravity.z, m.turn.elements)
    }

    // On a frame with no step (a fast display), the turn waits for the next step rather than being lost
    if (steps > 0) m.from.copy(m.q)

    // The line between the layers moves a few beads a frame, so a new mix fills in like a level rising or falling
    if (m.mixOrder && m.mixShown !== m.mixTarget) {
      const step = Math.max(1, Math.round(world.count * MIX_SPEED * dt))

      const next =
        m.mixShown < m.mixTarget ? Math.min(m.mixTarget, m.mixShown + step) : Math.max(m.mixTarget, m.mixShown - step)

      moveLine(world, mesh, m, m.mixShown, next)
      m.mixShown = next
    }

    // The glass eases toward its tint of the fast beads' colour
    const tint = tintRef.current

    if (tint) {
      const ease = still ? 1 : Math.min(1, dt * 4)

      tint.uniforms.uColor.value.lerp(m.shell, ease)
      tint.uniforms.uEdge.value.lerp(m.shellEdge, ease)
    }

    const matrices = mesh.instanceMatrix.array

    for (let i = 0; i < world.count; i++) {
      matrices[i * 16 + 12] = world.pos[i * 3]
      matrices[i * 16 + 13] = world.pos[i * 3 + 1]
      matrices[i * 16 + 14] = world.pos[i * 3 + 2]
    }

    mesh.instanceMatrix.needsUpdate = true

    if (still && (m.dragging || m.clock < m.busyUntil || m.mixShown !== m.mixTarget)) invalidate()
  })

  return (
    <group ref={groupRef} scale={scale}>
      <instancedMesh key={world.count} ref={beadsRef} args={[undefined, undefined, world.count]} frustumCulled={false}>
        <BeadGeometry shape={beadShape} radius={world.radius} lowPower={lowPower} />
        <meshPhysicalMaterial roughness={0.3} clearcoat={0.8} clearcoatRoughness={0.18} envMapIntensity={1.2} />
      </instancedMesh>

      {/* One seamless shell: its far wall's reflections (hidden behind the beads), its tinted body, then its near wall's */}
      <mesh geometry={shell} renderOrder={1}>
        <Glass side={BackSide} intensity={0.45 * shine} />
      </mesh>
      <mesh geometry={shell} renderOrder={2}>
        <shaderMaterial ref={tintRef} args={[tintShader]} transparent depthWrite={false} />
      </mesh>
      <mesh geometry={shell} renderOrder={3}>
        <Glass side={FrontSide} intensity={1.2 * shine} />
      </mesh>
    </group>
  )
}

// Any CSS colour (hex, rgb(), oklch(), a named colour or a `var(--color-*)` theme token) as an rgb() string three.js
// can read, resolved against `host` so theme variables in scope apply. Runs in effects only, never during render
const resolveColor = (value: string, host: HTMLElement) => {
  const probe = document.createElement('span')

  probe.style.display = 'none'
  probe.style.color = value
  host.appendChild(probe)

  const computed = getComputedStyle(probe).color

  probe.remove()

  const canvas = document.createElement('canvas')

  canvas.width = 1
  canvas.height = 1

  const context = canvas.getContext('2d', { willReadFrequently: true })

  if (!context) return computed

  context.fillStyle = computed
  context.fillRect(0, 0, 1, 1)

  const [r, g, b] = context.getImageData(0, 0, 1, 1).data

  return `rgb(${r}, ${g}, ${b})`
}

type ResolvedColorsType = { fast: string; pearl: string; reflection: string }

/**
 * A glass capsule of two layers of beads that pour, slosh and mix under real physics: it rocks gently, tips toward the
 * pointer, turns when dragged and shakes on a tap. The canvas is transparent and pauses off screen or in a hidden tab
 */
export function BeadCapsule({
  label = 'A glass capsule filled with two layers of beads',
  keyboardHint = 'Press Enter or Space to shake the beads. Use the arrow keys to turn the capsule.',
  backgroundColor = '#0b0f0d',
  fastColor = '#1fbf75',
  pearlColor = '#f2ede4',
  reflectionColor = '#2a2f36',
  floorColor = '#ffffff',
  floorOpacity = 12,
  size = 520,
  fitViewport = true,
  capsuleSize = 76,
  thickness = 0.95,
  beadSize = 8.5,
  beadShape = 'sphere',
  fill = 58,
  mix = 42,
  tilt = -50,
  lean = 16,
  rock = 10,
  rockPeriod = 10,
  spin = 0,
  hover = 7,
  drag = 70,
  coast = 1.2,
  gravity = 15,
  shake = 0.05,
  draggable = true,
  tapToShake = true,
  tint = 0.14,
  tintEdge = 0.6,
  shine = 1.1,
  reducedMotion,
  className,
  style,
  ...props
}: BeadCapsuleProps) {
  // States
  const [onScreen, setOnScreen] = useState(false)
  const [seen, setSeen] = useState(false)
  const [ready, setReady] = useState(false)

  // Raw props until resolved; the canvas only mounts after the first resolve, so three.js never sees a `var()`
  const [colors, setColors] = useState< ResolvedColorsType >(() => ({
    fast: fastColor,
    pearl: pearlColor,
    reflection: reflectionColor
  }))

  // Refs
  const rootRef = useRef< HTMLDivElement >(null)
  const controlsRef = useRef< CapsuleControlsType | null >(null)
  const threeRef = useRef< RootState | null >(null)

  // Hooks
  const hintId = useId()
  const systemReduce = useSyncExternalStore(reducedMotionStore.subscribe, reducedMotionStore.get, getFalse)
  const lowPower = useSyncExternalStore(coarsePointerStore.subscribe, getLowPower, getFalse)

  const tabVisible = useSyncExternalStore(
    subscribeVisibility,
    () => !document.hidden,
    () => true
  )

  // Vars
  const reduce = reducedMotion ?? systemReduce
  const running = onScreen && tabVisible
  const interactive = draggable || tapToShake

  // The stage's side; the empty column asks for it but gives it up, so it never pushes a narrower parent wider
  const side = fitViewport ? `min(${size}px, 100svh - ${SCREEN_MARGIN}px)` : `${size}px`

  const settings = useMemo< SceneSettingsType >(
    () => ({
      fastColor: colors.fast,
      pearlColor: colors.pearl,
      capsuleSize,
      thickness,
      beadSize,
      beadShape,
      fill,
      mix,
      tilt,
      lean,
      rock,
      rockPeriod,
      spin,
      hover,
      drag,
      coast,
      gravity,
      shake,
      draggable,
      tapToShake,
      tint,
      tintEdge,
      shine
    }),
    [
      colors,
      capsuleSize,
      thickness,
      beadSize,
      beadShape,
      fill,
      mix,
      tilt,
      lean,
      rock,
      rockPeriod,
      spin,
      hover,
      drag,
      coast,
      gravity,
      shake,
      draggable,
      tapToShake,
      tint,
      tintEdge,
      shine
    ]
  )

  // Theme tokens resolve against the component, and again when the page's theme class or style changes
  useLayoutEffect(() => {
    const root = rootRef.current

    if (!root) return

    const update = () =>
      setColors(current => {
        const next = {
          fast: resolveColor(fastColor, root),
          pearl: resolveColor(pearlColor, root),
          reflection: resolveColor(reflectionColor, root)
        }

        return next.fast === current.fast && next.pearl === current.pearl && next.reflection === current.reflection
          ? current
          : next
      })

    update()

    const observer = new MutationObserver(update)

    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })

    return () => observer.disconnect()
  }, [fastColor, pearlColor, reflectionColor])

  // The scene is built the first time the component comes on screen, and drawn only while it is there
  useEffect(() => {
    const root = rootRef.current

    if (!root) return

    const observer = new IntersectionObserver(([entry]) => {
      setOnScreen(entry.isIntersecting)
      if (entry.isIntersecting) setSeen(true)
    })

    observer.observe(root)

    return () => {
      observer.disconnect()

      // PackagingDefect Lab: Next.js keeps a page it leaves hidden (React Activity) instead of unmounting it, and the
      // canvas's own loop would keep drawing and simulating there. Pause it; the observer resumes it once shown again
      setOnScreen(false)
      threeRef.current?.setFrameloop('demand')
    }
  }, [])

  // Enter and Space fire a click with no pointer (detail 0); pointer taps are handled on the canvas itself
  const handleClick = (event: MouseEvent< HTMLButtonElement >) => {
    if (event.detail === 0 && tapToShake) controlsRef.current?.shake()
  }

  const handleKeyDown = (event: KeyboardEvent< HTMLButtonElement >) => {
    if (!draggable) return

    const turn: Record< string, [number, number] > = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1]
    }

    const direction = turn[event.key]

    if (!direction) return

    event.preventDefault()
    controlsRef.current?.nudge(direction[0], direction[1])
  }

  const stageClassName = 'relative grid aspect-square max-h-full max-w-full select-none'
  const stageStyle = { width: `min(100%, ${side})`, gridTemplateColumns: `minmax(0, ${side})` }

  const scene = (
    <>
      {/* Its light on the floor, far enough below that the rocking capsule never touches it */}
      <div
        aria-hidden='true'
        className='pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-[50%]'
        style={{
          top: `${50 + capsuleSize * 0.45}%`,
          width: `${capsuleSize * 0.7}%`,
          height: `${capsuleSize * 0.06}%`,
          backgroundImage: `radial-gradient(closest-side, color-mix(in srgb, ${floorColor} ${Math.min(100, Math.max(0, floorOpacity))}%, transparent), transparent)`
        }}
      />

      <div
        aria-hidden='true'
        className={cn(
          'absolute inset-0 touch-pan-y ease-out',
          !reduce && 'transition-opacity duration-700',
          ready ? 'opacity-100' : 'opacity-0'
        )}
      >
        {seen && (
          <SceneBoundary>
            <Canvas
              frameloop={running && !reduce ? 'always' : 'demand'}
              dpr={[1, lowPower ? LOW_PIXEL_RATIO : MAX_PIXEL_RATIO]}
              camera={{ fov: FOV, position: [0, 0, DISTANCE] }}
              gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
              onCreated={state => {
                state.gl.toneMapping = NeutralToneMapping
                threeRef.current = state
                setReady(true)
              }}
            >
              <ambientLight intensity={0.35} />
              <directionalLight position={[3, 5, 4]} intensity={1.7} />
              <directionalLight position={[-4, -2, 3]} intensity={0.8} color='#cdd4dd' />
              <Environment key={colors.reflection} resolution={128} frames={1}>
                {/* The glass's colour: a dim surround, which its edges reflect most */}
                <mesh scale={50}>
                  <sphereGeometry args={[1, 16, 8]} />
                  <meshBasicMaterial color={colors.reflection} side={BackSide} />
                </mesh>
                {/* Round, soft sources: as the capsule turns they slide over the glass as soft spots, never as streaks */}
                <Lightformer form='circle' intensity={1.6} position={[0, 5, 2]} scale={2.4} />
                <Lightformer form='circle' intensity={0.9} color='#e8edf3' position={[-5, 1, 2]} scale={1.8} />
                <Lightformer form='circle' intensity={0.7} color='#c9d1db' position={[5, -1, 2]} scale={1.4} />
              </Environment>
              <Suspense fallback={null}>
                <Capsule settings={settings} lowPower={lowPower} reduce={reduce} controlsRef={controlsRef} />
              </Suspense>
            </Canvas>
          </SceneBoundary>
        )}
      </div>
    </>
  )

  return (
    <div
      data-slot='bead-capsule'
      {...props}
      ref={rootRef}
      className={cn('grid size-full place-items-center', className)}
      style={{ backgroundColor, ...style }}
    >
      {/* The background fills the whole container, with the capsule centred in it */}
      {interactive ? (
        <>
          <button
            type='button'
            data-slot='bead-capsule-stage'
            aria-label={label}
            aria-describedby={hintId}
            onClick={handleClick}
            onKeyDown={handleKeyDown}
            className={cn(
              stageClassName,
              'cursor-default appearance-none rounded-[2rem] border-0 bg-transparent p-0',
              'focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring'
            )}
            style={stageStyle}
          >
            {scene}
          </button>
          <span id={hintId} className='sr-only'>
            {keyboardHint}
          </span>
        </>
      ) : (
        <div role='img' aria-label={label} data-slot='bead-capsule-stage' className={stageClassName} style={stageStyle}>
          {scene}
        </div>
      )}
    </div>
  )
}

export default BeadCapsule
