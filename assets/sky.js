// Sky timelapses page: progress counts + the best graded videos (data/sky-stats.json,
// written by push-progress.py every 6 h; video files in /data/sky-media/).

const SKY_TYPES = { sunrise: "Sunrise", sunset: "Sunset", allday: "Sunrise to sunset", day: "Daytime" };

function skyTile(value, label, note) {
  const t = document.createElement("div");
  t.className = "stat-tile";
  const v = document.createElement("div"); v.className = "stat-value"; v.textContent = value;
  const l = document.createElement("div"); l.className = "stat-label"; l.textContent = label;
  t.append(v, l);
  if (note) { const n = document.createElement("div"); n.className = "stat-note"; n.textContent = note; t.append(n); }
  return t;
}

function skyDate(iso) {
  const d = iso.length === 8 ? `${iso.slice(0, 4)}-${iso.slice(4, 6)}-${iso.slice(6)}` : iso;
  return new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

const POINTS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const pointName = (deg) => POINTS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];

// Hilltop weather at a fraction of the way through the video (v.weather: t0, step_s, arrays).
// The station logs a value only when it changes, so a steady reading leaves gaps: speed and
// temperature are filled from the nearest sample. `live` is false when neither wind field reported
// anything within STATION_GAP samples (~30 min) of this moment: the station or its link was down.
const STATION_GAP = 15;
function weatherAt(wx, frac) {
  const n = wx.temp_f.length;
  const i = Math.min(n - 1, Math.max(0, Math.round(frac * (n - 1))));
  const near = (arr, max = n) => {
    for (let k = 0; k <= max; k++) for (const j of [i - k, i + k]) if (j >= 0 && j < n && arr[j] != null) return arr[j];
    return null;
  };
  const live = near(wx.wind_from_deg, STATION_GAP) != null || near(wx.wind_mph, STATION_GAP) != null;
  return { time: new Date(Date.parse(wx.t0) + i * wx.step_s * 1000), live,
           temp: live ? near(wx.temp_f) : null, from: live ? near(wx.wind_from_deg) : null, mph: live ? near(wx.wind_mph) : null };
}

const windy = (wind) => wind && wind.from != null && wind.mph != null && wind.mph >= 1;

// Compass band along the top of one turn of the strip: panoramas are north at the left edge,
// so bearing b sits at b/360 of the width. Drawn per tile so it scrolls with the picture. A blue
// marker hangs under the bearing the measured wind is blowing from, labelled with its speed.
function drawCompass(ctx, x, w, wind) {
  ctx.fillStyle = "rgba(0,0,0,0.45)"; ctx.fillRect(x, 0, w, 22);
  ctx.strokeStyle = "rgba(255,255,255,0.8)"; ctx.fillStyle = "#fff"; ctx.lineWidth = 1;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (let b = 0; b < 360; b += 15) {
    const bx = Math.round(x + (b / 360) * w) + 0.5;
    const major = b % 45 === 0;
    ctx.beginPath(); ctx.moveTo(bx, 22); ctx.lineTo(bx, major ? 14 : 18); ctx.stroke();
    if (major) {
      ctx.font = b % 90 === 0 ? "bold 12px system-ui, sans-serif" : "11px system-ui, sans-serif";
      ctx.fillStyle = b === 0 ? "#ff8a7a" : "#fff";
      ctx.fillText(POINTS[b / 22.5], bx, 7);
    }
  }
  if (windy(wind)) {
    const wx = x + (wind.from / 360) * w;
    ctx.fillStyle = "#7fd4ff";
    ctx.beginPath(); ctx.moveTo(wx - 6, 23); ctx.lineTo(wx + 6, 23); ctx.lineTo(wx, 33); ctx.closePath(); ctx.fill();
    ctx.font = "bold 11px system-ui, sans-serif"; ctx.textAlign = "left";
    ctx.fillText(`wind ${Math.round(wind.mph)} mph`, wx + 9, 29);
  }
}

// Fixed "you are looking here" marker in the middle of the band, with the heading spelled out.
function drawHeading(ctx, cw, facing) {
  const mx = Math.round(cw / 2) + 0.5;
  const label = `facing ${pointName(facing)} ${Math.round(facing) % 360}°`;
  ctx.font = "bold 11px system-ui, sans-serif";
  const lw = ctx.measureText(label).width + 12;
  ctx.strokeStyle = "#ffd54a"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(mx, 0); ctx.lineTo(mx, 22); ctx.stroke();
  ctx.fillStyle = "#ffd54a";
  ctx.beginPath(); ctx.moveTo(mx - 6, 22); ctx.lineTo(mx + 6, 22); ctx.lineTo(mx, 29); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.7)";
  ctx.beginPath(); ctx.roundRect(mx - lw / 2, 30, lw, 16, 4); ctx.fill();
  ctx.fillStyle = "#ffd54a"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(label, mx, 38.5);
}

