import { useState } from 'react';

// A picture of a team's chances or a scenario, drawn in the browser, sized for a text or a post (4:5).
export interface CardRow { name: string; logo?: string | null; value: string; frac?: number }
export interface CardSide { name: string; logo?: string | null; color: string; big: string; small?: string }
// kind 'stat': one team or player in its team color with up to six big numbers. kind 'versus': two teams, split in their colors.
export interface Card { kind: 'team' | 'board' | 'stat' | 'versus'; title: string; logo?: string | null; sub?: string; big?: string; bigLabel?: string; lines?: string[]; rows?: CardRow[]; note?: string; color?: string; tiles?: { label: string; value: string; sub?: string }[]; sides?: [CardSide, CardSide]; file?: string }
const lum = (hex: string) => { const h = hex.replace('#', ''); return (parseInt(h.slice(0, 2), 16) * 299 + parseInt(h.slice(2, 4), 16) * 587 + parseInt(h.slice(4, 6), 16) * 114) / 1000; };
const on = (hex: string) => (lum(hex) > 160 ? '#0A1322' : '#FFFFFF');
const BRAND = 'Ratings Lab';
const W = 1080, H = 1350;

function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise((res) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = () => res(null); /* a separate address from the one the page already loaded, so the browser asks for a copy the canvas is allowed to draw */ im.src = `${src}${src.includes('?') ? '&' : '?'}card=1`; setTimeout(() => res(null), 4000); });
}
function fit(ctx: CanvasRenderingContext2D, text: string, max: number, size: number, font: (px: number) => string) { let px = size; ctx.font = font(px); while (ctx.measureText(text).width > max && px > 24) { px -= 4; ctx.font = font(px); } return px; }
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] { const out: string[] = []; let line = ''; for (const w of text.split(' ')) { const t = line ? `${line} ${w}` : w; if (ctx.measureText(t).width > max && line) { out.push(line); line = w; } else line = t; } if (line) out.push(line); return out; }

