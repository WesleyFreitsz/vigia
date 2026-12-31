import * as THREE from 'three';
import { BeamDirector } from './beam-director';
import { random, smooth, softDisc } from './craft';
import { buildHouse } from './house';
import { buildBoat, buildLand, buildLantern, groundAt, LANTERN } from './landscape';
import { plots } from './plots';
import { Sea } from './sea';

export interface HouseState {
  plot: number;
  status: 'new' | 'up' | 'suspect' | 'down';
  slow: boolean;
}

export interface Inset {
  top: number;
  right: number;
}

interface House {
  state: HouseState | null;
  group: THREE.Group;
  shell: THREE.Mesh;
  panes: THREE.MeshBasicMaterial;
  spill: THREE.MeshBasicMaterial;
  halo: THREE.MeshBasicMaterial;
  reflection: THREE.Color;
  target: THREE.Vector3;
  roof: THREE.Vector3;
  chimney: THREE.Vector3;
  brightness: number;
  flare: number;
}

const SODIUM = new THREE.Color('#ffa63d');
const SIGNAL = new THREE.Color('#ff2f1c');
const LAMP = new THREE.Color('#ffe9bd');
const DARK_PANE = new THREE.Color('#0d1a1f');
const PUFFS = 6;
const FOV = 26;
const FAR = 90;
const HAZE = 0.012;
const USUAL_DISTANCE = 34;
const PITCH = 0.2;
const CENTER = new THREE.Vector3(0.3, 2.1, 0);
const WIDE = { width: 14.4, height: 8.3 };
const NARROW = { width: 12.6, height: 8.3 };
const BOAT = { x: 0.6, z: 3.7 };

export function skyColor({ y }: THREE.Vector3, target: THREE.Color): THREE.Color {
  const height = Math.max(0, y);
  return target
    .set('#3a7f86')
    .lerp(new THREE.Color('#14505f'), smooth(0, 0.16, height))
    .lerp(new THREE.Color('#082531'), smooth(0.1, 0.5, height));
}

export function sky(): THREE.Mesh {
  const geometry = new THREE.SphereGeometry(46, 40, 48);
  const position = geometry.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  const direction = new THREE.Vector3();
  const tone = new THREE.Color();
  for (let index = 0; index < position.count; index++) {
    skyColor(direction.fromBufferAttribute(position, index).normalize(), tone).toArray(colors, index * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false }),
  );
}

function stars(): THREE.Points {
  const next = random(99);
  const positions = Array.from({ length: 260 }, () => {
    const angle = Math.PI * (1.05 + next() * 0.9);
    const height = 0.14 + next() ** 1.4 * 0.75;
    const reach = Math.sqrt(1 - height * height) * 44;
    return [Math.cos(angle) * reach, height * 44, Math.sin(angle) * reach];
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions.flat(), 3));
  return new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      color: '#d3e6df',
      size: 1.7,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.6,
      fog: false,
    }),
  );
}

function mountains(): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(90, 6, 90, 1);
  const position = geometry.getAttribute('position');
  for (let index = 0; index < position.count; index++) {
    const x = position.getX(index);
    const top = position.getY(index) > 0;
    const ridge = 2.7 + Math.sin(x * 0.21 + 1) * 1.1 + Math.sin(x * 0.47) * 0.5 + Math.sin(x * 1.3) * 0.16;
    position.setY(index, top ? ridge : -2);
  }
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: '#0e3844', fog: false }));
  mesh.position.z = -24;
  return mesh;
}

function openSea(): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(130, 32),
    new THREE.MeshStandardMaterial({ color: '#115565', roughness: 0.3, metalness: 0.05 }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, -0.06, -14);
  return mesh;
}

function beamMaterial(color: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { color: { value: color }, strength: { value: 1 } },
    vertexShader: `
      varying float along;
      varying vec3 surface;
      varying vec3 eye;
      void main() {
        along = uv.y;
        surface = normalize(normalMatrix * normal);
        vec4 world = modelViewMatrix * vec4(position, 1.0);
        eye = normalize(-world.xyz);
        gl_Position = projectionMatrix * world;
      }`,
    fragmentShader: `
      uniform vec3 color;
      uniform float strength;
      varying float along;
      varying vec3 surface;
      varying vec3 eye;
      void main() {
        float edge = pow(abs(dot(normalize(surface), normalize(eye))), 1.8);
        gl_FragColor = vec4(color, edge * pow(along, 1.6) * strength);
      }`,
  });
}

