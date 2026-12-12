import React from 'react';
import { Link, useLocation } from 'react-router-dom';

import './night.css';

// "Night horizon": the pre-rendered film as the site's backdrop. This whole
// folder is loaded on demand from pages/Index.jsx, so none of it lands in the
// main bundle. The clips and stills are plain files in public/night.
//
// Views are the places the camera can rest: the landing (forest path), the
// clearing (hub with all five landmarks) and one view per site section.
// Every fly-in starts in the clearing, so any move is at most two clips:
// back out to the clearing, then in to the target.

const BASE = '/night/';
const IMG_W = 3440;
const IMG_H = 1440;
const SECTIONS = ['course', 'countries', 'flights', 'blog', 'projects'];
const START_TIMEOUT = 4000; // ms to wait for a clip's first frame before giving up on it

const viewForPath = (pathname) => {
  const segment = pathname.split('/')[1];
  return SECTIONS.includes(segment) ? segment : 'clearing';
};

const clipsFor = (from, to) => {
  const clips = [];
  if (from === 'landing') clips.push({ src: 'intro', end: 'clearing' });
  else if (from !== 'clearing') clips.push({ src: `from_${from}`, end: 'clearing' });
  if (to === 'landing') clips.push({ src: 'intro_rev', end: 'landing' });
  else if (to !== 'clearing') clips.push({ src: `to_${to}`, end: to });
  return clips;
};

// Where the landmarks sit in the clearing still, as fractions of the image.
// x, y: where the label's stem points. box: [x0, y0, x1, y1] around the whole
// landmark in the clearing still; all of it is clickable and lights up on hover.
const HOTSPOTS = [
  { key: 'course', x: 0.338, y: 0.547, box: [0.3285, 0.535, 0.3485, 0.620] },     // signpost and lantern
  { key: 'countries', x: 0.428, y: 0.295, box: [0.413, 0.280, 0.445, 0.358] },    // flag and the summit under it
  { key: 'flights', x: 0.481, y: 0.440, box: [0.4725, 0.430, 0.4895, 0.584] },    // beacon tower
  { key: 'blog', x: 0.580, y: 0.560, box: [0.542, 0.505, 0.597, 0.599] },         // cabin
  { key: 'projects', x: 0.653, y: 0.520, box: [0.640, 0.507, 0.661, 0.558] }      // observatory
];
const ZONE_PAD = 10; // px added around each box so small landmarks stay easy to hit

// Page-drawn effects per view. sky: [x0, y0, x1, y1] region that is open sky
// (twinkles are only drawn there). lights: glows laid over the baked lights;
// r is a fraction of the image height.
const FX = {
  landing: {
    sky: [0.40, 0, 0.60, 0.20],
    lights: [
      { kind: 'beacon', x: 0.4885, y: 0.463, r: 0.012 },
      { kind: 'warm', x: 0.543, y: 0.545, r: 0.012 }
    ]
  },
  clearing: {
    sky: [0.34, 0, 0.70, 0.17],
    lights: [
      { kind: 'beacon', x: 0.481, y: 0.440, r: 0.014 },
      { kind: 'warm', x: 0.5805, y: 0.568, r: 0.022 },
      { kind: 'warm', x: 0.338, y: 0.547, r: 0.016 },
      { kind: 'warm', x: 0.653, y: 0.520, r: 0.010 }
    ]
  },
  blog: {
    lights: [
      { kind: 'warm', x: 0.382, y: 0.553, r: 0.06 },
      { kind: 'beacon', x: 0.101, y: 0.246, r: 0.03 }
    ]
  },
  projects: { lights: [{ kind: 'warm', x: 0.356, y: 0.424, r: 0.07 }] },
  flights: { lights: [{ kind: 'beacon', x: 0.336, y: 0.223, r: 0.045 }] },
  course: {
    lights: [
      { kind: 'warm', x: 0.334, y: 0.3315, r: 0.06 },
      { kind: 'beacon', x: 0.5756, y: 0.341, r: 0.02 }
    ]
  },
  countries: { lights: [] }
};

// The stills and clips are drawn with object-fit: cover; this is the same
// mapping, so effects and labels can be placed on image coordinates.
const computeFit = () => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const s = Math.max(vw / IMG_W, vh / IMG_H);
  return { vw, vh, s, ox: (vw - IMG_W * s) / 2, oy: (vh - IMG_H * s) / 2 };
};

