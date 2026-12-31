import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, joined, painted, random, smooth, type Vec } from './craft';

export const LANTERN: Vec = [5.35, 5.02, 0.1];
const TOWER_BASE = 0.92;
const TOWER_HEIGHT = 3.6;

const ripple = (x: number, z: number) =>
  Math.sin(x * 1.7 + z * 0.9) * 0.5 + Math.sin(x * 0.63 - z * 2.1 + 1.4) * 0.5;

export function groundAt(x: number, z: number): number {
  const terraces = 0.4 + 0.84 * smooth(0.5, 0.16, z) + 0.84 * smooth(-1.12, -1.46, z);
  const hill =
    smooth(-2.7, -6.8, z) *
    (2.5 * Math.exp(-(((x + 2.6) / 2.9) ** 2)) + 1.7 * Math.exp(-(((x - 1.7) / 2.3) ** 2)));
  const quay = smooth(2.02, 1.96, z);
  const west = smooth(-7.1, -5.7, x + ripple(x, z) * 0.16);
  const east = smooth(8, 5.2, x + ripple(z, x) * 0.2) * (1 - 0.5 * smooth(2.9, 4.4, x) * smooth(-4.5, -1.5, z));
  const back = smooth(-9, -7.4, z);
  return -0.7 + (terraces + hill + 0.7) * quay * west * east * back;
}

function terrain(): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(17, 11, 136, 110).rotateX(-Math.PI / 2).translate(0.4, 0, -3.4);
  const position = geometry.getAttribute('position');
  for (let index = 0; index < position.count; index++) {
    position.setY(index, groundAt(position.getX(index), position.getZ(index)));
  }
  geometry.computeVertexNormals();
  const tone = new THREE.Color();
  const next = random(17);
  return painted(geometry, (x, _y, z) => {
    const patch = ripple(x * 2.3, z * 2.7) * 0.5 + 0.5;
    const paving = smooth(-2.62, -2.5, z);
    return tone
      .setHSL(0.25 + patch * 0.06, 0.26, 0.11 + patch * 0.05 + next() * 0.02)
      .lerp(new THREE.Color('#5e574b').multiplyScalar(0.72 + patch * 0.3), paving * 0.85);
  });
}

function masonry(from: number, to: number, bottom: number, rows: number, z: number, seed: number) {
  const next = random(seed);
  const stones: THREE.BufferGeometry[] = [];
  const tone = new THREE.Color();
  for (let row = 0; row < rows; row++) {
    let x = from - next() * 0.2;
    while (x < to) {
      const width = 0.24 + next() * 0.26;
      tone.setHSL(0.09 + next() * 0.03, 0.1 + next() * 0.06, 0.24 + next() * 0.14);
      const at: Vec = [x + width / 2, bottom + 0.1 + row * 0.2, z + next() * 0.035];
      stones.push(box([width - 0.018, 0.184, 0.2], `#${tone.getHexString()}`, at));
      x += width;
    }
  }
  return stones;
}

function rock(radius: number, at: Vec, seed: number): THREE.BufferGeometry {
  const geometry = mergeVertices(
    new THREE.IcosahedronGeometry(radius, 5).deleteAttribute('uv').deleteAttribute('normal'),
  );
  const position = geometry.getAttribute('position');
  const point = new THREE.Vector3();
  for (let index = 0; index < position.count; index++) {
    point.fromBufferAttribute(position, index);
    const unit = point.clone().normalize();
    const bump =
      Math.sin(unit.x * 5 + seed) * 0.12 +
      Math.sin(unit.y * 7 + seed * 2) * 0.09 +
      Math.sin(unit.z * 9 + seed * 3 + unit.x * 4) * 0.07 +
      Math.abs(Math.sin(unit.x * 11 + unit.y * 13 + seed)) * 0.06;
    point.multiplyScalar(1 + bump);
    position.setXYZ(index, point.x, point.y * 0.72, point.z);
  }
  geometry.computeVertexNormals();
  const tone = new THREE.Color();
  return painted(
    geometry,
    (x, y, z) => tone.setHSL(0.1, 0.09, 0.17 + 0.06 * Math.sin(x * 9 + y * 13 + z * 7) + y * 0.03),
    at,
    [seed, seed * 2, 0],
  );
}