// Readout box (top left, under the compass band): time, temperature, wind, and a heading-up dial.
// When the view direction is known (facing), the wedge stays pointing up (straight ahead) and the
// dial turns under it, so N points to where north really is relative to the view; the wind arrow
// turns with it and shows the way the air is moving, longer and thicker the harder it blows.
// Without a known facing the dial is plain north-up with no wedge.
function drawReadout(ctx, top, wind, facing) {
  const r = 17;
  const lines = [];
  if (wind.time) lines.push(wind.time.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }));
  if (wind.temp != null) lines.push(`${Math.round(wind.temp)}°F`);
  lines.push(wind.mph == null ? "wind —" : wind.mph < 1 ? "wind calm"
    : wind.from == null ? `wind ${Math.round(wind.mph)} mph`
    : `wind ${Math.round(wind.mph)} mph from ${pointName(wind.from)}`);
  ctx.font = "13px system-ui, sans-serif";
  const tw = Math.max(...lines.map((l) => ctx.measureText(l).width));
  const bw = 2 * r + 46 + tw, bh = Math.max(2 * r + 22, lines.length * 17 + 10);
  const cx = 20 + r, cy = top + bh / 2;
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.beginPath(); ctx.roundRect(6, top, bw, bh, 8); ctx.fill();
  const rot = facing == null ? 0 : facing;
  const ang = (deg) => ((deg - rot - 90) * Math.PI) / 180;     // compass bearing -> canvas angle, view-up
  const at = (deg, d) => [cx + Math.cos(ang(deg)) * d, cy + Math.sin(ang(deg)) * d];
  if (facing != null) {                                         // straight ahead: always up
    ctx.fillStyle = "rgba(255,213,74,0.45)";
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r - 1, ang(facing - 25), ang(facing + 25)); ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = "rgba(255,255,255,0.7)"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI); ctx.stroke();
  for (const b of [90, 180, 270]) {                             // E S W ticks turn with the dial
    const [ax, ay] = at(b, r - 3), [bx, by] = at(b, r + 1);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  }
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = "bold 9px system-ui, sans-serif";
  ctx.fillStyle = "#ff8a7a"; ctx.strokeStyle = "#ff8a7a"; ctx.lineWidth = 2;   // N just outside the rim
  ctx.fillText("N", ...at(0, r + 7));
  ctx.beginPath(); ctx.moveTo(...at(0, r - 3)); ctx.lineTo(...at(0, r + 1)); ctx.stroke();
  if (windy(wind)) {
    const len = Math.min(r - 3, 6 + wind.mph * 0.8);           // ~14 mph reaches the rim
    const to = ang(wind.from + 180);
    const [tx, ty] = at(wind.from, len), [hx, hy] = at(wind.from + 180, len);
    ctx.strokeStyle = "#7fd4ff"; ctx.fillStyle = "#7fd4ff"; ctx.lineWidth = Math.min(4, 1.5 + wind.mph / 10);
    ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(hx, hy);
    ctx.lineTo(hx - Math.cos(to - 0.5) * 7, hy - Math.sin(to - 0.5) * 7);
    ctx.lineTo(hx - Math.cos(to + 0.5) * 7, hy - Math.sin(to + 0.5) * 7); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = "#fff"; ctx.textAlign = "left"; ctx.font = "13px system-ui, sans-serif";
  const y0 = cy - ((lines.length - 1) * 17) / 2;
  lines.forEach((l, k) => ctx.fillText(l, 2 * r + 38, y0 + k * 17));
  return top + bh;
}

// Notice when the hilltop station has no readings for this moment of the video: the readout
// normally sits here, so say why it's missing.
function drawStationDown(ctx, top) {
  const text = "⚠ Weather station offline";
  ctx.font = "bold 12px system-ui, sans-serif";
  const bw = ctx.measureText(text).width + 20;
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.beginPath(); ctx.roundRect(6, top, bw, 24, 8); ctx.fill();
  ctx.fillStyle = "#ffb74a"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
  ctx.fillText(text, 16, top + 12.5);
}

// Drawn as SVG: the ⛶ character is missing from many phone and Linux fonts.
const ICON_FULL = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>';
const ICON_EXIT = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/></svg>';

