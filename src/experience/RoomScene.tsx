import { Component, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { Canvas, createPortal, type ThreeEvent, useFrame, useThree } from '@react-three/fiber'
import { Html, OrbitControls, useGLTF } from '@react-three/drei'
import gsap from 'gsap'
import * as THREE from 'three'
import type { ActiveHotspot } from '../interactionState'
import type { LightingMode } from '../lighting'
import type { HotspotId } from '../types/content'
import type { BackgroundThemeId } from '../themes'
import { BACKGROUND_THEMES } from '../themes'
import { AccentLights, type LightingMix, lightsOn } from './AccentLights'
import { EnvironmentBackground } from './EnvironmentBackground'
import { useReducedMotion } from '../useReducedMotion'
import { hotspotFromObjectName, hotspotMeta } from './hotspots'
import { RoomDecor } from './RoomDecor'
import { createGlowTexture } from './surfaces'
import { useStudioReflections } from './studioReflections'
import { planDeskPapers } from './deskLayout'
import { LaptopScreen } from './LaptopScreen'
import { BODY_DEPTH, BODY_WIDTH, createCameraModel } from './cameraModel'
import { createNameplate, PLINTH_DEPTH, PLINTH_WIDTH } from './nameplateModel'
import { contactShadow } from './deskFinishes'
import { createSportsRack } from './sportsRackModel'
import { createBasketball } from './basketballModel'
import { createBookcase } from './bookcaseModel'
import { mountOnSwivel, spinChair } from './chairSpin'
import { overviewFor } from './overviewCamera'
import { createLaptopModel, SCREEN_CENTER, SCREEN_HEIGHT, SCREEN_NORMAL, SCREEN_WIDTH } from './laptopModel'
import resumeDocument from '../data/resume.json'
import { ROOM_MODEL_URL, ROOM_PROPS_URL } from './roomAssets'
import { LIKED_SONGS_LABEL } from './playlistLink'
import { createChristmasTree } from './christmasTree'

type SceneProps = {
  entered: boolean
  active: ActiveHotspot | null
  lighting: LightingMode
  theme: BackgroundThemeId
  onSelect: (id: HotspotId, point: THREE.Vector3) => void
  onToggleLamp: () => void
  onFocusComplete: (id: HotspotId) => void
  screenOn: boolean
  onCloseScreen: () => void
  onReady: () => void
  onError: () => void
  onOpenPlaylist: () => void
  obscured: boolean
  software: boolean
}

/** The laptop display in scene space, used to frame the camera square-on to it. */
type ScreenFrame = { center: THREE.Vector3; normal: THREE.Vector3; width: number; height: number }

type SceneTarget =
  | { kind: 'hotspot'; id: HotspotId; root: THREE.Object3D }
  | { kind: 'lamp'; root: THREE.Object3D }
  | { kind: 'chair'; root: THREE.Object3D }
  | { kind: 'playlist'; root: THREE.Object3D }

type LampRig = { head: THREE.Vector3; target: THREE.Vector3; height: number }

const DESK_LAMP_PATTERN = /PROP_DeskLamp/i
const LAMP_PATTERN = /PROP_DeskLamp|ACCENT_FloorLamp/i
const CHAIR_PATTERN = /PROP_OfficeChair_GLB/i

/**
 * The room's framing box as it was measured from the scanned export (wall and floor included;
 * the rotated wardrobe's loose box set +x). The scale and offset that fit the room to the view
 * derive from it, so it is fixed rather than re-measured from props that have since changed.
 */
const ROOM_EXTENT = new THREE.Box3(new THREE.Vector3(-6.838117, -0.16, -4.9), new THREE.Vector3(7.006467, 5.550305, 3.299658))

// The résumé prop in the props GLB is a flat mockup: a paper base plus printed header,
// rules and an accent bar. Those printed parts are replaced by a page of the real PDF.
const RESUME_MOCKUP_PATTERN = /^(Resume_Header|Resume_Line_\d|Resume_Accent)$/i
const RESUME_SLOT_NAME = 'SLOT_Resume'
const RESUME_PAGE_NAME = 'Resume_PaperPage'
// Resume_Base is 0.025 thick, so its upper face sits at +0.0125 in the slot's own frame.
const RESUME_PAGE_LIFT = 0.0135
// Page size on the desk. The texture is 685x969, so these keep its aspect ratio.
const RESUME_PAGE_WIDTH = 0.38
const RESUME_PAGE_DEPTH = 0.54
// A page lying on a desk is read from the chair, so its top edge points at the wall.
const RESUME_PAGE_UPRIGHT = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(0, 1, 0),
  ),
)

