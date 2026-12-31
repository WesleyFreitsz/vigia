import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import * as THREE from 'three';
import { type HouseState, skyColor, Village } from '../src/app/scene/village';

const [file, widthText, heightText, scenario = 'calma', topText = '0', rightText = '0', zoom = '2'] =
  process.argv.slice(2);
const view = { width: Number(widthText), height: Number(heightText) };
const SAMPLES = Number(zoom);
const W = view.width * SAMPLES;
const H = view.height * SAMPLES;
const SHADOW = 2048;
const ENVIRONMENT = 0.8;
const EXPOSURE = 1.12;

const names: Record<string, HouseState['status']> = { '.': 'up', '~': 'up', x: 'down', '?': 'new' };
const scenarios: Record<string, string> = {
  calma: '......',
  queda: '.x.~..',
  cheia: '............',
  vazia: '',
};
const village = new Village();
village.setHouses(
  [...scenarios[scenario]].map((mark, plot) => ({ plot, status: names[mark], slow: mark === '~' })),
);
village.frame(view.width, view.height, { top: Number(topText), right: Number(rightText) });
for (let step = 0; step < 400; step++) village.animate(4 + step / 60, 1 / 60);
village.scene.updateMatrixWorld(true);

const { camera, moon, scene } = village;
const image = new Float32Array(W * H * 3);
const depth = new Float32Array(W * H).fill(Infinity);
const viewProjection = new THREE.Matrix4().multiplyMatrices(
  camera.projectionMatrix,
  camera.matrixWorldInverse,
);

moon.updateMatrixWorld(true);
moon.shadow.updateMatrices(moon);
const shadowCamera = moon.shadow.camera;
const shadowMatrix = new THREE.Matrix4().multiplyMatrices(
  shadowCamera.projectionMatrix,
  shadowCamera.matrixWorldInverse,
);
const shadowDepth = new Float32Array(SHADOW * SHADOW).fill(Infinity);
const moonDirection = moon.position.clone().normalize();

const lights: THREE.SpotLight[] = [];
let hemisphere!: THREE.HemisphereLight;
scene.traverse((object) => {
  if (object instanceof THREE.SpotLight) lights.push(object);
  if (object instanceof THREE.HemisphereLight) hemisphere = object;
});

type Triple = [number, number, number];
const aces = ([r, g, b]: Triple): Triple => {
  const [x, y, z] = [r, g, b].map((value) => (value * EXPOSURE) / 0.6);
  const fit = (v: number) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
  const a = fit(0.59719 * x + 0.35458 * y + 0.04823 * z);
  const c = fit(0.076 * x + 0.90834 * y + 0.01566 * z);
  const d = fit(0.0284 * x + 0.13383 * y + 0.83777 * z);
  return [
    1.60475 * a - 0.53108 * c - 0.07367 * d,
    -0.10208 * a + 1.10813 * c - 0.00605 * d,
    -0.00327 * a - 0.07276 * c + 1.07602 * d,
  ];
};
const encode = (v: number) => {
  const clamped = Math.min(1, Math.max(0, v));
  return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
};
const display = (color: Triple): Triple => aces(color).map(encode) as Triple;

interface Corner {
  x: number;
  y: number;
  z: number;
  w: number;
}

function rasterize(
  corners: [Corner, Corner, Corner],
  width: number,
  height: number,
  visit: (index: number, z: number, a: number, b: number, c: number) => void,
): void {
  const [p, q, r] = corners;
  const area = (q.x - p.x) * (r.y - p.y) - (r.x - p.x) * (q.y - p.y);
  if (Math.abs(area) < 1e-9) return;
  const left = Math.max(0, Math.floor(Math.min(p.x, q.x, r.x)));
  const right = Math.min(width - 1, Math.ceil(Math.max(p.x, q.x, r.x)));
  const top = Math.max(0, Math.floor(Math.min(p.y, q.y, r.y)));
  const bottom = Math.min(height - 1, Math.ceil(Math.max(p.y, q.y, r.y)));
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const [px, py] = [x + 0.5, y + 0.5];
      const a = ((q.x - px) * (r.y - py) - (r.x - px) * (q.y - py)) / area;
      const b = ((r.x - px) * (p.y - py) - (p.x - px) * (r.y - py)) / area;
      const c = 1 - a - b;
      if (a < 0 || b < 0 || c < 0) continue;
      const weight = a / p.w + b / q.w + c / r.w;
      visit(y * width + x, a * p.z + b * q.z + c * r.z, a / p.w / weight, b / q.w / weight, c / r.w / weight);
    }
  }
}

