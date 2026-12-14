import * as THREE from 'three'
import { createCanvas, toTexture } from './surfaces'
import { paintBall } from './ballTexture'
export { channelDistance } from './ballTexture'

/**
 * Composite-leather basketball: eight panels split by two great-circle channels and two curved
 * channels, a pebbled surface and a stamped panel mark.
 *
 * Replaces the scanned ball, which only had a blurred 2K atlas. Channels are located per pixel
 * from the sphere direction, so they stay continuous across the texture seam and the poles.
 */

export const BASKETBALL_NODE_NAME = 'SPORT_Basketball'
/** Centre and radius of the scanned ball, in room coordinates. */
export const BASKETBALL_CENTER: [number, number, number] = [6.2975, 0.617, -0.818]
export const BASKETBALL_RADIUS = 0.341

export function createBasketball() {
  const group = new THREE.Group()
  group.name = BASKETBALL_NODE_NAME
  const geometry = new THREE.SphereGeometry(BASKETBALL_RADIUS, 96, 64)
  const material = new THREE.MeshStandardMaterial({ color: 0xc4581f, roughness: 0.66, metalness: 0 })
  material.name = 'Basketball composite leather'
  let worker: Worker | undefined
  if (typeof document !== 'undefined') {
    const [colorCanvas, color] = createCanvas(1, 1)
    const [bumpCanvas, bump] = createCanvas(1, 1)
    color.fillStyle = '#c4581f'
    color.fillRect(0,0,1,1)
    const map = toTexture(colorCanvas,true)
    const bumpMap = toTexture(bumpCanvas,false)
    const apply = ({colorImage,bumpImage}: ReturnType<typeof paintBall>) => {
      worker?.terminate()
      for (const [canvas,ctx,data,texture] of [[colorCanvas,color,colorImage,map],[bumpCanvas,bump,bumpImage,bumpMap]] as const) {
        canvas.width = data.width
        canvas.height = data.height
        ctx.putImageData(data,0,0)
        texture.dispose()
        texture.needsUpdate = true
      }
    }
    try {
      if (typeof OffscreenCanvas === 'undefined') throw Error()
      worker = new Worker(new URL('./ball.worker.ts', import.meta.url), {type:'module'})
      worker.onmessage = event => apply(event.data)
      worker.onerror = () => apply(paintBall())
    } catch { apply(paintBall()) }
    material.map = map
    material.bumpMap = bumpMap
    material.bumpScale = 1.6
    material.color.set(0xffffff)
  }
  const ball = new THREE.Mesh(geometry, material)
  ball.name = 'SPORT_Basketball_Ball'
  ball.castShadow = true
  ball.receiveShadow = true
  // Turned so a curved channel and the panel mark face the room rather than the wall.
  ball.rotation.set(0.35, -0.1, 0.18)
  group.add(ball)
  group.position.set(...BASKETBALL_CENTER)
  group.userData.dispose = () => {
    worker?.terminate()
    geometry.dispose()
    material.map?.dispose()
    material.bumpMap?.dispose()
    material.dispose()
  }
  return group
}
