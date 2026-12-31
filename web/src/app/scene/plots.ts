export interface Plot {
  x: number;
  z: number;
  turn: number;
  width: number;
  floors: 1 | 2;
  wall: string;
  trim: string;
}

const QUAY = 1.12;
const MIDDLE = -0.5;
const UPPER = -2.12;

export const plots: Plot[] = [
  { x: -0.25, z: MIDDLE, turn: 0.1, width: 1.18, floors: 2, wall: '#e8dcc3', trim: '#2f6f8a' },
  { x: -2.6, z: QUAY, turn: 0.14, width: 1.22, floors: 1, wall: '#d79a3c', trim: '#f1e7d2' },
  { x: 0.95, z: QUAY, turn: -0.1, width: 1.1, floors: 1, wall: '#5c93a3', trim: '#f1e7d2' },
  { x: -2.15, z: MIDDLE, turn: 0.2, width: 1.06, floors: 1, wall: '#c8806c', trim: '#f1e7d2' },
  { x: -1.15, z: UPPER, turn: 0.12, width: 1.14, floors: 1, wall: '#e8dcc3', trim: '#4f7d5a' },
  { x: 1.8, z: MIDDLE, turn: -0.18, width: 1.08, floors: 1, wall: '#86a77f', trim: '#f1e7d2' },
  { x: -4.45, z: QUAY, turn: 0.26, width: 1.12, floors: 2, wall: '#e8dcc3', trim: '#a5493a' },
  { x: 0.75, z: UPPER, turn: -0.08, width: 1.1, floors: 1, wall: '#d9b26a', trim: '#2f6f8a' },
  { x: -4, z: MIDDLE, turn: 0.28, width: 1.1, floors: 1, wall: '#7fa3a8', trim: '#f1e7d2' },
  { x: -0.82, z: QUAY, turn: 0.04, width: 1.04, floors: 1, wall: '#d8c9ad', trim: '#4f7d5a' },
  { x: -3.05, z: UPPER, turn: 0.22, width: 1.08, floors: 2, wall: '#cf8f5e', trim: '#f1e7d2' },
  { x: -4.9, z: UPPER, turn: 0.32, width: 1.04, floors: 1, wall: '#e2d3b4', trim: '#2f6f8a' },
];
