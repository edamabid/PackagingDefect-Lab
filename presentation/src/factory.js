// The packaging line, in three.js: a conveyor belt carries blister packs past
// an inspection camera. The equipment appears step by step:
//   step 0  the belt alone, blister packs moving
//   step 1  the gantry and the camera (a flash at each capture)
//   step 2  the model's verdict above each pack
//   step 3  the screen (live camera feed and verdict) and the rejecter,
//           which pushes the defective packs into the red bin
// Units are roughly decimetres: a pack is 1.62 x 0.84.
import * as THREE from 'three'

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x)
const outCubic = (x) => 1 - Math.pow(1 - x, 3)
const inOutCubic = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)
const outBack = (x) => 1 + 2.70158 * Math.pow(x - 1, 3) + 1.70158 * Math.pow(x - 1, 2)

const BELT_Y = 0.98 // top of the belt
const BELT_L = 32
const BELT_W = 1.7
const SPEED = 1.05 // belt speed, units per second
const SPACING = 2.35
const SLOTS = 13
const X_START = -16
const CAM_X = 2.4 // inspection point
const PUSH_X = 5.6 // rejecter: behind the belt, it pushes towards the viewer
const BIN_Z = 1.75 // the red bin stands in front of the belt
const PLATE_W = 1.62
const PLATE_D = 0.84
const CELLS = []
for (const z of [-0.2, 0.2]) for (const x of [-0.6, -0.3, 0, 0.3, 0.6]) CELLS.push([x, z])

// Wide shot and the close-up the slide opens on
const WIDE = { pos: new THREE.Vector3(0.2, 4.8, 10.2), target: new THREE.Vector3(2.6, 1.0, -0.5), fov: 32 }

function canvasTexture(w, h, draw, { repeat = [1, 1], srgb = true } = {}) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(repeat[0], repeat[1])
  t.anisotropy = 8
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  return t
}

// Deterministic noise, so the textures look the same every time
let seed = 11
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646

function mergeGeometries(geoms) {
  const parts = geoms.map((g) => (g.index ? g.toNonIndexed() : g))
  const out = new THREE.BufferGeometry()
  for (const name of ['position', 'normal', 'uv']) {
    const arrays = parts.map((p) => p.getAttribute(name).array)
    const merged = new Float32Array(arrays.reduce((n, a) => n + a.length, 0))
    let o = 0
    for (const a of arrays) {
      merged.set(a, o)
      o += a.length
    }
    out.setAttribute(name, new THREE.BufferAttribute(merged, parts[0].getAttribute(name).itemSize))
  }
  return out
}

function roundedRect(w, d, r) {
  const s = new THREE.Shape()
  const x = -w / 2
  const y = -d / 2
  s.moveTo(x + r, y)
  s.lineTo(x + w - r, y)
  s.quadraticCurveTo(x + w, y, x + w, y + r)
  s.lineTo(x + w, y + d - r)
  s.quadraticCurveTo(x + w, y + d, x + w - r, y + d)
  s.lineTo(x + r, y + d)
  s.quadraticCurveTo(x, y + d, x, y + d - r)
  s.lineTo(x, y + r)
  s.quadraticCurveTo(x, y, x + r, y)
  return s
}

