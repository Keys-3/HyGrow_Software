import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { leafSurface, studio } from './seedling.web';

// Tabletop cedar glasshouse with an opening roof, pendant light and two planting rows.
export function greenhouse(canvas: HTMLCanvasElement) {
  const { plant, mesh, curve, draw, resize, dispose } = studio(canvas);
  const house = new T.Group();
  house.rotation.y = -.52;
  plant.add(house);
  const oak = 0xd6965d, pine = 0xf2c58d, clay = 0xb96544;
  const glass = new T.MeshStandardMaterial({
    color:0x98dedc, transparent:true, opacity:.16, depthWrite:false, side:T.DoubleSide, roughness:.6,
  });
  const block = (parent:T.Group,w:number,h:number,d:number,x:number,y:number,z:number,color:number) =>
    mesh(parent,new RoundedBoxGeometry(w,h,d,2,Math.min(.055,w*.22,h*.22,d*.22)),color,x,y,z);
  function pane(parent:T.Group,w:number,h:number,x:number,y:number,z:number) {
    const sheet = new T.Mesh(new T.PlaneGeometry(w,h),glass);
    sheet.position.set(x,y,z);
    parent.add(sheet);
    return sheet;
  }

  // Planter base and a recessed soil bed.
  block(house,2.27,.39,1.71,0,-1.095,0,clay);
  block(house,2.37,.13,1.81,0,-.9,0,oak);
  block(house,2.13,.06,1.56,0,-.84,0,0x5b3927);
  for (const side of [-1,1]) {
    for (const end of [-1,1]) {
      block(house,.29,.16,.25,side*.91,-1.32,end*.63,0x80482e);
      block(house,.095,1.6,.095,side*1.09,-.11,end*.81,pine);
    }
    block(house,.12,.11,1.85,side*1.09,.66,0,oak);
    block(house,.058,1.5,.058,side*1.09,-.09,0,oak);
    pane(house,1.62,1.5,side*1.09,-.09,0).rotation.y=Math.PI/2;
    block(house,2.25,.09,.085,0,.66,side*.81,pine);
    pane(house,2.12,1.49,0,-.09,side*.81);
    // Glazed triangular end above the lintel.
    const gable = new T.BufferGeometry();
    gable.setAttribute('position', new T.Float32BufferAttribute([-1.09,.66,0,1.09,.66,0,0,1.51,0],3));
    gable.computeVertexNormals();
    const peak = new T.Mesh(gable,glass);
    peak.position.z=side*.81;
    house.add(peak);
  }

  const roofs = [-1,1].map(side=>{
    const roof = new T.Group();
    roof.position.y=1.53;
    house.add(roof);
    pane(roof,1.46,1.78,side*.73,0,0).rotation.x=-Math.PI/2;
    for (const z of [-.86,0,.86]) block(roof,1.54,.088,.084,side*.73,0,z,pine);
    block(roof,.1,.086,1.85,side*1.46,0,0,oak);
    return {roof,side};
  });
  block(house,.14,.125,1.94,0,1.535,0,oak);
  mesh(house,new T.CylinderGeometry(.018,.018,.36,10),0x614e39,0,1.32,0);
  mesh(house,new T.CylinderGeometry(.072,.232,.15,28),clay,0,1.09,0);
  const sphere = new T.SphereGeometry(1,18,14);
  const bulb = mesh(house,sphere,0xffdf8b,0,1.01,0);
  bulb.scale.setScalar(.093);
  bulb.material.emissive.setHex(0xffad3e);
  const lamp = new T.PointLight(0xffd77a,1.25,2.3);
  lamp.position.y=.91;
  house.add(lamp);

  const crops:T.Group[] = [];
  for (const side of [-1,1]) {
    for (let i=0;i<3;i++) {
      const crop = new T.Group();
      crop.position.set((i-1)*.67,-.815,side*.355);
      crops.push(crop);
      house.add(crop);
      const tall = side<0;
      const h = tall ? 1.22+.26*(i%2) : .44+.17*(i%2);
      curve(crop,[[0,0,0],[.042,h*.36,0],[-.035,h*.79,.01],[0,h,0]],.023,0x527939);
      for (let j=0;j<9;j++) {
        const leaf=mesh(crop,leafSurface(tall?.54:.46,tall?.14:.16),
          [0x38783d,0x579742,0x83b83c,0x92be45][(i+j)%4],0,h*(.12+.1*j),0);
        leaf.rotation.order='YXZ';
        leaf.rotation.set((j%3)*.16,j*2.4+i,tall?1.16-.08*j:1.53-.14*j);
      }
      if(tall) for(let j=0;j<4;j++){
        const x=j%2===0?-.15:.15, y=h*(.77-j*.105);
        curve(crop,[[0,y+.2,0],[x*.77,y+.18,.105],[x,y+.09,.18]],.014,0x497431);
        mesh(crop,sphere,[0xffb735,0xff582a,0xeb3928,0xf97822][j],x,y,.18).scale.set(.14,.132,.14);
        mesh(crop,sphere,0x497431,x,y+.128,.18).scale.set(.073,.023,.073);
      }
    }
  }
  return {
    resize,
    draw(time:number, tilt:number, turn:number) {
      for(const {roof,side} of roofs) {
        const opening = side>0 ? .15 + .055*Math.sin(time*.85) : 0;
        roof.rotation.z = -side*(.675-opening);
      }
      crops.forEach((crop,i)=>{crop.rotation.z=.027*Math.sin(time*1.4+i);});
      draw(time,tilt*.6,turn);
    },
    dispose(){glass.dispose();dispose();},
  };
}
