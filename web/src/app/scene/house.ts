import * as THREE from 'three';
import { box, joined, painted, random, shade, type Vec } from './craft';
import type { Plot } from './plots';

const DEPTH = 0.92;
const FLOOR = 0.6;
const PLINTH = 0.09;
const EAVES = 0.1;
const TILE = 0.088;
const TILE_ROWS = 7;

export interface HouseModel {
  shell: THREE.BufferGeometry;
  panes: THREE.BufferGeometry;
  door: Vec;
  chimney: Vec;
  middle: number;
}

function tiles(width: number, length: number, seed: number): THREE.BufferGeometry {
  const columns = Math.round(width / TILE);
  const geometry = new THREE.PlaneGeometry(width, length, columns * 4, TILE_ROWS * 2);
  const position = geometry.getAttribute('position');
  for (let index = 0; index < position.count; index++) {
    const across = (position.getX(index) / width + 0.5) * columns;
    const row = Math.floor(index / (columns * 4 + 1));
    const lap = row % 2 === 0 ? 0 : 0.014;
    position.setZ(index, Math.abs(Math.sin(across * Math.PI)) * 0.026 + lap);
  }
  geometry.computeVertexNormals();
  const next = random(seed);
  const tones = Array.from({ length: columns * TILE_ROWS }, () => next());
  const tone = new THREE.Color();
  return painted(geometry, (x, y) => {
    const column = Math.min(columns - 1, Math.floor((x / width + 0.5) * columns));
    const row = Math.min(TILE_ROWS - 1, Math.floor((y / length + 0.5) * TILE_ROWS));
    const value = tones[row * columns + column];
    return tone.setHSL(0.035 + value * 0.02, 0.5 - value * 0.14, 0.27 + value * 0.13);
  });
}

function opening(width: number, height: number, at: Vec, trim: string, side: number) {
  const [x, y, z] = at;
  const turn: Vec = [0, (side * Math.PI) / 2, 0];
  const place = (across: number, up: number, out: number): Vec =>
    side === 0 ? [x + across, y + up, z + out] : [x + side * out, y + up, z - side * across];
  const shutter = shade(trim, -0.05);
  return {
    frame: [
      box([width + 0.07, 0.035, 0.05], trim, place(0, height / 2 + 0.017, 0.012), turn),
      box([width + 0.1, 0.03, 0.08], trim, place(0, -height / 2 - 0.015, 0.02), turn),
      box([0.03, height, 0.05], trim, place(-width / 2 - 0.015, 0, 0.012), turn),
      box([0.03, height, 0.05], trim, place(width / 2 + 0.015, 0, 0.012), turn),
      box([0.014, height, 0.03], trim, place(0, 0, 0.012), turn),
      box([width, 0.014, 0.03], trim, place(0, 0, 0.012), turn),
      box([width * 0.48, height + 0.03, 0.02], shutter, place(-width * 0.78 - 0.02, 0, 0.018), turn),
      box([width * 0.48, height + 0.03, 0.02], shutter, place(width * 0.78 + 0.02, 0, 0.018), turn),
    ],
    pane: painted(new THREE.PlaneGeometry(width, height), '#ffffff', place(0, 0, 0.012), turn),
  };
}

export function buildHouse({ width, floors, wall, trim }: Plot, seed: number): HouseModel {
  const height = FLOOR * floors + 0.06;
  const front = DEPTH / 2;
  const rise = 0.4;
  const top = PLINTH + height;
  const parts: THREE.BufferGeometry[] = [
    box([width + 0.08, PLINTH, DEPTH + 0.08], '#6f6a60', [0, PLINTH / 2, 0]),
    box([width, height, DEPTH], wall, [0, PLINTH + height / 2, 0]),
    box([width + 0.03, 0.045, DEPTH + 0.03], trim, [0, top - 0.02, 0]),
  ];
  for (const x of [-width / 2, width / 2]) {
    parts.push(box([0.06, height, 0.06], trim, [x, PLINTH + height / 2, front - 0.02]));
  }

  const gable = new THREE.Shape([
    new THREE.Vector2(-front, 0),
    new THREE.Vector2(front, 0),
    new THREE.Vector2(0, rise),
  ]);
  parts.push(
    painted(
      new THREE.ExtrudeGeometry(gable, { depth: width - 0.02, bevelEnabled: false }),
      wall,
      [-width / 2 + 0.01, top, 0],
      [0, Math.PI / 2, 0],
    ),
  );
  const pitch = Math.atan2(rise, front);
  const slope = Math.hypot(rise, front) + EAVES;
  for (const side of [1, -1]) {
    const middle = slope / 2;
    const roof = tiles(width + 0.2, slope, seed * 31 + side + 2);
    roof.rotateX(-Math.PI / 2 + pitch);
    if (side < 0) roof.rotateY(Math.PI);
    roof.translate(
      0,
      top + rise - Math.sin(pitch) * middle + 0.012,
      side * Math.cos(pitch) * middle,
    );
    parts.push(roof);
  }
  parts.push(
    painted(
      new THREE.CylinderGeometry(0.042, 0.042, width + 0.22, 10),
      '#8c5138',
      [0, top + rise + 0.02, 0],
      [0, 0, Math.PI / 2],
    ),
  );

  const chimney: Vec = [width * 0.28, top + rise + 0.2, -0.16];
  parts.push(
    box([0.15, 0.46, 0.15], shade(wall, -0.08), [chimney[0], chimney[1] - 0.2, chimney[2]]),
    box([0.2, 0.04, 0.2], '#7d6a5a', [chimney[0], chimney[1] + 0.04, chimney[2]]),
  );

  const doorHeight = 0.4;
  parts.push(
    box([0.27, doorHeight + 0.05, 0.05], trim, [0, PLINTH + doorHeight / 2 + 0.02, front + 0.006]),
    box([0.21, doorHeight, 0.03], shade(trim, -0.22), [0, PLINTH + doorHeight / 2, front + 0.03]),
    box([0.34, 0.05, 0.16], '#7b766b', [0, 0.025, front + 0.12]),
  );

  const panes: THREE.BufferGeometry[] = [];
  const addWindow = (x: number, y: number, z: number, side: number) => {
    const { frame, pane } = opening(0.17, 0.24, [x, y, z], trim, side);
    parts.push(...frame);
    panes.push(pane);
  };
  for (let floor = 0; floor < floors; floor++) {
    const y = PLINTH + FLOOR * floor + 0.35;
    addWindow(-width * 0.32, y, front, 0);
    addWindow(width * 0.32, y, front, 0);
    if (floor > 0) addWindow(0, y, front, 0);
    addWindow(-width / 2, y, 0.02, -1);
    addWindow(width / 2, y, 0.02, 1);
  }
  if (floors === 2) {
    parts.push(box([width * 0.92, 0.035, 0.2], shade(trim, -0.1), [0, PLINTH + FLOOR + 0.1, front + 0.1]));
    for (let post = 0; post <= 12; post++) {
      const x = -width * 0.44 + (post / 12) * width * 0.88;
      parts.push(box([0.014, 0.16, 0.014], trim, [x, PLINTH + FLOOR + 0.19, front + 0.185]));
    }
    parts.push(box([width * 0.92, 0.022, 0.026], trim, [0, PLINTH + FLOOR + 0.275, front + 0.185]));
  }

  return {
    shell: joined(parts),
    panes: joined(panes),
    door: [0, PLINTH + doorHeight + 0.14, front + 0.08],
    chimney,
    middle: PLINTH + height / 2,
  };
}
