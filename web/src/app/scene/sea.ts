import * as THREE from 'three';

const WAVES = [
  { x: 0.29, z: 0.96, k: 0.9, speed: 0.75, calm: 0.03, rough: 0.17 },
  { x: -0.6, z: 0.8, k: 1.75, speed: 1.15, calm: 0.016, rough: 0.075 },
  { x: 0.87, z: 0.49, k: 3.1, speed: 1.7, calm: 0.009, rough: 0.03 },
  { x: 0.1, z: 0.99, k: 5.1, speed: 2.4, calm: 0.005, rough: 0.013 },
];
const COLUMNS = 116;
const ROWS = 58;
const FOAM = new THREE.Color('#a9cfc9');

interface Reflection {
  weights: Float32Array;
  color: THREE.Color;
}

export class Sea {
  readonly surface: THREE.Mesh;
  readonly shimmer: THREE.Mesh;
  private readonly reflections: Reflection[] = [];
  private readonly geometry: THREE.BufferGeometry;
  private readonly glow: THREE.BufferAttribute;

  constructor() {
    this.geometry = new THREE.PlaneGeometry(34, 13, COLUMNS, ROWS).rotateX(-Math.PI / 2).translate(0, 0, 8);
    const count = this.geometry.getAttribute('position').count;
    this.glow = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    this.geometry.setAttribute('color', this.glow);
    this.surface = new THREE.Mesh(
      this.geometry,
      new THREE.MeshStandardMaterial({ color: '#115565', roughness: 0.26, metalness: 0.05 }),
    );
    this.surface.receiveShadow = true;
    this.shimmer = new THREE.Mesh(
      this.geometry,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        fog: false,
      }),
    );
  }

  reflect(x: number, z: number, height: number, width: number, reach: number): THREE.Color {
    const position = this.geometry.getAttribute('position');
    const weights = new Float32Array(position.count);
    for (let index = 0; index < position.count; index++) {
      const depth = position.getZ(index);
      const drift = x * (1 + (depth - z) * 0.012);
      const across = (position.getX(index) - drift) / (width * (1 + (depth - 2) * 0.09));
      const along = Math.exp(-Math.max(0, depth - 1.9) / reach);
      weights[index] = Math.exp(-across * across) * along * height;
    }
    const color = new THREE.Color(0, 0, 0);
    this.reflections.push({ weights, color });
    return color;
  }

  heightAt(x: number, z: number, time: number, swell: number): number {
    return WAVES.reduce(
      (sum, wave) =>
        sum +
        Math.sin((x * wave.x + z * wave.z) * wave.k + time * wave.speed) *
          (wave.calm + (wave.rough - wave.calm) * swell),
      0,
    );
  }

  move(time: number, swell: number): void {
    const position = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    const normal = this.geometry.getAttribute('normal') as THREE.BufferAttribute;
    const lit = this.reflections.filter(({ color }) => color.r + color.g + color.b > 0.004);
    for (let index = 0; index < position.count; index++) {
      const x = position.getX(index);
      const z = position.getZ(index);
      let height = 0;
      let slopeX = 0;
      let slopeZ = 0;
      for (const wave of WAVES) {
        const amplitude = wave.calm + (wave.rough - wave.calm) * swell;
        const phase = (x * wave.x + z * wave.z) * wave.k + time * wave.speed;
        const steep = Math.cos(phase) * amplitude * wave.k;
        height += Math.sin(phase) * amplitude;
        slopeX += steep * wave.x;
        slopeZ += steep * wave.z;
      }
      position.setY(index, height);
      const length = Math.hypot(slopeX, 1, slopeZ);
      normal.setXYZ(index, -slopeX / length, 1 / length, -slopeZ / length);

      const glint = Math.min(1.5, Math.max(0.12, 0.62 + slopeZ * (9 - 5 * swell) + slopeX * 3));
      const foam = Math.max(0, height - 0.16) * swell * 1.6;
      let red = foam * FOAM.r;
      let green = foam * FOAM.g;
      let blue = foam * FOAM.b;
      for (const { weights, color } of lit) {
        const strength = weights[index] * glint;
        red += color.r * strength;
        green += color.g * strength;
        blue += color.b * strength;
      }
      this.glow.setXYZ(index, red, green, blue);
    }
    position.needsUpdate = normal.needsUpdate = this.glow.needsUpdate = true;
  }
}