function lighthouse(): THREE.BufferGeometry[] {
  const [x, , z] = LANTERN;
  const parts: THREE.BufferGeometry[] = [];
  const radiusAt = (height: number) => 0.66 - 0.25 * (height / TOWER_HEIGHT) ** 0.8;
  const bands = 7;
  for (let band = 0; band < bands; band++) {
    const [low, high] = [band, band + 1].map((step) => (step / bands) * TOWER_HEIGHT);
    parts.push(
      painted(
        new THREE.CylinderGeometry(radiusAt(high), radiusAt(low), high - low, 40, 1, true),
        band % 2 === 0 ? '#ded8c8' : '#1d5468',
        [x, TOWER_BASE + (low + high) / 2, z],
      ),
    );
  }
  const top = TOWER_BASE + TOWER_HEIGHT;
  const ring = (radius: number, height: number, y: number, color: string, upper = radius) =>
    painted(new THREE.CylinderGeometry(upper, radius, height, 40), color, [x, y, z]);
  parts.push(
    ring(0.84, 0.16, TOWER_BASE + 0.02, '#6f6a60'),
    ring(0.42, 0.14, top + 0.05, '#ded8c8', 0.6),
    ring(0.62, 0.05, top + 0.14, '#8f8676'),
  );
  for (const height of [0.12, 0.22]) {
    parts.push(
      painted(
        new THREE.TorusGeometry(0.6, 0.011, 6, 48),
        '#d8c9a4',
        [x, top + 0.16 + height, z],
        [Math.PI / 2, 0, 0],
      ),
    );
  }
  for (let post = 0; post < 20; post++) {
    const angle = (post / 20) * Math.PI * 2;
    parts.push(
      box([0.016, 0.24, 0.016], '#d8c9a4', [
        x + Math.cos(angle) * 0.6,
        top + 0.27,
        z + Math.sin(angle) * 0.6,
      ]),
    );
  }
  for (const [height, turn] of [
    [0.9, 0.1],
    [2.1, -0.2],
    [3.2, 0.15],
  ]) {
    const reach = radiusAt(height) + 0.01;
    parts.push(
      box(
        [0.14, 0.26, 0.05],
        '#2a2420',
        [x + Math.sin(turn) * reach, TOWER_BASE + height, z + Math.cos(turn) * reach],
        [0, turn, 0],
      ),
    );
  }
  parts.push(
    box([0.3, 0.52, 0.06], '#7a3f2c', [x - 0.12, TOWER_BASE + 0.32, z + 0.66]),
    box([1.05, 0.62, 0.8], '#ded8c8', [x - 1.2, TOWER_BASE + 0.12, z - 0.1]),
    box([1.18, 0.07, 0.94], '#8c5138', [x - 1.2, TOWER_BASE + 0.46, z - 0.1]),
    box([0.2, 0.36, 0.04], '#1d5468', [x - 1.35, TOWER_BASE + 0.02, z + 0.31]),
  );
  return parts;
}