export class Village {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 1, FAR);
  readonly moon = new THREE.DirectionalLight('#a9d0dc', 2.1);
  readonly beamColor = LAMP.clone();
  readonly direction = new THREE.Vector3(0, -0.2, 1).normalize();
  private readonly director = new BeamDirector();
  private readonly heavens = new THREE.Group().add(sky(), stars());
  private readonly haze = new THREE.FogExp2('#134552', HAZE);
  private readonly sea = new Sea();
  private readonly houses: House[];
  private readonly boat: THREE.Mesh;
  private readonly spot = new THREE.SpotLight(LAMP, 260, 30, 0.12, 0.7, 1.3);
  private readonly shaft: THREE.Mesh<THREE.ConeGeometry, THREE.ShaderMaterial>;
  private readonly lampGlass: THREE.MeshBasicMaterial;
  private readonly lampHalo: THREE.Sprite;
  private readonly lampReflection: THREE.Color;
  private readonly smoke: THREE.Points;
  private readonly lantern = new THREE.Vector3(...LANTERN);
  private readonly wanted = new THREE.Vector3();
  private readonly tint = new THREE.Color();
  private readonly pointer = { x: 0, y: 0 };
  private readonly drift = { x: 0, y: 0 };
  private distance = 24;
  private swell = 0;

  constructor() {
    const { scene } = this;
    scene.background = this.haze.color;
    scene.fog = this.haze;
    scene.add(this.heavens, mountains(), openSea(), this.sea.surface, this.sea.shimmer);

    const matter = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      side: THREE.DoubleSide,
    });
    const land = new THREE.Mesh(buildLand(), matter);
    land.castShadow = land.receiveShadow = true;
    this.boat = new THREE.Mesh(buildBoat(), matter);
    scene.add(land, this.boat);

    const lantern = buildLantern();
    const brass = new THREE.Mesh(
      lantern.metal,
      new THREE.MeshStandardMaterial({ color: '#c8963e', metalness: 0.9, roughness: 0.34 }),
    );
    this.lampGlass = new THREE.MeshBasicMaterial({ color: LAMP });
    scene.add(brass, new THREE.Mesh(lantern.glass, this.lampGlass));
    const disc = softDisc();
    this.lampHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: disc,
        color: LAMP,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    this.lampHalo.position.copy(this.lantern);
    this.lampReflection = this.sea.reflect(LANTERN[0], 0, 0.55, 0.34, 4.2);
    scene.add(this.lampHalo);

    this.houses = plots.map((_, plot) => this.raiseHouse(plot, matter, disc));

    const length = 15;
    const cone = new THREE.ConeGeometry(0.115 * length, length, 48, 1, true).translate(0, -length / 2, 0);
    this.shaft = new THREE.Mesh(cone, beamMaterial(this.beamColor));
    this.shaft.position.copy(this.lantern);
    this.shaft.renderOrder = 3;
    this.spot.position.copy(this.lantern);
    scene.add(this.shaft, this.spot, this.spot.target);

    this.moon.position.set(-9, 11, 9);
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(2048, 2048);
    Object.assign(this.moon.shadow.camera, { left: -9, right: 9, top: 9, bottom: -7, near: 1, far: 34 });
    this.moon.shadow.bias = -0.0005;
    this.moon.shadow.normalBias = 0.025;
    scene.add(this.moon, new THREE.HemisphereLight('#4f93a3', '#1c2a24', 0.75));

    this.smoke = this.raiseSmoke(disc);
    scene.add(this.smoke);
  }

  setHouses(states: HouseState[]): void {
    this.houses.forEach((house, plot) => {
      house.state = states.find((state) => state.plot === plot) ?? null;
      house.group.visible = house.state !== null;
    });
    this.director.setDark(states.filter(({ status }) => status === 'down').map(({ plot }) => plot));
  }

  visit(plot: number): void {
    this.director.visit(plot);
  }

  focus(plot: number | null): void {
    this.director.focus(plot);
  }

  point(x: number, y: number): void {
    Object.assign(this.pointer, { x, y });
  }

  frame(width: number, height: number, inset: Inset): void {
    const free = { width: width - inset.right, height: height - inset.top };
    const need = free.width / free.height < 1.35 ? NARROW : WIDE;
    const pixelsPerUnit = Math.min(free.width / need.width, free.height / need.height);
    this.distance = height / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * pixelsPerUnit);
    const reach = Math.max(1, this.distance / USUAL_DISTANCE);
    this.heavens.scale.setScalar(reach);
    this.haze.density = HAZE / reach;
    this.camera.far = FAR * reach;
    this.camera.aspect = width / height;
    this.camera.setViewOffset(width, height, inset.right / 2, -inset.top / 2, width, height);
    this.placeCamera();
  }

  locate(plot: number, target: THREE.Vector3): THREE.Vector3 {
    return target.copy(this.houses[plot].roof).project(this.camera);
  }

  pick(raycaster: THREE.Raycaster): number | null {
    const shells = this.houses.filter(({ state }) => state).map(({ shell }) => shell);
    const [hit] = raycaster.intersectObjects(shells, false);
    return hit ? this.houses.findIndex(({ shell }) => shell === hit.object) : null;
  }

  animate(time: number, delta: number): void {
    const ease = (speed: number) => 1 - Math.exp(-delta * speed);
    this.drift.x += (this.pointer.x - this.drift.x) * ease(2.5);
    this.drift.y += (this.pointer.y - this.drift.y) * ease(2.5);
    this.placeCamera();

    const aim = this.director.aim(time);
    this.turnBeam(aim.plot, aim.alarm, time, ease);
    this.lightHouses(aim.plot, time, delta, ease);

    const storm = this.houses.some(({ state }) => state?.status === 'down') ? 1 : 0;
    this.swell += (storm - this.swell) * ease(0.7);
    this.sea.move(time, this.swell);
    const rise = this.sea.heightAt(BOAT.x, BOAT.z, time, this.swell);
    const bow = this.sea.heightAt(BOAT.x + 0.7, BOAT.z, time, this.swell);
    const side = this.sea.heightAt(BOAT.x, BOAT.z + 0.4, time, this.swell);
    this.boat.position.set(BOAT.x, rise - 0.03, BOAT.z);
    this.boat.rotation.set((side - rise) * 1.2, 0.35, (bow - rise) * 1.1);
    this.blowSmoke(time);
  }

  private placeCamera(): void {
    const { camera, distance, drift } = this;
    camera.position.set(
      CENTER.x + drift.x * distance * 0.05,
      CENTER.y + Math.sin(PITCH - drift.y * 0.05) * distance,
      CENTER.z + Math.cos(PITCH) * distance,
    );
    camera.lookAt(CENTER);
    camera.updateMatrixWorld();
  }

  private turnBeam(plot: number | null, alarm: boolean, time: number, ease: (speed: number) => number): void {
    const { wanted, direction, lantern } = this;
    if (plot === null) {
      const swing = Math.sin(time * 0.34);
      wanted.set(-3.5 + swing * 11, 0.4, 13 - swing * 4);
    } else {
      wanted.copy(this.houses[plot].target);
    }
    direction.lerp(wanted.sub(lantern).normalize(), ease(plot === null ? 1.6 : 6)).normalize();
    this.beamColor.lerp(alarm ? SIGNAL : LAMP, ease(4));

    this.shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), direction);
    this.shaft.material.uniforms['strength'].value = alarm ? 0.5 : 0.4;
    this.spot.target.position.copy(lantern).add(direction);
    this.spot.color.copy(this.beamColor);
    this.lampGlass.color.copy(this.beamColor).multiplyScalar(1.6);
    this.lampReflection.copy(this.beamColor).multiplyScalar(0.8);

    const towardEye = this.wanted.copy(this.camera.position).sub(lantern).normalize().dot(direction);
    this.lampHalo.scale.setScalar(2.2 + Math.max(0, towardEye) ** 24 * 4);
    this.lampHalo.material.color.copy(this.beamColor).multiplyScalar(0.75);
  }

  private lightHouses(
    visited: number | null,
    time: number,
    delta: number,
    ease: (speed: number) => number,
  ): void {
    this.houses.forEach((house, plot) => {
      const { state } = house;
      const alive = state !== null && state.status !== 'down';
      if (visited === plot && alive) house.flare = 1;
      house.flare = Math.max(0, house.flare - delta * 1.4);

      const tremble = Math.sin(time * 9 + plot * 2) * 0.5 + Math.sin(time * 23 + plot) * 0.5;
      const steady = !alive
        ? 0
        : state.status === 'new'
          ? 0.2
          : state.status === 'suspect' || state.slow
            ? 0.32 + tremble * 0.13
            : 0.86;
      house.brightness += (steady - house.brightness) * ease(state?.slow ? 14 : 5);
      const power = house.brightness * (1 + house.flare * 0.7);
      const down = state?.status === 'down';

      house.panes.color.copy(DARK_PANE).lerp(this.tint.copy(SODIUM).multiplyScalar(1.7), power);
      const cast = down ? SIGNAL : SODIUM;
      house.spill.color.copy(cast).multiplyScalar(down ? 0.34 : power * 0.5);
      house.halo.color.copy(cast).multiplyScalar(down ? 0.26 : power * 0.24);
      house.reflection.copy(cast).multiplyScalar(state === null ? 0 : down ? 0.3 : power * 0.75);
    });
  }

  private raiseHouse(plot: number, matter: THREE.Material, disc: THREE.Texture): House {
    const place = plots[plot];
    const model = buildHouse(place, plot + 1);
    const ground = groundAt(place.x, place.z);
    const group = new THREE.Group();
    group.position.set(place.x, ground, place.z);
    group.rotation.y = place.turn;
    group.visible = false;

    const shell = new THREE.Mesh(model.shell, matter);
    shell.castShadow = shell.receiveShadow = true;
    const panes = new THREE.MeshBasicMaterial({ color: DARK_PANE });
    const glow = () =>
      new THREE.MeshBasicMaterial({
        map: disc,
        color: '#000000',
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      });
    const spill = glow();
    const halo = glow();
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.3), spill);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(0, 0.035, 0.78);
    const wash = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.5), halo);
    wash.position.set(0, model.middle, 0.53);
    group.add(shell, new THREE.Mesh(model.panes, panes), pool, wash);
    this.scene.add(group);
    group.updateMatrixWorld(true);

    const row = place.z > 0 ? 1 : place.z > -1 ? 0.5 : 0.28;
    return {
      state: null,
      group,
      shell,
      panes,
      spill,
      halo,
      reflection: this.sea.reflect(place.x, place.z, row, 0.3, 1.9),
      target: group.localToWorld(new THREE.Vector3(0, model.middle, 0.3)),
      roof: group.localToWorld(new THREE.Vector3(0, model.chimney[1] + 0.1, 0)),
      chimney: group.localToWorld(new THREE.Vector3(...model.chimney)),
      brightness: 0,
      flare: 0,
    };
  }

  private raiseSmoke(disc: THREE.Texture): THREE.Points {
    const count = plots.length * PUFFS;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 4), 4));
    const points = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        map: disc,
        size: 0.62 / Math.tan(THREE.MathUtils.degToRad(FOV / 2)),
        vertexColors: true,
        transparent: true,
        depthWrite: false,
      }),
    );
    points.frustumCulled = false;
    return points;
  }

  private blowSmoke(time: number): void {
    const position = this.smoke.geometry.getAttribute('position') as THREE.BufferAttribute;
    const color = this.smoke.geometry.getAttribute('color') as THREE.BufferAttribute;
    this.houses.forEach(({ state, chimney, brightness }, plot) => {
      const density = state?.status === 'up' ? Math.min(1, brightness * 1.2) : 0;
      for (let puff = 0; puff < PUFFS; puff++) {
        const age = (time * 0.13 + puff / PUFFS + plot * 0.37) % 1;
        const index = plot * PUFFS + puff;
        position.setXYZ(
          index,
          chimney.x + age * age * 0.75 + Math.sin(age * 5 + plot) * 0.06,
          chimney.y + age * 1.15,
          chimney.z,
        );
        const fade = Math.sin(Math.min(1, age * 1.05) * Math.PI) * 0.3 * density;
        color.setXYZW(index, 0.62, 0.76, 0.77, fade);
      }
    });
    position.needsUpdate = color.needsUpdate = true;
  }
}
