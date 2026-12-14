import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { finish } from './deskFinishes'
import { createWoodTexture } from './surfaces'

export const PLINTH_WIDTH = 0.643
export const PLINTH_DEPTH = 0.158

function inscription() {
  // Separate gold mask so the metal catches light independently of the enamel.
  return finish(1024, 224, ctx => {
    ctx.textAlign = 'center'
    ctx.font = '126px Georgia, "Times New Roman", serif'
    ctx.fillStyle = '#fff'
    const text = 'PETER CUI'
    const tracking = 14
    const widths = Array.from(text, char => ctx.measureText(char).width)
    const length = widths.reduce((a, b) => a + b) + tracking * (text.length - 1)
    let x = (1024 - length) / 2
    widths.forEach((width, i) => {
      ctx.fillText(text[i], x + width / 2, 154)
      x += width + tracking
    })
    ctx.lineWidth = 2.8
    ctx.strokeStyle = '#fff'
    ctx.strokeRect(14, 14, 996, 196)
  })
}

/** Upright nameplate with a polished walnut surround and a recessed brass line. */
export function createNameplate() {
  const stand = new THREE.Group()
  stand.name = 'SLOT_IDBadge'
  const wood = new THREE.MeshStandardMaterial({
    map: typeof document === 'undefined' ? null : createWoodTexture(617, ['#1b100b', '#42251a', '#84502d'], 512, 128),
    roughness: .32,
  })
  const edge = new THREE.MeshStandardMaterial({ color: 0xe3b673, roughness: .26, metalness: .76 })
  const enamel = new THREE.MeshPhysicalMaterial({
    color: 0x171918, metalness: .28, roughness: .42, clearcoat: .34, clearcoatRoughness: .3,
  })
  const letters = new THREE.MeshStandardMaterial({
    color: 0xffdf98, map: inscription(), transparent: true, depthWrite: false, roughness: .36, metalness: .46,
    emissive: 0x563410, emissiveIntensity: .33,
  })
  letters.userData.noHover = true
  const felt = new THREE.MeshStandardMaterial({ color: 0x171313, roughness: .92 })
  const block = (w: number, h: number, d: number, r: number, mat: THREE.Material, y: number, z = 0) => {
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, r), mat)
    mesh.position.set(0, y, z)
    mesh.castShadow = true
    stand.add(mesh)
  }
  block(.621, .006, .14, .002, felt, .003)
  block(PLINTH_WIDTH, .021, PLINTH_DEPTH, .005, wood, .016)
  block(.625, .003, .143, .001, edge, .0275)
  block(.618, .01, .134, .004, wood, .033)
  block(.617, .151, .081, .008, wood, .105)
  block(.592, .129, .005, .002, edge, .106, .041)
  block(.587, .124, .004, .0018, enamel, .106, .043)
  const face = new THREE.Mesh(new THREE.PlaneGeometry(.578, .121), letters)
  face.name = 'Nameplate_Inlay'
  face.position.set(0, .106, .0455)
  stand.add(face)
  return stand
}