export function buildLantern(): { metal: THREE.BufferGeometry; glass: THREE.BufferGeometry } {
  const [x, y, z] = LANTERN;
  const metal: THREE.BufferGeometry[] = [];
  const add = (geometry: THREE.BufferGeometry, up: number, turn?: Vec) =>
    metal.push(painted(geometry, '#ffffff', [x, y + up, z], turn));
  add(new THREE.CylinderGeometry(0.36, 0.38, 0.1, 32), -0.32);
  add(new THREE.SphereGeometry(0.37, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2), 0.32);
  add(new THREE.CylinderGeometry(0.39, 0.39, 0.05, 32), 0.32);
  add(new THREE.SphereGeometry(0.065, 16, 12), 0.72);
  add(new THREE.CylinderGeometry(0.012, 0.02, 0.36, 8), 0.86);
  for (let bar = 0; bar < 10; bar++) {
    const angle = (bar / 10) * Math.PI * 2;
    metal.push(
      box([0.022, 0.6, 0.022], '#ffffff', [x + Math.cos(angle) * 0.34, y, z + Math.sin(angle) * 0.34]),
    );
  }
  return {
    metal: joined(metal),
    glass: painted(new THREE.CylinderGeometry(0.2, 0.2, 0.44, 24), '#ffffff', LANTERN),
  };
}

function palm(at: Vec, height: number, lean: number, seed: number): THREE.BufferGeometry[] {
  const [x, y, z] = at;
  const crown = new THREE.Vector3(x + lean, y + height, z);
  const trunk = new THREE.CatmullRomCurve3([
    new THREE.Vector3(x, y - 0.1, z),
    new THREE.Vector3(x + lean * 0.25, y + height * 0.5, z),
    crown,
  ]);
  const parts = [painted(new THREE.TubeGeometry(trunk, 14, 0.045, 7), '#5b4a37')];
  const next = random(seed);
  for (let leaf = 0; leaf < 11; leaf++) {
    const angle = (leaf / 11) * Math.PI * 2 + next() * 0.4;
    const length = 0.95 + next() * 0.3;
    const droop = 0.5 + next() * 0.5;
    const frond = new THREE.PlaneGeometry(length, 0.34, 12, 2);
    const position = frond.getAttribute('position');
    for (let index = 0; index < position.count; index++) {
      const along = position.getX(index) / length + 0.5;
      const across = position.getY(index) / 0.34;
      const width = Math.sin(Math.min(1, along * 1.15 + 0.08) * Math.PI) ** 0.7 * 0.34;
      const cut = index % 2 === 0 ? 1 : 0.55;
      position.setXYZ(
        index,
        along * length,
        0.3 * Math.sin(along * 2.2) - droop * along * along * 0.95 - Math.abs(across) * 0.16,
        across * width * cut,
      );
    }
    frond.computeVertexNormals();
    parts.push(
      painted(frond, leaf % 2 ? '#2c5a3c' : '#3b6e44', [crown.x, crown.y, crown.z], [0, angle, 0]),
    );
  }
  return parts;
}

function forest(): THREE.BufferGeometry[] {
  const next = random(77);
  const tone = new THREE.Color();
  return Array.from({ length: 170 }, () => {
    const z = -3.05 - next() * 4.4;
    const x = -6.3 + next() * 11.4;
    const radius = 0.22 + next() * 0.32;
    const crown = mergeVertices(
      new THREE.IcosahedronGeometry(radius, 2).deleteAttribute('uv').deleteAttribute('normal'),
    );
    const position = crown.getAttribute('position');
    for (let index = 0; index < position.count; index++) {
      const lump = 0.72 + next() * 0.5;
      position.setXYZ(
        index,
        position.getX(index) * lump,
        position.getY(index) * lump * 0.86,
        position.getZ(index) * lump,
      );
    }
    crown.computeVertexNormals();
    tone.setHSL(0.29 + next() * 0.09, 0.42, 0.1 + next() * 0.08);
    return painted(crown, `#${tone.getHexString()}`, [x, groundAt(x, z) + radius * 0.45, z]);
  });
}