const point = new THREE.Vector4();
function corner(position: THREE.Vector3, matrix: THREE.Matrix4, width: number, height: number): Corner {
  point.set(position.x, position.y, position.z, 1).applyMatrix4(matrix);
  return {
    x: ((point.x / point.w) * 0.5 + 0.5) * width,
    y: (0.5 - (point.y / point.w) * 0.5) * height,
    z: point.z / point.w,
    w: point.w,
  };
}

function eachTriangle(
  mesh: THREE.Mesh,
  visit: (positions: THREE.Vector3[], indices: number[]) => void,
): void {
  const position = mesh.geometry.getAttribute('position');
  const { index } = mesh.geometry;
  const count = index ? index.count : position.count;
  for (let start = 0; start < count; start += 3) {
    const indices = [0, 1, 2].map((offset) => (index ? index.getX(start + offset) : start + offset));
    visit(
      indices.map((vertex) =>
        new THREE.Vector3().fromBufferAttribute(position, vertex).applyMatrix4(mesh.matrixWorld),
      ),
      indices,
    );
  }
}

const meshes: THREE.Mesh[] = [];
scene.traverseVisible((object) => {
  if (object instanceof THREE.Mesh) meshes.push(object);
});
for (const mesh of meshes.filter(({ castShadow }) => castShadow)) {
  eachTriangle(mesh, (positions) => {
    const corners = positions.map((position) => corner(position, shadowMatrix, SHADOW, SHADOW));
    rasterize(corners as [Corner, Corner, Corner], SHADOW, SHADOW, (index, z) => {
      if (z < shadowDepth[index]) shadowDepth[index] = z;
    });
  });
}

function moonlit(position: THREE.Vector3, normal: THREE.Vector3): number {
  const at = corner(position.clone().addScaledVector(normal, 0.03), shadowMatrix, SHADOW, SHADOW);
  let open = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const [x, y] = [Math.floor(at.x + dx * 1.5), Math.floor(at.y + dy * 1.5)];
      const inside = x >= 0 && y >= 0 && x < SHADOW && y < SHADOW;
      if (!inside || shadowDepth[y * SHADOW + x] > at.z - 0.0012) open++;
    }
  }
  return open / 9;
}

function specular(normal: THREE.Vector3, eye: THREE.Vector3, light: THREE.Vector3, roughness: number) {
  const half = light.clone().add(eye).normalize();
  const alpha = roughness * roughness;
  const nh = Math.max(0, normal.dot(half));
  const nl = Math.max(0, normal.dot(light));
  const nv = Math.max(0.02, normal.dot(eye));
  const spread = alpha * alpha;
  const distribution = spread / (Math.PI * (nh * nh * (spread - 1) + 1) ** 2);
  const visibility =
    0.5 /
    (nl * Math.sqrt(nv * nv * (1 - spread) + spread) +
      nv * Math.sqrt(nl * nl * (1 - spread) + spread) +
      1e-4);
  return distribution * visibility * nl;
}

const environmentTone = new THREE.Color();
function shadeStandard(
  material: THREE.MeshStandardMaterial,
  albedo: Triple,
  position: THREE.Vector3,
  normal: THREE.Vector3,
): Triple {
  const eye = camera.position.clone().sub(position).normalize();
  if (normal.dot(eye) < 0 && material.side === THREE.DoubleSide) normal.negate();
  const { metalness, roughness } = material;
  const result: Triple = [0, 0, 0];
  const add = (light: THREE.Vector3, color: THREE.Color, strength: number) => {
    const nl = Math.max(0, normal.dot(light));
    const shine = specular(normal, eye, light, roughness);
    const channels = [color.r, color.g, color.b];
    for (let channel = 0; channel < 3; channel++) {
      const f0 = 0.04 * (1 - metalness) + albedo[channel] * metalness;
      result[channel] +=
        channels[channel] * strength * ((nl * albedo[channel] * (1 - metalness)) / Math.PI + shine * f0);
    }
  };
  add(moonDirection, moon.color, moon.intensity * moonlit(position, normal));
  for (const light of lights) {
    const toward = light.position.clone().sub(position);
    const distance = toward.length();
    toward.normalize();
    const axis = light.target.position.clone().sub(light.position).normalize().negate();
    const cone = Math.cos(light.angle);
    const inner = Math.cos(light.angle * (1 - light.penumbra));
    const t = Math.min(1, Math.max(0, (toward.dot(axis) - cone) / (inner - cone)));
    if (t === 0) continue;
    const window = Math.max(0, 1 - (distance / light.distance) ** 4) ** 2;
    add(toward, light.color, (light.intensity * t * t * (3 - 2 * t) * window) / distance ** light.decay);
  }
  const blend = normal.y * 0.5 + 0.5;
  const bounce = eye.clone().reflect(normal).negate();
  skyColor(bounce, environmentTone);
  const nv = Math.max(0, normal.dot(eye));
  const around = [environmentTone.r, environmentTone.g, environmentTone.b];
  const up = [hemisphere.color.r, hemisphere.color.g, hemisphere.color.b];
  const down = [hemisphere.groundColor.r, hemisphere.groundColor.g, hemisphere.groundColor.b];
  for (let channel = 0; channel < 3; channel++) {
    const f0 = 0.04 * (1 - metalness) + albedo[channel] * metalness;
    const fresnel = f0 + (Math.max(1 - roughness, f0) - f0) * (1 - nv) ** 5;
    const ambient = (down[channel] + (up[channel] - down[channel]) * blend) * hemisphere.intensity;
    result[channel] += (ambient * albedo[channel] * (1 - metalness)) / Math.PI;
    result[channel] += around[channel] * ENVIRONMENT * (fresnel + albedo[channel] * (1 - metalness) * 0.7);
  }
  return result;
}