// The desk props were modelled separately from the desk and sat 6-8 cm above its surface,
// with the résumé also hanging past the right edge. Everything on the desktop is therefore
// seated against the desk's own measured footprint rather than trusted coordinates.
const DESK_NODE_NAME = 'PROP_Desk_GLB'
const LAPTOP_POSITION: [number, number, number] = [-0.1507, 1.7602, -0.6813]
const DESK_PROPS_PATTERN = /^(PROP_Document|SLOT_Resume)/i
// Used only if the desk mesh is missing, which would mean a different room model.
const DESK_SURFACE_FALLBACK_Y = 1.76
const DESK_AREA_FALLBACK = { minX: -2.955, maxX: 1.897, minZ: -1.47, maxZ: 0.044 }
/** Quarter turn so a paper stack's long side runs away from the chair instead of across it. */
const PORTRAIT_TURN = Math.PI / 2
const focusSettings: Record<HotspotId, { distance: number; yOffset: number }> = {
  resume: { distance: 1.82, yOffset: 0.24 },
  experience: { distance: 1.92, yOffset: 0.26 },
  research: { distance: 1.76, yOffset: 0.12 },
  projects: { distance: 1.68, yOffset: 0.12 },
  photos: { distance: 1.92, yOffset: 0.16 },
  books: { distance: 2.08, yOffset: 0.15 },
  movies: { distance: 2.38, yOffset: 0.14 },
  whiteboard: { distance: 2.52, yOffset: 0.12 },
  gallery: { distance: 1.92, yOffset: 0.16 },
}

function ReportFirstFrame({ onReady }: { onReady: () => void }) {
  const phase = useRef<'cold' | 'compiling' | 'ready' | 'drawn'>('cold')
  useFrame(({ gl, scene, camera, invalidate }) => {
    if (phase.current === 'cold') {
      phase.current = 'compiling'
      const resume = () => { phase.current = 'ready'; invalidate() }
      // Queue every material before reading any shader results, keeping input responsive.
      void gl.compileAsync(scene, camera).then(resume, resume)
      return
    }
    if (phase.current === 'compiling') return
    gl.render(scene, camera)
    if (phase.current === 'drawn') return
    phase.current = 'drawn'
    queueMicrotask(() => {
      performance.mark('room-first-frame')
      onReady()
    })
  }, 1)
  return null
}

class SceneErrorBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('3D scene failed', error, info)
    this.props.onError()
  }
  render() {
    if (this.state.failed) {
      return null
    }
    return this.props.children
  }
}

function findTarget(object: THREE.Object3D): SceneTarget | null {
  let current: THREE.Object3D | null = object
  while (current) {
    const id = hotspotFromObjectName(current.name)
    if (id) return { kind: 'hotspot', id, root: current }
    if (LAMP_PATTERN.test(current.name)) return { kind: 'lamp', root: current }
    if (CHAIR_PATTERN.test(current.name)) return { kind: 'chair', root: current }
    if (current.name === 'Studio_HiFi') return { kind: 'playlist', root: current }
    current = current.parent
  }
  return null
}

/** Bounds of the meshes that are actually drawn, so hidden stand-ins never skew a measurement. */
function visibleBounds(nodes: THREE.Object3D[]) {
  const box = new THREE.Box3()
  const mesh = new THREE.Box3()
  for (const node of nodes) {
    node.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || !object.visible || !object.geometry) return
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox()
      const local = object.geometry.boundingBox
      if (!local) return
      box.union(mesh.copy(local).applyMatrix4(object.matrixWorld))
    })
  }
  return box
}

/** Desk-lying size of a group of meshes: X across the desk, Z away from the chair. */
function footprintOf(nodes: THREE.Object3D[]) {
  const size = visibleBounds(nodes).getSize(new THREE.Vector3())
  return { widthX: size.x, depthZ: size.z }
}

/** Turns props about their own centre so several meshes can then be moved as one item. */
function turnProps(nodes: THREE.Object3D[], angle: number) {
  const parent = nodes[0]?.parent
  const before = visibleBounds(nodes)
  if (!parent || before.isEmpty()) return null
  const pivot = new THREE.Group()
  pivot.name = `${nodes[0].name}_seat`
  const centre = before.getCenter(new THREE.Vector3())
  pivot.position.set(centre.x, 0, centre.z)
  parent.add(pivot)
  for (const node of nodes) pivot.attach(node)
  pivot.rotation.y = angle
  pivot.updateMatrixWorld(true)
  return pivot
}

/** Drops the props onto the desktop and slides them to the target spot. */
function seatProps(
  nodes: THREE.Object3D[],
  pivot: THREE.Group,
  target: { leftX?: number; centerZ?: number; surfaceY: number },
) {
  const box = visibleBounds(nodes)
  if (box.isEmpty()) return box
  pivot.position.x += (target.leftX ?? box.min.x) - box.min.x
  pivot.position.y += target.surfaceY - box.min.y
  const centreZ = (box.min.z + box.max.z) / 2
  pivot.position.z += (target.centerZ ?? centreZ) - centreZ
  pivot.updateMatrixWorld(true)
  return visibleBounds(nodes)
}

