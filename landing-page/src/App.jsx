import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { SCENES, loadWorld } from './scenes.jsx'
import { LockClock } from './SceneView.jsx'
import { WorldVideo, MacScreen, layerImage } from './WorldVideo.jsx'
import { renderStillBlob } from './gl/runtime.js'
import { PRO, PRO_ON_SALE, priceLabel, sellsIn } from './pro.js'
import { BuyProButton, CurrencySwitch, ProThanks, useCurrency } from './Pro.jsx'
import { LockScreen } from './LockScreen.jsx'
import { OpenGuide } from './OpenGuide.jsx'
import { openGuide } from './open-guide.js'
import './App.css'

const GPU_COUNT = SCENES.filter((s) => s.shader).length
const ART_COUNT = SCENES.length - GPU_COUNT

/* ---------- global cursor parallax (with a gentle autopilot when idle) ---------- */
function useGlobalTilt() {
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let tx = 0
    let ty = 0
    let cx = 0
    let cy = 0
    let last = -1e9
    let raf = 0
    // Only tilt what's on screen: each update restyles the element.
    const visible = new Set()
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.add(e.target)
          else visible.delete(e.target)
        }
      },
      { rootMargin: '100px' },
    )
    for (const el of document.querySelectorAll('[data-gtilt]')) io.observe(el)
    const onMove = (e) => {
      if (e.pointerType === 'touch') return
      tx = (e.clientX / innerWidth) * 2 - 1
      ty = (e.clientY / innerHeight) * 2 - 1
      last = performance.now()
    }
    const loop = (t) => {
      if (t - last > 2600) {
        tx = Math.sin(t / 2300) * 0.65
        ty = Math.cos(t / 3100) * 0.4
      }
      cx += (tx - cx) * 0.07
      cy += (ty - cy) * 0.07
      const x = cx.toFixed(4)
      const y = cy.toFixed(4)
      for (const el of visible) {
        el.style.setProperty('--px', x)
        el.style.setProperty('--py', y)
      }
      raf = requestAnimationFrame(loop)
    }
    addEventListener('pointermove', onMove, { passive: true })
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      io.disconnect()
      removeEventListener('pointermove', onMove)
    }
  }, [])
}

// Decorative CSS loops (the Features card's wobble animates custom properties,
// which restyles its subtree on the main thread every frame; badge pulses,
// the marquee, the day cycle) stop while their section is off screen.
// [data-paused] pauses every animation inside (App.css).
function useOffscreenPause() {
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) delete e.target.dataset.paused
          else e.target.dataset.paused = ''
        }
      },
      { rootMargin: '100px' },
    )
    document.querySelectorAll('[data-offpause]').forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [])
}

function useReveal() {
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add('in')
            io.unobserve(e.target)
          }
        }
      },
      { threshold: 0.15 },
    )
    document.querySelectorAll('[data-reveal]').forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [])
}

/* ---------- small pieces ---------- */
// The brand mark (public/icon.svg) — the same file is the favicon, touch icon,
// share image mark and Mac app icon, so the logo looks the same everywhere.
const Logo = () => <img className="logo-mark" src="/icon.svg" width="30" height="30" alt="" />