function sampleAlpha(texture: THREE.Texture | null, u: number, v: number): number {
  if (!texture) return 1;
  const { data, width, height } = texture.image as { data: Uint8Array; width: number; height: number };
  const x = Math.min(width - 1, Math.max(0, Math.floor(u * width)));
  const y = Math.min(height - 1, Math.max(0, Math.floor(v * height)));
  return data[(y * width + x) * 4 + 3] / 255;
}

const fog = scene.fog as THREE.FogExp2;
const normalMatrix = new THREE.Matrix3();

function draw(mesh: THREE.Mesh): void {
  const material = mesh.material as THREE.Material;
  const normals = mesh.geometry.getAttribute('normal');
  const colors = mesh.geometry.getAttribute('color');
  const uvs = mesh.geometry.getAttribute('uv');
  normalMatrix.getNormalMatrix(mesh.matrixWorld);
  eachTriangle(mesh, (positions, indices) => {
    const corners = positions.map((position) => corner(position, viewProjection, W, H));
    if (corners.some(({ w }) => w < camera.near)) return;
    const vertexNormals = indices.map((vertex) =>
      normals
        ? new THREE.Vector3().fromBufferAttribute(normals, vertex).applyMatrix3(normalMatrix).normalize()
        : new THREE.Vector3(0, 1, 0),
    );
    const vertexColors = indices.map((vertex) =>
      colors ? [colors.getX(vertex), colors.getY(vertex), colors.getZ(vertex)] : [1, 1, 1],
    );
    rasterize(corners as [Corner, Corner, Corner], W, H, (index, z, a, b, c) => {
      const limit = material.polygonOffset ? depth[index] + 2e-5 : depth[index];
      if (z > limit) return;
      const mix = (read: (vertex: number) => number) => a * read(0) + b * read(1) + c * read(2);
      const position = new THREE.Vector3(
        mix((vertex) => positions[vertex].x),
        mix((vertex) => positions[vertex].y),
        mix((vertex) => positions[vertex].z),
      );
      const normal = new THREE.Vector3(
        mix((vertex) => vertexNormals[vertex].x),
        mix((vertex) => vertexNormals[vertex].y),
        mix((vertex) => vertexNormals[vertex].z),
      ).normalize();
      const at = index * 3;

      if (material instanceof THREE.ShaderMaterial) {
        const eye = camera.position.clone().sub(position).normalize();
        const along = mix((vertex) => uvs.getY(indices[vertex]));
        const alpha =
          Math.abs(normal.dot(eye)) ** 1.8 * along ** 1.6 * (material.uniforms['strength'].value as number);
        const color = material.uniforms['color'].value as THREE.Color;
        image[at] += color.r * alpha;
        image[at + 1] += color.g * alpha;
        image[at + 2] += color.b * alpha;
        return;
      }

      const flat = material as THREE.MeshStandardMaterial;
      const tint = flat.vertexColors
        ? [0, 1, 2].map((channel) => mix((vertex) => vertexColors[vertex][channel]))
        : [1, 1, 1];
      const albedo: Triple = [flat.color.r * tint[0], flat.color.g * tint[1], flat.color.b * tint[2]];
      let color =
        material instanceof THREE.MeshStandardMaterial
          ? shadeStandard(material, albedo, position, normal)
          : albedo;
      if (flat.fog) {
        const far = -position.clone().applyMatrix4(camera.matrixWorldInverse).z * fog.density;
        const haze = 1 - Math.exp(-far * far);
        color = color.map(
          (value, channel) => value + ([fog.color.r, fog.color.g, fog.color.b][channel] - value) * haze,
        ) as Triple;
      }
      const shown = display(color);
      if (material.transparent) {
        const alpha = flat.map
          ? sampleAlpha(
              flat.map,
              mix((vertex) => uvs.getX(indices[vertex])),
              mix((vertex) => uvs.getY(indices[vertex])),
            )
          : 1;
        for (let channel = 0; channel < 3; channel++) image[at + channel] += shown[channel] * alpha;
        return;
      }
      depth[index] = z;
      for (let channel = 0; channel < 3; channel++) image[at + channel] = shown[channel];
    });
  });
}