const media = (query) => typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
const reducedMotion = () => media('(prefers-reduced-motion: reduce)');
// Small screens, reduced motion and data saver get cross-fading stills only.
const canPlayVideo = () => !reducedMotion()
  && !media('(max-width: 768px)')
  && !(navigator.connection && navigator.connection.saveData);

const stillCache = {};
const preloadStill = (view) => {
  if (!stillCache[view]) {
    stillCache[view] = new Promise(resolve => {
      const img = new Image();
      img.onload = img.onerror = () => resolve();
      img.src = `${BASE}${view}.jpg`;
    });
  }
  return stillCache[view];
};

const nextFrame = (el) => new Promise(resolve => {
  if (el.requestVideoFrameCallback) el.requestVideoFrameCallback(() => resolve());
  else el.addEventListener('playing', () => resolve(), { once: true });
});

const clipEnded = (el) => new Promise((resolve, reject) => {
  const listeners = new AbortController();
  const settle = (fn) => () => { listeners.abort(); fn(); };
  el.addEventListener('ended', settle(resolve), { signal: listeners.signal });
  el.addEventListener('error', settle(() => reject(new Error('clip failed'))), { signal: listeners.signal });
});

const timeout = (ms) => new Promise((resolve, reject) => setTimeout(() => reject(new Error('clip timeout')), ms));

// The landing is shown once per page load; later visits to "/" go to the clearing.
let enteredThisLoad = false;

const coarsePointer = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