function findTargetInEvent(event: Pick<ThreeEvent<PointerEvent>, 'intersections' | 'object'>) {
  for (const intersection of event.intersections) {
    const target = findTarget(intersection.object)
    if (target) return target
  }
  return findTarget(event.object)
}

function targetKey(target: SceneTarget) {
  return target.kind === 'hotspot' ? target.id : target.kind
}

// The lamp is a single mesh, so the shade is located from the top slice of its decoded vertices.
function measureLamp(room: THREE.Object3D, scale: number, offset: THREE.Vector3): LampRig | null {
  let lamp: THREE.Mesh | null = null
  room.traverse((object) => {
    if (!lamp && object instanceof THREE.Mesh && DESK_LAMP_PATTERN.test(object.name)) lamp = object
  })
  if (!lamp) return null
  const mesh: THREE.Mesh = lamp
  room.updateMatrixWorld(true)
  const positions = mesh.geometry.getAttribute('position')
  if (!positions) return null
  mesh.geometry.computeBoundingBox()
  const box = mesh.geometry.boundingBox!
  const threshold = box.min.y + (box.max.y - box.min.y) * 0.78
  const sum = new THREE.Vector3()
  const vertex = new THREE.Vector3()
  let count = 0
  for (let index = 0; index < positions.count; index += 1) {
    vertex.fromBufferAttribute(positions, index)
    if (vertex.y < threshold) continue
    sum.add(vertex)
    count += 1
  }
  if (!count) return null
  const toScene = (point: THREE.Vector3) => mesh.localToWorld(point).multiplyScalar(scale).add(offset)
  const worldBox = new THREE.Box3().setFromObject(mesh)
  const height = (worldBox.max.y - worldBox.min.y) * scale
  const head = toScene(sum.divideScalar(count))
  head.y -= height * 0.08
  const base = toScene(new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2))
  const target = new THREE.Vector3(head.x, base.y, head.z)
  return { head, target, height }
}

function setHovered(root: THREE.Object3D, hovered: boolean) {
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return
    const materials = Array.isArray(child.material) ? child.material : [child.material]
    materials.forEach((material) => {
      if (!(material instanceof THREE.MeshStandardMaterial) || material.userData.noHover) return
      const store = material.userData as { hoverColor?: number; hoverIntensity?: number }
      if (hovered) {
        if (store.hoverColor === undefined) store.hoverColor = material.emissive.getHex()
        if (store.hoverIntensity === undefined) store.hoverIntensity = material.emissiveIntensity
        material.emissive.setHex(0x7b3f2b)
        material.emissiveIntensity = 0.42
      } else {
        material.emissive.setHex(store.hoverColor ?? 0)
        material.emissiveIntensity = store.hoverIntensity ?? 1
      }
      material.needsUpdate = true
    })
  })
}

