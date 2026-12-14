export const ROOM_MODEL_URL = '/models/atelier-1c70aba1a3.glb'
export const ROOM_PROPS_URL = '/models/peter-interaction-props.glb'

let preloaded = false

export function preloadRoomModels() {
  if (preloaded) return
  preloaded = true
  for (const href of [ROOM_MODEL_URL, ROOM_PROPS_URL, '/draco/draco_wasm_wrapper.js', '/draco/draco_decoder.wasm']) {
    const hint = document.createElement('link')
    hint.rel = 'preload'
    hint.as = 'fetch'
    hint.crossOrigin = 'anonymous'
    hint.href = href
    document.head.append(hint)
  }
}
