import { useEffect, useRef, useState } from 'react';
import type { createGarden } from './public/growScene';

export function useGardenMotion() {
  const [reduced, setReduced] = useState(() => typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return reduced;
}

// Both scenes share the renderer, but only the public tour follows the scroll position.
export function useGarden(selected: number, paused: boolean, reduced: boolean, dashboard = false, day = 32, chapter = 0) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(false);
  const state = useRef({ selected, paused, reduced, day, chapter, repaint: () => {} });
  useEffect(() => {
    Object.assign(state.current, { selected, paused, reduced, day, chapter });
    state.current.repaint();
  }, [selected, paused, reduced, day, chapter]);

  useEffect(() => {
    const element = canvas.current!;
    const story = element.closest<HTMLElement>('[data-grow-story]');
    const scroller = story?.closest<HTMLElement>('[data-testid="public-page-content"]') ?? null;
    let scene: ReturnType<typeof createGarden> | undefined;
    let disposed = false, loading = false, active = false, frame = 0;
    let elapsed = 0, progress = 0, last = 0, growth = 1;
    const current = state.current;
    function requestFrame() {
      if (frame || !scene || !active || document.hidden || disposed) return;
      frame = requestAnimationFrame(render);
    }
    function render(now: number) {
      frame = 0;
      if (!scene || !active || document.hidden || disposed) return;
      const moving = !current.paused && !current.reduced;
      if (moving && last && now - last < (dashboard ? 45 : 30)) { requestFrame(); return; }
      const dt = Math.min(.08, (now - (last || now)) / 1000);
      if (moving) elapsed += dt;
      if (dashboard) {
        if (current.reduced) progress = 1;
        else if (moving) progress = .76 + .15 * Math.sin(elapsed * .48);
      } else {
        growth += (current.day / 32 - growth) * (moving ? Math.min(1, dt * 9) : 1);
        if (!moving) progress = [.15, .48, 1, 1][current.chapter];
      }
      last = now;
      const stage = !dashboard && current.chapter === 2
        ? 1 + (growth - 1) * Math.min(1, Math.max(0, (progress - .62) / .34)) : undefined;
      scene.draw(progress, elapsed, current.selected, stage);
      if (moving) requestFrame();
    }
    function onScroll() {
      if (!story || !scroller) return;
      progress = Math.min(1, Math.max(0, scroller.scrollTop / Math.max(1, story.offsetHeight - scroller.clientHeight)));
      scroller.style.setProperty('--progress', String(progress));
    }
    function resize() {
      onScroll();
      scene?.resize();
      requestFrame();
    }
    function fail() {
      scene?.dispose();
      scene = undefined;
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
    if (typeof IntersectionObserver === 'undefined' || typeof ResizeObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      active = entry.isIntersecting;
      setVisible(active);
      if (active && !loading) void load();
      if (active) requestFrame();
    }, { root: scroller });
    const size = new ResizeObserver(resize);
    size.observe(element);
    if (scroller) size.observe(scroller);
    if (story) size.observe(story);
    observer.observe(element);
    scroller?.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    current.repaint = () => { onScroll(); requestFrame(); };
    document.addEventListener('visibilitychange', requestFrame);
    element.addEventListener('webglcontextlost', fail);
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      current.repaint = () => {};
      observer.disconnect();
      scroller?.removeEventListener('scroll', onScroll);
      size.disconnect();
      document.removeEventListener('visibilitychange', requestFrame);
      element.removeEventListener('webglcontextlost', fail);
      fail();
    };
  }, [dashboard]);
  return { canvas, ready, visible };
}
