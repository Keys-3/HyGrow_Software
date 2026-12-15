import * as T from 'three';
import { leafSurface, studio } from './seedling.web';

// A tapered market basket with alternating wicker bands and a double cane handle.
export function harvest(canvas: HTMLCanvasElement) {
  const { plant, mesh, curve, draw, resize, dispose } = studio(canvas);
  const tau = 2 * Math.PI;
  const basket = new T.Group();
  basket.rotation.y = -.21;
  basket.position.y = -.04;
  plant.add(basket);
  mesh(basket, new T.CylinderGeometry(1.32, .91, 1.08, 64), 0x97522e, 0, -.76).scale.z = .77;
  for (let i=0; i<11; i++) {
    const r = .93 + i * .04;
    const band = mesh(basket, new T.TorusGeometry(r, i===10 ? .091 : .058, 10, 80),
      [0xd58b49,0xe7aa64,0xd79550][i%3], 0, -1.29+i*.106);
    band.rotation.x = Math.PI / 2;
    band.scale.y = .77;
  }
  for (let i=0; i<38; i++) {
    const a = i*tau/38;
    const rib = Array.from({length:11}, (_,j)=>{
      const r=.94+j*.04+Math.sin((j+i)*Math.PI+.5*Math.PI)*.031;
      return [r*Math.cos(a), -1.3+j*.106, .77*r*Math.sin(a)];
    });
    curve(basket,rib,.042,i%2 ? 0xbf753c : 0xf3bd77);
  }
  for (const z of [-.046,.046]) {
    const arc = new T.EllipseCurve(0,-.27,1.28,1.84,0,Math.PI);
    const points = arc.getPoints(40).map(p=>new T.Vector3(p.x,p.y,z-.14));
    mesh(basket,new T.TubeGeometry(new T.CatmullRomCurve3(points),56,.068,12),0xe4a45e);
  }
  const round = new T.SphereGeometry(1,32,22);
  function fruit(x:number,y:number,z:number,r:number,color:number) {
    const fruit = new T.Group();
    fruit.position.set(x,y,z);
    fruit.rotation.z = x*.28;
    basket.add(fruit);
    mesh(fruit,round,color).scale.set(r,r*.92,r);
    mesh(fruit,new T.CylinderGeometry(.021,.037,.16,9),0x577937,0,r*.98);
    for (let i=0;i<5;i++) {
      const leaf = mesh(fruit,round,0x588130);
      const a=i*tau/5;
      leaf.position.set(.21*r*Math.sin(a),r*.875,.21*r*Math.cos(a));
      leaf.scale.set(.1*r,.036*r,.32*r);
      leaf.rotation.order='YXZ';
      leaf.rotation.y=a;
      leaf.rotation.x=.2;
    }
  }
  fruit(-.77,-.15,.32,.41,0xf65028);
  fruit(.01,-.055,.52,.44,0xee3825);
  fruit(.71,-.10,.31,.405,0xffb026);
  fruit(-.37,.19,-.23,.405,0xff8228);
  fruit(.29,.16,-.42,.43,0xe83923);
  const greens = new T.Group();
  basket.add(greens);
  for(const side of [-1,1]) {
    for(let i=0;i<7;i++) {
      const len = 1.13+.19*(i%3);
      const stalk = new T.Group();
      stalk.position.set(side*.62,-.24,-.32);
      stalk.rotation.order='ZXY';
      stalk.rotation.set(Math.sin(i*2.1)*.37,i*.74,-side*(.05+i*.105));
      greens.add(stalk);
      mesh(stalk,leafSurface(len,.26),[0x437c39,0x90b843,0x579943][i%3]);
      curve(stalk,[[0,0,0],[0,len*.4,.15],[0,len*.72,.23],[0,len*.96,.35]],.012,0xa8c65a);
    }
  }
  return {
    resize, dispose,
    draw(time:number, tilt:number, turn:number) {
      greens.rotation.z = Math.sin(time*1.25)*.018;
      draw(time,tilt,turn);
    },
  };
}