function RoomModel({ lighting, theme, mix, interactive, screenOn, onSelect, onToggleLamp, onCloseScreen, onOpenPlaylist, onScreenMeasured }: Pick<SceneProps, 'lighting' | 'theme' | 'screenOn' | 'onSelect' | 'onToggleLamp' | 'onCloseScreen' | 'onOpenPlaylist'> & {
  mix: LightingMix
  interactive: boolean
  onScreenMeasured: (frame: ScreenFrame | null) => void
}) {
  const main = useGLTF(ROOM_MODEL_URL, '/draco/')
  const props = useGLTF(ROOM_PROPS_URL, '/draco/')
  const [hovered, setHoveredState] = useState<SceneTarget | null>(null)
  const pressStart = useRef<{ x: number; y: number; key: string; pointerId: number } | null>(null)

  const prepared = useMemo(() => {
    const room = main.scene.clone(true)
    room.getObjectByName('Studio_Ficus')?.removeFromParent()
    room.add(createChristmasTree())
    // Move the entire arm and cable before measuring the shade, so the light follows it.
    const deskLamp = room.getObjectByName('PROP_DeskLamp_GLB')
    if (deskLamp) {
      deskLamp.position.x -= .185
      deskLamp.position.z -= .48
    }
    const interactionProps = props.scene.clone(true)
    interactionProps.getObjectByName('SLOT_IDBadge')?.removeFromParent()
    ;[room, interactionProps].forEach((scene) => {
      scene.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return
        object.castShadow = true
        object.receiveShadow = true
        if (object.name.startsWith('Interior_') || object.parent?.name.startsWith('Interior_')) {
          object.castShadow = false
          object.raycast = () => undefined
          if (object.material.map) object.material.map.anisotropy = 8
        }
        // Keep the blank paper base, drop the printed mockup that the real page replaces.
        if (RESUME_MOCKUP_PATTERN.test(object.name)) {
          object.visible = false
          object.raycast = () => undefined
        }
        if (Array.isArray(object.material)) object.material = object.material.map((material) => material.clone())
        else object.material = object.material.clone()
        if (object === deskLamp && object.material instanceof THREE.MeshStandardMaterial) {
          object.material.roughnessMap = null
          object.material.roughness = .32
          object.material.metalness = .78
        }
      })
    })
    const desk = interactionProps.getObjectByName(DESK_NODE_NAME) ?? room.getObjectByName(DESK_NODE_NAME)
    // The laptop is modelled in code rather than scanned, so its edges are true straight lines.
    // It keeps the old node name, so hotspots and desk layout resolve to it unchanged.
    const laptop = createLaptopModel()
    laptop.position.set(...LAPTOP_POSITION)
    room.add(laptop)
    // Likewise the camera, which keeps its node name for the photos hotspot.
    const camera = createCameraModel()
    camera.position.set(-1.951, 0, -.49)
    camera.rotation.y = -0.115
    room.add(camera)
    // The bookcase and the sports corner are modelled in code too, for sharp spines and jerseys.
    room.add(createBookcase(), createSportsRack(), createBasketball())
    // The chair turns about its swivel, so it is mounted on a pivot at the centre of its base.
    const chairMesh = room.getObjectByName('PROP_OfficeChair_GLB')
    const chairSwivel = chairMesh instanceof THREE.Mesh ? mountOnSwivel(chairMesh) : null
    // Measuring happens before the scene is in a rendered graph, so world matrices have to
    // be brought up to date by hand or every bound would read as identity.
    room.updateMatrixWorld(true)
    interactionProps.updateMatrixWorld(true)
    const deskBox = desk ? visibleBounds([desk]) : null
    const laptopBox = laptop ? visibleBounds([laptop]) : null
    const surfaceY = deskBox && !deskBox.isEmpty() ? deskBox.max.y : DESK_SURFACE_FALLBACK_Y
    const deskArea = deskBox && !deskBox.isEmpty()
      ? { minX: deskBox.min.x, maxX: deskBox.max.x, minZ: deskBox.min.z, maxZ: deskBox.max.z }
      : DESK_AREA_FALLBACK

    camera.position.y = surfaceY
    const lensShade = contactShadow(0.195, 0.094, 'round')
    lensShade.material.opacity = 0.59
    lensShade.position.set(0, 0.0012, 0.113)
    camera.add(lensShade)
    const nameplate = createNameplate()
    // The long bottom edge runs parallel to the front edge of the desk.
    nameplate.position.set(-1.193, surfaceY, -.152)
    room.add(nameplate)
    for (const [prop, width, depth] of [[camera, BODY_WIDTH, BODY_DEPTH], [nameplate, PLINTH_WIDTH, PLINTH_DEPTH]] as const) {
      const shadow = contactShadow(width, depth)
      shadow.position.copy(prop.position)
      shadow.position.y += 0.001
      shadow.rotateZ(prop.rotation.y)
      room.add(shadow)
    }
    // Gather the papers across both source models.
    const deskProps: THREE.Object3D[] = []
    ;[interactionProps, room].forEach((scene) => {
      scene.traverse((object) => {
        if (DESK_PROPS_PATTERN.test(object.name) && !deskProps.includes(object)) deskProps.push(object)
      })
    })

    const researchStack = deskProps.filter((node) => /^PROP_Document/i.test(node.name))
    const resumeSlot = deskProps.find((node) => node.name === RESUME_SLOT_NAME)

    // Both papers are turned to portrait before measuring, because the footprint they have
    // after turning is what has to fit side by side on the desk.
    const researchPivot = researchStack.length ? turnProps(researchStack, PORTRAIT_TURN) : null
    const resumePivot = resumeSlot ? turnProps([resumeSlot], PORTRAIT_TURN) : null

    if (researchPivot && resumePivot && resumeSlot) {
      const plan = planDeskPapers(
        deskArea,
        laptopBox && !laptopBox.isEmpty() ? laptopBox.max.x : deskArea.minX,
        footprintOf(researchStack),
        footprintOf([resumeSlot]),
      )
      seatProps(researchStack, researchPivot, {
        leftX: plan.research.leftX,
        centerZ: plan.research.centerZ,
        surfaceY,
      })
      seatProps([resumeSlot], resumePivot, {
        leftX: plan.resume.leftX,
        centerZ: plan.resume.centerZ,
        surfaceY,
      })
    } else if (researchPivot) {
      seatProps(researchStack, researchPivot, { surfaceY })
    }

    if (resumeSlot) {
      const paper = new THREE.Mesh(
        new THREE.PlaneGeometry(RESUME_PAGE_WIDTH, RESUME_PAGE_DEPTH),
        new THREE.MeshStandardMaterial({ color: '#f5f1e9', roughness: 0.94, metalness: 0 }),
      )
      paper.name = RESUME_PAGE_NAME
      // The slot is turned to portrait, so the page's upright orientation is expressed in
      // the slot's own frame; otherwise the page would read sideways on the desk.
      const slotRotation = new THREE.Quaternion()
      resumeSlot.getWorldQuaternion(slotRotation)
      paper.quaternion.copy(slotRotation).invert().multiply(RESUME_PAGE_UPRIGHT)
      paper.position.set(0, RESUME_PAGE_LIFT, 0)
      paper.castShadow = false
      paper.receiveShadow = false
      resumeSlot.add(paper)
    }
    // Framed on the original export's extent, so replacing scanned props with modelled ones
    // (whose bounds differ by a few millimetres) never rescales or shifts the room.
    const roomBounds = ROOM_EXTENT
    const size = roomBounds.getSize(new THREE.Vector3())
    const center = roomBounds.getCenter(new THREE.Vector3())
    const scale = 7.5 / Math.max(size.x, size.y, size.z)
    const position = new THREE.Vector3(-center.x * scale, -center.y * scale + 0.05, -center.z * scale)
    const laptopScale = laptop ? laptop.matrixWorld.getMaxScaleOnAxis() * scale : 0
    const screen: ScreenFrame | null = laptop
      ? {
          center: SCREEN_CENTER.clone().applyMatrix4(laptop.matrixWorld).multiplyScalar(scale).add(position),
          normal: SCREEN_NORMAL.clone().transformDirection(laptop.matrixWorld),
          width: SCREEN_WIDTH * laptopScale,
          height: SCREEN_HEIGHT * laptopScale,
        }
      : null
    return {
      room,
      interior: room.children.filter((child) => child.name.startsWith('Interior_')),
      interactionProps,
      scale,
      position,
      laptop,
      chairSwivel,
      screen,
      lamp: measureLamp(room, scale, position),
    }
  }, [main.scene, props.scene])

  useEffect(() => {
    const page = prepared.interactionProps.getObjectByName(RESUME_PAGE_NAME) ?? prepared.room.getObjectByName(RESUME_PAGE_NAME)
    if (!(page instanceof THREE.Mesh) || !(page.material instanceof THREE.MeshStandardMaterial)) return
    const material = page.material
    let cancelled = false
    const texture = new THREE.TextureLoader().load(resumeDocument.paperImage, (loaded) => {
      if (cancelled) return
      loaded.colorSpace = THREE.SRGBColorSpace
      loaded.anisotropy = 8
      material.color.set('#ffffff')
      material.map = loaded
      material.needsUpdate = true
    }, undefined, () => {
      // The paper remains visible even if its print texture fails to download.
    })
    return () => {
      cancelled = true
      material.map = null
      texture.dispose()
    }
  }, [prepared])

  // Cut away the walls when orbiting behind them. The floor doubles as an outdoor deck.
  const chairAngle = useRef<number | undefined>(undefined)
  useFrame(({ camera, gl }) => {
    const wallZ = prepared.position.z - 3.33 * prepared.scale
    for (const part of prepared.interior) {
      part.visible = part.name === 'Interior_Oak'
        ? camera.position.y > prepared.position.y
        : theme === 'home' && camera.position.z > wallZ + 0.28
    }
    const angle = prepared.chairSwivel?.rotation.y
    if (chairAngle.current !== angle) gl.shadowMap.needsUpdate = true
    chairAngle.current = angle
  })

  useEffect(() => {
    onScreenMeasured(prepared.screen)
  }, [onScreenMeasured, prepared.screen])

  // While the camera is focused on an object, the room stops reacting to hover.
  useEffect(() => {
    if (interactive || !hovered) return
    setHovered(hovered.root, false)
    setHoveredState(null)
  }, [interactive, hovered])

  useEffect(() => {
    document.body.style.cursor = hovered ? 'pointer' : ''
    return () => { document.body.style.cursor = '' }
  }, [hovered])

  const onPointerMove = (event: ThreeEvent<PointerEvent>) => {
    if (!interactive) return
    const started = pressStart.current
    if (started?.key === 'playlist' && started.pointerId === event.pointerId &&
        Math.hypot(event.clientX - started.x, event.clientY - started.y) > 8) {
      pressStart.current = null
    }
    const next = findTargetInEvent(event)
    if (next) event.stopPropagation()
    if (next?.root === hovered?.root) return
    if (hovered) setHovered(hovered.root, false)
    if (next) setHovered(next.root, true)
    setHoveredState(next)
  }

  const clearHover = () => {
    if (hovered) setHovered(hovered.root, false)
    setHoveredState(null)
  }

  const onPointerDown = (event: ThreeEvent<PointerEvent>) => {
    if (!interactive || event.button !== 0 || !event.isPrimary) return
    const target = findTargetInEvent(event)
    pressStart.current = target
      ? { x: event.clientX, y: event.clientY, key: targetKey(target), pointerId: event.pointerId }
      : null
  }

  const onPointerUp = (event: ThreeEvent<PointerEvent>) => {
    const started = pressStart.current
    pressStart.current = null
    if (!interactive || !started || started.pointerId !== event.pointerId) return
    const target = findTargetInEvent(event)
    if (!target || targetKey(target) !== started.key) return
    const movement = Math.hypot(event.clientX - started.x, event.clientY - started.y)
    if (movement > 8) return
    event.stopPropagation()
    // The lamp toggles only here: click also fires after pointerup and would toggle it back.
    if (target.kind === 'lamp') {
      onToggleLamp()
      return
    }
    if (target.kind === 'chair') {
      if (prepared.chairSwivel) spinChair(prepared.chairSwivel, window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      return
    }
    if (target.kind === 'playlist') {
      onOpenPlaylist()
      return
    }
    const point = new THREE.Box3().setFromObject(target.root).getCenter(new THREE.Vector3())
    onSelect(target.id, point)
  }

  const onClick = (event: ThreeEvent<MouseEvent>) => {
    if (!interactive) return
    const target = findTargetInEvent(event)
    if (!target) return
    event.stopPropagation()
    if (target.kind !== 'hotspot') return
    const point = new THREE.Box3().setFromObject(target.root).getCenter(new THREE.Vector3())
    onSelect(target.id, point)
  }

  return (
    <>
      <LightingSystem mix={mix} lamp={prepared.lamp} theme={theme} />
      <group
        scale={prepared.scale}
        position={prepared.position}
        onPointerMove={onPointerMove}
        onPointerOut={clearHover}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { pressStart.current = null }}
        onClick={onClick}
      >
        <primitive object={prepared.room} />
        <primitive object={prepared.interactionProps} />
        <AccentLights mix={mix} rightWindow={theme === 'home'} />
        <RoomDecor outdoor={theme !== 'home'} />
      </group>
      {prepared.laptop && createPortal(<LaptopScreen on={screenOn} onClose={onCloseScreen} mix={mix} />, prepared.laptop)}
      {hovered && (
        <Html
          center
          position={new THREE.Box3().setFromObject(hovered.root).getCenter(new THREE.Vector3())}
          style={{ pointerEvents: 'none' }}
        >
          <div className="hotspot-tooltip">
            {hovered.kind === 'lamp' ? (
              <>
                <span>{lighting === 'night' ? 'ON' : 'OFF'}</span>
                {lighting === 'night' ? 'Turn the lamp off' : 'Turn the lamp on'}
              </>
            ) : hovered.kind === 'chair' ? (
              <>
                <span>SPIN</span>
                Give it a spin
              </>
            ) : hovered.kind === 'playlist' ? LIKED_SONGS_LABEL : (
              <>
                <span>{hotspotMeta[hovered.id].index}</span>
                {hotspotMeta[hovered.id].hoverLabel}
              </>
            )}
          </div>
        </Html>
      )}
    </>
  )
}

