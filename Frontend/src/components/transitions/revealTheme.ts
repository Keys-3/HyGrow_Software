/* Reveal the new palette from the pressed control, independent of the page's layout. */
let active: ViewTransition | undefined;
let fadeTimer: number | undefined;

export function revealTheme(button: Element | null, commit: () => void) {
  const root = document.documentElement;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  active?.skipTransition();
  active = undefined;
  window.clearTimeout(fadeTimer);

  if (reduce || document.hidden) {
    delete root.dataset.hgThemeChange;
    commit();
    return;
  }

  if (typeof document.startViewTransition !== 'function') {
    root.dataset.hgThemeChange = 'fade';
    commit();
    fadeTimer = window.setTimeout(() => delete root.dataset.hgThemeChange, 260);
    return;
  }

  const rect = button?.getBoundingClientRect();
  const x = rect ? rect.left + rect.width / 2 : innerWidth / 2;
  const y = rect ? rect.top + rect.height / 2 : innerHeight / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  root.style.setProperty('--hg-origin', `${x}px ${y}px`);
  root.style.setProperty('--hg-radius', `${Math.ceil(radius)}px`);
  root.dataset.hgThemeChange = 'reveal';

  const transition = document.startViewTransition(commit);
  active = transition;
  // Interrupting a transition rejects ready but still runs the update exactly once.
  void transition.ready.catch(() => {});
  const finish = () => {
    if (active !== transition) return;
    active = undefined;
    delete root.dataset.hgThemeChange;
    root.style.removeProperty('--hg-origin');
    root.style.removeProperty('--hg-radius');
  };
  void transition.finished.then(finish, finish);
}
