import * as THREE from 'three'
import { createCanvas, random, toTexture } from './surfaces'

// The geometry tests also run in Node, where the renderer and its canvas are absent.
export function finish(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, color = true) {
  if (typeof document === 'undefined') return null
  const [canvas, ctx] = createCanvas(w, h)
  draw(ctx)
  return toTexture(canvas, color)
}

export function brushedMetal(ctx: CanvasRenderingContext2D) {
  const { width, height } = ctx.canvas
  const rand = random(117)
  const shine = ctx.createLinearGradient(0, 0, width, height * 0.6)
  shine.addColorStop(0, '#b5ad9f')
  shine.addColorStop(0.33, '#eee9dc')
  shine.addColorStop(0.68, '#ccc5b9')
  shine.addColorStop(1, '#fffdf4')
  ctx.fillStyle = shine
  ctx.fillRect(0, 0, width, height)
  for (let i = 0; i < height * 8; i++) {
    ctx.fillStyle = rand() < 0.5 ? '#fff2' : '#241d1513'
    ctx.fillRect(width * (rand() - 0.35), Math.floor(rand() * height), rand() * width * 0.55, 0.85)
  }
}

export function pebbleGrain() {
  return finish(512, 256, ctx => {
    const rand = random(450)
    ctx.fillStyle = '#959595'
    ctx.fillRect(0, 0, 512, 256)
    for (let i = 0; i < 13800; i++) {
      const value = Math.floor(120 + rand() * 88)
      ctx.fillStyle = `rgb(${value},${value},${value})`
      ctx.beginPath()
      ctx.ellipse(rand() * 512, rand() * 256, 1 + rand() * 2, 0.8 + rand() * 1.3, rand() * Math.PI, 0, Math.PI * 2)
      ctx.fill()
    }
  })
}

// Type runs along the circular retaining ring. Keep the bottom inscription upright.
export function lensLettering() {
  return finish(512, 512, ctx => {
    ctx.translate(256, 256)
    ctx.fillStyle = '#1a1c20'
    ctx.fillRect(-256, -256, 512, 512)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (const radius of [150, 158, 166, 236, 245]) {
      ctx.beginPath()
      ctx.arc(0, 0, radius, 0, Math.PI * 2)
      ctx.lineWidth = 3
      ctx.strokeStyle = '#414246'
      ctx.stroke()
    }
    ctx.font = 'bold 24px Arial, sans-serif'
    ctx.fillStyle = '#e8e5dc'
    for (const [line, sign] of [['FUJINON ASPHERICAL LENS', 1], ['SUPER EBC   f=23mm  1:2', -1]] as const) {
      Array.from(line).forEach((char, i) => {
        ctx.save()
        ctx.rotate((i - (line.length - 1) / 2) * 0.105 * sign)
        ctx.fillText(char, 0, -sign * 203)
        ctx.restore()
      })
    }
  })
}

// Reflections on the curved front element come from the live room panorama.
// The rings behind it model the colour of the coatings and the entrance pupil.
export function lensInterior() {
  return finish(512, 512, ctx => {
    ctx.translate(256, 256)
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 256)
    const stops: [number, string][] = [
      [0, '#04070d'], [.33, '#060b11'], [.35, '#32384e'], [.385, '#0f171e'],
      [.53, '#162638'], [.58, '#305659'], [.60, '#0e212b'], [.74, '#101221'],
      [.80, '#4d3552'], [.848, '#211d2c'], [.94, '#385c60'], [1, '#080a12'],
    ]
    for (const [r, c] of stops) grad.addColorStop(r, c)
    ctx.fillStyle = grad
    ctx.fillRect(-256, -256, 512, 512)
    for (let i = 0; i < 9; i++) {
      ctx.rotate(Math.PI * 2 / 9)
      ctx.strokeStyle = '#83aecc38'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(88, -32)
      ctx.quadraticCurveTo(94, 53, 70, 116)
      ctx.stroke()
    }
    const glow = ctx.createRadialGradient(86, -128, 0, 86, -128, 144)
    glow.addColorStop(0, '#a8ffff87')
    glow.addColorStop(1, '#4a85bd00')
    ctx.fillStyle = glow
    ctx.fillRect(-256, -256, 512, 512)
  })
}

// Very close occlusion is smaller than one texel of the room's directional shadow map.
export function contactShadow(width: number, depth: number, shape: 'flat' | 'round' = 'flat') {
  const pad = 0.075
  const map = finish(256, 128, ctx => {
    if (shape === 'round') {
      ctx.scale(2, 1)
      const shade = ctx.createRadialGradient(64, 64, 4, 64, 64, 64)
      shade.addColorStop(0, '#180a02f5')
      shade.addColorStop(.48, '#180a02b5')
      shade.addColorStop(1, '#180a0200')
      ctx.fillStyle = shade
      ctx.fillRect(0, 0, 128, 128)
      return
    }
    const x = pad * 256 / (width + pad * 2)
    const y = pad * 128 / (depth + pad * 2)
    for (const blur of [13, 3]) {
      ctx.filter = `blur(${blur}px)`
      ctx.fillStyle = '#160b04a8'
      ctx.fillRect(x, y, 256 - 2 * x, 128 - 2 * y)
    }
  })
  const mat = new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0.85, depthWrite: false })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width + pad * 2, depth + pad * 2), mat)
  mesh.rotation.x = -Math.PI / 2
  mesh.raycast = () => undefined
  return mesh
}