const MIN_ORBIT_DISTANCE = 1.2

function CameraRig({ active, entered, screen, onFocusComplete }: Pick<SceneProps, 'active' | 'entered' | 'onFocusComplete'> & {
  screen: ScreenFrame | null
}) {
  const { camera, size } = useThree()
  const controls = useRef<any>(null)
  // Bucketed so a window resize only moves the camera when the framing really changes.
  const aspectBucket = Math.round((size.width / Math.max(1, size.height)) * 20) / 20
  const overview = useMemo(() => overviewFor(aspectBucket), [aspectBucket])
  useEffect(() => {
    if (!entered || !controls.current) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const duration = reduced ? 0.01 : 1.05
    let target = active?.point?.clone() ?? overview.target.clone()
    let nextPosition = overview.position.clone()
    if (active?.id === 'projects' && active.point && screen && camera instanceof THREE.PerspectiveCamera) {
      // Square-on to the display, close enough that it fills most of the view under the top bar.
      const halfFov = THREE.MathUtils.degToRad(camera.fov / 2)
      const aspect = size.width / size.height
      const fitWidth = (screen.width * 1.12) / 2 / (Math.tan(halfFov) * aspect)
      const fitHeight = (screen.height * 1.3) / 2 / Math.tan(halfFov)
      target = screen.center.clone()
      nextPosition = screen.center.clone().addScaledVector(screen.normal, Math.max(fitWidth, fitHeight))
    } else if (active?.point) {
      const setting = focusSettings[active.id]
      const direction = camera.position.clone().sub(active.point).normalize()
      nextPosition = active.point.clone().add(direction.multiplyScalar(setting.distance))
      nextPosition.y += setting.yOffset
    }
    controls.current.enabled = !active
    // The screen framing sits closer than the free-orbit limit; restore it once back in the overview.
    if (active) controls.current.minDistance = 0.2
    gsap.killTweensOf(camera.position)
    gsap.killTweensOf(controls.current.target)
    gsap.to(camera.position, { x: nextPosition.x, y: nextPosition.y, z: nextPosition.z, duration, ease: 'power3.inOut' })
    gsap.to(controls.current.target, {
      x: target.x, y: target.y, z: target.z, duration, ease: 'power3.inOut',
      onUpdate: () => controls.current?.update(),
      onComplete: () => {
        if (active?.point) onFocusComplete(active.id)
        else if (controls.current) controls.current.minDistance = MIN_ORBIT_DISTANCE
      },
    })
  }, [active, camera, entered, onFocusComplete, overview, screen, size])

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.07}
      minDistance={MIN_ORBIT_DISTANCE}
      maxDistance={11}
      minPolarAngle={Math.PI * 0.22}
      maxPolarAngle={Math.PI * 0.72}
      target={overview.target}
    />
  )
}

