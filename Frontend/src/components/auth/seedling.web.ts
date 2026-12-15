import * as T from 'three';

// Curved leaves have a raised spine, rolled edges and a tapered tip.
export function leafSurface(length: number, width: number) {
  const geometry = new T.BufferGeometry();
  const vertices: number[] = [], triangles: number[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24, span = Math.sin(t * Math.PI) ** .72;
    for (let j = 0; j <= 12; j++) {
      const u = (j - 6) / 6;
      vertices.push(u * width * span, t * length, span * (.13 - .1 * Math.abs(u)) + .36 * t * t);
      const a = i * 13 + j;
      if (i && j) triangles.push(a - 14, a - 13, a, a - 14, a, a - 1);
    }
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}

export function studio(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-2, 2, 2, -2, .1, 40);
  camera.position.set(0, 2.2, 10);
  camera.lookAt(0, 0, 0);
  const plant = new T.Group();
  scene.add(plant, new T.HemisphereLight(0xfff8eb, 0xe1b596, 1.6));
  const sun = new T.DirectionalLight(0xfff3d8, 2.35);
  sun.position.set(-4, 6, 4);
  const rim = new T.DirectionalLight(0xffebc8, 2.1);
  rim.position.set(3, 3, -4);
  scene.add(sun, rim);
  const materials = new Map<number, T.MeshStandardMaterial>();
  function mesh(parent: T.Object3D, geometry: T.BufferGeometry, color: number, x=0, y=0, z=0) {
    if (!materials.has(color)) materials.set(color, new T.MeshStandardMaterial({ color, roughness: .87, side: T.DoubleSide }));
    const shape = new T.Mesh(geometry, materials.get(color));
    parent.add(shape);
    shape.position.set(x,y,z);
    return shape;
  }
  function curve(parent:T.Object3D, coords:number[][], radius:number, color:number) {
    const line = new T.CatmullRomCurve3(coords.map(([x,y,z]) => new T.Vector3(x,y,z)));
    return mesh(parent, new T.TubeGeometry(line,16,radius,6),color);
  }
  let tilt=0;
  return {
    plant, mesh, curve,
    resize() {
      const w=canvas.clientWidth, h=canvas.clientHeight;
      if(!w||!h)return;
      const half=Math.max(1.94,1.72*h/w);
      camera.top=half; camera.bottom=-half; camera.right=half*w/h; camera.left=-camera.right;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.65));
      renderer.setSize(w,h,false);
    },
    draw(time:number, target:number, turn:number) {
      tilt+=(target-tilt)*.09;
      plant.rotation.y = turn + tilt * .34 + Math.sin(time*.48)*.095;
      renderer.render(scene,camera);
    },
    dispose() {
      scene.traverse(object=>{if(object instanceof T.Mesh)object.geometry.dispose();});
      materials.forEach(m=>m.dispose());
      renderer.dispose();
    },
  };
}

export function seedling(canvas: HTMLCanvasElement) {
  const { plant, mesh, curve, draw, resize, dispose } = studio(canvas);
  // A turned clay planter, ribbed lower half and two rounded lips.
  const profile = [[0,-1.63],[.62,-1.63],[.68,-1.58],[.83,-.66],[.81,-.6],[.73,-.61],[.71,-.85],[0,-.86]];
  mesh(plant,new T.LatheGeometry(profile.map(([x,y])=>new T.Vector2(x,y)),80),0xc06139);
  for (let i=0; i<44; i++) {
    const a = i * Math.PI / 22;
    const flute = mesh(plant,new T.CapsuleGeometry(.042,.71,4,8),0xd5784c,.743*Math.cos(a),-1.185,.743*Math.sin(a));
    flute.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),new T.Vector3(.16*Math.cos(a),1,.16*Math.sin(a)).normalize());
  }
  for (const [r,h,tone,thick] of [[.84,-.62,0xe28755,.094],[.81,-.74,0x9d452d,.035],[.68,-1.58,0xc56440,.055]]) {
    mesh(plant,new T.TorusGeometry(r,thick,14,72),tone,0,h).rotation.x = Math.PI/2;
  }
  mesh(plant, new T.CylinderGeometry(.77,.7,.08,64),0x422f22,0,-.67);
  const pebble = new T.SphereGeometry(1,10,7);
  for(let i=0; i<53; i++) {
    const a=i*2.4, r=.68*Math.sqrt(i/53);
    mesh(plant,pebble,[0x81432a,0x693524,0xa35431][i%3],Math.sin(a)*r,-.626,Math.cos(a)*r).scale.set(.10,.064,.101);
  }
  const stalk = new T.Group();
  plant.add(stalk);
  stalk.position.y = -.60;
  curve(stalk,[[0,0,0],[.05,.52,0],[-.07,1.14,0],[0,1.82,0]],.037,0x638147);
  const leaves = [
    [-.04,1.52,-.06,.32,1.12,.38,0x83b947,-.26],
    [-.06,1.32,-.04,-.73,1.17,.405,0x4e964b,.24],
    [-.05,.95,-.04,1.02,1.42,.48,0x387d42,-.31],
    [0,.64,.04,-1.20,1.40,.46,0x428842,.45],
    [.03,.44,.13,1.47,1.28,.43,0x609e3f,.05],
    [.04,.32,.20,-1.62,1.16,.37,0x86aa3d,-.36],
    [-.02,.90,.31,-.44,.92,.36,0x89b947,.32],
  ];
  const foliage = leaves.map(([x,y,z,angle,len,width,tone,twist]) => {
    const branch = new T.Group();
    stalk.add(branch);
    branch.position.set(x,y,z);
    branch.rotation.order = 'ZXY';
    branch.rotation.y = twist;
    branch.rotation.z = angle;
    mesh(branch,leafSurface(len,width),tone);
    const spine = Array.from({length:9},(_,i)=>{
      const t=i/9;
      return [0,t*len,.13*Math.sin(t*Math.PI)**.72+.36*t*t+.004];
    });
    curve(branch,spine,.008,0xb2ca68);
    return {branch,angle};
  });
  return {
    resize, dispose,
    draw(time:number, target:number, turn:number) {
      foliage.forEach(({branch,angle},i)=>{branch.rotation.z=angle+Math.sin(time*.83+i)*.019;});
      draw(time,target,turn);
    },
  };
}