export async function drawCard(card: Card): Promise<HTMLCanvasElement> {
  try { await Promise.all([(document as any).fonts?.load('800 100px "Barlow Condensed"'), (document as any).fonts?.load('600 40px "Barlow"')]); } catch { /* fall back to system fonts */ }
  const c = document.createElement('canvas'); c.width = W; c.height = H; const ctx = c.getContext('2d')!;
  const disp = (px: number) => `800 ${px}px "Barlow Condensed", "Arial Narrow", sans-serif`, body = (px: number, wt = 500) => `${wt} ${px}px "Barlow", system-ui, sans-serif`;
  const INK = '#F2F5FA', PAPER = '#0A1322', MUTED = '#97A6BF', HOT = '#FFC53D', WIN = '#3FCF8E', GOLD = '#FFC53D', PANEL = '#13233C';
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#060C17'; ctx.fillRect(0, 0, W, 120);
  ctx.fillStyle = HOT; ctx.beginPath(); ctx.arc(72, 60, 14, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = disp(52); ctx.textBaseline = 'middle'; ctx.fillText(BRAND, 100, 62);
  ctx.font = body(30); ctx.fillStyle = '#AEB7C6'; const dt = new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); ctx.fillText(dt, W - 60 - ctx.measureText(dt).width, 62);
  ctx.textBaseline = 'alphabetic';
  let y = 200;
  const coin = async (src: string | null | undefined, cx: number, cy: number, r: number) => { const im = src ? await loadImg(src) : null; ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); if (im) { try { const k = r * 1.5; ctx.drawImage(im, cx - k / 2, cy - k / 2, k, k); } catch { /* skip */ } } };
  const para = (lines: string[], yy: number) => { ctx.fillStyle = INK; for (const ln of lines) { ctx.font = body(46, 600); const parts = wrap(ctx, ln, W - 120); if (yy + (parts.length - 1) * 64 > H - 110) return yy; /* never leave half a sentence */ for (const part of parts) { ctx.fillText(part, 60, yy); yy += 64; } yy += 20; } return yy; };
  if (card.kind === 'stat') {
    const col = card.color ?? '#13233C', ink = on(col);
    ctx.fillStyle = col; ctx.fillRect(0, 120, W, 330);
    await coin(card.logo, 170, 285, 105);
    ctx.fillStyle = ink; fit(ctx, card.title, W - 320 - 50, 104, disp); ctx.fillText(card.title, 310, 290);
    if (card.sub) { ctx.font = body(36, 600); ctx.globalAlpha = 0.88; ctx.fillText(wrap(ctx, card.sub, W - 370)[0] ?? '', 310, 346); ctx.globalAlpha = 1; }
    const tiles = (card.tiles ?? []).slice(0, 6), cols = tiles.length <= 4 ? 2 : 3, tw = (W - 120 - (cols - 1) * 20) / cols, th = tiles.length <= 2 ? 340 : tiles.length <= 4 ? 280 : 250, k = th / 230; y = 490;
    tiles.forEach((t, i) => { const x = 60 + (i % cols) * (tw + 20), ty = y + Math.floor(i / cols) * (th + 20); ctx.fillStyle = PANEL; ctx.beginPath(); (ctx as any).roundRect?.(x, ty, tw, th, 22); ctx.fill();
      ctx.fillStyle = MUTED; ctx.font = body(cols === 2 ? 34 : 30, 600); ctx.fillText(wrap(ctx, t.label, tw - 40)[0] ?? '', x + 24, ty + 56);
      ctx.fillStyle = INK; fit(ctx, t.value, tw - 48, cols === 2 ? Math.round(130 * k) : 104, disp); ctx.fillText(t.value, x + 24, ty + th - 78);
      if (t.sub) { ctx.fillStyle = MUTED; ctx.font = body(cols === 2 ? 32 : 28); ctx.fillText(wrap(ctx, t.sub, tw - 40)[0] ?? '', x + 24, ty + th - 30); } });
    y += Math.ceil(tiles.length / cols) * (th + 20) + 50; para(card.lines ?? [], y);
  } else if (card.kind === 'versus' && card.sides) {
    const [a, b] = card.sides; const top = 120, bot = 800;
    ctx.fillStyle = b.color; ctx.fillRect(0, top, W, bot - top);
    ctx.fillStyle = a.color; ctx.beginPath(); ctx.moveTo(0, top); ctx.lineTo(W * 0.62, top); ctx.lineTo(W * 0.38, bot); ctx.lineTo(0, bot); ctx.closePath(); ctx.fill();
    await coin(a.logo, 150, 270, 90); await coin(b.logo, W - 150, bot - 150, 90);
    ctx.fillStyle = on(a.color); fit(ctx, a.name, 470, 84, disp); ctx.fillText(a.name, 60, 450); ctx.font = disp(170); ctx.fillText(a.big, 56, 610); if (a.small) { ctx.font = body(32, 600); ctx.fillText(a.small, 60, 660); }
    ctx.fillStyle = on(b.color); ctx.textAlign = 'right'; ctx.font = disp(170); ctx.fillText(b.big, W - 56, 300); fit(ctx, b.name, 470, 84, disp); ctx.fillText(b.name, W - 60, 390); if (b.small) { ctx.font = body(32, 600); ctx.fillText(b.small, W - 60, 436); } ctx.textAlign = 'left';
    y = bot + 104; ctx.fillStyle = INK; fit(ctx, card.title, W - 120, 92, disp); ctx.fillText(card.title, 60, y);
    if (card.sub) { ctx.font = body(38); ctx.fillStyle = MUTED; ctx.fillText(wrap(ctx, card.sub, W - 120)[0] ?? '', 60, y + 60); y += 60; }
    para(card.lines ?? [], y + 96);
  } else if (card.kind === 'team') {
    const logo = card.logo ? await loadImg(card.logo) : null;
    if (logo) { try { ctx.drawImage(logo, 60, y - 20, 170, 170); } catch { /* skip */ } }
    const x = logo ? 260 : 60; ctx.fillStyle = INK; fit(ctx, card.title, W - x - 60, 110, disp); ctx.fillText(card.title, x, y + 80);
    if (card.sub) { ctx.font = body(36); ctx.fillStyle = MUTED; ctx.fillText(card.sub, x, y + 136); }
    y += 250;
    if (card.big) { ctx.fillStyle = INK; ctx.font = disp(330); ctx.fillText(card.big, 52, y + 250); y += 290; }
    if (card.bigLabel) { ctx.font = body(46, 700); ctx.fillStyle = INK; ctx.fillText(card.bigLabel, 60, y + 20); y += 90; }
    ctx.strokeStyle = '#22324C'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(60, y); ctx.lineTo(W - 60, y); ctx.stroke(); y += 70;
    ctx.fillStyle = INK; for (const ln of card.lines ?? []) { ctx.font = body(42, 600); for (const part of wrap(ctx, ln, W - 120)) { ctx.fillText(part, 60, y); y += 60; } y += 14; }
  } else {
    ctx.fillStyle = INK; fit(ctx, card.title, W - 120, 100, disp); ctx.fillText(card.title, 60, y + 50);
    if (card.sub) { ctx.font = body(34); ctx.fillStyle = MUTED; let yy = y + 104; for (const part of wrap(ctx, card.sub, W - 120).slice(0, 2)) { ctx.fillText(part, 60, yy); yy += 44; } y = yy - 44; }
    y += 150; const rows = (card.rows ?? []).slice(0, 12); const rh = Math.min(78, (H - y - 110) / Math.max(1, rows.length));
    const logos = await Promise.all(rows.map((r) => (r.logo ? loadImg(r.logo) : Promise.resolve(null))));
    rows.forEach((r, i) => { const ry = y + i * rh; ctx.fillStyle = MUTED; ctx.font = disp(40); ctx.fillText(String(i + 1), 60, ry + 12);
      if (logos[i]) { try { ctx.drawImage(logos[i]!, 120, ry - 34, 58, 58); } catch { /* skip */ } }
      ctx.fillStyle = INK; ctx.font = body(40, 700); ctx.fillText(r.name, 200, ry + 10);
      ctx.font = disp(56); const vw = ctx.measureText(r.value).width; ctx.fillText(r.value, W - 60 - vw, ry + 14);
      if (r.frac != null) { ctx.fillStyle = '#22324C'; ctx.fillRect(200, ry + 26, W - 260 - 200, 6); ctx.fillStyle = r.frac >= 0.75 ? WIN : r.frac >= 0.25 ? GOLD : MUTED; ctx.fillRect(200, ry + 26, (W - 260 - 200) * Math.max(0.01, r.frac), 6); } });
  }
  ctx.fillStyle = MUTED; ctx.font = body(30); const foot = card.note ?? (card.kind === 'stat' || card.kind === 'versus' ? location.host : `${location.host} · an estimate from thousands of simulated seasons`); ctx.fillText(foot, 60, H - 50);
  return c;
}

