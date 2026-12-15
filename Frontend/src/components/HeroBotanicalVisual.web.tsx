import { useEffect, useRef, useState, type ComponentPropsWithRef, type MouseEvent } from 'react';
import { Link } from 'expo-router';
import { ArrowRight, Droplet, Menu, Moon, Pause, Play, ShoppingBag, Sprout, Sun, X } from 'lucide-react-native';
import { useThemeColors } from '../theme/theme';
import { useThemeSwitch } from './transitions/ThemeTransition';
import { usePublicAccountDestination, usePublicPageNavigation } from './public/PublicPageNavigation';
import { useGarden, useGardenMotion } from './useGarden.web';
import './public/garden.css';

const chapters = [['station', 'Station'], ['water', 'Sensors'], ['grow', 'Growth']] as const;
const links = [['/products', 'Technology'], ['/blogs', 'Research'], ['/faq', 'FAQ'], ['/contact', 'Contact']] as const;

// Expo Router supplies both onPress and onClick to a web slot. The anchor uses onClick.
function GardenLinkAnchor({ onPress: _onPress, ...props }: ComponentPropsWithRef<'a'> & { onPress?: unknown }) {
  return <a {...props} />;
}
const channels = [
  { name: 'Water pH', unit: '', light: 2, data: [5.9, 6.1, 6, 6.2, 6.2, 6, 6.1, 6, 6, 5.9, 5.9, 6, 6.1] },
  { name: 'Dissolved solids', unit: ' ppm', light: 3, data: [565, 585, 590, 570, 580, 605, 610, 640, 650, 645, 630, 635, 620] },
  { name: 'Air temperature', unit: ' °C', light: 0, data: [20, 20, 19, 19, 20, 21, 23, 24, 24, 25, 25, 24, 23] },
  { name: 'Humidity', unit: '%', light: 1, data: [67, 68, 67, 69, 65, 62, 63, 58, 57, 59, 58, 61, 64] },
].map(({ name, unit, light, data }) => {
  const low = Math.min(...data), high = Math.max(...data);
  return { name, light, value: data[data.length - 1] + unit,
    path: data.map((v, i) => (i ? 'L' : 'M') + (4 + i * 20) + ' ' + (54 - (v - low) / (high - low) * 47)).join(' ') };
});

