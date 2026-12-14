import { useEffect, useRef, useState } from 'react';
import { Image } from 'react-native';
import { Activity, Droplets, Thermometer, Zap, Pause, Play } from 'lucide-react-native';
import { useThemeColors } from '../theme/theme';
import type { createGarden } from './public/growScene';
import './public/garden.css';

const channels = [
  { label: 'Air temperature', Icon: Thermometer, key: 'temperature', tip: 'Track heat around the leaves.', unit: '°C', data: [20, 20, 19, 19, 20, 21, 23, 24, 24, 25, 25, 24, 23] },
  { label: 'Humidity', Icon: Droplets, key: 'humidity', tip: 'See how dry the air gets.', unit: '%', data: [67, 68, 67, 69, 65, 62, 63, 58, 57, 59, 58, 61, 64] },
  { label: 'Water pH', Icon: Activity, key: 'ph', tip: 'Check water acidity.', unit: 'pH', data: [6, 5.9, 6.1, 6.2, 6.2, 6, 6.1, 6, 5.9, 6, 6.2, 6.2, 6.1] },
  { label: 'Dissolved solids', Icon: Zap, key: 'tds', tip: 'Check mineral levels.', unit: 'ppm', data: [560, 585, 590, 570, 580, 605, 610, 640, 650, 645, 630, 635, 620] },
] as const;

function Trace({ data, label, index = data.length - 1 }: {data: readonly number[]; label: string; index?: number}) {
  const low = Math.min(...data), high = Math.max(...data);
  const points = data.map((value, i) => [6 + i * 228 / (data.length - 1), 48 - (value - low) / (high - low) * 40]);
  const [first, ...others] = points;
  const path = 'M' + first.join(' ') + others.map(([x, y], index) => {
    const [px, py] = points[index], mid = (x + px) / 2;
    return ' C' + mid + ' ' + py + ' ' + mid + ' ' + y + ' ' + x + ' ' + y;
  }).join('');
  return <svg className="hg-trace" viewBox="0 0 240 56" role="img" aria-label={label + ' ranged from ' + low + ' to ' + high + ' in this example.'}>
    <path d="M6 28H234" stroke="currentColor" opacity=".32" strokeDasharray="3 5" />
    <path d={path + ' L234 54 H6 Z'} fill="currentColor" opacity=".09" />
    <path d={path} fill="none" stroke="currentColor" strokeWidth="3" pathLength="1" />
    {index !== data.length - 1 && <line x1={points[index][0]} y1="2" x2={points[index][0]} y2="54" stroke="currentColor" />}
    <circle cx={points[index][0]} cy={points[index][1]} r="6" fill="currentColor" stroke="var(--paper)" strokeWidth="2" />
  </svg>;
}

// The public page is scrolled inside a React Native Web ScrollView, not the window.
function useGarden(selected: number, paused: boolean, reduced: boolean) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(false);
  const state = useRef({ selected, paused, reduced, repaint: () => {} });
  useEffect(() => {
    Object.assign(state.current, { selected, paused, reduced });
    state.current.repaint();
  }, [selected, paused, reduced]);

  useEffect(() => {
    const element = canvas.current!;
    const story = element.closest<HTMLElement>('[data-grow-story]')!;
    const scroller = story?.closest<HTMLElement>('[data-testid="public-page-content"]')!;
    const panel = story?.firstElementChild as HTMLElement;
    let scene: ReturnType<typeof createGarden> | undefined;
    let disposed = false, loading = false, active = false, frame = 0;
    let elapsed = 0, progress = 0, last = 0, pinned = false, scrollChanged = true;
    const current = state.current;
    function requestFrame() {
      if (frame || !scene || !active || document.hidden || disposed) return;
      frame = requestAnimationFrame(render);
    }
    function render(now: number) {
      frame = 0;
      if (!scene || !active || document.hidden || disposed) return;
      const moving = !current.paused && !current.reduced;
      if (moving && last && now - last < 30) { requestFrame(); return; }
      if (current.reduced) { progress = 1; elapsed = 0; }
      else if (moving) {
        elapsed += Math.min(.08, (now - (last || now)) / 1000);
        if (scrollChanged) updateProgress();
      }
      last = now;
      scene.draw(progress, elapsed, current.selected);
      if (moving) requestFrame();
    }
    function onScroll() { scrollChanged = true; }
    function updateProgress() {
      scrollChanged = false;
      const top = scroller.getBoundingClientRect().top;
      const height = scroller.clientHeight;
      const distance = top - story.getBoundingClientRect().top;
      // Short desktop viewports scroll naturally, just like the stacked phone layout.
      const offset = scroller.clientWidth >= 960
        ? distance / Math.max(1, pinned ? story.clientHeight - panel.clientHeight : height * .45)
        : (top + height * .68 - element.getBoundingClientRect().top) / (height * .62);
      progress = Math.min(1, Math.max(0, offset));
    }
    function resize() {
      scrollChanged = true;
      pinned = !current.reduced && panel.clientHeight <= scroller.clientHeight + 2 && scroller.clientWidth >= 960;
      story.toggleAttribute('data-grow-pinned', pinned && !!scene);
      scene?.resize();
      requestFrame();
    }
    function fail() {
      scene?.dispose();
      scene = undefined;
      story.removeAttribute('data-grow-pinned');
      if (!disposed) setReady(false);
    }
    async function load() {
      loading = true;
      try {
        const { createGarden } = await import('./public/growScene');
        if (disposed) return;
        scene = createGarden(element);
        resize();
        scene.draw(current.reduced ? 1 : progress, elapsed, current.selected);
        setReady(true);
      } catch { fail(); }
    }
    if (!scroller || typeof IntersectionObserver === 'undefined' || typeof ResizeObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      active = entry.isIntersecting;
      setVisible(active);
      if (active && !loading) void load();
      if (active) requestFrame();
    }, { root: scroller });
    const size = new ResizeObserver(resize);
    size.observe(element);
    size.observe(scroller);
    size.observe(panel);
    observer.observe(element);
    scroller.addEventListener('scroll', onScroll, { passive: true });
    current.repaint = resize;
    document.addEventListener('visibilitychange', requestFrame);
    element.addEventListener('webglcontextlost', fail);
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      current.repaint = () => {};
      observer.disconnect();
      scroller.removeEventListener('scroll', onScroll);
      size.disconnect();
      document.removeEventListener('visibilitychange', requestFrame);
      element.removeEventListener('webglcontextlost', fail);
      fail();
    };
  }, []);
  return { canvas, ready, visible };
}