export function createFactory({ canvas, overlay, fontFamily = 'Plex' }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.setSize(1600, 900, false)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.toneMappingExposure = 1.0
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap

  const scene = new THREE.Scene()
  // a clean room: light walls, light epoxy floor, stainless steel
  scene.background = new THREE.Color(0xe6ecec)
  scene.fog = new THREE.Fog(0xe6ecec, 18, 44)

  // ---------------------------------------------------------------- reflections: a bright clean room, ceiling light panels
  {
    const env = new THREE.Scene()
    const box = new THREE.BoxGeometry()
    const room = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: 0xb4bdbd, side: THREE.BackSide }))
    room.scale.set(40, 14, 30)
    room.position.y = 6
    env.add(room)
    const panel = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 0.97).multiplyScalar(5) })
    for (const x of [-12, -4, 4, 12]) {
      for (const z of [-7, 0, 7]) {
        const m = new THREE.Mesh(box, panel)
        m.scale.set(4, 0.2, 1.6)
        m.position.set(x, 12.8, z)
        env.add(m)
      }
    }
    const side = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.92, 0.96, 1).multiplyScalar(1.5) }))
    side.scale.set(0.2, 6, 18)
    side.position.set(-19, 6, 0)
    env.add(side)
    const floorGlow = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: 0x8e9898 }))
    floorGlow.scale.set(40, 0.2, 30)
    floorGlow.position.y = -0.9
    env.add(floorGlow)
    const pmrem = new THREE.PMREMGenerator(renderer)
    scene.environment = pmrem.fromScene(env, 0.03).texture
    scene.environmentIntensity = 1.0
    pmrem.dispose()
  }

  // ---------------------------------------------------------------- lights
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb3bdbb, 1.15))
  const key = new THREE.DirectionalLight(0xfffaf2, 2.3)
  key.position.set(-4, 12, 6)
  key.target.position.set(3, 0, 0)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  Object.assign(key.shadow.camera, { left: -12, right: 12, top: 8, bottom: -8, near: 1, far: 30 })
  key.shadow.bias = -0.0004
  key.shadow.normalBias = 0.02
  key.shadow.radius = 3
  scene.add(key, key.target)
  const rim = new THREE.DirectionalLight(0xe8f1ff, 0.7)
  rim.position.set(9, 6, -8)
  scene.add(rim)

  // ---------------------------------------------------------------- materials
  const steel = new THREE.MeshStandardMaterial({ color: 0xc9ced2, metalness: 1, roughness: 0.3 })
  const alu = new THREE.MeshStandardMaterial({ color: 0xd8dcdf, metalness: 0.85, roughness: 0.4 })
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x24282c, metalness: 0.6, roughness: 0.4 })
  const black = new THREE.MeshStandardMaterial({ color: 0x0f1011, metalness: 0.2, roughness: 0.55 })

  // Light epoxy floor
  const floorTex = canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = '#ccd4d2'
    g.fillRect(0, 0, w, h)
    for (let i = 0; i < 9000; i++) {
      const v = 188 + rand() * 30
      g.fillStyle = `rgba(${v},${v + 4},${v + 3},0.45)`
      g.fillRect(rand() * w, rand() * h, 1.6, 1.6)
    }
  }, { repeat: [16, 16] })
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(90, 90),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.3, metalness: 0.0 }),
  )
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  scene.add(floor)

  // Painted safety lines along the line
  const paint = new THREE.MeshStandardMaterial({ color: 0xe0b324, roughness: 0.55 })
  for (const z of [-3.1, 2.9]) {
    const l = new THREE.Mesh(new THREE.PlaneGeometry(BELT_L + 4, 0.12), paint)
    l.rotation.x = -Math.PI / 2
    l.position.set(0, 0.004, z)
    l.receiveShadow = true
    scene.add(l)
  }

  // Back of the room: white wall panels with a mint band, machine cabinets, columns
  const wallTex = canvasTexture(1024, 256, (g, w, h) => {
    g.fillStyle = '#eef2f1'
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#d9e0df'
    for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 2, h)
    g.fillStyle = '#9fd7c4'
    g.fillRect(0, h * 0.78, w, h * 0.05)
  }, { repeat: [5, 1] })
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(80, 12), new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.85 }))
  wall.position.set(0, 6, -9)
  scene.add(wall)
  const cabinetMat = new THREE.MeshStandardMaterial({ color: 0xd9dfdf, metalness: 0.35, roughness: 0.45 })
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x1b2023, roughness: 0.3, metalness: 0.2 })
  ;[-10, -6.1, 9.3, 13.2].forEach((cx, i) => {
    const c = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.2, 0.9), cabinetMat)
    c.position.set(cx, 1.1, -7.0)
    c.castShadow = c.receiveShadow = true
    scene.add(c)
    const hmi = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.38, 0.02), panelMat)
    hmi.position.set(c.position.x - 0.25, 1.55, -6.54)
    scene.add(hmi)
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.02), new THREE.MeshBasicMaterial({ color: i === 1 ? 0xffa21a : 0x22c06b }))
    led.position.set(c.position.x + 0.45, 1.98, -6.54)
    scene.add(led)
  })
  for (const x of [-14, -4, 6, 16]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.7, 9, 0.7), new THREE.MeshStandardMaterial({ color: 0xe3e8e7, roughness: 0.8 }))
    p.position.set(x, 4.5, -8.5)
    p.receiveShadow = true
    scene.add(p)
  }

  // ---------------------------------------------------------------- the conveyor
  const beltTex = canvasTexture(512, 256, (g, w, h) => {
    g.fillStyle = '#2c3033'
    g.fillRect(0, 0, w, h)
    for (let i = 0; i < 6000; i++) {
      const v = 30 + rand() * 22
      g.fillStyle = `rgba(${v},${v + 2},${v + 4},0.55)`
      g.fillRect(rand() * w, rand() * h, 2, 1)
    }
    for (let y = 0; y < h; y += 4) {
      g.fillStyle = 'rgba(0,0,0,0.08)'
      g.fillRect(0, y, w, 1)
    }
    g.fillStyle = 'rgba(255,255,255,0.05)'
    g.fillRect(w - 6, 0, 3, h) // a splice line: shows that the belt moves
  }, { repeat: [BELT_L / 2.5, 1] })
  const beltMat = new THREE.MeshStandardMaterial({ map: beltTex, roughness: 0.82, metalness: 0.05 })
  const belt = new THREE.Mesh(new THREE.BoxGeometry(BELT_L, 0.06, BELT_W), beltMat)
  belt.position.set(0, BELT_Y - 0.03, 0)
  belt.receiveShadow = true
  scene.add(belt)

  for (const z of [-0.9, 0.9]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(BELT_L + 0.3, 0.24, 0.05), steel)
    side.position.set(0, 0.85, z)
    side.castShadow = side.receiveShadow = true
    scene.add(side)
  }
  for (const x of [-BELT_L / 2, BELT_L / 2]) {
    const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, BELT_W + 0.04, 32), darkMetal)
    roller.rotation.x = Math.PI / 2
    roller.position.set(x, BELT_Y - 0.1, 0)
    scene.add(roller)
  }
  const legGeo = new THREE.BoxGeometry(0.09, 0.78, 0.09)
  for (let x = -15; x <= 15; x += 5) {
    for (const z of [-0.84, 0.84]) {
      const leg = new THREE.Mesh(legGeo, steel)
      leg.position.set(x, 0.39, z)
      leg.castShadow = true
      scene.add(leg)
    }
    const brace = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 1.7), steel)
    brace.position.set(x, 0.25, 0)
    scene.add(brace)
  }
  // Guide rails, open at the rejecter so that a pack can leave the belt
  const railGeo = (len) => new THREE.CylinderGeometry(0.022, 0.022, len, 12)
  for (const [a, b] of [[-15.5, PUSH_X - 0.8], [PUSH_X + 0.8, 15.5]]) {
    for (const z of [-0.84, 0.84]) {
      const rail = new THREE.Mesh(railGeo(b - a), steel)
      rail.rotation.z = Math.PI / 2
      rail.position.set((a + b) / 2, BELT_Y + 0.12, z)
      rail.castShadow = true
      scene.add(rail)
      for (let x = a + 0.4; x < b; x += 2.2) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.2, 8), steel)
        post.position.set(x, BELT_Y + 0.02, z + Math.sign(z) * 0.03)
        scene.add(post)
      }
    }
  }

  // ---------------------------------------------------------------- blister packs
  const knurl = canvasTexture(64, 64, (g, w, h) => {
    g.fillStyle = '#808080'
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#b8b8b8'
    for (let y = 0; y < h; y += 8) for (let x = (y / 8) % 2 ? 4 : 0; x < w; x += 8) {
      g.beginPath()
      g.arc(x + 2, y + 2, 1.7, 0, Math.PI * 2)
      g.fill()
    }
  }, { repeat: [26, 26], srgb: false })
  const plateMap = canvasTexture(512, 266, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, w, h)
    grd.addColorStop(0, '#e4e7ea')
    grd.addColorStop(1, '#c9ced2')
    g.fillStyle = grd
    g.fillRect(0, 0, w, h)
    g.strokeStyle = 'rgba(70,78,86,0.55)'
    g.lineWidth = 2
    g.setLineDash([6, 5])
    const sx = w / PLATE_W
    for (const x of [-0.45, -0.15, 0.15, 0.45]) {
      g.beginPath()
      g.moveTo((x + PLATE_W / 2) * sx, 8)
      g.lineTo((x + PLATE_W / 2) * sx, h - 8)
      g.stroke()
    }
    g.beginPath()
    g.moveTo(8, h / 2)
    g.lineTo(w - 8, h / 2)
    g.stroke()
    g.setLineDash([])
    g.fillStyle = 'rgba(60,66,72,0.5)'
    g.font = '600 13px sans-serif'
    g.fillText('LOT 24B17   EXP 06/2027', 14, h - 10)
  })
  plateMap.repeat.set(1 / PLATE_W, 1 / PLATE_D)
  plateMap.offset.set(0.5, 0.5)
  const plateMat = new THREE.MeshPhysicalMaterial({
    map: plateMap,
    bumpMap: knurl,
    bumpScale: 0.35,
    metalness: 0.85,
    roughness: 0.34,
    clearcoat: 0.7,
    clearcoatRoughness: 0.18,
  })
  const plateGeo = new THREE.ExtrudeGeometry(roundedRect(PLATE_W, PLATE_D, 0.07), {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 6,
  })
  plateGeo.rotateX(-Math.PI / 2)

  const dome = (x, z) => {
    const g = new THREE.CapsuleGeometry(0.078, 0.15, 8, 24)
    g.rotateX(Math.PI / 2)
    g.scale(1, 0.62, 1)
    g.translate(x, 0.018, z)
    return g
  }
  const tablet = (x, z, broken) => {
    const g = new THREE.CapsuleGeometry(0.058, broken ? 0.05 : 0.13, 6, 20)
    g.rotateX(Math.PI / 2)
    g.scale(1, 0.55, 1)
    g.translate(x, 0.05, z + (broken ? -0.05 : 0))
    return g
  }
  const domesGeo = mergeGeometries(CELLS.map(([x, z]) => dome(x, z)))
  const tabletsGeo = new Map()
  const tabletsFor = (missing) => {
    if (!tabletsGeo.has(missing)) {
      tabletsGeo.set(missing, mergeGeometries(CELLS.filter((_, i) => i !== missing).map(([x, z]) => tablet(x, z))))
    }
    return tabletsGeo.get(missing)
  }
  const domeMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 0,
    roughness: 0.06,
    transmission: 1,
    thickness: 0.12,
    ior: 1.5,
    attenuationColor: new THREE.Color(0xcfe2e8),
    attenuationDistance: 0.35,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    specularIntensity: 1,
    envMapIntensity: 1.6,
  })
  const tabletMat = new THREE.MeshPhysicalMaterial({ color: 0xf3f2ee, roughness: 0.58, clearcoat: 0.25, clearcoatRoughness: 0.5 })

  class Pack {
    constructor() {
      this.group = new THREE.Group()
      this.plate = new THREE.Mesh(plateGeo, plateMat)
      this.domes = new THREE.Mesh(domesGeo, domeMat)
      this.tablets = new THREE.Mesh(tabletsFor(-1), tabletMat)
      this.plate.castShadow = this.plate.receiveShadow = true
      this.tablets.castShadow = true
      this.group.add(this.plate, this.tablets, this.domes)
      scene.add(this.group)
      this.label = document.createElement('div')
      this.label.className = 'f-tag'
      overlay.appendChild(this.label)
      this.reset(false)
    }
    reset(defective, missing = Math.floor(rand() * 10)) {
      this.defective = defective
      this.missing = defective ? missing : -1
      this.tablets.geometry = tabletsFor(this.missing)
      this.inspected = false
      this.verdict = null
      this.state = 'belt'
      this.group.position.set(0, BELT_Y, 0)
      this.group.rotation.set(0, 0, 0)
      this.label.classList.remove('on', 'ok', 'bad')
    }
  }

  const slots = []
  const bin = []
  let since = 3
  const nextDefect = () => {
    // about one pack in four, never two in a row
    since += 1
    const d = since > 2 && rand() < 0.42
    if (d) since = 0
    return d
  }
  for (let i = 0; i < SLOTS; i++) {
    const p = new Pack()
    p.reset(nextDefect())
    slots.push({ x: X_START + i * SPACING, pack: p })
  }
  const spare = []
  const hide = (p) => {
    p.group.position.set(0, -5, 0)
    p.state = 'spare'
    p.label.classList.remove('on')
    spare.push(p)
  }
  const BIN_MAX = 4
  const binRest = (level) => 0.035 + level * 0.07
  function toBin(p) {
    if (bin.length >= BIN_MAX) {
      hide(bin.shift())
      bin.forEach((q, i) => (q.level = i)) // the pile settles
    }
    p.level = bin.length
    p.spin = (rand() - 0.5) * 0.16
    p.binX = PUSH_X + (p.level % 2 ? 0.09 : -0.09) + (rand() - 0.5) * 0.06
    bin.push(p)
  }

  // ---------------------------------------------------------------- the inspection gantry (step 1)
  const gantry = new THREE.Group()
  const postGeo = new THREE.BoxGeometry(0.1, 2.6, 0.1)
  postGeo.translate(0, 1.3, 0)
  const posts = [-1.2, 1.2].map((z) => {
    const p = new THREE.Mesh(postGeo, alu)
    p.position.set(CAM_X, 0, z)
    p.castShadow = true
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.03, 0.34), darkMetal)
    foot.position.set(CAM_X, 0.015, z)
    gantry.add(p, foot)
    return p
  })
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 2.5), alu)
  bar.position.set(CAM_X, 2.6, 0)
  bar.castShadow = true
  gantry.add(bar)

  const head = new THREE.Group()
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.24, 0.24), darkMetal)
  body.position.y = 0.17
  body.castShadow = true
  for (let i = -2; i <= 2; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.012), darkMetal)
    fin.position.set(0, 0.32, i * 0.045)
    head.add(fin)
  }
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.2, 32), black)
  lens.position.y = -0.04
  const glass = new THREE.Mesh(
    new THREE.CircleGeometry(0.06, 32),
    new THREE.MeshPhysicalMaterial({ color: 0x1b2a48, metalness: 0.2, roughness: 0.05, clearcoat: 1 }),
  )
  glass.rotation.x = Math.PI / 2
  glass.position.y = -0.141
  const ringMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffffff, emissiveIntensity: 0.6, roughness: 0.4 })
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.024, 16, 48), ringMat)
  ring.rotation.x = Math.PI / 2
  ring.position.y = -0.13
  const mount = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.06), alu)
  mount.position.y = 0.38
  head.add(body, lens, glass, ring, mount)
  head.position.set(CAM_X, 2.1, 0)
  gantry.add(head)
  const cable = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(CAM_X + 0.1, 2.38, 0.05),
        new THREE.Vector3(CAM_X + 0.22, 2.5, 0.4),
        new THREE.Vector3(CAM_X + 0.06, 2.56, 0.9),
        new THREE.Vector3(CAM_X + 0.06, 2.3, 1.16),
        new THREE.Vector3(CAM_X + 0.06, 0.3, 1.16),
      ]),
      48,
      0.016,
      8,
    ),
    black,
  )
  gantry.add(cable)
  const flash = new THREE.SpotLight(0xf2f7ff, 0, 4, 0.7, 0.6, 1.2)
  flash.position.set(CAM_X, 1.95, 0)
  flash.target.position.set(CAM_X, BELT_Y, 0)
  gantry.add(flash, flash.target)
  scene.add(gantry)
  gantry.traverse((o) => o.isMesh && o.layers.set(0))
  head.traverse((o) => o.layers.enable(1))

  // ---------------------------------------------------------------- the screen (step 3)
  const monitor = new THREE.Group()
  const SCREEN_W = 2.1
  const SCREEN_H = 1.3125
  const POLE_H = 1.3
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, POLE_H, 16), alu)
  pole.geometry.translate(0, POLE_H / 2, 0)
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.04, 32), darkMetal)
  base.position.y = 0.02
  const screen = new THREE.Group()
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(SCREEN_W + 0.08, SCREEN_H + 0.08, 0.06), new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0.4, roughness: 0.45 }))
  bezel.castShadow = true
  const ui = document.createElement('canvas')
  ui.width = 1024
  ui.height = 640
  const uiTex = new THREE.CanvasTexture(ui)
  uiTex.colorSpace = THREE.SRGBColorSpace
  uiTex.anisotropy = 8
  const uiPlane = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H), new THREE.MeshBasicMaterial({ map: uiTex, toneMapped: false }))
  uiPlane.position.z = 0.031
  // the camera feed sits in the left part of the screen, in the canvas box below
  const FEED = { x: 24, y: 84, w: 560, h: 350 }
  const feedTarget = new THREE.WebGLRenderTarget(640, 400, { samples: 4 })
  feedTarget.texture.colorSpace = THREE.SRGBColorSpace
  const feedPlane = new THREE.Mesh(
    new THREE.PlaneGeometry((FEED.w / 1024) * SCREEN_W, (FEED.h / 640) * SCREEN_H),
    new THREE.MeshBasicMaterial({ map: feedTarget.texture, toneMapped: false }),
  )
  feedPlane.position.set(((FEED.x + FEED.w / 2) / 1024 - 0.5) * SCREEN_W, (0.5 - (FEED.y + FEED.h / 2) / 640) * SCREEN_H, 0.033)
  const glare = new THREE.Mesh(
    new THREE.PlaneGeometry(SCREEN_W, SCREEN_H),
    new THREE.MeshPhysicalMaterial({ color: 0x000000, transparent: true, opacity: 0.12, roughness: 0.08, metalness: 0, clearcoat: 1 }),
  )
  glare.position.z = 0.036
  screen.add(bezel, uiPlane, feedPlane, glare)
  screen.position.y = POLE_H + SCREEN_H / 2 + 0.02
  monitor.add(pole, base, screen)
  monitor.position.set(CAM_X + 2.2, 0, -2.5)
  monitor.rotation.y = -0.33 // turned towards the viewer
  monitor.traverse((o) => o.isMesh && o.layers.set(1))
  scene.add(monitor)

  const feedCam = new THREE.PerspectiveCamera(44, FEED.w / FEED.h, 0.1, 10)
  feedCam.position.set(CAM_X, 2.15, 0)
  feedCam.up.set(0, 0, -1)
  feedCam.lookAt(CAM_X, BELT_Y, 0)
  feedCam.layers.set(0)

  // ---------------------------------------------------------------- the rejecter and the bin (step 3)
  const rejecter = new THREE.Group()
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.62, 24), alu)
  cyl.rotation.x = Math.PI / 2
  cyl.position.set(0, 0, -0.36)
  const capEnd = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.06, 24), darkMetal)
  capEnd.rotation.x = Math.PI / 2
  capEnd.position.z = -0.68
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1, 16), steel)
  rod.rotation.x = Math.PI / 2
  const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.12, 0.03), new THREE.MeshStandardMaterial({ color: 0xe8eaec, roughness: 0.5 }))
  paddle.castShadow = true
  const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.9, 0.16), steel)
  bracket.position.set(0, -0.6, -0.4)
  rejecter.add(cyl, capEnd, rod, paddle, bracket)
  rejecter.position.set(PUSH_X, BELT_Y + 0.07, -0.95)
  rejecter.traverse((o) => o.isMesh && (o.castShadow = true))
  scene.add(rejecter)
  const setPaddle = (ext) => {
    // ext 0: retracted at the far edge of the belt; 1: across the belt
    const z = ext * 1.72
    paddle.position.z = z
    rod.scale.y = Math.max(0.001, z + 0.06)
    rod.position.z = (z - 0.06) / 2
  }
  setPaddle(0)

  const binGroup = new THREE.Group()
  const binMat = new THREE.MeshStandardMaterial({ color: 0xb5241c, roughness: 0.5, metalness: 0.04 })
  const BW = 2.1 // along the belt
  const BD = 1.2
  const BH = 0.5 // back wall, on the belt side
  const FH = 0.17 // low front lip, on the viewer's side
  const BT = 0.03
  const binPart = (geo, x, y, z) => {
    const m = new THREE.Mesh(geo, binMat)
    m.position.set(x, y, z)
    m.castShadow = m.receiveShadow = true
    binGroup.add(m)
  }
  binPart(new THREE.BoxGeometry(BW, BT, BD), 0, BT / 2, 0)
  binPart(new THREE.BoxGeometry(BW, BH, BT), 0, BH / 2, -BD / 2 + BT / 2)
  binPart(new THREE.BoxGeometry(BW + 0.04, 0.035, 0.07), 0, BH, -BD / 2 + 0.03)
  binPart(new THREE.BoxGeometry(BW, FH, BT), 0, FH / 2, BD / 2 - BT / 2)
  binPart(new THREE.BoxGeometry(BW + 0.04, 0.03, 0.06), 0, FH, BD / 2 - 0.025)
  // side walls slope from the back wall down to the front lip
  const sideShape = new THREE.Shape()
  sideShape.moveTo(-BD / 2, 0)
  sideShape.lineTo(BD / 2, 0)
  sideShape.lineTo(BD / 2, FH)
  sideShape.quadraticCurveTo(-BD * 0.05, FH + 0.02, -BD / 2, BH)
  sideShape.closePath()
  const sideGeo = new THREE.ExtrudeGeometry(sideShape, { depth: BT, bevelEnabled: false, curveSegments: 10 })
  sideGeo.rotateY(-Math.PI / 2) // profile in the y-z plane, thickness along x
  binPart(sideGeo, BW / 2, 0, 0)
  binPart(sideGeo, -BW / 2 + BT, 0, 0)
  const binLabel = canvasTexture(256, 64, (g, w, h) => {
    g.fillStyle = '#f1f1f1'
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#b5241c'
    g.font = `600 40px ${fontFamily}, sans-serif`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('REJET', w / 2, h / 2 + 2)
  })
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.115), new THREE.MeshStandardMaterial({ map: binLabel, roughness: 0.6 }))
  label.position.set(0, FH * 0.48, BD / 2 + 0.003)
  binGroup.add(label)
  binGroup.position.set(PUSH_X, 0, BIN_Z)
  scene.add(binGroup)

  // ---------------------------------------------------------------- the monitor's picture
  const uiState = { verdict: null, p: 0, ms: 57, inspected: 1284, rejected: 37, flash: 0 }
  const uiCtx = ui.getContext('2d')
  function drawUI() {
    const g = uiCtx
    const W = ui.width
    const H = ui.height
    const bad = uiState.verdict === 'bad'
    const ok = uiState.verdict === 'ok'
    const col = bad ? '#ff4d4f' : ok ? '#36d07c' : '#6d8681'
    const font = (w, px) => `${w} ${px}px ${fontFamily}, sans-serif`
    g.fillStyle = '#0c1413'
    g.fillRect(0, 0, W, H)
    g.textBaseline = 'alphabetic'
    // header
    g.fillStyle = '#e8f2ef'
    g.font = font(600, 30)
    g.fillText('PackagingDefect Lab', 24, 54)
    g.fillStyle = '#86a19a'
    g.font = font(400, 26)
    g.fillText('Ligne 2 · contrôle en direct', 330, 54)
    g.fillStyle = '#3ad17f'
    g.beginPath()
    g.arc(W - 38, 45, 10, 0, Math.PI * 2)
    g.fill()
    // the feed box: the live picture is a 3D plane in front of it
    g.fillStyle = '#000'
    g.fillRect(FEED.x, FEED.y, FEED.w, FEED.h)
    // verdict
    const px = FEED.x + FEED.w + 22
    const pw = W - px - 24
    g.fillStyle = bad ? 'rgba(255,77,79,0.18)' : ok ? 'rgba(54,208,124,0.15)' : 'rgba(255,255,255,0.05)'
    g.fillRect(px, FEED.y, pw, FEED.h)
    g.fillStyle = col
    g.fillRect(px, FEED.y, 8, FEED.h)
    g.fillStyle = '#a7bbb6'
    g.font = font(400, 26)
    g.fillText('Verdict', px + 30, FEED.y + 48)
    g.fillStyle = col
    g.font = font(600, bad ? 48 : 54)
    g.fillText(bad ? 'DÉFECTUEUSE' : ok ? 'CONFORME' : 'En attente', px + 28, FEED.y + 116)
    if (uiState.verdict) {
      g.fillStyle = '#eef5f3'
      g.font = font(600, 100)
      g.fillText(`${Math.round(uiState.p * 100)} %`, px + 26, FEED.y + 238)
      g.fillStyle = '#a7bbb6'
      g.font = font(400, 26)
      g.fillText('de confiance', px + 30, FEED.y + 282)
      g.fillStyle = col
      g.font = font(600, 28)
      g.fillText(bad ? 'Plaquette écartée' : 'Plaquette validée', px + 30, FEED.y + 328)
    }
    // counters
    const cells = [
      ['Inspectées', uiState.inspected.toLocaleString('fr-FR'), '#eef5f3'],
      ['Écartées', String(uiState.rejected), '#ff6b6b'],
      ['Réponse', `${uiState.ms} ms`, '#eef5f3'],
    ]
    cells.forEach(([k, val, c], i) => {
      const x = 24 + i * 334
      g.fillStyle = '#86a19a'
      g.font = font(400, 26)
      g.fillText(k, x, 500)
      g.fillStyle = c
      g.font = font(600, 58)
      g.fillText(val, x, 570)
    })
    // a red frame while a defect is on screen
    if (bad) {
      g.strokeStyle = 'rgba(255,77,79,0.95)'
      g.lineWidth = 12
      g.strokeRect(6, 6, W - 12, H - 12)
    }
    uiTex.needsUpdate = true
  }
  // the overlay drawn on top of the feed: the dashed square of the web app
  const feedOverlay = document.createElement('canvas')
  feedOverlay.width = 640
  feedOverlay.height = 400
  {
    const g = feedOverlay.getContext('2d')
    g.strokeStyle = 'rgba(255,255,255,0.75)'
    g.lineWidth = 3
    g.setLineDash([12, 9])
    g.strokeRect(150, 30, 340, 340)
  }
  const feedOverlayTex = new THREE.CanvasTexture(feedOverlay)
  feedOverlayTex.colorSpace = THREE.SRGBColorSpace
  const feedOverlayPlane = new THREE.Mesh(feedPlane.geometry, new THREE.MeshBasicMaterial({ map: feedOverlayTex, transparent: true, toneMapped: false }))
  feedOverlayPlane.position.copy(feedPlane.position)
  feedOverlayPlane.position.z += 0.001
  feedOverlayPlane.layers.set(1)
  screen.add(feedOverlayPlane)

  // ---------------------------------------------------------------- camera
  const camera = new THREE.PerspectiveCamera(WIDE.fov, 16 / 9, 0.05, 80)
  camera.layers.enable(1)
  camera.position.copy(WIDE.pos)
  camera.lookAt(WIDE.target)

  // ---------------------------------------------------------------- state and animation
  let step = 0
  const shown = { gantry: 0, monitor: 0, rejecter: 0 } // 0..1 assembly progress
  const goal = { gantry: 0, monitor: 0, rejecter: 0 }
  let running = false
  let raf = 0
  let last = 0
  let introT = 0
  let hero = null
  let speedT = 0
  let flashT = 9
  let push = null
  const v = new THREE.Vector3()
  const fromPos = new THREE.Vector3()
  const fromTarget = new THREE.Vector3()

  function applyAssembly() {
    const g = shown.gantry
    gantry.visible = g > 0.001
    const rise = outCubic(clamp01(g / 0.45))
    for (const p of posts) p.scale.y = Math.max(0.001, rise)
    const barP = outCubic(clamp01((g - 0.3) / 0.35))
    bar.scale.set(1, 1, Math.max(0.001, barP))
    const headP = clamp01((g - 0.5) / 0.4)
    head.position.y = 2.1 + (1 - outBack(headP)) * 1.6
    head.visible = headP > 0
    cable.visible = g > 0.95
    ringMat.emissiveIntensity = g > 0.95 ? 0.6 + Math.max(0, 1 - flashT * 5) * 7 : 0

    const m = shown.monitor
    monitor.visible = m > 0.001
    pole.scale.y = Math.max(0.001, outCubic(clamp01(m / 0.4)))
    const s = outBack(clamp01((m - 0.3) / 0.5))
    screen.scale.setScalar(Math.max(0.001, s))
    screen.position.y = 0.02 + (POLE_H + SCREEN_H / 2) * Math.max(0.001, outCubic(clamp01(m / 0.4)))

    const r = shown.rejecter
    rejecter.visible = binGroup.visible = r > 0.001
    const rp = outCubic(r)
    rejecter.position.z = -0.95 - (1 - rp) * 1.2
    binGroup.scale.setScalar(Math.max(0.001, outBack(r)))
  }

  // A slow laptop renders fewer pixels rather than stutter: if frames stay longer
  // than 1/40 s, the resolution steps down (never below 0.55 of the stage size).
  let stageScale = 1
  let quality = 1
  let settleT = 0
  let sampleT = 0
  let sampleN = 0
  const applyPixelRatio = () => {
    renderer.setPixelRatio(Math.min(2, Math.max(0.6, (window.devicePixelRatio || 1) * stageScale * quality)))
    renderer.setSize(1600, 900, false)
  }
  const watchSpeed = (raw) => {
    if (settleT > 0) return void (settleT -= raw) // shaders and textures settle first
    if (raw <= 0 || raw > 2) return // a hidden tab, not a slow machine
    sampleT += raw
    sampleN += 1
    if (sampleT < 1.5) return
    if (sampleT / sampleN > 1 / 40 && quality > 0.55) {
      quality = Math.max(0.55, quality * 0.8)
      applyPixelRatio()
    }
    sampleT = sampleN = 0
  }

  function frame(now) {
    if (!running) return
    raf = requestAnimationFrame(frame)
    const raw = (now - last) / 1000 || 0
    const dt = Math.min(0.05, raw)
    last = now
    watchSpeed(raw)

    // equipment assembles at its own pace
    for (const k of ['gantry', 'monitor', 'rejecter']) {
      const rate = k === 'gantry' ? 0.75 : 0.9
      shown[k] = goal[k] > shown[k] ? Math.min(goal[k], shown[k] + dt * rate) : Math.max(goal[k], shown[k] - dt * 2.5)
    }
    flashT += dt
    applyAssembly()

    // the belt starts after the camera has pulled back a little
    speedT += dt
    const speed = SPEED * clamp01((speedT - 0.9) / 1.4)
    beltTex.offset.x -= (speed * dt) / 2.5
    for (const s of slots) {
      s.x += speed * dt
      if (s.x > X_START + SLOTS * SPACING) {
        s.x -= SLOTS * SPACING
        if (!s.pack) s.pack = spare.pop() ?? new Pack()
        s.pack.reset(nextDefect())
        if (s.pack.state !== 'belt') s.pack.state = 'belt'
      }
      const p = s.pack
      if (!p) continue
      p.group.position.x = s.x
      // inspection
      if (!p.inspected && s.x >= CAM_X) {
        p.inspected = true
        if (step >= 1 && shown.gantry > 0.95) {
          flashT = 0
          uiState.inspected += 1
          if (step >= 2) {
            p.verdict = p.defective ? 'bad' : 'ok'
            const conf = p.defective ? 0.9 + rand() * 0.08 : 0.95 + rand() * 0.04
            p.conf = conf
            p.label.innerHTML = p.defective
              ? `<b>Défectueuse</b> ${Math.round(conf * 100)} %`
              : `<b>Conforme</b> ${Math.round(conf * 100)} %`
            p.label.classList.add('on', p.defective ? 'bad' : 'ok')
            if (step >= 3) {
              uiState.verdict = p.verdict
              uiState.p = conf
              uiState.ms = 52 + Math.round(rand() * 9)
              if (p.defective) uiState.rejected += 1
              drawUI()
            }
          }
        }
      }
      // rejection
      if (step >= 3 && shown.rejecter > 0.98 && p.defective && p.verdict === 'bad' && !push && s.x >= PUSH_X) {
        push = { pack: p, t: 0, x: s.x }
        s.pack = null
        p.state = 'pushed'
      }
    }
    flash.intensity = Math.max(0, 1 - flashT * 6) * 40

    if (push) {
      push.t += dt
      const t = push.t
      const ext = t < 0.38 ? outCubic(t / 0.38) : t < 0.55 ? 1 : 1 - clamp01((t - 0.55) / 0.45)
      setPaddle(ext)
      const p = push.pack
      if (p.state === 'pushed') {
        p.group.position.x = push.x
        p.group.position.z = Math.max(0, rejecter.position.z + paddle.position.z + 0.435)
        if (p.group.position.z > 1.05) {
          p.state = 'falling'
          p.fall = 0
          p.label.classList.remove('on')
          toBin(p)
        }
      }
      if (t > 1.05) push = null
    } else {
      setPaddle(0)
    }

    for (const p of bin) {
      if (p.state === 'bin') {
        // the pile settles when the oldest pack is taken away
        p.group.position.y += (binRest(p.level) - p.group.position.y) * Math.min(1, dt * 6)
        continue
      }
      if (p.state !== 'falling') continue
      p.fall += dt
      const f = clamp01(p.fall / 0.5)
      const restY = binRest(p.level)
      p.group.position.x = push && push.pack === p ? push.x + (p.binX - push.x) * f : p.binX
      p.group.position.y = BELT_Y + (restY - BELT_Y) * f * f
      p.group.position.z = 1.05 + (BIN_Z - 0.07 - 1.05) * outCubic(f)
      p.group.rotation.x = 0.5 * Math.sin(Math.PI * f) + 0.015 * (p.level % 2 ? 1 : -1) * f
      p.group.rotation.y = p.spin * f
      if (f >= 1) p.state = 'bin'
    }

    // labels follow their pack, then fade on the way out
    for (const s of slots) {
      const p = s.pack
      if (!p || !p.label.classList.contains('on')) continue
      v.set(p.group.position.x, BELT_Y + 0.4, p.group.position.z).project(camera)
      p.label.style.transform = `translate(${((v.x + 1) / 2) * 1600}px, ${((1 - v.y) / 2) * 900}px) translate(-50%, -100%)`
      if (s.x > PUSH_X + 2.1) p.label.classList.remove('on')
    }
    if (push) {
      const p = push.pack
      if (p.label.classList.contains('on')) {
        v.set(p.group.position.x, BELT_Y + 0.4, p.group.position.z).project(camera)
        p.label.style.transform = `translate(${((v.x + 1) / 2) * 1600}px, ${((1 - v.y) / 2) * 900}px) translate(-50%, -100%)`
      }
    }

    // the camera: from the empty cavity of one pack back to the whole line
    introT += dt
    const q = inOutCubic(clamp01((introT - 1.4) / 3.4)) // hold on the empty cavity, then pull back
    if (hero && q < 1) {
      const hp = hero.group.position
      // the empty cavity sits right of centre, clear of the title
      fromPos.set(hp.x - 1.25, BELT_Y + 0.95, hp.z + 0.75)
      fromTarget.set(hp.x - 0.8, BELT_Y + 0.02, hp.z - 0.25)
      camera.position.lerpVectors(fromPos, WIDE.pos, q)
      v.lerpVectors(fromTarget, WIDE.target, q)
      camera.fov = 38 + (WIDE.fov - 38) * q
      camera.updateProjectionMatrix()
      camera.lookAt(v)
    } else if (q >= 1 && hero) {
      hero = null
      camera.position.copy(WIDE.pos)
      camera.fov = WIDE.fov
      camera.updateProjectionMatrix()
      camera.lookAt(WIDE.target)
    }

    if (shown.monitor > 0.5) {
      renderer.setRenderTarget(feedTarget)
      renderer.render(scene, feedCam)
      renderer.setRenderTarget(null)
    }
    renderer.render(scene, camera)
  }

  drawUI()
  applyAssembly()

  return {
    renderer,
    /** Starts the slide: the camera opens on a pack with one empty cavity. */
    enter({ intro = true } = {}) {
      if (intro) {
        // the pack nearest the start of the shot becomes the one from the photo: top-left cavity empty
        let best = null
        for (const s of slots) if (s.pack && (!best || Math.abs(s.x - CAM_X + 4.4) < Math.abs(best.x - CAM_X + 4.4))) best = s
        best.pack.reset(true, 0)
        hero = best.pack
        introT = 0
        speedT = 0
      } else {
        hero = null
        introT = 99
        speedT = 99
        camera.position.copy(WIDE.pos)
        camera.fov = WIDE.fov
        camera.updateProjectionMatrix()
        camera.lookAt(WIDE.target)
      }
      if (!running) {
        running = true
        settleT = 2
        sampleT = sampleN = 0
        last = performance.now()
        raf = requestAnimationFrame(frame)
      }
    },
    leave() {
      running = false
      cancelAnimationFrame(raf)
    },
    setStep(n) {
      step = n
      goal.gantry = n >= 1 ? 1 : 0
      goal.monitor = n >= 3 ? 1 : 0
      goal.rejecter = n >= 3 ? 1 : 0
      if (n < 2) for (const s of slots) s.pack && s.pack.label.classList.remove('on')
      if (n < 3) {
        uiState.verdict = null
        drawUI()
        // the rejecter is going away: put its packs out of sight
        if (push) {
          hide(push.pack)
          push = null
        }
        while (bin.length) hide(bin.shift())
      }
    },
    /** Renders at the size the stage is shown at, so the picture stays sharp. */
    resize(scale) {
      stageScale = scale
      applyPixelRatio()
    },
    /** For checks: the share of the stage resolution being rendered. */
    get quality() { return quality },
    /** Compiles the shaders ahead of time, so the first frame does not stall. */
    warm() {
      const was = [gantry.visible, monitor.visible, rejecter.visible, binGroup.visible]
      gantry.visible = monitor.visible = rejecter.visible = binGroup.visible = true
      renderer.compile(scene, camera)
      renderer.render(scene, camera)
      ;[gantry.visible, monitor.visible, rejecter.visible, binGroup.visible] = was
    },
    redrawUI: drawUI,
  }
}