export function HeroBotanicalVisual() {
  const { isDarkMode } = useThemeColors();
  const switchTheme = useThemeSwitch();
  const account = usePublicAccountDestination();
  const { focused, warm, routeName } = usePublicPageNavigation();
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [chapter, setChapter] = useState(0);
  const [channel, setChannel] = useState(0);
  const [day, setDay] = useState(32);
  const [paused, setPaused] = useState(false);
  const reduced = useGardenMotion();
  const sensor = channels[channel];
  const { canvas, ready } = useGarden(chapter === 1 ? sensor.light : -1, paused || !focused, reduced, false, day, chapter);

  useEffect(() => {
    if (!focused) { setExpanded(false); return; }
    const scroll = root.current!;
    const visual = scroll.querySelector<HTMLElement>('.visual')!;
    const sections = Array.from(scroll.querySelectorAll<HTMLElement>('section'));
    const update = () => {
      const { top, height, width } = scroll.getBoundingClientRect();
      const focus = width <= 900 && height > 540 ? (visual.getBoundingClientRect().bottom + top + height) / 2 : top + height / 2;
      setChapter(Math.max(0, sections.filter(s => s.getBoundingClientRect().top <= focus).length - 1));
    };
    const size = new ResizeObserver(update);
    size.observe(scroll);
    sections.forEach(s => size.observe(s));
    scroll.addEventListener('scroll', update, { passive: true });
    update();
    return () => { size.disconnect(); scroll.removeEventListener('scroll', update); };
  }, [focused]);

  useEffect(() => {
    if (!expanded) return;
    const close = (event: Event) => { if (!menu.current?.contains(event.target as Node)) setExpanded(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('focusin', close);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('focusin', close); };
  }, [expanded]);

  const jump = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setExpanded(false);
    const target = root.current?.querySelector<HTMLElement>(event.currentTarget.hash);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start', behavior: reduced ? 'instant' : 'smooth' });
  };
  const pages = links.map(([href, label]) => <Link href={href} asChild key={href}>
    <GardenLinkAnchor onMouseEnter={() => warm(href)} onFocus={() => warm(href)}>{label}</GardenLinkAnchor>
  </Link>);
  const farmer = account.role === 'farmer' || account.role === 'admin';
  const logo = isDarkMode ? require('../../assets/branding/hygrow-brand-dark.png') : require('../../assets/branding/hygrow-brand-light.png');
  return <div className="hg-tour" data-home-active={focused} data-look={isDarkMode ? 'dark' : 'light'} ref={root} data-testid="public-page-content">
    <header data-testid={'public-header-' + routeName}>
      <div className="mast">
        <a className="brand" href="#station" onClick={jump} aria-label="HyGrow home">
          <img width="38" height="38" alt="" src={logo.uri ?? logo} />HyGrow
        </a>
        <nav aria-label="Tour chapters" className="chapters">
          {chapters.map(([id, name], i) => <a key={id} href={'#' + id} aria-current={chapter === i ? 'step' : undefined} onClick={jump}>{name}</a>)}
          <i aria-hidden="true" />
        </nav>
        <div className="utilities" ref={menu} onKeyDown={e => {
          if (expanded && e.key === 'Escape') { setExpanded(false); more.current?.focus(); }
        }}>
          {account.role !== 'customer' && <Link href="/market" asChild><GardenLinkAnchor className="market"><ShoppingBag /> Marketplace</GardenLinkAnchor></Link>}
          <button id="theme" aria-label={'Switch to ' + (isDarkMode ? 'light' : 'dark') + ' theme'} onClick={switchTheme}>
            {isDarkMode ? <Sun /> : <Moon />}
          </button>
          <Link href={account.href} asChild><GardenLinkAnchor className="sign">{account.label} <ArrowRight /></GardenLinkAnchor></Link>
          <button id="more" ref={more} aria-label="More links" aria-controls="links" aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}>{expanded ? <X /> : <Menu />}</button>
          <nav id="links" aria-label="More links" hidden={!expanded} onClick={() => setExpanded(false)}>
            {chapters.map(([id, name]) => <a className="jump" key={id} href={'#' + id} onClick={jump}>{name}</a>)}
            {account.role !== 'customer' && <Link href="/market" asChild><GardenLinkAnchor>Marketplace</GardenLinkAnchor></Link>}
            {pages}
          </nav>
        </div>
      </div>
    </header>
    <main>
      <div className="story" data-grow-story="">
        <div className="slides">
          <section id="station" tabIndex={-1}>
            <div className="step"><b>01</b> Your growing station</div>
            <h1>Grow without <br /><em>soil.</em></h1>
            <p>Connect your hydroponic station to HyGrow. Track water quality, air conditions and crop growth.</p>
            <div className="actions">
              <a href="#water" className="primary" onClick={jump}>Take the tour <ArrowRight className="down" /></a>
              <a href="#start" className="secondary" onClick={jump}>Get started <ArrowRight /></a>
            </div>
          </section>
          <section id="water" tabIndex={-1}>
            <div className="step"><b>02</b> Sensor readings</div>
            <h2>Look below <br /><em>the leaves.</em></h2>
            <p>Choose a sensor to see a day of readings. Set your own limits in the app to catch changes early.</p>
            <div className="metrics" role="group" aria-label="Choose a sample reading">
              {channels.map((metric, i) => <button key={metric.name} aria-pressed={channel === i} onClick={() => setChannel(i)}>
                {metric.name} <b>{metric.value}</b>
              </button>)}
            </div>
            <a className="next" href="#grow" onClick={jump}>Watch the crop grow <ArrowRight className="down" /></a>
          </section>
          <section id="grow" tabIndex={-1}>
            <div className="step"><b>03</b> Crop log</div>
            <h2>From seedling <br /><em>to harvest.</em></h2>
            <p>Move through a sample crop log. In your own log, add photos, check leaf health and record each harvest.</p>
            <div className="timeline" role="group" aria-label="Sample crop timeline">
              <label htmlFor="age">Lettuce <output id="day">Day {day}</output></label>
              <input type="range" min="1" max="32" step="1" id="age" aria-label="Lettuce growth day" aria-valuetext={'Day ' + day}
                value={day} onChange={event => setDay(event.target.valueAsNumber)} />
              <div className="days">{[1, 16, 32].map((d,i) => <button key={d} data-day={d} aria-pressed={day === d}
                onClick={() => setDay(d)}>{['Seedling', 'Leaf growth', 'Harvest'][i]}</button>)}</div>
            </div>
            <a href="#start" className="primary" onClick={jump}>Get started <ArrowRight className="down" /></a>
          </section>
        </div>
        <aside className="visual" aria-label="Interactive growing station">
          <div className="stage">
            <div className="orbit" aria-hidden="true"><i /><i /><i /><i /></div>
            {!ready && <img id="poster" src={require('../../assets/images/grow-station.webp').uri} alt="A hydroponic growing station" />}
            <canvas ref={canvas} role="img" aria-hidden={!ready} aria-label="3D lettuce garden with roots and recirculating water" />
            <div className="caption">
              <span id="mark">{chapter === 1 ? <Droplet /> : <Sprout />}
                <span>{chapter === 1 ? 'Root zone' : chapter === 2 ? 'Lettuce · Day ' + day : 'Lettuce'}</span>
              </span>
              {ready && !reduced && <button id="motion" aria-label={paused ? 'Resume animation' : 'Pause animation'}
                onClick={() => setPaused(!paused)}>{paused ? <Play /> : <Pause />}</button>}
            </div>
            {chapter === 1 && <div className="telemetry" id="telemetry" aria-live="polite">
              <span>{sensor.name}</span><strong>{sensor.value}</strong><span>24 h sample</span>
              <svg aria-hidden="true" viewBox="0 0 250 60"><path key={sensor.name} pathLength={1} d={sensor.path} /></svg>
            </div>}
          </div>
        </aside>
      </div>
      <section id="start" tabIndex={-1}>
        <div className="get">
          <div className="step"><Sprout /> HyGrow</div>
          <h2>Get <em>started.</em></h2>
          <nav aria-label="Ways to get started" className="paths">
            <div>
              <Link href={farmer ? '/dashboard' : account.role === 'customer' ? '/orders' : '/signup'} asChild>
                <GardenLinkAnchor><b>{farmer ? 'Open dashboard' : account.role === 'customer' ? 'My orders' : 'Set up a farm'}</b><ArrowRight /></GardenLinkAnchor>
              </Link>
              <span>{farmer ? 'Check your stations and crops.' : account.role === 'customer' ? 'Track your purchases.' : 'Create a grower account and pair your station.'}</span>
            </div>
            <div><Link href="/market" asChild><GardenLinkAnchor><b>Shop local produce</b><ArrowRight /></GardenLinkAnchor></Link>
              <span>Find fresh harvests from nearby growers.</span></div>
          </nav>
        </div>
      </section>
    </main>
    <footer><b>HyGrow</b>{pages}</footer>
  </div>;
}
