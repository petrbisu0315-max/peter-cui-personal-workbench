import { Box3, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { hotspotFromObjectName } from './hotspots'
import { createNameplate, PLINTH_DEPTH, PLINTH_WIDTH } from './nameplateModel'

it('keeps the desk nameplate connected to internships', () => {
  expect(hotspotFromObjectName(createNameplate().name)).toBe('experience')
})

it('faces straight ahead with the baseline parallel to the plinth', () => {
  const face = createNameplate().getObjectByName('Nameplate_Inlay')!
  face.updateWorldMatrix(true, false)
  const normal = new Vector3(0, 0, 1).transformDirection(face.matrixWorld)
  const baseline = new Vector3(1, 0, 0).transformDirection(face.matrixWorld)
  expect(normal.z).toBeCloseTo(1, 6)
  expect(baseline.x).toBeCloseTo(1, 6)
})

it('rests on a flat plinth', () => {
  const box = new Box3().setFromObject(createNameplate())
  expect(box.min.y).toBeCloseTo(0, 6)
  expect(box.max.y).toBeGreaterThan(.17)
  expect(box.max.x - box.min.x).toBeCloseTo(PLINTH_WIDTH, 5)
  expect(box.max.z - box.min.z).toBeCloseTo(PLINTH_DEPTH, 5)
})
