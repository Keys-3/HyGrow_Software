import { useEffect, useRef, useState } from 'react';
import { useGardenMotion } from '../useGarden.web';
import type { ArtVariant } from './SeedlingVector';

async function loadArt(variant: ArtVariant) {
  if (variant === 'farmer') return (await import('./greenhouse.web')).greenhouse;
  if (variant === 'customer') return (await import('./harvest.web')).harvest;
  return (await import('./seedling.web')).seedling;
}

type CanvasProps = {
  variant: ArtVariant;
  focused: boolean;
  isDarkMode: boolean;
  embedded?: boolean;
  reduceMotion?: boolean;
  onStatus: (ready: boolean) => void;
};

export default function SeedlingCanvas({ variant, focused, isDarkMode, embedded, reduceMotion, onStatus }: CanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [rendered, setRendered] = useState<ArtVariant | null>(null);
  const ready = rendered === variant && focused;
  const systemMotion = useGardenMotion();
  const reduced = systemMotion || !!reduceMotion;
  const notify = useRef(onStatus);
  notify.current = onStatus;
  useEffect(() => { notify.current(ready); }, [ready, variant]);
  const lastTheme = useRef(isDarkMode);
  const turn = useRef({ start: 0, from: 0, angle: 0, end: 0 });
  useEffect(() => {
    const changed = lastTheme.current !== isDarkMode;
    lastTheme.current = isDarkMode;
    if (!focused || reduced || !ready) {
      turn.current = { start: 0, from: 0, angle: 0, end: 0 };
    } else if (changed && (embedded || document.documentElement.dataset.hgThemeChange)) {
      // Only a deliberate toggle turns the model. Start where an interrupted turn left off.
      const spin = turn.current;
      spin.from = spin.angle;
      spin.end += 2 * Math.PI;
      spin.start = performance.now();
    }
  }, [isDarkMode, focused, reduced, ready, embedded]);

  useEffect(()=>{
    const canvas=ref.current;
    if (!canvas || !focused || !window.ResizeObserver) return;
    setRendered(null);
    let art: ReturnType<typeof import('./seedling.web').seedling> | undefined;
    let disposed=false, frame=0, last=0, tilt=0, entered=0;
    const paint=(now:number)=>{
      frame=0;
      if (disposed || !art || document.hidden) return;
      const spin = turn.current;
      const turning = spin.angle < spin.end;
      const entrance = reduced ? 0 : Math.max(0, 1 - (now - entered) / 660);
      if (turning || entrance || !last || now-last>=40) {
        if (turning) {
          const t = Math.min(1, Math.max(0, (now - spin.start) / 1350));
          spin.angle = t === 1 ? spin.end : spin.from + (spin.end - spin.from) * t * t * (3 - 2 * t);
        }
        art.draw(reduced?0:now/1000,tilt,spin.angle - .78 * entrance ** 3);
        last=now;
      }
      if (!reduced) frame=requestAnimationFrame(paint);
    };
    const refresh=()=>{cancelAnimationFrame(frame);art?.resize();last=0;paint(performance.now());};
    const move=(e:PointerEvent)=>{if(e.pointerType==='mouse'&&!reduced)tilt=(e.clientX/window.innerWidth)*2-1;};
    const observer=new ResizeObserver(refresh);
    const stop=()=>{disposed=true;cancelAnimationFrame(frame);observer.disconnect();art?.dispose();art=undefined;};
    const lost=()=>{stop();setRendered(null);};
    loadArt(variant).then(create=>{
      if (disposed) return;
      if (!canvas.getContext('webgl2', { alpha:true, antialias:true, powerPreference:'low-power' })) { lost(); return; }
      art=create(canvas);
      entered=performance.now();
      observer.observe(canvas);
      refresh();
      setRendered(variant);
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
  },[reduced,focused,variant]);
  return <canvas ref={ref} data-hygrow-auth-art={ready ? variant : undefined} data-testid="auth-seedling"
    style={{position:'absolute',inset:0,width:'100%',height:'100%',opacity:ready?1:0}} />;
}
