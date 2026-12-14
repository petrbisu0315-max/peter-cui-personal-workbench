import * as THREE from 'three'
import { random } from './surfaces'

/** Room-scale fir with batched foliage and warm ornaments. */
export function createChristmasTree() {
  const tree = new THREE.Group()
  tree.name = 'Christmas tree'
  tree.position.set(-5.02, 0, -1.98)
  const rand = random(731)
  const fullTurn = Math.PI * 2
  function add(geometry: THREE.BufferGeometry, material: THREE.Material, y: number) {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.y = y
    mesh.castShadow = mesh.receiveShadow = true
    tree.add(mesh)
    return mesh
  }
  const bark = new THREE.MeshStandardMaterial({ color: '#4e3424', roughness: .92 })
  const pot = new THREE.MeshStandardMaterial({ color: '#514838', roughness: .68, metalness: .08 })
  add(new THREE.CylinderGeometry(.37, .29, .32, 32), pot, .16)
  add(new THREE.CylinderGeometry(.375, .375, .046, 32), pot, .30)
  add(new THREE.CylinderGeometry(.045, .086, 3, 14), bark, 1.68)

  const positions: number[] = []
  const colors: number[] = []
  const needle = new THREE.Color()
  const ornaments: THREE.Vector3[] = []
  const bulbs: THREE.Vector3[] = []
  for (let tier = 0; tier < 31; tier++) {
    const height = .58 + tier * .103
    const radius = 1.18 * (1 - tier / 32) ** .84
    const count = Math.max(4, Math.round(15 - tier * .31))
    const offset = tier * 2.39
    for (let branch = 0; branch < count; branch++) {
      const angle = offset + fullTurn * branch / count + rand() * .23
      const length = radius * (.79 + rand() * .24)
      const elevation = -.11 + rand() * .12
      const dx = Math.cos(angle)
      const dz = Math.sin(angle)
      for (let tuft = 0; tuft < 22; tuft++) {
        const t = (tuft + 1) / 22
        const side = (rand() - .5) * (.22 * (1 - t) + .06)
        const x = dx * length * t - dz * side
        const z = dz * length * t + dx * side
        const y = height + elevation * t + (rand() - .5) * .09
        const spread = (.09 + rand() * .055) * (.8 + radius * .28)
        for (let spray = 0; spray < 4; spray++) {
          const a = angle + (spray - 1.5) * .64 + rand() * .3
          const nx = Math.cos(a), nz = Math.sin(a)
          const tipY = y + (.025 + rand() * .082)
          positions.push(
            x - nz * .021, y - .01, z + nx * .021,
            x + nz * .019, y + .005, z - nx * .019,
            x + nx * spread, tipY, z + nz * spread,
          )
          needle.setHSL(.35 + rand() * .062, .29 + rand() * .16, .105 + rand() * .115)
          for (let vertex = 0; vertex < 3; vertex++) colors.push(needle.r, needle.g, needle.b)
        }
      }
      if ((branch + tier) % 4 === 0 && tier < 26) {
        ornaments.push(new THREE.Vector3(dx * length * .95, height + elevation - .05, dz * length * .95))
      }
      if ((branch + 2 * tier) % 2 === 0) {
        bulbs.push(new THREE.Vector3(dx * length, height + elevation + .025, dz * length))
      }
    }
  }
  const foliage = new THREE.BufferGeometry()
  foliage.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  foliage.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  foliage.computeVertexNormals()
  add(foliage, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .91 }), 0)

  const transform = new THREE.Matrix4()
  const ornamentsMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(.052, 12, 8),
    new THREE.MeshStandardMaterial({ metalness: .55, roughness: .25 }),
    ornaments.length,
  )
  const palette = ['#79232b', '#bf914d', '#ccac73', '#e3cf9f']
  ornaments.forEach((point, index) => {
    const size = .67 + rand() * .53
    transform.makeScale(size, size, size).setPosition(point)
    ornamentsMesh.setMatrixAt(index, transform)
    ornamentsMesh.setColorAt(index, new THREE.Color(palette[index % palette.length]))
  })
  tree.add(ornamentsMesh)

  const lightMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(.015, 6, 5),
    new THREE.MeshBasicMaterial({ color: '#ffe0a1', toneMapped: false }),
    bulbs.length,
  )
  bulbs.forEach((point, index) => lightMesh.setMatrixAt(index, transform.makeTranslation(point.x, point.y, point.z)))
  tree.add(lightMesh)

  const star = new THREE.Shape()
  for (let vertex = 0; vertex < 10; vertex++) {
    const a = Math.PI / 2 + vertex * Math.PI / 5
    const r = vertex % 2 === 0 ? .18 : .078
    const x = Math.cos(a) * r
    const y = Math.sin(a) * r
    if (vertex === 0) star.moveTo(x, y)
    else star.lineTo(x, y)
  }
  star.closePath()
  add(new THREE.ExtrudeGeometry(star, { depth: .034, bevelThickness: .012, bevelSize: .012, bevelSegments: 2 }),
    new THREE.MeshStandardMaterial({ color: '#ebbf71', metalness: .67, roughness: .24, emissive: '#553314', emissiveIntensity: .32 }),
    3.90,
  )
  return tree
}
