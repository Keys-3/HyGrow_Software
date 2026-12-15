import {
  AmbientLight, BufferGeometry, CatmullRomCurve3, Color,
  CylinderGeometry, DirectionalLight, DoubleSide, Float32BufferAttribute, Group,
  HemisphereLight, Line, LineBasicMaterial, Mesh, MeshLambertMaterial,
  OrthographicCamera, PCFShadowMap, PlaneGeometry, Scene, SphereGeometry, TorusGeometry,
  TubeGeometry, Vector3, WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const TAU = 2 * Math.PI;
const point = (x: number, y: number, z: number) => new Vector3(x, y, z);
const smooth = (v: number) => {
  const t = Math.min(1, Math.max(0, v));
  return t * t * (3 - 2 * t);
};

// A curled leaf blade. Outer leaves spread out, inner leaves stand upright.
function blade(index: number, count: number, seed: number) {
  const layer = index / count;
  const length = (1.05 + 0.16 * Math.cos(index * 8 + seed)) * (1 - layer * .28);
  const bend = 1.76 - layer * 1.49;
  const width = length * (.37 + .082 * Math.cos(index * 4));
  const base = new Color('#075332');
  const vein = new Color('#d7ef90');
  const tip = new Color().setHSL(.323 - layer * .11 + Math.sin(index * 4 + seed) * .025, .68, .245 + layer * .195);
  const vertices: number[] = [], colors: number[] = [], indices: number[] = [];
  const rows = 32, cols = 20;
  for (let i = 0; i <= rows; i++) {
    const u = i / rows;
    const tilt = .67 - .61 * layer;
    const angle = tilt + bend * u;
    const spread = (Math.cos(tilt) - Math.cos(angle)) * length / bend;
    const height = (Math.sin(angle) - Math.sin(tilt)) * length / bend;
    const half = width * Math.pow(Math.sin(Math.PI * u), .54) * (.64 + .86 * u);
    for (let j = 0; j <= cols; j++) {
      const v = j * 2 / cols - 1;
      const wave = Math.sin(29 * u + seed + v * 3) + .46 * Math.sin(58 * u + index + v * 6);
      const fold = half * (.42 * v * v + .11 * Math.abs(v) + .14 * v ** 4 * wave);
      vertices.push(half * v * (1 + .092 * wave * v * v) + .055 * u * u * Math.sin(seed + index),
        height + fold * Math.sin(angle), spread - fold * Math.cos(angle));
      const color = base.clone().lerp(tip, Math.pow(u, .78));
      const rib = j === cols / 2 ? .24 * (1 - u) : .046 * Math.cos(40 * u - 10 * Math.abs(v));
      color.lerp(vein, Math.max(0, rib)).multiplyScalar(1 + .08 * wave);
      colors.push(color.r, color.g, color.b);
      if (i && j) {
        const n = i * (cols + 1) + j;
        indices.push(n - cols - 2, n - 1, n, n - cols - 2, n, n - cols - 1);
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function bundle(parts: BufferGeometry[]) {
  const geo = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return geo;
}

function roots(seed: number) {
  const parts = [];
  for (let i = 0; i < 21; i++) {
    const a = i * 2.4 + seed;
    const span = .08 + .23 * (i % 4) / 3;
    const length = .62 + .59 * (.5 + .5 * Math.cos(seed + i * 7));
    const strand = Array.from({ length: 10 }, (_, j) => {
      const t = j / 9;
      const r = span * (.48 + t);
      return point(Math.cos(a) * r + .033 * Math.sin(14 * t + i) + .1 * t * t,
        -length * t, Math.sin(a) * r + .03 * Math.cos(j * 2 + i));
    });
    const path = new CatmullRomCurve3(strand);
    parts.push(new TubeGeometry(path, 19, .009 + (i % 3) * .003, 4, false));
    for (let branch = 1; branch <= 2; branch++) {
      const p = path.getPoint(.2 * branch + (i % 3) * .075);
      const sign = branch === 1 ? 1 : -1;
      const fork = new CatmullRomCurve3([p, p.clone().add(point(.08 * sign, -.09, .02)),
        p.clone().add(point(.12 * sign, -.23, .04)), p.clone().add(point(.155 * sign, -.34, .025))]);
      parts.push(new TubeGeometry(fork, 7, .006, 3, false));
    }
  }
  return bundle(parts);
}

export function createGarden(canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  const scene = new Scene();
  const camera = new OrthographicCamera(-3, 3, 2.5, -2.5, .1, 40);
  // One studio light rig for both themes.
  scene.add(new HemisphereLight(0xfffbea, 0x9bbdc4, 1.35), new AmbientLight(0xffffff, .24));
  const key = new DirectionalLight(0xfff7da, 1.72);
  key.position.set(3, 8, 5);
  const rim = new DirectionalLight(0xd6ffe8, 1.22);
  rim.position.set(-4, 3, -3);
  scene.add(key, rim);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  key.castShadow = true;
  key.shadow.mapSize.set(768, 768);
  Object.assign(key.shadow.camera, { left: -3.5, right: 3.5, top: 3.5, bottom: -3.5, near: 1, far: 17 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = .015;
  key.shadow.radius = 3;
  const solid = (color: string) => new MeshLambertMaterial({ color });
  const ivory = solid('#eae7d8'), sage = solid('#9bac9c'), graphite = solid('#364640');
  const deep = solid('#244557'), rubber = solid('#233836'), cream = solid('#ece5bb');
  const water = new MeshLambertMaterial({ color: '#42b9da', opacity: .44, transparent: true, depthWrite: false });
  const leaf = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  const air = solid('#b3f2f3');
  const box = (w: number, h: number, d: number, r: number, material: MeshLambertMaterial, x: number, y: number, z: number) => {
    const mesh = new Mesh(new RoundedBoxGeometry(w, h, d, 3, r), material);
    mesh.position.set(x, y, z);
    scene.add(mesh);
    return mesh;
  };

  // Front cutaway, return pipe and a removable growing deck.
  box(4.68, .23, 1.91, .11, sage, 0, -1.01, 0);
  box(4.8, .22, 2.02, .1, ivory, 0, -.89, 0);
  box(4.54, 1.48, .12, .06, deep, 0, -.15, -.86);
  box(4.55, .07, 1.82, .03, deep, 0, -.77, 0);
  for (const edge of [-1, 1]) {
    box(.17, 1.52, 1.87, .07, ivory, 2.24 * edge, -.12, 0);
    box(.28, .1, 1.56, .04, graphite, 1.81 * edge, -1.15, 0);
  }
  box(4.86, .29, 2.06, .13, ivory, 0, .66, 0).receiveShadow = true;
  box(4.72, .07, 1.98, .03, sage, 0, .5, 0);
  box(4.3, .92, 1.76, .04, water, 0, -.3, .04);
  const surface = new Mesh(new PlaneGeometry(4.3, 1.76, 44, 9), water);
  surface.rotation.x = -Math.PI / 2;
  surface.position.set(0, .16, .04);
  scene.add(surface);
  const ripple = new Line(new BufferGeometry().setFromPoints(Array.from({length: 45}, (_, i) => point(i * 4.3 / 44 - 2.15, .16, .93))),
    new LineBasicMaterial({ color: '#a4eff0' }));
  scene.add(ripple);
  const pipe = new CatmullRomCurve3([point(1.89, -.56, .2), point(2.42, -.56, .2), point(2.57, -.39, .2),
    point(2.57, .76, .2), point(2.4, .96, .2), point(2.09, .96, .2), point(1.99, .74, .2)]);
  scene.add(new Mesh(new TubeGeometry(pipe, 48, .067, 10, false), graphite));
  box(.41, .32, .48, .055, graphite, 1.87, -.59, .2);
  for (const h of [-.22, .58]) {
    const joint = new Mesh(new CylinderGeometry(.091, .091, .12, 20), sage);
    joint.position.set(2.57, h, .2);
    scene.add(joint);
  }
  // Instrument face and four measurement marks.
  box(1.16, .36, .1, .046, rubber, 0, .646, 1.04);
  const lights = ['#ffa48d', '#91dcff', '#93e7a0', '#ffc369'].map((color, i) => {
    return box(.165, .063, .02, .01, solid(color), (i - 1.5) * .24, .646, 1.101);
  });
  const clay = solid('#845436');
  const plants = [-1.44, 0, 1.44].map((x, index) => {
    const z = index === 1 ? -.08 : .04;
    const cup = new Mesh(new CylinderGeometry(.335, .24, .51, 32), graphite);
    cup.position.set(x, .57, z);
    scene.add(cup);
    const lip = new Mesh(new TorusGeometry(.325, .048, 9, 36), rubber);
    lip.rotation.x = Math.PI / 2;
    lip.position.set(x, .827, z);
    scene.add(lip);
    const pebbles = Array.from({length: 20}, (_, j) => {
      const a = j * 2.4, r = Math.sqrt(j / 20) * .241;
      return new SphereGeometry(.054 + .014 * Math.sin(j), 7, 5)
        .translate(x + r * Math.cos(a), .833, z + r * Math.sin(a));
    });
    const medium = new Mesh(bundle(pebbles), clay);
    medium.receiveShadow = true;
    scene.add(medium);
    const crown = new Group();
    crown.position.set(x, .843, z);
    const count = 24;
    // Merge the blade geometry into three whorls to keep draw calls low.
    for (let layer = 0; layer < 3; layer++) {
      const leaves = Array.from({length: 8}, (_, j) => {
        const i = 8 * layer + j;
        const geo = blade(i, count, index * 13);
        geo.rotateY(2.4 * i + index);
        geo.translate(0, i * .008, 0);
        return geo;
      });
      const whorl = new Mesh(bundle(leaves), leaf);
      whorl.castShadow = true;
      whorl.receiveShadow = true;
      crown.add(whorl);
    }
    const root = new Mesh(roots(index), cream);
    root.position.set(x, .36, z);
    scene.add(crown, root);
    return { crown, root };
  });
  const bead = new SphereGeometry(1, 8, 6);
  const flow = Array.from({length: 5}, () => {
    const pulse = new Mesh(new SphereGeometry(.076, 10, 6), air);
    scene.add(pulse);
    return pulse;
  });
  const bubbles = Array.from({length: 22}, () => {
    const dot = new Mesh(bead, air);
    scene.add(dot);
    return dot;
  });

  function resize() {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, width < 480 ? 1.5 : 1.8);
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
      renderer.setDrawingBufferSize(width, height, ratio);
    }
    const span = Math.max(6.2, 5.07 * width / height);
    camera.left = -span / 2;
    camera.right = span / 2;
    camera.top = span / 2 * height / width;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
  }

  function draw(progress: number, seconds: number, selected: number, cropStage?: number) {
    const grow = cropStage ?? smooth(progress * 1.16);
    // Lower the camera to the roots in the middle of the tour, then orbit the mature crop.
    const waterView = Math.sin(Math.PI * progress) ** 4;
    const view = smooth(progress);
    const yaw = .43 - .92 * view;
    const elevation = .46 - .18 * view - .31 * waterView;
    const target = .37 + .14 * view - .21 * waterView;
    camera.position.set(11 * Math.sin(yaw), target + 11 * Math.tan(elevation), 11 * Math.cos(yaw));
    camera.lookAt(0, target, 0);
    plants.forEach(({ crown, root }, i) => {
      const size = i === 1 ? .67 + grow * .72 : cropStage === undefined ? 1.06 + .07 * grow : .52 + .61 * grow;
      crown.scale.set(size, size * (1.22 + i * .06), size);
      crown.rotation.z = Math.sin(seconds * 1.32 + i) * .026;
      crown.children.forEach((layer, j) => {
        const opening = i === 1 ? smooth(progress * 2.1 - (2 - j) * .41) : 1;
        layer.scale.setScalar(.48 + opening * .52);
        layer.rotation.y = j * .015 * Math.sin(seconds + i) + opening * .17;
      });
      root.scale.y = i === 1 ? .42 + .58 * grow : cropStage === undefined ? .96 : .46 + .5 * grow;
      root.rotation.z = .034 * Math.sin(seconds * 1.1 + i);
    });
    lights.forEach((light, i) => {
      light.scale.y = i === selected ? 2.25 : 1;
      light.material.emissive.setScalar(i === selected ? .3 : 0);
    });
    const wave = (x: number) => .025 * Math.sin(x * 4 - seconds * 2.1) + .012 * Math.sin(x * 7 + seconds * 1.6);
    const top = surface.geometry.attributes.position;
    for (let i = 0; i < top.count; i++) top.setZ(i, wave(top.getX(i)));
    top.needsUpdate = true;
    const line = ripple.geometry.attributes.position;
    for (let i = 0; i < line.count; i++) line.setY(i, .16 + wave(line.getX(i)));
    line.needsUpdate = true;
    bubbles.forEach((dot, i) => {
      const t = (seconds * (.21 + (i % 5) * .048) + i * .748) % 1;
      dot.position.set(-2.04 + (i * 1.873 % 4.08) + .043 * Math.sin(t * TAU + i), -.69 + .85 * t, .27 + (i % 6) * .081);
      dot.scale.setScalar((.013 + (i % 4) * .006) * Math.sin(t * Math.PI));
    });
    flow.forEach((pulse, i) => pipe.getPointAt((seconds * .34 + i / flow.length) % 1, pulse.position));
    renderer.render(scene, camera);
  }

  return {
    draw, resize,
    dispose() {
      const geometries = new Set<BufferGeometry>(), materials = new Set<MeshLambertMaterial | LineBasicMaterial>();
      scene.traverse(item => {
        if (item instanceof Mesh || item instanceof Line) {
          geometries.add(item.geometry);
          materials.add(item.material);
        }
      });
      geometries.forEach(geometry => geometry.dispose());
      materials.forEach(material => material.dispose());
      key.shadow.dispose();
      renderer.dispose();
    },
  };
}