function splat(
  position: THREE.Vector3,
  radius: number,
  color: Triple,
  alphaAt: (distance: number) => number,
  additive: boolean,
): void {
  const at = corner(position, viewProjection, W, H);
  if (at.w < camera.near) return;
  for (let y = Math.max(0, Math.floor(at.y - radius)); y <= Math.min(H - 1, at.y + radius); y++) {
    for (let x = Math.max(0, Math.floor(at.x - radius)); x <= Math.min(W - 1, at.x + radius); x++) {
      const alpha = alphaAt(Math.hypot(x + 0.5 - at.x, y + 0.5 - at.y) / radius);
      const index = y * W + x;
      if (alpha <= 0 || at.z > depth[index]) continue;
      for (let channel = 0; channel < 3; channel++) {
        const keep = additive ? 1 : 1 - alpha;
        image[index * 3 + channel] = image[index * 3 + channel] * keep + color[channel] * alpha;
      }
    }
  }
}

const isTransparent = ({ material }: THREE.Mesh) => (material as THREE.Material).transparent;
meshes.filter((mesh) => !isTransparent(mesh)).forEach(draw);

const soft = (distance: number) => Math.max(0, 1 - distance) ** 2;
const place = new THREE.Vector3();
scene.traverseVisible((object) => {
  if (!(object instanceof THREE.Points)) return;
  const material = object.material as THREE.PointsMaterial;
  const position = object.geometry.getAttribute('position');
  const colors = object.geometry.getAttribute('color');
  for (let index = 0; index < position.count; index++) {
    place.fromBufferAttribute(position, index);
    if (!material.map) {
      const color = display([material.color.r, material.color.g, material.color.b]);
      splat(place, (material.size * SAMPLES) / 2, color, (d) => (d < 1 ? material.opacity : 0), false);
      continue;
    }
    const alpha = colors.getW(index);
    if (alpha === 0) continue;
    const far = -place.clone().applyMatrix4(camera.matrixWorldInverse).z;
    const radius = (material.size * H * 0.5) / far / 2;
    const color = display([colors.getX(index), colors.getY(index), colors.getZ(index)]);
    splat(place, radius, color, (d) => soft(d) * alpha, false);
  }
});
meshes
  .filter(isTransparent)
  .sort((a, b) => a.renderOrder - b.renderOrder)
  .forEach(draw);
scene.traverseVisible((object) => {
  if (!(object instanceof THREE.Sprite)) return;
  const far = -object.position.clone().applyMatrix4(camera.matrixWorldInverse).z;
  const radius = ((object.scale.x / 2) * camera.projectionMatrix.elements[5] * H) / 2 / far;
  const { r, g, b } = object.material.color;
  splat(object.position, radius, display([r, g, b]), soft, true);
});

const { width, height } = view;
const rows = Buffer.alloc((width * 3 + 1) * height);
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    for (let channel = 0; channel < 3; channel++) {
      let sum = 0;
      for (let dy = 0; dy < SAMPLES; dy++) {
        for (let dx = 0; dx < SAMPLES; dx++) {
          sum += Math.min(1, image[((y * SAMPLES + dy) * W + x * SAMPLES + dx) * 3 + channel]);
        }
      }
      rows[y * (width * 3 + 1) + 1 + x * 3 + channel] = Math.round((sum / SAMPLES ** 2) * 255);
    }
  }
}

const crcTable = Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});
function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type), data]);
  let crc = 0xffffffff;
  for (const byte of body) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  const result = Buffer.alloc(body.length + 8);
  result.writeUInt32BE(data.length, 0);
  body.copy(result, 4);
  result.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
  return result;
}
const header = Buffer.alloc(13);
header.writeUInt32BE(width, 0);
header.writeUInt32BE(height, 4);
header.set([8, 2], 8);
writeFileSync(
  file,
  Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]),
);