function SampleReading({ sensor }: { sensor: typeof channels[number] }) {
  const theme = useThemeColors();
  const last = sensor.data.length - 1;
  const [index, setIndex] = useState(last);
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? index;
  const time = (i: number) => i === last ? '24 hours' : (last - i) * 2 + 'h ago';
  return <>
    <div className="hg-reading">
      <span>{sensor.label}</span>
      <output aria-live="polite" aria-atomic="true" aria-label={sensor.label}>
        {sensor.data[shown]} <small>{sensor.unit}</small>
      </output>
      <span>Sample · {time(shown)}</span>
    </div>
    <div className="hg-history">
      <div className="hg-plot" style={{ color: theme.sensor[sensor.key] }}>
        <Trace data={sensor.data} label={sensor.label} index={shown} />
        <input type="range" aria-label={sensor.label + ' sample history'} min={0} max={last} value={index}
          aria-valuetext={(index === last ? 'Latest' : time(index)) + ', ' + sensor.data[index] + ' ' + sensor.unit}
          onChange={e => { setHover(null); setIndex(e.target.valueAsNumber); }}
          onPointerMove={e => {
            if (e.pointerType !== 'mouse' || e.buttons) return;
            const rect = e.currentTarget.getBoundingClientRect();
            setHover(Math.max(0, Math.min(last, Math.round(last * (e.clientX - rect.left) / rect.width))));
          }}
          onPointerLeave={() => setHover(null)}
          onKeyDown={() => setHover(null)}
        />
      </div>
    </div>
  </>;
}

export function HeroBotanicalVisual() {
  const theme = useThemeColors();
  const [selected, setSelected] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(() => typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const { canvas, ready, visible } = useGarden(selected, paused, reduced);
  const sensor = channels[selected];
  return (
    <div className="hg-garden" data-visible={visible} data-still={paused || reduced}>
      <div className="hg-model">
        {!ready && <Image accessibilityLabel="Three lettuce plants in a hydroponic growing station" resizeMode="contain" source={require('../../assets/images/grow-station.webp')}
          style={{ width: '100%', height: '100%', borderRadius: 24 }} />}
        <canvas ref={canvas} aria-hidden={!ready} aria-label="Three lettuce plants with their roots in a recirculating nutrient tank" role="img" />
        <div className="hg-sensors" role="group" aria-label="Explore sample sensor readings">
          {channels.map(({ Icon, key, label }, index) => (
            <button key={key} className={'hg-sensor hg-sensor-' + key}
              aria-pressed={selected === index}
              onPointerEnter={event => { if (event.pointerType === 'mouse') setSelected(index); }}
              onFocus={() => setSelected(index)} onClick={() => setSelected(index)}>
              <Icon size={17} color={theme.sensor[key]} aria-hidden />{label}
            </button>
          ))}
        </div>
      </div>
      <div className="hg-readout">
        <SampleReading key={selected} sensor={sensor} />
        {ready && !reduced && <button className="hg-play" aria-label={paused ? 'Resume animation' : 'Pause animation'}
          onClick={() => setPaused(value => !value)}>
          {paused ? <Play size={18} color={theme.text} /> : <Pause size={18} color={theme.text} />}
        </button>}
      </div>
    </div>
  );
}

export function SensorSamples() {
  const theme = useThemeColors();
  const group = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setShow(true);
      observer.disconnect();
    }, { threshold: .2 });
    observer.observe(group.current!);
    return () => observer.disconnect();
  }, []);
  return <div className="hg-samples" ref={group} data-show={show}>
    <p>Sample readings over 24 hours</p>
    {channels.map(({ label, key, data, unit, tip }) => (
      <div key={key}>
        <span>{label}</span>
        <strong>{data[data.length - 1]} {unit}</strong>
        <div style={{ color: theme.sensor[key] }}><Trace data={data} label={label} /></div>
        <small>{Math.min(...data)}–{Math.max(...data)} {unit}</small>
        <span className="hg-tip">{tip}</span>
      </div>
    ))}
  </div>;
}