// 360° panorama player: the strip is drawn on a canvas at a zoomed height and tiled so the
// right edge meets the left. Drag or swipe to spin it in either direction forever; it drifts
// slowly on its own until touched. Tap (without dragging) plays or pauses.
function panoViewer(v) {
  const wrap = document.createElement("div");
  wrap.className = "pano-viewer";
  const canvas = document.createElement("canvas");
  const vid = document.createElement("video");
  vid.className = "pano-source";
  // HD copy (v.video_hd): the strip is cut into v.tiles pieces stacked top to bottom, since
  // H.264 decoders top out near 4096 px wide; draw() lays them back side by side. It's ~5-10 MB,
  // so it only starts loading when the viewer first scrolls into view.
  const hd = v.video_hd && v.tiles > 1;
  const tiles = hd ? v.tiles : 1;
  vid.src = `/data/${hd ? v.video_hd : v.video}`;
  vid.muted = true; vid.loop = true; vid.playsInline = true; vid.preload = hd ? "none" : "auto";
  vid.setAttribute("muted", ""); vid.setAttribute("playsinline", "");
  const poster = new Image();
  if (v.poster) poster.src = `/data/${v.poster}`;
  const hint = document.createElement("div");
  hint.className = "pano-hint"; hint.textContent = "◀ drag to look around ▶";
  const btn = document.createElement("button");
  btn.className = "pano-play"; btn.type = "button"; btn.setAttribute("aria-label", "Play");
  btn.textContent = "▶";
  const full = document.createElement("button");
  full.className = "pano-full"; full.type = "button"; full.setAttribute("aria-label", "Full screen");
  full.innerHTML = ICON_FULL;
  wrap.append(canvas, vid, hint, btn, full);

  const ctx = canvas.getContext("2d");
  const compass = v.cam === 2;   // only cam 2's panoramas are verified north-aligned against the sun
  let offset = 0;            // CSS px the view has turned
  let velocity = 0;          // px per frame, for the coast after a swipe
  let drift = 0.25;          // gentle auto-pan until the viewer touches it
  let dragging = false, moved = 0, lastX = 0, lastT = 0, visible = false;

  function source() {
    if (vid.readyState >= 2 && vid.videoWidth) return [vid, vid.videoWidth, vid.videoHeight, tiles];
    if (poster.complete && poster.naturalWidth) return [poster, poster.naturalWidth, poster.naturalHeight, 1];
    return null;
  }

  function draw() {
    const dpr = window.devicePixelRatio || 1;
    const cw = wrap.clientWidth, ch = wrap.clientHeight;
    if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
      canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    }
    const src = source();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, cw, ch);
    if (!src) return;
    const [img, sw, sh, n] = src;
    const th = sh / n;                     // height of one tile (the whole frame unless HD)
    const tw = sw * (ch / th);             // on-screen width of one tile
    const w = tw * n;                      // width of one full turn at this zoom
    const start = -(((offset % w) + w) % w);
    for (let x = start; x < cw; x += w) {
      for (let k = 0; k < n; k++) {
        const tx = x + k * tw;
        if (tx > cw || tx + tw < 0) continue;
        ctx.drawImage(img, 0, k * th, sw, th, Math.floor(tx), 0, Math.ceil(tw) + 1, ch);  // +1 px hides the seam line
      }
    }
    const frac = img === vid && vid.duration ? vid.currentTime / vid.duration : 0;
    const wind = v.weather ? weatherAt(v.weather, frac) : null;
    const facing = compass ? (((offset + cw / 2) % w + w) % w) / w * 360 : null;   // bearing mid-view
    if (compass) {
      for (let x = start; x < cw; x += w) drawCompass(ctx, x, w, wind && wind.live ? wind : null);
      drawHeading(ctx, cw, facing);
    }
    let top = compass ? 52 : 6;
    if (wind && wind.live) top = drawReadout(ctx, top, wind, facing) + 6;
    if (!wind || !wind.live) drawStationDown(ctx, top);
  }

  function frame() {
    if (!dragging) {
      if (Math.abs(velocity) > 0.05) { offset += velocity; velocity *= 0.95; }
      else { velocity = 0; offset += drift; }
    }
    if (visible) draw();
    requestAnimationFrame(frame);
  }

  function setPlaying(on) {
    if (on) {
      vid.play().then(() => { btn.hidden = true; }).catch(() => { btn.hidden = false; });
    } else { vid.pause(); btn.hidden = false; }
  }

  canvas.addEventListener("pointerdown", (e) => {
    dragging = true; moved = 0; lastX = e.clientX; lastT = e.timeStamp; velocity = 0;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    offset -= dx; moved += Math.abs(dx);
    const dt = Math.max(e.timeStamp - lastT, 1);
    velocity = (-dx / dt) * 16;
    lastX = e.clientX; lastT = e.timeStamp;
    drift = 0; hint.hidden = true;
  });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    if (moved < 6) { velocity = 0; setPlaying(vid.paused); }   // a tap, not a drag
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  wrap.addEventListener("wheel", (e) => {
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0;
    if (!d) return;
    e.preventDefault(); offset += d; drift = 0; hint.hidden = true;
  }, { passive: false });
  btn.addEventListener("click", () => setPlaying(true));

  // Full screen: the real Fullscreen API where the browser allows it on a div (desktop, Android,
  // iPad); iPhone Safari only allows it on <video>, so there the player fills the window instead.
  // draw() sizes from the box, so the strip simply zooms to the new height.
  const enter = wrap.requestFullscreen || wrap.webkitRequestFullscreen;
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
  const isFull = () => fsEl() === wrap || wrap.classList.contains("pano-max");
  function setMax(on) {
    wrap.classList.toggle("pano-max", on);
    document.documentElement.classList.toggle("pano-max-open", on);   // stops the page scrolling behind it
    syncFull();
  }
  function syncFull() {
    const on = isFull();
    full.innerHTML = on ? ICON_EXIT : ICON_FULL;
    full.setAttribute("aria-label", on ? "Exit full screen" : "Full screen");
    draw();
  }
  full.addEventListener("click", () => {
    if (isFull()) {
      if (fsEl() === wrap) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else setMax(false);
      return;
    }
    if (enter) {
      Promise.resolve(enter.call(wrap)).then(() => {
        // Phones: turn sideways where allowed (Android); a pano wants landscape.
        if (matchMedia("(pointer: coarse)").matches && screen.orientation && screen.orientation.lock)
          screen.orientation.lock("landscape").catch(() => {});
      }).catch(() => setMax(true));
    } else setMax(true);
  });
  document.addEventListener("fullscreenchange", syncFull);
  document.addEventListener("webkitfullscreenchange", syncFull);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && wrap.classList.contains("pano-max")) setMax(false);
  });
  window.addEventListener("resize", () => { if (isFull()) draw(); });
  poster.addEventListener("load", draw);
  vid.addEventListener("loadeddata", draw);

  // Play only while on screen: saves battery with several videos on the page.
  new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;   // entries can batch; the last is current
    if (visible) setPlaying(true); else vid.pause();
  }, { threshold: 0.25 }).observe(wrap);

  requestAnimationFrame(frame);
  return wrap;
}

