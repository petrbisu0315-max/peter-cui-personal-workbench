import { useEffect } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { LightingMix } from './AccentLights'

// Small linear HDR panorama. Three filters it once for the different roughness levels.
function studioPanorama() {
  const width = 256
  const height = 128
  const data = new Uint16Array(width * height * 4)
  const sky = new THREE.Color('#cbcaca')
  const floor = new THREE.Color('#76533b')
  const color = new THREE.Color()
  for (let y = 0; y < height; y++) {
    const v = y / height
    for (let x = 0; x < width; x++) {
      const u = x / width
      color.copy(floor).lerp(sky, THREE.MathUtils.smoothstep(v, 0.27, 0.77))
      // Window panes, tall softbox opposite the window and a warm ceiling strip.
      if (u > 0.415 && u < 0.585 && v > 0.42 && v < 0.77 && x % 15 > 1 && y % 23 > 1) {
        color.setRGB(9, 8.5, 7.9)
      } else if (u > 0.91 && u < 0.956 && v > 0.48 && v < 0.81) {
        color.setRGB(3.3, 3.5, 4)
      } else if (v > 0.83 && v < 0.88 && u < 0.5) {
        color.setRGB(4.8, 3.7, 2.8)
      }
      const i = (y * width + x) * 4
      data[i] = THREE.DataUtils.toHalfFloat(color.r)
      data[i + 1] = THREE.DataUtils.toHalfFloat(color.g)
      data[i + 2] = THREE.DataUtils.toHalfFloat(color.b)
      data[i + 3] = THREE.DataUtils.toHalfFloat(1)
    }
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType)
  texture.mapping = THREE.EquirectangularReflectionMapping
  texture.needsUpdate = true
  return texture
}

export function useStudioReflections(mix: LightingMix) {
  const scene = useThree((state) => state.scene)
  useEffect(() => {
    const panorama = studioPanorama()
    scene.environment = panorama
    return () => {
      scene.environment = null
      panorama.dispose()
    }
  }, [scene])
  useFrame(() => {
    scene.environmentIntensity = THREE.MathUtils.lerp(0.39, 0.13, mix.current.value)
  })
}