function pier(): THREE.BufferGeometry[] {
  const next = random(5);
  const parts: THREE.BufferGeometry[] = [];
  const tone = new THREE.Color();
  for (let plank = 0; plank < 22; plank++) {
    tone.setHSL(0.075, 0.24 + next() * 0.1, 0.24 + next() * 0.1);
    parts.push(
      box(
        [0.86 + next() * 0.06, 0.05, 0.12],
        `#${tone.getHexString()}`,
        [2.55 + (next() - 0.5) * 0.04, 0.37, 1.98 + plank * 0.135],
        [0, (next() - 0.5) * 0.04, 0],
      ),
    );
  }
  for (let post = 0; post < 5; post++) {
    for (const side of [-0.4, 0.4]) {
      parts.push(
        painted(new THREE.CylinderGeometry(0.05, 0.055, 1.5, 9), '#4a3a2c', [
          2.55 + side,
          -0.12,
          2.05 + post * 0.68,
        ]),
      );
    }
  }
  return parts;
}

function stairs(x: number, front: number, bottom: number): THREE.BufferGeometry[] {
  return Array.from({ length: 6 }, (_, step) =>
    box([0.42, 0.15, 0.17], '#7d7465', [x, bottom + 0.07 + step * 0.14, front - step * 0.115]),
  );
}

export function buildLand(): THREE.BufferGeometry {
  return joined([
    terrain(),
    ...masonry(-5.9, 3.4, -0.36, 4, 1.92, 3),
    ...masonry(-5.4, 3.2, 0.42, 4, 0.33, 8),
    ...masonry(-5.6, 3, 1.26, 4, -1.29, 12),
    ...stairs(0.08, 0.92, 0.4),
    ...stairs(-3.15, -0.7, 1.24),
    ...forest(),
    ...pier(),
    ...lighthouse(),
    rock(1.35, [5.5, 0.15, 0.5], 1),
    rock(0.95, [4.3, 0, 1], 2),
    rock(1.05, [6.7, 0.05, 0.4], 3),
    rock(0.5, [3.75, -0.05, 1.95], 4),
    rock(0.62, [5.4, -0.1, 1.95], 5),
    rock(0.4, [6.6, -0.12, 1.8], 6),
    rock(0.3, [4.6, -0.12, 2.35], 7),
    rock(0.7, [-6.25, -0.1, 1.2], 8),
    rock(0.45, [-6.7, -0.15, 2], 9),
    ...palm([-5.35, 0.3, 0.75], 2.5, -0.25, 21),
    ...palm([-5.75, 1, -1.2], 3.1, -0.15, 22),
    ...palm([2.75, 1.2, -1.6], 2.7, 0.35, 23),
    ...palm([3.35, 0.9, -0.6], 1.9, 0.5, 24),
  ]);
}

export function buildBoat(): THREE.BufferGeometry {
  const length = 1.7;
  const hull = (scale: number, color: string, from: number, to: number) => {
    const geometry = new THREE.PlaneGeometry(1, 1, 28, 8);
    const position = geometry.getAttribute('position');
    for (let index = 0; index < position.count; index++) {
      const u = position.getX(index) * 2;
      const v = from + (position.getY(index) + 0.5) * (to - from);
      const beam = 0.27 * scale * (1 - Math.abs(u) ** 2.6);
      const angle = (v - 0.5) * Math.PI;
      const sheer = 0.2 + 0.16 * u ** 4;
      position.setXYZ(
        index,
        (u * length * scale) / 2,
        sheer - Math.cos(angle) * (0.28 * scale) * (1 - Math.abs(u) ** 5 * 0.5),
        Math.sin(angle) * beam,
      );
    }
    geometry.computeVertexNormals();
    return painted(geometry, color);
  };
  return joined([
    hull(1, '#e9e0cb', 0, 0.14),
    hull(1, '#c98a2b', 0.14, 0.22),
    hull(1, '#1d5468', 0.22, 0.78),
    hull(1, '#c98a2b', 0.78, 0.86),
    hull(1, '#e9e0cb', 0.86, 1),
    hull(0.93, '#6b4a30', 0, 1),
    box([0.12, 0.025, 0.44], '#8a6844', [-0.3, 0.17, 0]),
    box([0.12, 0.025, 0.44], '#8a6844', [0.28, 0.17, 0]),
    box([0.025, 0.7, 0.025], '#6b4a30', [0.1, 0.5, 0]),
  ]);
}