function skyCard(v) {
  const card = document.createElement("div");
  const pano = v.view !== "allsky";
  card.className = `sky-card view-${pano ? "pano" : "allsky"}`;
  let media;
  if (pano) {
    media = panoViewer(v);
  } else {
    media = document.createElement("video");
    media.src = `/data/${v.video}`;
    if (v.poster) media.poster = `/data/${v.poster}`;
    media.controls = true; media.muted = true; media.loop = true; media.playsInline = true;
    media.preload = "metadata";
  }
  const meta = document.createElement("div"); meta.className = "sky-meta";
  const title = document.createElement("span"); title.className = "sky-title";
  title.textContent = `${SKY_TYPES[v.type] || "Timelapse"}${pano ? " · 360°" : " · overhead"}`;
  const sub = document.createElement("span"); sub.className = "sky-sub";
  sub.textContent = `${skyDate(v.date)}${v.span ? ", " + v.span : ""}`;
  const score = document.createElement("span"); score.className = "sky-score";
  score.textContent = `★ ${v.score}`; score.title = "Automatic quality rating, 0-100";
  meta.append(title, sub, score);
  card.append(media, meta);
  return card;
}

async function loadSky() {
  let s;
  try { s = await fetchJSON("/data/sky-stats.json"); } catch (e) {
    document.getElementById("sky-updated").textContent = "Sky data is currently unavailable.";
    return;
  }
  document.getElementById("sky-updated").textContent = `Updated ${formatAge(s.updated)}`;
  const tiles = document.getElementById("sky-tiles");
  tiles.textContent = "";
  tiles.append(
    skyTile(`${s.days_recorded}`, "days recorded", s.first_day ? `since ${skyDate(s.first_day)}` : ""),
    skyTile(s.panoramas.toLocaleString("en-US"), "360° sky panoramas"),
    skyTile(s.timelapses_built.toLocaleString("en-US"), "timelapses built"),
    skyTile(`${s.timelapses_featured}`, "rated good enough to feature"),
  );
  const grid = document.getElementById("sky-grid");
  grid.textContent = "";
  (s.top || []).forEach((v) => grid.appendChild(skyCard(v)));
  const row = document.getElementById("sky-allsky-row");
  row.textContent = "";
  (s.allsky_row || []).forEach((v) => row.appendChild(skyCard(v)));
}

document.addEventListener("DOMContentLoaded", loadSky);