const NightHorizon = () => {
  const location = useLocation();
  const pathname = location.pathname;

  const initialView = React.useRef(null);
  if (initialView.current === null) {
    initialView.current = pathname === '/' && !enteredThisLoad ? 'landing' : viewForPath(pathname);
  }

  const [stills, setStills] = React.useState({ cur: initialView.current, prev: null });
  const [playing, setPlaying] = React.useState(false);
  const [front, setFront] = React.useState(-1); // which of the two video elements is visible
  const [fit, setFit] = React.useState(computeFit);
  const [homeFlight, setHomeFlight] = React.useState(false); // in flight between landing and clearing
  const [drift, setDrift] = React.useState(false);

  const viewRef = React.useRef(initialView.current); // where the camera is, or is heading
  const runRef = React.useRef(0); // identifies the transition in flight
  const startedAt = React.useRef(0);
  const playingRef = React.useRef(false);
  const setInFlight = (value) => {
    playingRef.current = value;
    setPlaying(value);
  };
  const videoA = React.useRef(null);
  const videoB = React.useRef(null);
  const canvasRef = React.useRef(null);

  const showStill = (view) => setStills(s => (s.cur === view ? s : { cur: view, prev: s.cur }));

  const stopVideos = () => {
    [videoA.current, videoB.current].forEach(el => {
      if (!el) return;
      el.pause();
      el.removeAttribute('src');
      el.load();
    });
  };

  const finish = (run, view) => {
    setFront(-1);
    showStill(view);
    setInFlight(false);
    setHomeFlight(false);
    // let the clip fade out over the still before dropping it
    setTimeout(() => { if (run === runRef.current) stopVideos(); }, 400);
  };

  const go = (to) => {
    const from = viewRef.current;
    if (from === to) return;
    const run = ++runRef.current;
    const interrupted = playingRef.current;
    viewRef.current = to;
    if (to !== 'landing') enteredThisLoad = true;
    if (interrupted) {
      // a new target while still in flight: cut to where that flight was heading
      stopVideos();
      setFront(-1);
      showStill(from);
    }

    const clips = clipsFor(from, to);
    if (!clips.length || !canPlayVideo()) {
      setInFlight(false);
      setHomeFlight(false);
      preloadStill(to).then(() => { if (run === runRef.current) showStill(to); });
      return;
    }

    startedAt.current = performance.now();
    setInFlight(true);
    setHomeFlight(['landing', 'clearing'].includes(from) && ['landing', 'clearing'].includes(to));
    const rate = clips.length > 1 ? 2 : 1; // two clips back to back run at double speed
    const els = [videoA.current, videoB.current];
    clips.forEach((clip, i) => {
      const el = els[i];
      el.src = `${BASE}${clip.src}.mp4`;
      el.defaultPlaybackRate = rate;
      el.playbackRate = rate;
      el.load();
      preloadStill(clip.end);
    });

    (async () => {
      try {
        for (let i = 0; i < clips.length; i++) {
          const el = els[i];
          const ended = clipEnded(el);
          const firstFrame = nextFrame(el);
          await Promise.race([Promise.all([el.play(), firstFrame]), timeout(START_TIMEOUT)]);
          if (run !== runRef.current) return;
          setFront(i);
          showStill(clips[i].end); // swapped underneath the clip, ready for when it ends
          await ended;
          if (run !== runRef.current) return;
        }
        await preloadStill(to);
      } catch (e) {
        // a clip that will not load or play: fall through to the still
      }
      if (run === runRef.current) finish(run, to);
    })();
  };

  const skip = () => {
    const run = ++runRef.current;
    finish(run, viewRef.current);
  };

  // follow the router
  const lastPath = React.useRef(pathname);
  React.useLayoutEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    go(viewForPath(pathname));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const onLanding = stills.cur === 'landing' && viewRef.current === 'landing';
  const atHome = pathname === '/';
  const onHub = atHome && !onLanding;
  const headingToLanding = viewRef.current === 'landing'; // resting there or flying back to it

  // the page's own layout reacts through classes on <html> (see night.css)
  React.useLayoutEffect(() => {
    const classes = document.documentElement.classList;
    classes.add('night-on');
    classes.remove('night-pending');
    classes.toggle('night-playing', playing);
    classes.toggle('night-home-flight', playing && homeFlight);
    classes.toggle('night-landing', onLanding);
    classes.toggle('night-home', atHome);
    classes.toggle('night-footer-down', atHome && headingToLanding);
  }, [playing, homeFlight, onLanding, atHome, headingToLanding]);
  React.useLayoutEffect(() => () => {
    document.documentElement.classList.remove('night-on', 'night-playing', 'night-home-flight', 'night-landing', 'night-home', 'night-footer-down');
    runRef.current++;
  }, []);

  // window size
  React.useEffect(() => {
    const onResize = () => setFit(computeFit());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // landing: slow push-in, and "enter" on any deliberate interaction: a click
  // or tap (handled on the overlay), scrolling, swiping or pressing a key
  React.useEffect(() => {
    if (!onLanding) {
      setDrift(false);
      return undefined;
    }
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setDrift(!reducedMotion())));
    const enter = () => go('clearing');
    const onWheel = () => enter();
    const onKey = (e) => {
      // Tab keeps moving focus, shortcuts keep working, and Enter or Space on
      // a focused link or button does what that control does
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Escape'].includes(e.key) || /^F\d+$/.test(e.key)) return;
      if (e.target.closest && e.target.closest('a, button, input, textarea')) return;
      e.preventDefault();
      enter();
    };
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('touchmove', onWheel, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchmove', onWheel);
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onLanding]);

  // in the clearing, the home link walks back out to the landing
  React.useEffect(() => {
    if (!onHub) return undefined;
    const since = performance.now();
    const onClick = (e) => {
      if (e.timeStamp <= since) return; // the click that brought us to the clearing
      if (playingRef.current || viewRef.current !== 'clearing') return;
      if (!e.target.closest || !e.target.closest('.navigation a.home-link')) return;
      window.scrollTo(0, 0);
      go('landing');
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onHub]);

  // a click outside the navigation, or Escape, skips a transition
  React.useEffect(() => {
    if (!playing) return undefined;
    const onClick = (e) => {
      if (e.timeStamp <= startedAt.current) return; // the click that started this transition
      if (e.target.closest && e.target.closest('.navigation')) return;
      skip();
    };
    const onKey = (e) => { if (e.key === 'Escape') skip(); };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  // snow, twinkling stars and breathing lights over the resting view
  const fxView = stills.cur;
  React.useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas && canvas.getContext && canvas.getContext('2d');
    if (!ctx || playing || reducedMotion()) return undefined;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const { vw, vh, s, ox, oy } = fit;
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    const px = (nx) => (ox + nx * IMG_W * s) * dpr;
    const py = (ny) => (oy + ny * IMG_H * s) * dpr;
    const rand = (a, b) => a + Math.random() * (b - a);
    const fx = FX[fxView] || {};

    const flakes = [];
    const flakeCount = Math.max(60, Math.min(260, Math.round(vw * vh / 9000)));
    for (let i = 0; i < flakeCount; i++) {
      const depth = rand(0.3, 1);
      flakes.push({ x: Math.random(), y: Math.random(), depth, phase: rand(0, 6.28), sway: rand(0.3, 1) });
    }
    const twinkles = [];
    if (fx.sky) {
      const [x0, y0, x1, y1] = fx.sky;
      for (let i = 0; i < 36; i++) {
        twinkles.push({ x: rand(x0, x1), y: rand(y0, y1), phase: rand(0, 6.28), speed: rand(0.5, 1.6), size: rand(0.8, 1.7) });
      }
    }

    // a shooting star crosses the open sky every now and then
    let meteor = null;
    let nextMeteor = rand(2, 5);
    const startMeteor = () => {
      const [x0, y0, x1, y1] = fx.sky;
      const dir = Math.random() < 0.5 ? -1 : 1;
      const angle = rand(0.25, 0.6); // radians below the horizontal
      const length = rand(0.07, 0.12); // of the image width
      return {
        x: rand(x0 + (x1 - x0) * 0.25, x1 - (x1 - x0) * 0.25) - dir * length * 0.5,
        y: rand(y0 + (y1 - y0) * 0.1, y0 + (y1 - y0) * 0.5),
        dx: dir * Math.cos(angle) * length,
        dy: Math.sin(angle) * length * IMG_W / IMG_H,
        age: 0,
        life: rand(0.55, 0.9)
      };
    };
    const drawMeteor = (dt) => {
      if (!fx.sky) return;
      if (!meteor) {
        nextMeteor -= dt;
        if (nextMeteor > 0) return;
        meteor = startMeteor();
        nextMeteor = rand(4, 11);
      }
      meteor.age += dt;
      const k = meteor.age / meteor.life;
      if (k >= 1) { meteor = null; return; }
      const [x0, y0, x1, y1] = fx.sky;
      const head = Math.min(1, k * 1.25); // the head runs ahead, the tail catches up and fades
      const tail = Math.max(0, head - 0.45 * (1 - k * 0.5));
      const hx = px(meteor.x + meteor.dx * head);
      const hy = py(meteor.y + meteor.dy * head);
      const tx = px(meteor.x + meteor.dx * tail);
      const ty = py(meteor.y + meteor.dy * tail);
      const alpha = Math.sin(Math.PI * Math.min(1, k)) ** 0.6;
      ctx.save();
      ctx.beginPath(); // stay inside the gap between the trees
      ctx.rect(px(x0), py(y0), px(x1) - px(x0), py(y1) - py(y0));
      ctx.clip();
      const g = ctx.createLinearGradient(tx, ty, hx, hy);
      g.addColorStop(0, 'rgba(200,220,255,0)');
      g.addColorStop(1, `rgba(240,246,255,${(0.9 * alpha).toFixed(3)})`);
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.4 * dpr;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      glow(hx, hy, 5 * dpr, '225,236,255', 0.7 * alpha);
      ctx.restore();
    };

    const glow = (x, y, radius, rgb, alpha) => {
      if (alpha <= 0.003) return;
      const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
      g.addColorStop(0, `rgba(${rgb},${alpha.toFixed(3)})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    };

    let raf = 0;
    let last = performance.now();
    let t = 0;
    const step = (now) => {
      const dt = Math.min(now - last, 50) / 1000;
      last = now;
      t += dt;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      ctx.globalCompositeOperation = 'lighter';
      twinkles.forEach(tw => {
        const a = Math.pow(Math.max(0, Math.sin(tw.phase + t * tw.speed)), 3);
        glow(px(tw.x), py(tw.y), tw.size * 4 * dpr, '215,228,255', a * 0.55);
        if (a > 0.05) {
          ctx.fillStyle = `rgba(235,242,255,${(a * 0.9).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px(tw.x), py(tw.y), tw.size * dpr, 0, Math.PI * 2);
          ctx.fill();
        }
      });
      drawMeteor(dt);
      (fx.lights || []).forEach((light, i) => {
        const r = light.r * IMG_H * s * dpr;
        if (light.kind === 'beacon') {
          // slow aviation-style pulse on top of the baked red light
          const p = Math.pow(Math.max(0, Math.sin(t * Math.PI / 1.3)), 8);
          glow(px(light.x), py(light.y), r * (2 + 2.5 * p), '255,64,48', 0.6 * p);
        } else {
          // lantern or window: two slow sines make an uneven flicker
          const f = 0.5 + 0.3 * Math.sin(t * 2.3 + i * 1.7) + 0.2 * Math.sin(t * 5.9 + i * 4.1);
          glow(px(light.x), py(light.y), r * 2.6, '255,186,110', 0.06 + 0.14 * f);
        }
      });

      ctx.globalCompositeOperation = 'source-over';
      flakes.forEach(f => {
        f.y += (0.018 + 0.05 * f.depth) * dt;
        f.x += Math.sin(f.phase + t * f.sway) * 0.004 * f.depth * dt + 0.003 * dt;
        if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); }
        if (f.x > 1.02) f.x = -0.02;
        ctx.fillStyle = `rgba(232,240,255,${(0.25 + 0.55 * f.depth).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(f.x * canvas.width, f.y * canvas.height, (0.6 + 1.6 * f.depth) * dpr, 0, Math.PI * 2);
        ctx.fill();
      });

      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [fxView, playing, fit]);

  // the scene is darkened behind page content; the home page has none
  const dim = playing || atHome ? 0 : 1;
  // in the clearing the headline rests at the bottom, over a darkened foreground
  const heroLow = !headingToLanding;
  const showHero = atHome && (!playing || homeFlight);
  const showSpots = onHub && !playing && stills.cur === 'clearing' && !headingToLanding;

  return (
    <React.Fragment>
      <div className={`night-scene${drift && onLanding && !playing ? ' drift' : ''}`} aria-hidden='true'>
        {stills.prev && <div key={`prev-${stills.prev}`} className='night-still' style={{ backgroundImage: `url(${BASE}${stills.prev}.jpg)` }} />}
        <div key={stills.cur} className='night-still fade-in' style={{ backgroundImage: `url(${BASE}${stills.cur}.jpg)` }} />
        <video ref={videoA} className={`night-video${front === 0 ? ' show' : ''}`} muted playsInline preload='auto' tabIndex={-1} disablePictureInPicture />
        <video ref={videoB} className={`night-video${front === 1 ? ' show' : ''}`} muted playsInline preload='auto' tabIndex={-1} disablePictureInPicture />
        <canvas ref={canvasRef} className={`night-fx${playing ? ' off' : ''}`} />
        <div className='night-dim' style={{ opacity: dim }} />
        <div className='night-floor' style={{ opacity: atHome && heroLow ? 1 : 0 }} />
      </div>

      {showHero && (
        <div
          className={`night-landing-overlay${heroLow ? ' low' : ''}`}
          onClick={onLanding && !playing ? () => go('clearing') : undefined}
        >
          <div className='night-hero'>
            <p className='night-kicker'>Prague, Czech Republic · Full-stack developer</p>
            <h1>I build software, collect countries, and write a blog about it.</h1>
          </div>
          <div className='night-cue' aria-hidden={heroLow}>
            <div className='night-cue-line'><i /></div>
            <p>{coarsePointer() ? 'Tap or swipe' : 'Scroll, click or any key'}</p>
          </div>
        </div>
      )}

      {showSpots && (
        <div className='night-spots'>
          {HOTSPOTS.map(spot => {
            const [x0, y0, x1, y1] = spot.box;
            const kx = IMG_W * fit.s;
            const ky = IMG_H * fit.s;
            return (
              <Link
                key={spot.key}
                to={`/${spot.key}`}
                className='night-zone'
                style={{
                  left: fit.ox + x0 * kx - ZONE_PAD,
                  top: fit.oy + y0 * ky - ZONE_PAD,
                  width: (x1 - x0) * kx + 2 * ZONE_PAD,
                  height: (y1 - y0) * ky + 2 * ZONE_PAD
                }}
              >
                <span className='night-spot' style={{ left: (spot.x - x0) * kx + ZONE_PAD, top: (spot.y - y0) * ky + ZONE_PAD }}>
                  <span>{spot.key}</span>
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </React.Fragment>
  );
};

export default NightHorizon;