const Arrow = ({ dir = 'right' }) => (
  <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" style={{ transform: dir === 'left' ? 'scaleX(-1)' : undefined }}>
    <path d="M4 10h11m-4-4 4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

const DownloadIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path d="M12 3v12m0 0-5-5m5 5 5-5M5 20h14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

// A phone or tablet can't run a Mac app (iPadOS reports itself as a Mac, but
// with touch points), so there the download buttons send the link to a Mac
// instead of saving a .dmg that can't be opened.
const SITE_URL = 'https://mac3dwallpaper.com'
const ON_PHONE = (() => {
  const ua = navigator.userAgent
  return /iPhone|iPad|iPod|Android/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
})()
// touch-only screens can't hover, so copy that says "hover" says "tap" there
const NO_HOVER = matchMedia('(hover: none)').matches

function DownloadButton({ className, label }) {
  const [copied, setCopied] = useState(false)
  if (!ON_PHONE) {
    return (
      // the download starts as usual; the guide says how to open it the first time
      <a className={className} href="downloads/mac3D-Wallpaper.dmg" download onClick={() => openGuide(true)}>
        <DownloadIcon />
        {label}
      </a>
    )
  }
  const send = async () => {
    const share = { title: 'mac3D Wallpaper', text: 'Living 3D wallpapers for Mac — open this on your Mac:', url: SITE_URL }
    if (navigator.share) {
      try {
        await navigator.share(share)
        return
      } catch (e) {
        if (e.name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(SITE_URL)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      prompt('Copy this link and open it on your Mac:', SITE_URL)
    }
  }
  return (
    <button type="button" className={className} onClick={send}>
      <DownloadIcon />
      {copied ? 'Link copied ✓' : 'Send link to my Mac'}
    </button>
  )
}

const CtaButtons = ({ center = false }) => (
  <div className={`store-row ${center ? 'center' : ''}`}>
    <DownloadButton className="btn primary" label="Download for Mac" />
    <a className="btn ghost" href="#worlds">
      Browse the worlds
    </a>
  </div>
)

// The app isn't notarized yet, so macOS blocks the first launch of a browser
// download until the person clicks Open Anyway. These open the step-by-step
// guide (OpenGuide.jsx) or the FAQ entry, and offer the Terminal install (public/install.sh),
// which macOS doesn't ask about: curl doesn't mark what it downloads.
const OPEN_ANYWAY_ID = 'open-anyway'
const TERMINAL_ID = 'install-terminal'
const PRIVACY_ID = 'privacy'
const INSTALL_CMD = `curl -fsSL ${SITE_URL}/install.sh | bash`
const openFaq = (id) => {
  const d = document.getElementById(id)
  if (d) d.open = true
}
const FaqLink = ({ id, children }) => (
  <a href={`#${id}`} onClick={() => openFaq(id)}>
    {children}
  </a>
)

function TerminalCommand() {
  const [label, setLabel] = useState('Copy')
  const cmd = useRef(null)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(INSTALL_CMD)
      setLabel('Copied ✓')
    } catch {
      // no clipboard access (some embedded browsers): select it for ⌘C
      const range = document.createRange()
      range.selectNodeContents(cmd.current)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
      setLabel('Press ⌘C')
    }
    setTimeout(() => setLabel('Copy'), 2500)
  }
  return (
    // a span, so it can sit inside the FAQ's paragraphs
    <span className="term-cmd">
      <code>
        <span className="term-prompt" aria-hidden="true">$ </span>
        <span ref={cmd}>{INSTALL_CMD}</span>
      </code>
      <button type="button" onClick={copy} aria-label="Copy the install command">
        {label}
      </button>
    </span>
  )
}

const GuideLink = ({ children }) => (
  <button type="button" className="text-link" onClick={() => openGuide()}>
    {children}
  </button>
)

// compact (narrow cards): links to the FAQ instead of showing the command
const InstallNote = ({ compact = false }) =>
  ON_PHONE ? (
    <p className="req install-note">mac3D Wallpaper is a Mac app — send yourself the link and download it on your Mac.</p>
  ) : compact ? (
    <p className="req install-note">
      macOS asks you to approve a download once — <GuideLink>here’s how</GuideLink>, or{' '}
      <FaqLink id={TERMINAL_ID}>install from Terminal</FaqLink>
    </p>
  ) : (
    <div className="install-alt">
      <p className="req install-note">Or paste this into Terminal — it installs and opens the app, no approval step:</p>
      <TerminalCommand />
      <p className="req install-note">
        Downloaded it instead? macOS asks you to approve it once — <GuideLink>here’s how</GuideLink>
      </p>
    </div>
  )

function MacBook({ scene }) {
  return (
    <div className="macbook">
      <div className="mac-lid">
        <MacScreen scene={scene} />
        <span className="cam" />
        <span className="glare" />
      </div>
      <div className="mac-base">
        <span className="lip" />
      </div>
    </div>
  )
}

/* ---------- light / dark theme ---------- */
function applyTheme(theme) {
  const root = document.documentElement
  root.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0c0b10' : '#f5f3ee')
  try {
    localStorage.setItem('theme', theme)
  } catch {
    /* storage blocked — the toggle still works for this visit */
  }
}

function ThemeToggle({ theme, setTheme }) {
  const dark = theme === 'dark'
  const toggle = (e) => {
    const swap = () => {
      // read the live theme (not this render's) so rapid clicks never drift out of sync
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
      applyTheme(next)
      flushSync(() => setTheme(next))
    }
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      swap()
      return
    }
    // Reveal the new theme as a circle growing out of the button.
    const r = e.currentTarget.getBoundingClientRect()
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    const end = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
    document.startViewTransition(swap).ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${end}px at ${x}px ${y}px)`] },
        { duration: 700, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)', pseudoElement: '::view-transition-new(root)' },
      )
    })
  }
  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={toggle}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={dark ? 'Light mode' : 'Dark mode'}
    >
      <svg className="moon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M20 14.6A8.2 8.2 0 0 1 9.4 4 8.2 8.2 0 1 0 20 14.6Z" fill="currentColor" />
      </svg>
      <svg className="sun" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="4.2" fill="currentColor" />
        <path
          d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </button>
  )
}

/* ---------- hover parallax for cards ---------- */
function cardMove(e) {
  const r = e.currentTarget.getBoundingClientRect()
  e.currentTarget.style.setProperty('--px', (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3))
  e.currentTarget.style.setProperty('--py', (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3))
}
function cardLeave(e) {
  e.currentTarget.style.setProperty('--px', 0)
  e.currentTarget.style.setProperty('--py', 0)
}

/* ---------- 4K–8K still export, shaped to the visitor's display ---------- */

// The visitor's screen shape (a MacBook is ~1.54, an iMac or Studio Display
// 16:9). Portrait or odd shapes fall back to 16:10.
function screenAspect() {
  const a = screen.width / screen.height
  return a >= 1.25 && a <= 2.4 ? a : 1.6
}
const even = (n) => Math.round(n / 2) * 2
function stillSizes() {
  const a = screenAspect()
  const sizes = [
    ['4K', 3840],
    ['5K', 5120],
    ['6K', 6016],
    ['8K', 7680],
  ].map(([label, w]) => ({ label, w, h: even(w / a) }))
  // the display's own native resolution, when it isn't already one of those
  const dpr = window.devicePixelRatio || 1
  const nw = even(screen.width * dpr)
  const nh = even(screen.height * dpr)
  if (nw >= 1920 && !sizes.some((s) => Math.abs(s.w - nw) < 200)) sizes.unshift({ label: 'Native', w: nw, h: nh })
  return sizes
}

function DownloadStill({ scene, className = '', compact = false }) {
  const [state, setState] = useState({ phase: 'idle', pct: 0 })
  const [open, setOpen] = useState(false)
  const [sizes] = useState(stillSizes)
  const wrap = useRef(null)
  useEffect(() => {
    if (!open) return
    const away = (e) => !wrap.current?.contains(e.target) && setOpen(false)
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    addEventListener('pointerdown', away)
    addEventListener('keydown', esc)
    return () => {
      removeEventListener('pointerdown', away)
      removeEventListener('keydown', esc)
    }
  }, [open])

  const run = async ({ label, w, h }) => {
    setOpen(false)
    if (state.phase === 'busy') return
    setState({ phase: 'busy', pct: 0, label })
    try {
      const world = await loadWorld(scene)
      const blob = await renderStillBlob(world.frag, w, h, {
        time: world.stillTime ?? 14,
        onProgress: (p) => setState({ phase: 'busy', pct: Math.round(p * 100), label }),
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `mac3d-${scene.id}-${label.toLowerCase()}-${w}x${h}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
      setState({ phase: 'done', pct: 100, label })
      setTimeout(() => setState({ phase: 'idle', pct: 0 }), 2500)
    } catch (e) {
      console.error(e)
      setState({ phase: 'error', pct: 0, msg: e.message })
      setTimeout(() => setState({ phase: 'idle', pct: 0 }), 4000)
    }
  }
  const text =
    state.phase === 'busy'
      ? `Rendering ${state.label}… ${state.pct}%`
      : state.phase === 'done'
        ? `Saved ${state.label} ✓`
        : state.phase === 'error'
          ? 'Not supported on this GPU'
          : compact
            ? '4K–8K'
            : 'Download 4K–8K still'
  return (
    <div className={`dl-wrap ${className}`} ref={wrap}>
      <button
        type="button"
        className={`dl8k ${state.phase}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation()
          if (state.phase !== 'busy') setOpen((o) => !o)
        }}
        title={state.phase === 'error' ? state.msg : 'A still rendered on your GPU, sized for your display'}
        style={{ '--pct': `${state.pct}%` }}
      >
        <DownloadIcon />
        {text}
      </button>
      {open && (
        <div className="dl-menu" role="menu">
          {sizes.map((s) => (
            <button
              type="button"
              role="menuitem"
              key={s.label}
              onClick={(e) => {
                e.stopPropagation()
                run(s)
              }}
            >
              <b>{s.label}</b>
              <span>
                {s.w} × {s.h}
              </span>
            </button>
          ))}
          <small>PNG · rendered on your GPU</small>
        </div>
      )}
    </div>
  )
}

/* ---------- sections ---------- */
function Nav({ theme, setTheme }) {
  return (
    <header className="nav">
      <a className="brand" href="#top">
        <Logo />
        <span>mac3D Wallpaper</span>
      </a>
      <nav className="nav-links" aria-label="Primary">
        <a href="#ultra">Ultra-real</a>
        <a href="#worlds">Worlds</a>
        <a href="#anatomy">How it works</a>
        <a href="#features">Features</a>
        <a href="#lock-screen">Lock Screen</a>
        <a href="#pricing">Pricing</a>
        <a href="#faq">FAQ</a>
      </nav>
      <div className="nav-actions">
        <ThemeToggle theme={theme} setTheme={setTheme} />
        <a className="btn small primary" href="#download">
          Download
        </a>
      </div>
    </header>
  )
}

function Hero({ scene, idx, setIdx }) {
  const go = (d) => setIdx((idx + d + SCENES.length) % SCENES.length)
  const planes = scene.layers.filter((l) => !l.clock)
  const near = planes.at(-2) ?? planes.at(-1)

  return (
    <section className="hero" id="top">
      <div className="hero-bg" aria-hidden="true">
        <div className="blob b1" />
        <div className="blob b2" />
        <div className="floor" />
      </div>

      <div className="hero-copy">
        <span className="eyebrow">
          <i /> New · Lock Screen &amp; widgets
        </span>
        <h1>
          Your desktop,
          <br />
          <em>with depth.</em>
        </h1>
        <p className="lede">
          mac3D Wallpaper turns your desktop into a living diorama — hand-built 3D worlds that follow your cursor, change
          with the time of day, and go to sleep whenever you can’t see them.
        </p>
        <CtaButtons center />
        <p className="req">Free · macOS 12 Monterey or later · Apple silicon &amp; Intel</p>
        <InstallNote />
      </div>

      <div className="hero-stage" data-gtilt>
        <div className="stage-glow" />
        <div className="chip c1">
          <span className="dot" /> cursor · live
        </div>
        <div className="chip c2">
          z <b>{near.depth.toFixed(2)}</b> · {near.name.toLowerCase()}
        </div>
        <div className="chip c3">{scene.layers.length} planes</div>
        <MacBook scene={scene} />
        <div className="switcher">
          <button type="button" onClick={() => go(-1)} aria-label="Previous world">
            <Arrow dir="left" />
          </button>
          <div className="switcher-name">
            <span>
              {String(idx + 1).padStart(2, '0')} / {String(SCENES.length).padStart(2, '0')}
            </span>
            <b>{scene.name}</b>
          </div>
          <button type="button" onClick={() => go(1)} aria-label="Next world">
            <Arrow />
          </button>
        </div>
        <p className="hint">In the app, the world follows your cursor</p>
        {scene.shader && <DownloadStill scene={scene} className="hero-dl" />}
      </div>
    </section>
  )
}

function Marquee() {
  const items = ['Cursor parallax', 'Depth Clock', 'Lock Screen widgets', 'Time-of-day worlds', '4K–8K stills', 'Every display', 'Menu bar app', 'Apple silicon native', 'Works offline']
  const row = items.map((t) => (
    <span key={t}>
      {t}
      <i>✦</i>
    </span>
  ))
  return (
    <div className="marquee" aria-hidden="true" data-offpause>
      <div className="marquee-track">
        {row}
        {row}
      </div>
    </div>
  )
}

function Ultra({ idx, setIdx }) {
  return (
    <section className="section" id="ultra">
      <div className="section-head" data-reveal>
        <span className="kicker">01 — Ultra-real</span>
        <h2>
          Real worlds. <span className="dim">Rendered live, saved in 4K to 8K.</span>
        </h2>
        <p>
          On your desktop nothing is a video: every pixel is computed live on your Mac’s GPU at your display’s full
          resolution, so nothing loops or repeats — and any moment saves as a 4K, 5K, 6K or true 8K still shaped for your
          screen. (The previews on this page are recordings of it.)
        </p>
      </div>
      <div className="ultra-grid" data-reveal data-offpause>
        {SCENES.map((s, i) =>
          s.realistic ? (
            <article
              key={s.id}
              className={`ultra-card ${i === idx ? 'on' : ''}`}
              style={{ '--wa': s.accent }}
              onPointerMove={cardMove}
              onPointerLeave={cardLeave}
            >
              <button type="button" className="ultra-screen" onClick={() => setIdx(i)} aria-label={`Put ${s.name} on the desktop`}>
                <WorldVideo scene={s} />
                <span className="ultra-badge">
                  <i /> Live · GPU · 8K
                </span>
                {s.isNew && <span className="world-new">New</span>}
              </button>
              <div className="ultra-info">
                <div>
                  <b>{s.name}</b>
                  <span>
                    {s.tag} · {s.layers.length - 1} depth layers
                  </span>
                </div>
                <div className="ultra-actions">
                  <button type="button" className={`btn small ${i === idx ? 'primary' : 'ghost'}`} onClick={() => setIdx(i)}>
                    {i === idx ? 'On your desktop' : 'Set as desktop'}
                  </button>
                  <DownloadStill scene={s} compact />
                </div>
              </div>
            </article>
          ) : null,
        )}
      </div>
    </section>
  )
}

function Worlds({ idx, setIdx }) {
  return (
    <section className="section" id="worlds">
      <div className="section-head" data-reveal>
        <span className="kicker">02 — Worlds</span>
        <h2>
          Pick a world. <span className="dim">{NO_HOVER ? 'Tap one to try it on.' : 'Hover to look inside.'}</span>
        </h2>
        <p>
          {NO_HOVER
            ? 'Every scene is composed by hand, plane by plane — and the whole page follows the one you pick.'
            : 'Every scene is composed by hand, plane by plane. Click one to try it on — the whole page follows.'}
        </p>
      </div>
      <div className="worlds" data-reveal data-offpause>
        {SCENES.map((s, i) => s.realistic ? null : (
          <button
            type="button"
            key={s.id}
            className={`world ${i === idx ? 'on' : ''}`}
            style={{ '--wa': s.accent }}
            onPointerMove={cardMove}
            onPointerLeave={cardLeave}
            onClick={() => setIdx(i)}
            aria-pressed={i === idx}
          >
            <div className="world-screen">
              <WorldVideo scene={s} />
              <span className="world-badge">{i === idx ? 'On your desktop' : 'Try it'}</span>
              {s.isNew && <span className="world-new">New · alive</span>}
            </div>
            <div className="world-info">
              <b>{s.name}</b>
              <span>
                {s.tag} · {s.layers.length} planes
              </span>
            </div>
          </button>
        ))}
      </div>
    </section>
  )
}

function Anatomy({ scene }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    let raf = 0
    const update = () => {
      raf = 0
      const r = el.getBoundingClientRect()
      const total = r.height - innerHeight
      const raw = total > 0 ? Math.min(1, Math.max(0, -r.top / total)) : 1
      const t = Math.min(1, Math.max(0, (raw - 0.05) / 0.6))
      el.style.setProperty('--p', (t * t * (3 - 2 * t)).toFixed(4))
    }
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update)
    }
    update()
    addEventListener('scroll', onScroll, { passive: true })
    addEventListener('resize', onScroll)
    return () => {
      removeEventListener('scroll', onScroll)
      removeEventListener('resize', onScroll)
      cancelAnimationFrame(raf)
    }
  }, [])

  const n = scene.layers.length
  return (
    <section className="anatomy" id="anatomy" ref={ref}>
      <div className="anatomy-sticky" data-gtilt>
        <div className="anatomy-copy">
          <span className="kicker">03 — How it works</span>
          <h2>
            Not a picture.
            <br />
            <em>A place.</em>
          </h2>
          <p>
            Each world is {n} separate planes, set at their own depth. As your cursor moves, the app slides them at
            different speeds — near things move more, far things barely at all. Your brain does the rest.
          </p>
          <ol className="legend">
            {scene.layers.map((l, i) => (
              <li key={l.name} style={{ '--i': i }}>
                <span className="z">z{i}</span>
                <span className="lname">{l.name}</span>
                <span className="bar">
                  <span style={{ width: `${Math.max(4, (l.depth / 1.3) * 100)}%` }} />
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div className="anatomy-stage">
          <div className="stack" style={{ '--n': n }}>
            {scene.layers.map((l, i) => (
              <div className="plane" key={`${scene.id}-${l.name}`} style={{ '--i': i }}>
                <div className="scene plane-scene" style={{ background: l.sky ? scene.sky : undefined }}>
                  {l.clock ? (
                    <div className="layer flat">
                      <LockClock color={scene.clockColor} />
                    </div>
                  ) : (
                    <img className="plane-img" src={layerImage(scene.id, i)} alt="" loading="lazy" decoding="async" />
                  )}
                </div>
                <span className="plane-label">
                  z{i} · {l.name}
                </span>
              </div>
            ))}
          </div>
        </div>
        <p className="scroll-cue">Scroll to pull it apart</p>
      </div>
    </section>
  )
}

function Features({ scene }) {
  return (
    <section className="section" id="features" data-offpause>
      <div className="section-head" data-reveal>
        <span className="kicker">04 — Features</span>
        <h2>
          Flat screen. <span className="dim">Endless room.</span>
        </h2>
      </div>
      <div className="bento">
        <article className="card span-4 cursor-card" data-reveal>
          <div className="cursor-visual">
            <div className="mini-screen">
              <WorldVideo key={scene.id} scene={scene} />
            </div>
            <svg className="pointer" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 3 19 12l-6.5 1.6L9.6 20Z" fill="#fff" stroke="#14121a" strokeWidth="1.5" strokeLinejoin="round" />
            </svg>
          </div>
          <div className="card-copy">
            <h3>Cursor parallax</h3>
            <p>Planes follow your pointer, near ones more than far. Movement is capped and eased, so it feels calm — never seasick. Turn it from subtle to strong, or off.</p>
          </div>
        </article>

        <article className="card span-2 energy-card" data-reveal>
          <span className="big-num">
            &lt;1<small>% CPU</small>
          </span>
          <h3>Sleeps when hidden</h3>
          <p>While windows or full-screen apps cover the desktop, the screen is locked or your Mac is in Low Power Mode, the animation stops.</p>
          <div className="meter">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((k) => (
              <span key={k} className={k <= 1 ? 'on' : ''} />
            ))}
          </div>
        </article>

        <article className="card span-2" data-reveal>
          <div className="time-visual">
            <span className="sun-arc" />
          </div>
          <h3>Time-of-day worlds</h3>
          <p>A Himalayan sunrise at dawn, the Sahara by late afternoon, city lights at night — the app picks the world for your hour.</p>
        </article>

        <article className="card span-2" data-reveal>
          <div className="clock-visual">
            <span>9:41</span>
            <svg viewBox="0 0 200 80" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 80 L0 52 L30 30 L52 46 L80 14 L104 40 L128 26 L160 50 L200 34 L200 80 Z" />
            </svg>
          </div>
          <h3>Depth Clock</h3>
          <p>A big desktop clock that lives inside the scene — peaks and towers can pass in front of it.</p>
        </article>

        <article className="card span-2 make-card" data-reveal>
          <div className="make-visual">
            <span className="sheet s1" />
            <span className="sheet s2" />
            <span className="sheet s3" />
          </div>
          <h3>{SCENES.length} hand-built worlds</h3>
          <p>
            {GPU_COUNT} rendered live on the GPU, {ART_COUNT} drawn plane by plane — reefs, cities, deserts, glaciers, deep space.
            One click to switch.
          </p>
        </article>

        <article className="card span-6 spec-strip" data-reveal>
          <div>
            <b>Any resolution</b>
            <span>drawn live — never a stretched video</span>
          </div>
          <div>
            <b>Every display</b>
            <span>on each screen and every Space</span>
          </div>
          <div>
            <b>Settings sync</b>
            <span>optional Google sign-in keeps every Mac the same</span>
          </div>
          <div>
            <b>Private</b>
            <span>no account needed, no tracking, works offline</span>
          </div>
        </article>
      </div>
    </section>
  )
}

function Pricing() {
  const currency = useCurrency()
  const selling = sellsIn(currency) // false for a currency that's only "coming soon" (pro.json)
  return (
    <section className="section" id="pricing">
      <div className="section-head center" data-reveal>
        <span className="kicker">06 — Pricing</span>
        <h2>Free to download. Every world included.</h2>
      </div>
      <div className="pricing" data-reveal>
        <article className="plan">
          <h3>Free</h3>
          <p className="price">
            $0<span>forever</span>
          </p>
          <ul>
            <li>All {SCENES.length} hand-built worlds</li>
            <li>Cursor parallax &amp; Depth Clock</li>
            <li>Lock Screen &amp; widgets</li>
            <li>Time-of-day worlds</li>
            <li>Every display &amp; Space</li>
          </ul>
          <DownloadButton className="btn primary wide" label="Download free" />
          <InstallNote compact />
        </article>
        <article className="plan pro soon">
          <span className="ribbon">{selling ? 'Early access' : 'Coming soon'}</span>
          <h3>mac3D Wallpaper Pro</h3>
          <p className="price">
            {priceLabel(currency)}
            <span>{selling ? 'one-time' : 'one-time, at launch'}</span>
          </p>
          <ul>
            <li>New worlds as they’re made</li>
            <li>Make your own from photos</li>
            <li>A different world on each display</li>
          </ul>
          {selling ? (
            <>
              <p className="plan-note">
                Buy once at the launch price. Pro features arrive in app updates, and your license unlocks each one as
                it ships — on up to {PRO.macs} of your Macs.
              </p>
              <BuyProButton className="btn primary wide">Buy Pro — {priceLabel(currency)}</BuyProButton>
              <CurrencySwitch />
              <p className="req install-note">
                Checkout by Razorpay · <a href="/refunds">14-day refunds</a> · <a href="/terms">Terms</a>
              </p>
            </>
          ) : PRO_ON_SALE ? (
            <>
              <p className="plan-note">
                Pro is on sale in India for now. Payments from other countries open soon, at this price.
              </p>
              <span className="btn ghost wide" aria-disabled="true">
                Coming soon in your country
              </span>
              <CurrencySwitch />
            </>
          ) : (
            <span className="btn ghost wide" aria-disabled="true">
              Not available yet
            </span>
          )}
        </article>
      </div>
    </section>
  )
}

function Faq() {
  const qs = [
    ['Will it slow down my Mac?', 'It stays out of the way. Animation stops whenever windows or full-screen apps cover the desktop, the screen is locked, or your Mac is in Low Power Mode — then it uses under 1% CPU. GPU worlds draw at a gentle 30 fps, and you can pause everything from the menu bar.'],
    ['Which Macs are supported?', 'Any Mac running macOS 12 Monterey or later — Apple silicon and Intel. It’s a native universal app.'],
    ['Does it work with multiple displays?', 'Yes. Every connected display gets the wallpaper, on every Space, and it adjusts when you plug a screen in or out. (A different world per display is planned for Pro.)'],
    [
      'Can it be on my Lock Screen?',
      <>
        Yes, on macOS 26 Tahoe or later. In mac3D Wallpaper, open <b>Lock Screen</b> and turn on <b>Show mac3D on the
        Lock Screen</b>. The world joins macOS’s own Lock Screen wallpapers, so the clock, your password and Touch ID
        work as always, and it plays as your screen saver too. Add widgets (the weather, the rest of today’s calendar, a
        message like “If found, please call…”, the world’s name) under the clock or down one side; they refresh while
        you use your Mac. Turn it off and your previous wallpaper comes back.
      </>,
      'lock-screen-faq',
    ],
    ['Can I turn the motion down?', 'Yes. Set parallax to Off, Subtle, Normal or Strong, or pause the animation from the menu bar. With macOS Reduce Motion on, the scene holds still.'],
    [
      'Does it need the internet? What about privacy?',
      <>
        Your desktop needs no internet: every world is built into the app, with no tracking and no analytics. If you
        put a world on the Lock Screen, the app downloads that world’s video, and the weather widget asks MET
        Norway for the forecast for the city you choose; calendar events never leave your Mac. An account is optional:
        sign in with Google only if you want your settings (world, favourites, clock, parallax) synced between your
        Macs. Nothing else is stored, and you can sign out any time.
        {PRO_ON_SALE &&
          ' If you buy Pro, Razorpay handles the payment, and we keep a record of the purchase (your email, license key and, if you were signed in, which Google account it belongs to) so it can be restored on your other Macs. The app sends your license key and your Mac’s name to mac3dwallpaper.com when you activate it, and checks the key about once a day.'}{' '}
        The details are in the <a href="/privacy">Privacy Policy</a>.
      </>,
      PRIVACY_ID,
    ],
    ...(PRO_ON_SALE
      ? [
          [
            'I bought Pro. How do I activate it?',
            <>
              Your license key is on the page you see after checkout and in the email we send you. Open mac3D
              Wallpaper, go to <b>Pro</b>, paste the key and click <b>Activate</b>. One license works on up to{' '}
              {PRO.macs} of your Macs; to move it to another Mac, click <b>Deactivate on this Mac</b> on the old one
              first.
            </>,
            'activate-pro',
          ],
        ]
      : []),
    [
      'macOS says it can’t verify the app. How do I open it?',
      <>
        mac3D Wallpaper isn’t notarized by Apple yet, so macOS asks you to approve it the first time. Drag the app to
        Applications and open it; when the warning appears, click <b>Done</b>. Then open{' '}
        <b>System Settings → Privacy &amp; Security</b>, scroll down, click <b>Open Anyway</b> next to mac3D Wallpaper
        and confirm with your password or Touch ID. You only do this once — after that it opens normally. (On macOS 12
        to 14 you can also Control-click the app and choose <b>Open</b>.){' '}
        <GuideLink>See it step by step</GuideLink>. To skip this step,{' '}
        <FaqLink id={TERMINAL_ID}>install it from Terminal</FaqLink> instead.
      </>,
      OPEN_ANYWAY_ID,
    ],
    [
      'Can I install it without the approval step?',
      <>
        Yes: install it from Terminal. Open <b>Terminal</b> (in Applications → Utilities, or search for it with
        Spotlight), paste this and press Return:
        <TerminalCommand />
        It downloads the same app as the Download button, checks it isn’t damaged, puts it in Applications (replacing
        an older copy) and opens it. It needs no password and changes no settings: macOS only asks you to approve apps
        that a web browser downloaded. Run it again any time to update. You can{' '}
        <a href="/install.sh" target="_blank" rel="noreferrer">
          read the script
        </a>{' '}
        before you run it.
      </>,
      TERMINAL_ID,
    ],
  ]
  useEffect(() => {
    // open the entry a shared link points at (#open-anyway, #privacy)
    if (location.hash) openFaq(decodeURIComponent(location.hash.slice(1)))
  }, [])
  return (
    <section className="section faq" id="faq">
      <div className="section-head" data-reveal>
        <span className="kicker">07 — FAQ</span>
        <h2>Questions, answered.</h2>
      </div>
      <div className="faq-list" data-reveal>
        {qs.map(([q, a, id]) => (
          <details key={q} id={id}>
            <summary>
              {q}
              <span className="plus" aria-hidden="true" />
            </summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    </section>
  )
}

function FinalCta({ idx }) {
  const L = SCENES[(idx + SCENES.length - 1) % SCENES.length]
  const C = SCENES[idx]
  const R = SCENES[(idx + 1) % SCENES.length]
  return (
    <section className="section" id="download">
      <div className="final" data-reveal data-gtilt>
        <div className="final-copy">
          <h2>
            Your desktop has been flat <em>long enough.</em>
          </h2>
          <p>A free download for macOS. Ten seconds to install — a lot longer to stop moving your cursor around.</p>
          <CtaButtons center />
          <InstallNote />
        </div>
        <div className="trio" aria-hidden="true">
          <div className="display d-l">
            <MacScreen scene={L} chrome={false} clock={false} variant="card" />
          </div>
          <div className="display d-c">
            <MacScreen scene={C} chrome={false} />
          </div>
          <div className="display d-r">
            <MacScreen scene={R} chrome={false} clock={false} variant="card" />
          </div>
        </div>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className="footer">
      <a className="brand" href="#top">
        <Logo />
        <span>mac3D Wallpaper</span>
      </a>
      <nav aria-label="Footer">
        <a href="#worlds">Worlds</a>
        <a href="#features">Features</a>
        <a href="#pricing">Pricing</a>
        <a href="/privacy">Privacy</a>
        <a href="/terms">Terms</a>
        <a href="/refunds">Refunds</a>
        <a href="mailto:support@mac3dwallpaper.com">Contact</a>
      </nav>
      <small>© 2026 mac3D Wallpaper. Made with a lot of layers.</small>
    </footer>
  )
}

export default function App() {
  const [idx, setIdx] = useState(0)
  const scene = SCENES[idx]
  const [theme, setTheme] = useState(() => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'))
  useGlobalTilt()
  useReveal()
  useOffscreenPause()

  return (
    <div
      className="app"
      style={{
        '--accent': scene.accent,
        '--accent-2': scene.accent2,
        '--glow': scene.glow,
        // the deep "ink" tones are tuned for a light page; on dark, the brighter accent reads better
        '--ink': theme === 'dark' ? scene.accent : scene.ink,
      }}
    >
      <div className="grain" aria-hidden="true" />
      <Nav theme={theme} setTheme={setTheme} />
      <main>
        <Hero scene={scene} idx={idx} setIdx={setIdx} />
        <Ultra idx={idx} setIdx={setIdx} />
        <Marquee />
        <Worlds idx={idx} setIdx={setIdx} />
        <Anatomy scene={scene} />
        <Features scene={scene} />
        <LockScreen scene={scene} kicker="05 — Lock Screen" />
        <Pricing />
        <Faq />
        <FinalCta idx={idx} />
      </main>
      <Footer />
      <ProThanks onPhone={ON_PHONE} download={<DownloadButton className="btn ghost" label="Download the app" />} />
      {!ON_PHONE && <OpenGuide terminal={<TerminalCommand />} />}
    </div>
  )
}
