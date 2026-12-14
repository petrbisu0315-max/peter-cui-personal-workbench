import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { brushedMetal, finish, lensInterior, lensLettering, pebbleGrain } from './deskFinishes'

/** Compact metal rangefinder. The origin is at the sole, +Z is the optical axis. */
export const CAMERA_NODE_NAME = 'PROP_Camera_GLB'
export const BODY_WIDTH = 0.557
export const BODY_DEPTH = 0.156
export const PRISM_TOP = 0.315
export const LENS_LENGTH = 0.078
const AXIS_Y = 0.135
const FRONT = BODY_DEPTH / 2
const TIP = FRONT + 0.011 + LENS_LENGTH

function turned(profile: [number, number][]) {
  const points = profile.map(([radius, z]) => new THREE.Vector2(radius, z))
  return new THREE.LatheGeometry(points, 64).rotateX(Math.PI / 2)
}

/** Axial flutes, with a smooth bevel at either edge. Shared geometry for both top dials. */
function knurled(radius: number, length: number, teeth: number, depth: number) {
  const profile = [
    new THREE.Vector2(radius - depth, 0), new THREE.Vector2(radius, 0.002),
    new THREE.Vector2(radius, length - 0.002), new THREE.Vector2(radius - depth, length),
  ]
  const part = new THREE.LatheGeometry(profile, teeth * 3)
  const pos = part.attributes.position
  for (let i = 0; i < pos.count; i += 12) {
    for (const j of [i + 1, i + 2]) {
      pos.setXYZ(j, pos.getX(j) * (1 - depth / radius), pos.getY(j), pos.getZ(j) * (1 - depth / radius))
    }
  }
  part.computeVertexNormals()
  return part
}

function dialMarks(exposure: boolean) {
  return finish(256, 256, ctx => {
    ctx.translate(128, 128)
    ctx.fillStyle = '#e1e2e0'
    ctx.fillRect(-128, -128, 256, 256)
    ctx.textAlign = 'center'
    ctx.font = exposure ? 'bold 26px Arial' : 'bold 17px Arial'
    const labels = exposure ? ['C', '+3', '+2', '+1', '0', '−1', '−2', '−3']
      : ['A', '4000', '2000', '1000', '500', '250', '125', '60', '30', '15', '8', '4', 'T', 'B']
    for (const label of labels) {
      ctx.fillStyle = label === 'A' ? '#bd3823' : '#191c1e'
      ctx.fillRect(-1.8, -125, 3.6, 14)
      ctx.fillText(label, 0, -84)
      ctx.rotate(Math.PI * 2 / labels.length)
    }
  })
}

// A plan-view radius wraps around the body without rounding off the thin metal seams.
function shell(width: number, depth: number, height: number, radius: number, bevel: number) {
  const shape = new THREE.Shape()
  const x = width / 2 - bevel, z = depth / 2 - bevel, r = radius - bevel
  shape.moveTo(x - r, z)
  shape.lineTo(-x + r, z)
  shape.quadraticCurveTo(-x, z, -x, z - r)
  shape.lineTo(-x, -z + r)
  shape.quadraticCurveTo(-x, -z, -x + r, -z)
  shape.lineTo(x - r, -z)
  shape.quadraticCurveTo(x, -z, x, -z + r)
  shape.lineTo(x, z - r)
  shape.quadraticCurveTo(x, z, x - r, z)
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 8,
  }).center().rotateX(-Math.PI / 2)
  const pos = geo.attributes.position
  const normal = geo.attributes.normal
  for (let i = 0; i < pos.count; i++) {
    const u = Math.abs(normal.getX(i)) > .7 ? pos.getZ(i) : pos.getX(i)
    const v = Math.abs(normal.getY(i)) > .7 ? pos.getZ(i) : pos.getY(i)
    geo.attributes.uv.setXY(i, .5 + u / width, .5 + v / Math.max(depth, height))
  }
  return geo
}

function finderTint() {
  return finish(192, 128, ctx => {
    const tint = ctx.createLinearGradient(40, 0, 124, 128)
    tint.addColorStop(0, '#0c141b')
    tint.addColorStop(.31, '#32444e')
    tint.addColorStop(.34, '#152733')
    tint.addColorStop(1, '#04090b')
    ctx.fillStyle = tint
    ctx.fillRect(0, 0, 192, 128)
    ctx.fillStyle = '#92cbc94d'
    ctx.fillRect(138, 10, 18, 38)
    ctx.fillRect(158, 10, 12, 38)
  })
}

