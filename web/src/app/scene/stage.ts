import * as THREE from 'three';
import { type HouseState, type Inset, sky, Village } from './village';

const EXPOSURE = 1.12;
const ENVIRONMENT = 0.8;
const START_RATIO = 1.75;
const LOWEST_RATIO = 0.6;
const SLOW_FRAME_SECONDS = 1 / 28;
const SLOW_FRAMES_LIMIT = 30;
const STILL_TIME = 6;

export interface Size {
  width: number;
  height: number;
}

export class Stage {
  private readonly village = new Village();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly environment: THREE.WebGLRenderTarget;
  private readonly raycaster = new THREE.Raycaster();
  private readonly spot = new THREE.Vector3();
  private size: Size = { width: 1, height: 1 };
  private ratio = Math.min(devicePixelRatio, START_RATIO);
  private request = 0;
  private lastFrame = 0;
  private clock = STILL_TIME;
  private slowFrames = 0;
  private plots?: string;

  constructor(
    canvas: HTMLCanvasElement,
    context: WebGL2RenderingContext,
    private readonly still: boolean,
    private readonly painted: () => void,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = EXPOSURE;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;

    const surroundings = new THREE.Scene().add(sky());
    const generator = new THREE.PMREMGenerator(this.renderer);
    this.environment = generator.fromScene(surroundings);
    generator.dispose();
    discard(surroundings);
    this.village.scene.environment = this.environment.texture;
    this.village.scene.environmentIntensity = ENVIRONMENT;
  }

  show(houses: HouseState[]): void {
    this.village.setHouses(houses);
    const plots = houses.map(({ plot }) => plot).join();
    this.renderer.shadowMap.needsUpdate ||= plots !== this.plots;
    this.plots = plots;
    this.settle();
  }

  visit(plot: number): void {
    this.village.visit(plot);
  }

  focus(plot: number | null): void {
    this.village.focus(plot);
    this.settle();
  }

  look(x: number, y: number): void {
    this.village.point(x, y);
  }

  frame(size: Size, inset: Inset): void {
    this.size = size;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(size.width, size.height, false);
    this.village.frame(size.width, size.height, inset);
    if (this.request) this.paint();
    this.settle();
  }

  run(visible: boolean): void {
    cancelAnimationFrame(this.request);
    this.request = 0;
    if (!visible || this.still) return;
    this.lastFrame = performance.now();
    this.request = requestAnimationFrame(this.step);
  }

  locate(plot: number): { x: number; y: number } {
    const { x, y } = this.village.locate(plot, this.spot);
    return { x: ((x + 1) / 2) * this.size.width, y: ((1 - y) / 2) * this.size.height };
  }

  pick(x: number, y: number): number | null {
    const point = new THREE.Vector2((x / this.size.width) * 2 - 1, 1 - (y / this.size.height) * 2);
    this.raycaster.setFromCamera(point, this.village.camera);
    return this.village.pick(this.raycaster);
  }

  dispose(): void {
    this.run(false);
    discard(this.village.scene);
    this.environment.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private readonly step = (now: number) => {
    this.request = requestAnimationFrame(this.step);
    const elapsed = (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    this.slowFrames = elapsed > SLOW_FRAME_SECONDS ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 1);
    if (this.slowFrames > SLOW_FRAMES_LIMIT && this.ratio > LOWEST_RATIO) {
      this.slowFrames = 0;
      this.ratio = Math.max(LOWEST_RATIO, this.ratio * 0.8);
      this.renderer.setPixelRatio(this.ratio);
    }
    const delta = Math.min(0.1, Math.max(0, elapsed));
    this.clock += delta;
    this.village.animate(this.clock, delta);
    this.paint();
  };

  private settle(): void {
    if (!this.still) return;
    for (let pass = 0; pass < 4; pass++) this.village.animate(STILL_TIME, 5);
    this.paint();
  }

  private paint(): void {
    this.renderer.render(this.village.scene, this.village.camera);
    this.painted();
  }
}

function discard(scene: THREE.Scene): void {
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Sprite))
      return;
    object.geometry.dispose();
    for (const material of [object.material].flat() as THREE.Material[]) {
      if ('map' in material && material.map instanceof THREE.Texture) material.map.dispose();
      material.dispose();
    }
  });
}
