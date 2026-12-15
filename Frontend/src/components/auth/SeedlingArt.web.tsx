import { useEffect, useRef, useState } from 'react';
import { useIsFocused } from 'expo-router';
import { useGardenMotion } from '../useGarden.web';
import SeedlingVector from './SeedlingVector';

export default function SeedlingArt() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready,setReady] = useState(false);
  const focused = useIsFocused();
  const reduced = useGardenMotion();
  useEffect(()=>{
    const canvas=ref.current;
    if (!canvas || !focused || !window.ResizeObserver) return;
    setReady(false);
    let art: ReturnType<typeof import('./seedling.web').seedling> | undefined;
    let disposed=false, frame=0, last=0, tilt=0;
    const paint=(now:number)=>{
      frame=0;
      if (disposed || !art || document.hidden) return;
      if (!last || now-last>=40) {
        art.draw(reduced?0:now/1000,tilt);
        last=now;
      }
      if (!reduced) frame=requestAnimationFrame(paint);
    };
    const refresh=()=>{cancelAnimationFrame(frame);art?.resize();last=0;paint(performance.now());};
    const move=(e:PointerEvent)=>{if(e.pointerType==='mouse'&&!reduced)tilt=(e.clientX/window.innerWidth)*2-1;};
    const observer=new ResizeObserver(refresh);
    const stop=()=>{disposed=true;cancelAnimationFrame(frame);observer.disconnect();art?.dispose();art=undefined;};
    const lost=()=>{stop();setReady(false);};
    import('./seedling.web').then(({seedling})=>{
      if (disposed) return;
      art=seedling(canvas);
      observer.observe(canvas);
      refresh();
      setReady(true);
    }).catch(lost);
    canvas.addEventListener('webglcontextlost',lost);
    document.addEventListener('visibilitychange',refresh);
    window.addEventListener('pointermove',move);
    return ()=>{
      stop();
      canvas.removeEventListener('webglcontextlost',lost);
      document.removeEventListener('visibilitychange',refresh);
      window.removeEventListener('pointermove',move);
    };
  },[reduced,focused]);
  return <div aria-hidden style={{position:'relative',width:'100%',height:'100%',pointerEvents:'none'}}>
    {!ready && <SeedlingVector />}
    <canvas ref={ref} data-testid="auth-seedling" style={{position:'absolute',inset:0,width:'100%',height:'100%',opacity:ready?1:0}} />
  </div>;
}