export function ShareButton({ card, label = 'Share this' }: { card: Card | (() => Card | Promise<Card>); label?: string }) {
  const [url, setUrl] = useState<string | null>(null); const [blob, setBlob] = useState<Blob | null>(null); const [busy, setBusy] = useState(false);
  const open = async () => { setBusy(true); try { const cd = typeof card === 'function' ? await card() : card; setName(`${cd.file ?? 'college-sports'}.png`); const c = await drawCard(cd); const b: Blob | null = await new Promise((res) => c.toBlob(res, 'image/png')); if (b) { setBlob(b); setUrl(URL.createObjectURL(b)); } } catch { /* drawing failed: nothing to show */ } setBusy(false); };
  const close = () => { if (url) URL.revokeObjectURL(url); setUrl(null); setBlob(null); };
  const [name, setName] = useState('college-sports.png');
  const file = blob ? new File([blob], name, { type: 'image/png' }) : null;
  const canShare = !!file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
  const share = async () => { try { await navigator.share({ files: [file!], url: location.href }); } catch { /* closed */ } };
  return (
    <>
      <button className="po-sharebtn" onClick={open} disabled={busy}>{busy ? 'Making your picture…' : label}</button>
      {url && (
        <div className="scrim" onClick={close}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <button className="back" onClick={close}>← Back</button>
            <img src={url} alt="A picture ready to share" style={{ width: '100%', borderRadius: 12, border: '1px solid var(--rule)', display: 'block' }} />
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              {canShare && <button className="po-btn" style={{ flex: 1 }} onClick={share}>Send it</button>}
              <a className="po-btn" style={{ flex: 1, textAlign: 'center' }} href={url} download={name}>Save the picture</a>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