function useLightingMix(mode: LightingMode): LightingMix {
  const mix = useRef({ value: mode === 'night' ? 1 : 0 })
  const reduced = useReducedMotion()
  useEffect(() => {
    const target = mode === 'night' ? 1 : 0
    const startValue = mix.current.value
    if (reduced || startValue === target) {
      mix.current.value = target
      return
    }
    // Use elapsed time so a slow renderer cannot stretch a one-second fade into minutes.
    const started = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - started) / 1100))
      mix.current.value = THREE.MathUtils.lerp(startValue, target, t * t * (3 - 2 * t))
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [mode, reduced])
  return mix
}

function LightingSystem({
  mix,
  lamp,
  theme,
}: {
  mix: LightingMix
  lamp: LampRig | null
  theme: BackgroundThemeId
}) {
  const scene = useThree((state) => state.scene)
  const hemi = useRef<THREE.HemisphereLight>(null!)
  const key = useRef<THREE.DirectionalLight>(null!)
  const fill = useRef<THREE.DirectionalLight>(null!)
  const eveningBounce = useRef<THREE.DirectionalLight>(null!)
  const spot = useRef<THREE.SpotLight>(null)
  const bulb = useRef<THREE.PointLight>(null)
  const glow = useRef<THREE.Sprite>(null)
  const fog = useMemo(() => new THREE.Fog('#ddd9cf', 20, 60), [])
  const glowTexture = useMemo(createGlowTexture, [])
  const reduced = useReducedMotion()
  const nightColor = useMemo(() => new THREE.Color(), [])

  const targetBg = useMemo(() => new THREE.Color(), [])
  const targetHemiSky = useMemo(() => new THREE.Color(), [])
  const targetHemiGround = useMemo(() => new THREE.Color(), [])
  const targetKeyColor = useMemo(() => new THREE.Color(), [])
  const targetFillColor = useMemo(() => new THREE.Color(), [])
  const keyPosition = useMemo(() => theme === 'home' ? new THREE.Vector3(6, 5.5, 3.7) : new THREE.Vector3(-4, 8, 5), [theme])
  useStudioReflections(mix)

  useEffect(() => {
    scene.fog = fog
    return () => {
      scene.fog = null
    }
  }, [fog, scene])

  useEffect(() => () => glowTexture.dispose(), [glowTexture])

  useEffect(() => {
    if (!spot.current || !lamp) return
    spot.current.target.position.copy(lamp.target)
    spot.current.target.updateMatrixWorld()
  }, [lamp])

  // Only lights and moving shadow casters need a new depth map when the camera orbits.
  const renderer = useThree((state) => state.gl)
  useEffect(() => {
    const shadows = renderer.shadowMap
    shadows.autoUpdate = false
    shadows.needsUpdate = true
    return () => { shadows.autoUpdate = true }
  }, [renderer, lamp, theme])

  useFrame((_, delta) => {
    const { palette: p, night: n } = BACKGROUND_THEMES[theme]
    const t = mix.current.value
    const lerp = THREE.MathUtils.lerp
    const blend = (out: THREE.Color, day: string, night: string) => out.set(day).lerp(nightColor.set(night), t)
    blend(targetBg, p.background, n.background)
    blend(targetHemiSky, p.hemiSky, n.hemiSky)
    blend(targetHemiGround, p.hemiGround, n.hemiGround)
    blend(targetKeyColor, p.keyColor, n.keyColor)
    blend(targetFillColor, p.fillColor, n.fillColor)

    const lerpRate = reduced ? 1 : 1 - Math.exp(-Math.max(0, delta) * 3.5)
    fog.color.lerp(targetBg, lerpRate)
    hemi.current.color.lerp(targetHemiSky, lerpRate)
    hemi.current.groundColor.lerp(targetHemiGround, lerpRate)
    hemi.current.intensity = lerp(hemi.current.intensity, lerp(p.hemiIntensity, n.hemiIntensity, t), lerpRate)
    if (key.current.position.distanceToSquared(keyPosition) > 1e-7) {
      key.current.position.lerp(keyPosition, lerpRate)
      renderer.shadowMap.needsUpdate = true
    }
    key.current.color.lerp(targetKeyColor, lerpRate)
    key.current.intensity = lerp(key.current.intensity, lerp(p.keyIntensity, n.keyIntensity, t), lerpRate)
    fill.current.color.lerp(targetFillColor, lerpRate)
    fill.current.intensity = lerp(fill.current.intensity, lerp(p.fillIntensity, n.fillIntensity, t), lerpRate)
    eveningBounce.current.intensity = 0.22 * t

    const on = lightsOn(t)
    const lampMultiplier = lerp(p.lampMultiplier, n.lampMultiplier, t)
    if (spot.current) {
      spot.current.color.set(n.lampWarmth)
      spot.current.intensity = 4.8 * lampMultiplier * on
    }
    if (bulb.current) {
      bulb.current.color.set(n.lampWarmth)
      bulb.current.intensity = 0.6 * lampMultiplier * on
    }
    if (glow.current) {
      glow.current.visible = on > 0.01
      ;(glow.current.material as THREE.SpriteMaterial).opacity = 0.15 * on
    }
  })

  return (
    <>
      <hemisphereLight ref={hemi} args={['#fffaf1', '#7d7f7b', 2.7]} />
      <directionalLight
        ref={key}
        position={keyPosition}
        intensity={2.7}
        color="#fff1df"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-5}
        shadow-camera-right={5}
        shadow-camera-top={5}
        shadow-camera-bottom={-5}
        shadow-camera-near={0.25}
        shadow-camera-far={21}
        shadow-radius={6}
        shadow-normalBias={0.006}
        shadow-bias={-0.00014}
      />
      <directionalLight ref={fill} position={[-4, 3, -4]} intensity={1.35} color="#dce8ff" />
      <directionalLight ref={eveningBounce} position={[4, 2, 6]} intensity={0} color="#eee3d3" />
      {lamp && (
        <>
          <spotLight
            ref={spot}
            position={lamp.head}
            angle={Math.PI * 0.3}
            penumbra={0.75}
            intensity={0}
            distance={lamp.height * 4}
            decay={1.6}
            color="#ffd9a3"
            castShadow
            shadow-mapSize={[1024, 1024]}
            shadow-bias={-0.0004}
          />
          <pointLight ref={bulb} position={lamp.head} intensity={0} distance={lamp.height * 2.6} decay={2} color="#ffc98a" />
          <sprite ref={glow} position={lamp.head} scale={lamp.height * 0.9} visible={false} raycast={() => null}>
            <spriteMaterial map={glowTexture} transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
          </sprite>
        </>
      )}
    </>
  )
}

