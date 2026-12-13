// Shared helpers for host, player and editor views.

const PEER_PREFIX = 'guess-the-body-part-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// The public PeerJS broker is used by default. For local testing you can point at
// your own server with ?peerhost=localhost&peerport=9000
function peerOptions() {
  const p = new URLSearchParams(location.search);
  if (!p.get('peerhost')) return { debug: 1 };
  return {
    host: p.get('peerhost'),
    port: Number(p.get('peerport')) || 9000,
    path: p.get('peerpath') || '/',
    secure: p.get('peersecure') === '1',
    debug: 1,
  };
}

// Extra query params (like the test peer server) are carried over into join links.
function passThroughParams() {
  const p = new URLSearchParams(location.search);
  const keep = new URLSearchParams();
  for (const k of ['peerhost', 'peerport', 'peerpath', 'peersecure']) {
    if (p.get(k)) keep.set(k, p.get(k));
  }
  const s = keep.toString();
  return s ? '&' + s : '';
}

function randomCode(len = 4) {
  let s = '';
  for (let i = 0; i < len; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

function randomId() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

// Golden-angle hues keep neighbouring players' colours far apart.
function colorFor(i) {
  const hue = Math.round(i * 137.508) % 360;
  const light = [48, 38, 58][Math.floor(i / 8) % 3];
  return `hsl(${hue} 85% ${light}%)`;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function initials(name) {
  const parts = String(name).trim().split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : String(name).slice(0, 2)).toUpperCase();
}

// Distance as a fraction of the photo's diagonal, so wide and tall photos score fairly.
// Guesses and answers are stored as fractions (0..1) of the photo's width and height.
// An answer can be one spot or a list of spots (a starfish has five eyes); the nearest one counts.
function answerSpots(answer) {
  return Array.isArray(answer) ? answer : [answer];
}

function distanceFraction(guess, answer, aspect) {
  return Math.min(...answerSpots(answer).map(a => {
    const dx = (guess.x - a.x) * aspect;
    const dy = guess.y - a.y;
    return Math.sqrt(dx * dx + dy * dy) / Math.sqrt(aspect * aspect + 1);
  }));
}

function nearestSpot(guess, answer, aspect = 1.5) {
  const spots = answerSpots(answer);
  return spots.reduce((best, a) => distanceFraction(guess, a, aspect) < distanceFraction(guess, best, aspect) ? a : best, spots[0]);
}

// Full 1000 points inside a small bullseye, then a steep bell-curve drop-off:
// about 870 points at 3% of the photo's diagonal away, 570 at 4.5%, 280 at 6%, 80 at 8%,
// and nothing beyond about 11%. A question can set `tolerance` to loosen or tighten this
// (for example 1.5 for a tiny animal in a wide photo).
const BULLSEYE = 0.015;
const SPREAD = 0.04;
function pointsFor(dist, tolerance = 1) {
  const over = Math.max(0, dist - BULLSEYE) / (SPREAD * tolerance);
  const pts = Math.round(1000 * Math.exp(-over * over));
  return pts < 10 ? 0 : pts;
}

// Builds a photo with dots on top. dots: [{x, y, color, label, kind}]
// kind: 'guess' | 'answer' | 'mine'
function pictureHTML(q, opts = {}) {
  const { dots = [], answer = null, lines = false, showLabels = true, extraClass = '', aspect = 1.5 } = opts;
  let svg = '';
  if (answer && lines && dots.length) {
    svg = `<svg class="lines" viewBox="0 0 100 100" preserveAspectRatio="none">` +
      dots.map(d => {
        const a = nearestSpot(d, answer, aspect);
        return `<line x1="${d.x * 100}" y1="${d.y * 100}" x2="${a.x * 100}" y2="${a.y * 100}" stroke="${d.color}" />`;
      }).join('') +
      `</svg>`;
  }
  const dotHTML = dots.map((d, i) =>
    `<div class="dot ${d.kind || 'guess'}" style="left:${d.x * 100}%;top:${d.y * 100}%;--c:${d.color};--i:${i}">` +
    (showLabels && d.label ? `<span class="label">${esc(d.label)}</span>` : '') +
    `</div>`).join('');
  const ans = answer ? answerSpots(answer).map(a =>
    `<div class="answer-mark" style="left:${a.x * 100}%;top:${a.y * 100}%"><span>✓</span></div>`).join('') : '';
  return `<div class="pic ${extraClass}"><img src="${esc(q.image)}" alt="${esc(q.animal)}" draggable="false">${svg}${dotHTML}${ans}</div>`;
}

function creditHTML(q) {
  if (!q.credit) return '';
  return `<div class="credit">${q.creditUrl ? `<a href="${esc(q.creditUrl)}" target="_blank" rel="noopener">${esc(q.credit)}</a>` : esc(q.credit)}</div>`;
}

// Fraction (0..1) position of a pointer event within an image.
function eventToFraction(ev, img) {
  const r = img.getBoundingClientRect();
  const x = (ev.clientX - r.left) / r.width;
  const y = (ev.clientY - r.top) / r.height;
  return { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
}

function qrSVG(text, cell = 6) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: cell, margin: 2, scalable: true });
}

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

const store = {
  get(k, fallback = null) {
    try { const v = localStorage.getItem(k); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage may be blocked */ }
  },
  del(k) {
    try { localStorage.removeItem(k); } catch { /* ignore */ }
  },
};

const app = () => document.getElementById('app');