export function createCameraModel() {
  const group = new THREE.Group()
  group.name = CAMERA_NODE_NAME
  const alloy = (color: number, metalness: number, roughness: number) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness })
  const leather = alloy(0x515156, 0.03, 0.76)
  leather.map = leather.bumpMap = pebbleGrain()
  leather.bumpScale = 0.003
  const silver = alloy(0xf2f5ff, 0.59, 0.38)
  silver.map = finish(512, 128, brushedMetal)
  const chrome = alloy(0xd1d2d1, 0.89, 0.19)
  const black = alloy(0x16171b, 0.36, 0.48)
  const gunmetal = alloy(0x3a3d42, 0.73, 0.31)
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x122832, metalness: 0.22, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.06,
  })
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, name: string, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, mat)
    mesh.name = name
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    group.add(mesh)
    return mesh
  }
  const box = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 2, r)
  // Silver X100VI-style shoulders, leather wrap and shallow front grip.
  add(shell(BODY_WIDTH, BODY_DEPTH, .013, .039, .002), silver, 'CAMERA_BasePlate', 0, .0065, 0)
  add(shell(.556, BODY_DEPTH, .203, .039, .002), leather, 'CAMERA_Body', 0, .114, 0)
  add(shell(BODY_WIDTH, BODY_DEPTH, .081, .039, .002), silver, 'CAMERA_TopDeck', 0, .255, 0)
  add(box(.086, .201, .048, .021), leather, 'CAMERA_Grip', -.225, .114, FRONT - .007)
  add(box(.305, .168, .009, .004), black, 'CAMERA_ScreenFrame', .04, .119, -FRONT)
  add(box(.293, .156, .003, .001), glass, 'CAMERA_Screen', .04, .119, -FRONT - .005)
  add(box(.084, .012, .081, .003), gunmetal, 'CAMERA_Shoe', .029, .301, -.028)
  for (const side of [-1, 1]) {
    add(box(.013, .011, .083, .002), chrome, 'CAMERA_Rail', .029 + side * .034, .311, -.028)
    add(new THREE.CylinderGeometry(.012, .012, .014, 24), chrome, 'CAMERA_Lug', side * .281, .229, -.016).rotation.z = Math.PI / 2
    add(new THREE.CircleGeometry(.003, 16), black, 'CAMERA_Mic', .03 + side * .082, .266, FRONT + .0005)
  }
  const frontButton = (x: number, y: number, r: number, z: number, mat: THREE.Material) => {
    const disc = new THREE.CylinderGeometry(r * .94, r, .006, 36)
    add(disc, mat, 'CAMERA_Control', x, y, FRONT + z).rotation.x = Math.PI / 2
  }
  // Optical finder, central ribbed flash and AF-assist lamp.
  add(box(.104, .072, .012, .005), black, 'CAMERA_FinderBezel', .187, .254, FRONT)
  add(box(.094, .061, .008, .004), gunmetal, 'CAMERA_FinderWell', .187, .254, FRONT + .004)
  const tint = new THREE.MeshPhysicalMaterial({ map: finderTint(), roughness: .12, clearcoat: 1 })
  add(box(.083, .052, .005, .002), tint, 'CAMERA_Finder', .187, .254, FRONT + .007)
  const diffuser = finish(256, 64, ctx => {
    ctx.fillStyle = '#edece1'
    ctx.fillRect(0, 0, 256, 64)
    ctx.fillStyle = '#858780'
    for (let i = 0; i < 256; i += 6) ctx.fillRect(i, 0, 2, 64)
    ctx.fillRect(0, 30, 256, 2)
  })
  add(box(.073, .024, .004, .002), gunmetal, 'CAMERA_FlashTrim', .03, .272, FRONT)
  add(box(.068, .018, .003, .001), new THREE.MeshStandardMaterial({ map: diffuser, roughness: .23 }), 'CAMERA_Flash', .03, .272, FRONT + .002)
  frontButton(-.078, .266, .012, .001, gunmetal)
  frontButton(-.078, .266, .009, .004, glass)

  // Hybrid finder switch, front command dial and focus selector on the side.
  frontButton(-.138, .231, .024, .002, black)
  frontButton(-.138, .231, .020, .007, silver)
  frontButton(-.138, .231, .014, .012, chrome)
  add(box(.013, .043, .011, .004), black, 'CAMERA_Selector', -.131, .262, FRONT + .006).rotation.z = -.24
  add(box(.065, .019, .006, .003), black, 'CAMERA_DialSlot', -.211, .25, FRONT)
  add(knurled(.036, .014, 44, .002), silver, 'CAMERA_CommandDial', -.211, .243, FRONT - .023)
  add(box(.006, .063, .024, .003), gunmetal, 'CAMERA_FocusSlot', .277, .143, -.008)
  add(box(.013, .025, .025, .005), black, 'CAMERA_FocusMode', .28, .143, -.008)

  // The two milled dials occupy the shutter side, leaving the opposite shoulder for the model engraving.
  const label = finish(512, 188, ctx => {
    ctx.fillStyle = '#18191c'
    ctx.textAlign = 'center'
    ctx.font = 'bold 76px Arial, sans-serif'
    ctx.fillText('FUJIFILM', 256, 79)
    ctx.font = '54px Arial, sans-serif'
    ctx.fillText('X100VI', 256, 154)
  })
  const print = new THREE.MeshStandardMaterial({ map: label, alphaTest: .3, roughness: .65 })
  const engraving = add(new THREE.PlaneGeometry(.163, .06), print, 'CAMERA_Engraving', .171, .296, 0)
  engraving.rotation.x = -Math.PI / 2
  engraving.castShadow = false
  for (const exposure of [true, false]) {
    const x = exposure ? -.213 : -.082
    const z = exposure ? -.034 : -.015
    const radius = exposure ? .042 : .054
    const height = exposure ? .018 : .023
    const marks = new THREE.MeshStandardMaterial({ map: dialMarks(exposure), metalness: .42, roughness: .43 })
    add(new THREE.CylinderGeometry(radius, radius, .004, 48), black, 'CAMERA_DialBase', x, .296, z)
    add(knurled(radius, height, 60, .002), silver, 'CAMERA_Dial', x, .298, z)
    add(new THREE.CircleGeometry(radius - .0018, 64), marks, 'CAMERA_Speeds', x, .298 + height, z).rotation.x = -Math.PI / 2
    if (!exposure) add(new THREE.CylinderGeometry(.021, .022, .002, 24), chrome, 'CAMERA_DialLock', x, .321, z)
  }
  add(new THREE.CylinderGeometry(.026, .028, .011, 32), gunmetal, 'CAMERA_ShutterCollar', -.179, .3, .041)
  add(new THREE.CylinderGeometry(.02, .021, .01, 32), silver, 'CAMERA_ShutterButton', -.179, .31, .041)
  add(new THREE.CylinderGeometry(.006, .006, .002, 24), black, 'CAMERA_Thread', -.179, .315, .041)
  add(new THREE.CylinderGeometry(.011, .012, .005, 24), silver, 'CAMERA_Fn', -.231, .297, .042)

  // Slim fixed prime with projecting aperture tabs and a short ribbed silver focus ring.
  const lens = (geometry: THREE.BufferGeometry, mat: THREE.Material, name: string, z: number) =>
    add(geometry, mat, 'CAMERA_' + name, 0, AXIS_Y, z)
  lens(turned([[.116, -.018], [.126, -.003], [.126, .004], [.123, .008], [.111, .008]]), chrome, 'Mount', FRONT)
  lens(turned([[.114, 0], [.122, .002], [.122, .022], [.118, .025], [.118, .049], [.115, .053],
    [.115, .072], [.111, .079], [.107, .079], [.105, .073], [.104, .072], [.069, .072],
    [.069, .048]]), silver, 'Barrel', FRONT + .006)
  lens(knurled(.121, .024, 96, .003).rotateX(Math.PI / 2), silver, 'FocusRing', FRONT + .032)
  for (const side of [-1, 1]) {
    add(box(.016, .048, .019, .004), silver, 'CAMERA_ApertureTab', side * .124, AXIS_Y, FRONT + .019)
  }
  for (const [z, r] of [[.029, .12], [.057, .119], [.075, .116]]) {
    lens(turned([[r - .006, 0], [r, .0005], [r, .002], [r - .006, .0025]]), gunmetal, 'Groove', FRONT + z)
  }
  lens(turned([[.104, -.012], [.107, -.004], [.106, 0], [.102, 0], [.102, -.009]]), chrome, 'FilterRim', TIP)
  const letters = new THREE.MeshStandardMaterial({ map: lensLettering(), roughness: .49 })
  const ring = new THREE.RingGeometry(.058, .103, 72)
  const uv = ring.attributes.uv
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, .5 + ring.attributes.position.getX(i) / .206, .5 + ring.attributes.position.getY(i) / .206)
  }
  lens(ring, letters, 'Retainer', TIP - .009).castShadow = false
  lens(turned([[.07, -.018], [.07, -.003], [.058, 0], [.052, 0], [.047, -.005], [.047, -.023]]), black, 'Lens', TIP - .009)
  const coating = new THREE.MeshPhysicalMaterial({
    map: lensInterior(), roughness: .073, metalness: .12, clearcoat: 1, clearcoatRoughness: .047,
    specularColor: 0xa8cdff, envMapIntensity: 1.8,
  })
  coating.userData.noHover = true
  // Concentric subdivisions let the studio window move across the curved glass while orbiting.
  const dome = new THREE.RingGeometry(0, .065, 64, 12)
  const vertices = dome.attributes.position
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), y = vertices.getY(i)
    vertices.setZ(i, .018 * (1 - (x*x + y*y) / (.065 * .065)))
    dome.attributes.uv.setXY(i, .5 + x / .13, .5 + y / .13)
  }
  dome.computeVertexNormals()
  lens(dome, coating, 'LensGlass', TIP - .031).scale.set(.74, .74, .8)

  // Batch the small fittings that share a finish. Retain the named reference surfaces.
  for (const mat of [silver, chrome, black, gunmetal, glass]) {
    const parts = group.children.filter((part): part is THREE.Mesh =>
      part instanceof THREE.Mesh && part.material === mat && !/^CAMERA_(BasePlate|TopDeck|Lens)$/.test(part.name))
    if (parts.length < 2) continue
    const geometries = parts.map(part => {
      part.updateMatrix()
      const geo = part.geometry.applyMatrix4(part.matrix)
      if (!geo.index) return geo
      const flat = geo.toNonIndexed()
      geo.dispose()
      return flat
    })
    const merged = mergeGeometries(geometries)!
    group.remove(...parts)
    geometries.forEach(geo => geo.dispose())
    add(merged, mat, 'CAMERA_Fittings', 0, 0, 0)
  }
  return group
}