export function RoomScene({
  entered,
  active,
  lighting,
  theme,
  onSelect,
  onToggleLamp,
  onFocusComplete,
  screenOn,
  onCloseScreen,
  onReady,
  onError,
  onOpenPlaylist,
  software,
  obscured,
}: SceneProps) {
  const [screen, setScreen] = useState<ScreenFrame | null>(null)
  const mix = useLightingMix(lighting)
  const overview = overviewFor(window.innerWidth / Math.max(1, window.innerHeight))
  return (
    <SceneErrorBoundary onError={onError}>
      <Canvas
        className="room-canvas"
        frameloop={obscured ? 'demand' : 'always'}
        // A near plane of 0.01 left the depth buffer too coarse at the default distance for the
        // thin overlays (display on glass, whiteboard face on its backing), which then shimmered.
        camera={{ fov: 38, near: 0.1, far: 100, position: overview.position.toArray() }}
        // Capping the pixel ratio trades a little sharpness for a large fill-rate saving
        // on retina displays, which is where the scene was struggling most.
        dpr={software ? 0.8 : [1, window.innerWidth >= 1800 ? 1 : 1.25]}
        gl={{ antialias: !software, powerPreference: 'high-performance' }}
        shadows={software ? false : 'percentage'}
        onPointerMissed={() => undefined}
      >
        <SceneErrorBoundary onError={onError}>
          <Suspense fallback={null}>
            <RoomModel
              lighting={lighting}
              theme={theme}
              mix={mix}
              interactive={!active}
              screenOn={screenOn}
              onSelect={onSelect}
              onToggleLamp={onToggleLamp}
              onCloseScreen={onCloseScreen}
              onOpenPlaylist={onOpenPlaylist}
              onScreenMeasured={setScreen}
            />
            <EnvironmentBackground theme={theme} mix={mix} />
            <ReportFirstFrame onReady={onReady} />
          </Suspense>
        </SceneErrorBoundary>
        <CameraRig active={active} entered={entered} screen={screen} onFocusComplete={onFocusComplete} />
      </Canvas>
    </SceneErrorBoundary>
  )
}

useGLTF.preload(ROOM_MODEL_URL, '/draco/')
useGLTF.preload(ROOM_PROPS_URL, '/draco/')
