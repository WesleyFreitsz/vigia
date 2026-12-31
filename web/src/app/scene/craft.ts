import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Vec = [x: number, y: number, z: number];

export function random(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

export const smooth = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

export function painted(
  geometry: THREE.BufferGeometry,
  color: string | ((x: number, y: number, z: number) => THREE.Color),
  at: Vec = [0, 0, 0],
  turn: Vec = [0, 0, 0],
): THREE.BufferGeometry {
  geometry.applyMatrix4(
    new THREE.Matrix4().compose(
      new THREE.Vector3(...at),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)),
      new THREE.Vector3(1, 1, 1),
    ),
  );
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const position = flat.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  const fixed = typeof color === 'string' ? new THREE.Color(color) : null;
  for (let index = 0; index < position.count; index++) {
    const tone =
      fixed ??
      (color as Exclude<typeof color, string>)(
        position.getX(index),
        position.getY(index),
        position.getZ(index),
      );
    tone.toArray(colors, index * 3);
  }
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', position);
  result.setAttribute('normal', flat.getAttribute('normal'));
  result.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return result;
}

export const joined = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts);

export const box = (size: Vec, color: string, at: Vec, turn?: Vec) =>
  painted(new THREE.BoxGeometry(...size), color, at, turn);

export function shade(color: string, amount: number): string {
  const tone = new THREE.Color(color);
  tone.offsetHSL(0, 0, amount);
  return `#${tone.getHexString()}`;
}

export function softDisc(size = 64, hardness = 1): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const distance = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2);
      const strength = Math.max(0, 1 - distance) ** (2 / hardness);
      data.set([255, 255, 255, Math.round(strength * 255)], (y * size + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
