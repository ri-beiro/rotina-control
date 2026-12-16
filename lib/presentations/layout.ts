/**
 * Motor de layout único: transforma um slide em caixas posicionadas (polegadas).
 * As mesmas caixas alimentam a pré-visualização HTML, o PPTX e o PDF, garantindo
 * que o que se vê no editor é o que se exporta.
 */
import { BRAND, FRONT_COLORS, FRONT_NAMES, SLIDE_H, SLIDE_W, formatValue, type ChartSpec, type DeckMeta, type Kpi, type SlideContent, type SlideImage, type SlideLayout, type TableSpec } from "./model";

export interface Para { text: string; size: number; bold?: boolean; color: string; bullet?: boolean; spaceBefore?: number }
export type Box =
  | { t: "rect"; x: number; y: number; w: number; h: number; fill: string; line?: string }
  | { t: "text"; x: number; y: number; w: number; h: number; paras: Para[]; align?: "left" | "center" | "right"; valign?: "top" | "middle" | "bottom" }
  | { t: "image"; x: number; y: number; w: number; h: number; image: SlideImage | null; logo?: boolean }
  | { t: "chart"; x: number; y: number; w: number; h: number; chart: ChartSpec }
  | { t: "table"; x: number; y: number; w: number; h: number; table: TableSpec; size: number; rowH: number; colW: number[] };

export interface LaidOut { boxes: Box[]; warnings: string[] }

const M = 0.5; // margem lateral
const FOOT_Y = SLIDE_H - 0.42;
const FONT = 0.5; // largura média do caractere em em (Arial/Helvetica)

/** Estimativa de linhas para quebra de texto (mesma fonte nas três saídas). */
export function estimateLines(text: string, sizePt: number, widthIn: number): number {
  const charsPerLine = Math.max(1, Math.floor(widthIn / ((sizePt * FONT) / 72)));
  return text.split("\n").reduce((acc, line) => {
    const words = line.split(/\s+/);
    let lines = 1, cur = 0;
    for (const w of words) {
      const len = w.length + (cur ? 1 : 0);
      if (cur + len > charsPerLine && cur > 0) { lines++; cur = w.length; } else cur += len;
      while (cur > charsPerLine) { lines++; cur -= charsPerLine; }
    }
    return acc + lines;
  }, 0);
}
export const LINE_H = 1.22;
const lineIn = (pt: number) => (pt * LINE_H) / 72;

export function parasHeight(paras: Para[], widthIn: number): number {
  return paras.reduce((acc, p) => acc + (p.spaceBefore ?? 0) + estimateLines(p.text, p.size, widthIn - (p.bullet ? 0.22 : 0)) * lineIn(p.size), 0);
}

function header(c: SlideContent, meta: DeckMeta, pageNo: number, boxes: Box[]) {
  const color = c.front ? FRONT_COLORS[c.front] : BRAND.blue;
  boxes.push({ t: "rect", x: 0, y: 0, w: SLIDE_W, h: 0.09, fill: color });
  const kicker = c.front ? FRONT_NAMES[c.front].toUpperCase() : meta.title.toUpperCase();
  boxes.push({ t: "text", x: M, y: 0.32, w: 9.6, h: 0.28, paras: [{ text: kicker, size: 10, bold: true, color }] });
  boxes.push({ t: "text", x: M, y: 0.58, w: 10.4, h: 0.62, paras: [{ text: c.title, size: 26, bold: true, color: BRAND.navy }] });
  if (c.subtitle) boxes.push({ t: "text", x: M, y: 1.17, w: 10.8, h: 0.32, paras: [{ text: c.subtitle, size: 13, color: BRAND.muted }] });
  boxes.push({ t: "image", x: SLIDE_W - M - 0.62, y: 0.3, w: 0.62, h: 0.63, image: null, logo: true });
  // rodapé
  boxes.push({ t: "rect", x: M, y: FOOT_Y - 0.06, w: SLIDE_W - 2 * M, h: 0.012, fill: BRAND.line });
  boxes.push({ t: "text", x: M, y: FOOT_Y, w: 9, h: 0.26, paras: [{ text: `${meta.appTitle} · ${meta.periodLabel}`, size: 8, color: BRAND.muted }] });
  boxes.push({ t: "text", x: SLIDE_W - M - 2, y: FOOT_Y, w: 2, h: 0.26, align: "right", paras: [{ text: String(pageNo), size: 8, color: BRAND.muted }] });
}

const TONE: Record<Kpi["tone"], string> = { neutral: BRAND.navy, danger: BRAND.danger, warning: BRAND.warning, success: BRAND.success };

function kpiRow(kpis: Kpi[], y: number, boxes: Box[], accent: string): number {
  const list = kpis.filter((k) => k.enabled).slice(0, 6);
  if (!list.length) return y;
  const gap = 0.18;
  const w = (SLIDE_W - 2 * M - gap * (list.length - 1)) / list.length;
  const h = 1.08;
  list.forEach((k, i) => {
    const x = M + i * (w + gap);
    boxes.push({ t: "rect", x, y, w, h, fill: BRAND.bg });
    boxes.push({ t: "rect", x, y, w: 0.06, h, fill: accent });
    boxes.push({ t: "text", x: x + 0.2, y: y + 0.1, w: w - 0.3, h: 0.52, paras: [{ text: k.value, size: list.length > 4 ? 22 : 26, bold: true, color: TONE[k.tone] }] });
    const ls = [10, 9, 8].find((sz) => estimateLines(k.label, sz, w - 0.3) === 1) ?? 8;
    boxes.push({ t: "text", x: x + 0.2, y: y + 0.6, w: w - 0.3, h: 0.24, paras: [{ text: estimateLines(k.label, ls, w - 0.3) > 1 ? truncate(k.label, w - 0.3, ls) : k.label, size: ls, bold: true, color: BRAND.text }] });
    if (k.hint) boxes.push({ t: "text", x: x + 0.2, y: y + 0.82, w: w - 0.3, h: 0.22, paras: [{ text: k.hint, size: 8, color: BRAND.muted }] });
  });
  return y + h + 0.3;
}

function blocksBox(c: SlideContent, x: number, y: number, w: number, h: number, boxes: Box[], warnings: string[]) {
  const blocks = c.blocks.filter((b) => b.heading || b.items.some((i) => i.trim()));
  if (!blocks.length) return;
  for (const size of [12, 11, 10, 9]) {
    const paras: Para[] = [];
    blocks.forEach((b, bi) => {
      if (b.heading) paras.push({ text: b.heading, size: size + 1, bold: true, color: BRAND.navy, spaceBefore: bi ? 0.14 : 0 });
      for (const it of b.items.filter((i) => i.trim())) paras.push({ text: it, size, color: BRAND.text, bullet: true, spaceBefore: 0.04 });
    });
    const need = parasHeight(paras, w);
    if (need <= h || size === 9) {
      if (need > h) warnings.push("O texto excede o espaço disponível; reduza os itens ou o texto.");
      boxes.push({ t: "text", x, y, w, h, paras });
      return;
    }
  }
}

function tableBox(tb: TableSpec, x: number, y: number, w: number, h: number, boxes: Box[], warnings: string[]) {
  const size = 9.5;
  const titleH = tb.title ? 0.32 : 0;
  if (tb.title) boxes.push({ t: "text", x, y, w, h: 0.3, paras: [{ text: tb.title, size: 12, bold: true, color: BRAND.navy }] });
  // larguras proporcionais ao conteúdo
  const weights = tb.columns.map((col, ci) => Math.min(30, Math.max(col.length, ...tb.rows.map((r) => (r[ci] ?? "").length), 4)));
  const total = weights.reduce((a, b) => a + b, 0);
  const colW = weights.map((wt) => (wt / total) * w);
  const rowH = 0.3;
  const maxRows = Math.max(0, Math.floor((h - titleH) / rowH) - 1);
  let rows = tb.rows;
  if (rows.length > maxRows) {
    const extra = rows.length - (maxRows - 1);
    rows = [...rows.slice(0, Math.max(0, maxRows - 1)), [`+ ${extra} itens não exibidos`, ...tb.columns.slice(1).map(() => "")]];
    warnings.push(`Tabela "${tb.title}": ${extra} linha(s) não cabem no slide.`);
  }
  // linhas com texto longo são truncadas na largura da coluna
  const fitted = rows.map((r) => r.map((cell, ci) => truncate(cell ?? "", colW[ci], size)));
  boxes.push({ t: "table", x, y: y + titleH, w, h: (fitted.length + 1) * rowH, table: { ...tb, rows: fitted }, size, rowH, colW });
}

export function truncate(text: string, widthIn: number, sizePt: number): string {
  const max = Math.max(3, Math.floor((widthIn - 0.12) / ((sizePt * FONT) / 72)));
  return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
}

function imageGrid(images: SlideImage[], x: number, y: number, w: number, h: number, boxes: Box[]) {
  const n = images.length;
  if (!n) {
    boxes.push({ t: "rect", x, y, w, h, fill: BRAND.bg });
    boxes.push({ t: "text", x, y, w, h, align: "center", valign: "middle", paras: [{ text: "Nenhuma evidência selecionada para este slide.", size: 14, color: BRAND.muted }] });
    return;
  }
  const cols = n <= 3 ? n : n === 4 ? 2 : 3;
  const rowsN = Math.ceil(n / cols);
  const gap = 0.25;
  const cw = (w - gap * (cols - 1)) / cols;
  const ch = (h - gap * (rowsN - 1)) / rowsN;
  const capH = rowsN > 1 ? 0.62 : 0.78;
  images.forEach((img, i) => {
    const cx = x + (i % cols) * (cw + gap);
    const cy = y + Math.floor(i / cols) * (ch + gap);
    const ih = ch - capH;
    boxes.push({ t: "rect", x: cx, y: cy, w: cw, h: ih, fill: BRAND.bg });
    const fit = containFit(img.width, img.height, cw, ih);
    boxes.push({ t: "image", x: cx + fit.dx, y: cy + fit.dy, w: fit.w, h: fit.h, image: img });
    const paras: Para[] = [{ text: truncate(img.caption || img.title, cw, 10.5), size: 10.5, bold: true, color: BRAND.navy }];
    const sub = [img.date ? formatDate(img.date) : "", img.result].filter(Boolean).join(" · ");
    if (sub) paras.push({ text: truncate(sub, cw, 9) , size: 9, color: BRAND.muted });
    boxes.push({ t: "text", x: cx, y: cy + ih + 0.06, w: cw, h: capH - 0.06, paras });
  });
}

export function containFit(iw: number | null, ih: number | null, bw: number, bh: number) {
  if (!iw || !ih) return { dx: 0, dy: 0, w: bw, h: bh };
  const s = Math.min(bw / iw, bh / ih);
  const w = iw * s, h = ih * s;
  return { dx: (bw - w) / 2, dy: (bh - h) / 2, w, h };
}

function formatDate(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

function cover(c: SlideContent, meta: DeckMeta, boxes: Box[]) {
  boxes.push({ t: "rect", x: 0, y: 0, w: 0.32, h: SLIDE_H, fill: BRAND.blue });
  boxes.push({ t: "rect", x: 0.32, y: 0, w: 0.08, h: SLIDE_H, fill: BRAND.cyan });
  boxes.push({ t: "image", x: 1.1, y: 0.8, w: 1.3, h: 1.32, image: null, logo: true });
  boxes.push({ t: "text", x: 1.1, y: 2.75, w: 10.6, h: 1.4, valign: "bottom", paras: [{ text: c.title, size: 38, bold: true, color: BRAND.navy }] });
  if (c.subtitle) boxes.push({ t: "text", x: 1.1, y: 4.25, w: 10.6, h: 0.5, paras: [{ text: c.subtitle, size: 18, color: BRAND.blue }] });
  let fx = 1.1;
  for (const f of c.fronts) {
    boxes.push({ t: "rect", x: fx, y: 5.12, w: 0.16, h: 0.16, fill: FRONT_COLORS[f] ?? BRAND.blue });
    boxes.push({ t: "text", x: fx + 0.24, y: 5.02, w: 2, h: 0.36, paras: [{ text: FRONT_NAMES[f] ?? f, size: 13, bold: true, color: BRAND.text }] });
    fx += 0.3 + ((FRONT_NAMES[f] ?? f).length * 13 * 0.55) / 72 + 0.45;
  }
  boxes.push({ t: "text", x: 1.1, y: SLIDE_H - 0.85, w: 10, h: 0.3, paras: [{ text: `${meta.appTitle} · Gerado em ${meta.generatedAt}`, size: 10, color: BRAND.muted }] });
  // assinatura visual com as cores das frentes
  ["seguranca", "qualidade", "canhotos"].forEach((f, i) => boxes.push({ t: "rect", x: SLIDE_W - 2.1 + i * 0.55, y: SLIDE_H - 0.85, w: 0.45, h: 0.1, fill: FRONT_COLORS[f] }));
}

export function layoutSlide(c: SlideContent, layout: SlideLayout, meta: DeckMeta, pageNo: number): LaidOut {
  const boxes: Box[] = [];
  const warnings: string[] = [];
  if (layout === "capa") {
    cover(c, meta, boxes);
    return { boxes, warnings };
  }
  header(c, meta, pageNo, boxes);
  const accent = c.front ? FRONT_COLORS[c.front] : BRAND.blue;
  let y = 1.68;
  const bottom = FOOT_Y - 0.22;
  if (layout === "evidencias") {
    const hasText = c.blocks.some((b) => b.heading || b.items.some((i) => i.trim()));
    const gw = hasText ? (SLIDE_W - 2 * M) * 0.7 : SLIDE_W - 2 * M;
    if (c.images.length || !hasText) imageGrid(c.images.slice(0, 6), M, y, c.images.length ? gw : SLIDE_W - 2 * M, bottom - y, boxes);
    if (hasText) {
      const bx = c.images.length ? M + gw + 0.35 : M;
      blocksBox(c, bx, y, c.images.length ? SLIDE_W - M - bx : SLIDE_W - 2 * M, bottom - y, boxes, warnings);
    }
    return { boxes, warnings };
  }
  y = kpiRow(c.kpis, y, boxes, accent);
  const h = bottom - y;
  const W = SLIDE_W - 2 * M;
  const hasChart = !!c.chart?.enabled && c.chart.series.some((s) => s.values.some((v) => v != null));
  const hasTable = !!c.table?.enabled && c.table.rows.length > 0;
  const hasBlocks = c.blocks.some((b) => b.heading || b.items.some((i) => i.trim()));
  const hasImages = c.images.length > 0;
  const primary: ("chart" | "table" | "images")[] = [];
  if (hasChart) primary.push("chart");
  if (hasTable) primary.push("table");
  if (hasImages) primary.push("images");
  if (c.table?.enabled && !c.table.rows.length) warnings.push(`Tabela "${c.table.title}" sem linhas: não será exibida.`);

  const gap = 0.35;
  const leftW = hasBlocks && primary.length ? W * 0.6 : W;
  const rightX = M + leftW + gap;
  const rightW = W - leftW - gap;
  if (primary.length === 2 && !hasBlocks) {
    // dois elementos sem texto: lado a lado (gráfico mais estreito que a tabela)
    const w1 = primary[0] === "chart" ? W * 0.42 : (W - gap) / 2;
    const parts: [number, number][] = [[M, w1], [M + w1 + gap, W - w1 - gap]];
    primary.forEach((p, i) => {
      const [px0, pw] = parts[i];
      if (p === "chart") boxes.push({ t: "chart", x: px0, y, w: pw, h, chart: c.chart! });
      if (p === "table") tableBox(c.table!, px0, y, pw, h, boxes, warnings);
      if (p === "images") imageGrid(c.images.slice(0, 3), px0, y, pw, h, boxes);
    });
  } else if (primary.length) {
    const ph = (h - gap * (primary.length - 1)) / primary.length;
    primary.forEach((p, i) => {
      const py = y + i * (ph + gap);
      if (p === "chart") boxes.push({ t: "chart", x: M, y: py, w: leftW, h: ph, chart: c.chart! });
      if (p === "table") tableBox(c.table!, M, py, leftW, ph, boxes, warnings);
      if (p === "images") imageGrid(c.images.slice(0, 3), M, py, leftW, ph, boxes);
    });
  }
  if (hasBlocks) {
    if (primary.length) blocksBox(c, rightX, y, rightW, h, boxes, warnings);
    else {
      // somente texto: blocos lado a lado
      const blocks = c.blocks.filter((b) => b.heading || b.items.some((i) => i.trim()));
      const bw = (W - gap * (blocks.length - 1)) / blocks.length;
      blocks.forEach((b, i) => blocksBox({ ...c, blocks: [b] }, M + i * (bw + gap), y, bw, h, boxes, warnings));
    }
  }
  if (!primary.length && !hasBlocks && !c.kpis.some((k) => k.enabled)) {
    boxes.push({ t: "text", x: M, y, w: W, h, align: "center", valign: "middle", paras: [{ text: "Slide sem conteúdo. Adicione textos, indicadores ou evidências no editor.", size: 14, color: BRAND.muted }] });
  }
  return { boxes, warnings };
}

// ------------------------------------------------------------------ gráficos
export type ChartPrim =
  | { k: "rect"; x: number; y: number; w: number; h: number; fill: string }
  | { k: "line"; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
  | { k: "poly"; pts: [number, number][]; color: string; width: number }
  | { k: "dot"; x: number; y: number; r: number; fill: string }
  | { k: "text"; x: number; y: number; text: string; size: number; color: string; align: "left" | "center" | "right"; bold?: boolean };

/** Geometria de gráfico (em polegadas) usada pela pré-visualização e pelo PDF. O PPTX usa gráfico nativo editável. */
export function chartPrims(ch: ChartSpec, x: number, y: number, w: number, h: number): ChartPrim[] {
  const out: ChartPrim[] = [];
  const titleH = ch.title ? 0.34 : 0;
  if (ch.title) out.push({ k: "text", x, y: y + 0.2, text: ch.title, size: 12, color: BRAND.navy, align: "left", bold: true });
  const legendH = ch.series.length > 1 ? 0.3 : 0;
  if (legendH) {
    let lx = x;
    for (const s of ch.series) {
      out.push({ k: "rect", x: lx, y: y + titleH + 0.06, w: 0.14, h: 0.14, fill: s.color });
      out.push({ k: "text", x: lx + 0.2, y: y + titleH + 0.18, text: s.name, size: 9, color: BRAND.text, align: "left" });
      lx += 0.4 + (s.name.length * 9 * 0.5) / 72 + 0.25;
    }
  }
  const top = y + titleH + legendH + 0.12;
  const values = ch.series.flatMap((s) => s.values.filter((v): v is number => v != null));
  const max = Math.max(1, ...values);
  const nice = niceMax(max);
  const n = ch.categories.length;
  if (ch.kind === "bar") {
    const labelW = Math.min(w * 0.35, Math.max(0.8, Math.max(...ch.categories.map((c) => c.length)) * 9 * 0.5 / 72 + 0.15));
    const px = x + labelW, pw = w - labelW - 0.7;
    const bandH = (y + h - top) / Math.max(1, n);
    const barH = Math.min(0.42, (bandH * 0.7) / ch.series.length);
    out.push({ k: "line", x1: px, y1: top, x2: px, y2: y + h, color: BRAND.line, width: 0.01 });
    ch.categories.forEach((cat, i) => {
      const cy = top + i * bandH + (bandH - barH * ch.series.length) / 2;
      out.push({ k: "text", x: px - 0.1, y: top + i * bandH + bandH / 2 + 0.05, text: truncate(cat, labelW, 9), size: 9, color: BRAND.text, align: "right" });
      ch.series.forEach((s, si) => {
        const v = s.values[i];
        if (v == null) return;
        const bw = (v / nice) * pw;
        out.push({ k: "rect", x: px, y: cy + si * barH + 0.01, w: Math.max(bw, 0.02), h: barH - 0.02, fill: s.color });
        if (ch.showValues) out.push({ k: "text", x: px + bw + 0.06, y: cy + si * barH + barH / 2 + 0.05, text: formatValue(v, ch.unit), size: 9, color: BRAND.text, align: "left" });
      });
    });
    return out;
  }
  const axisW = 0.55;
  const px = x + axisW, pw = w - axisW;
  const bottom = y + h - 0.32;
  const ph = bottom - top;
  // grade recessiva
  const integers = ch.unit === "number" && values.every((v) => Number.isInteger(v));
  const ticks = integers && nice <= 4 ? nice : 4;
  for (let g = 0; g <= ticks; g++) {
    const gy = bottom - (g / ticks) * ph;
    out.push({ k: "line", x1: px, y1: gy, x2: px + pw, y2: gy, color: g === 0 ? "9AA8B6" : "E3E9EF", width: g === 0 ? 0.012 : 0.008 });
    out.push({ k: "text", x: px - 0.08, y: gy + 0.04, text: formatValue((nice * g) / ticks, ch.unit), size: 8, color: BRAND.muted, align: "right" });
  }
  const band = pw / Math.max(1, n);
  const step = Math.ceil(n / Math.max(1, Math.floor(pw / 0.7)));
  ch.categories.forEach((cat, i) => {
    if (i % step === 0) out.push({ k: "text", x: px + band * i + band / 2, y: bottom + 0.2, text: truncate(cat, band * step, 8.5), size: 8.5, color: BRAND.muted, align: "center" });
  });
  if (ch.kind === "line") {
    ch.series.forEach((s) => {
      const pts: [number, number][] = [];
      s.values.forEach((v, i) => { if (v != null) pts.push([px + band * i + band / 2, bottom - (v / nice) * ph]); });
      if (pts.length > 1) out.push({ k: "poly", pts, color: s.color, width: 0.028 });
      pts.forEach(([cx, cy]) => out.push({ k: "dot", x: cx, y: cy, r: 0.05, fill: s.color }));
      if (ch.showValues && pts.length) {
        const last = pts.at(-1)!;
        out.push({ k: "text", x: last[0], y: last[1] - 0.1, text: formatValue(s.values.filter((v) => v != null).at(-1) ?? null, ch.unit), size: 9, color: BRAND.text, align: "center", bold: true });
      }
    });
    return out;
  }
  const groupW = band * 0.7;
  const bw = Math.min(0.9, groupW / ch.series.length);
  ch.categories.forEach((_, i) => {
    const gx = px + band * i + (band - bw * ch.series.length) / 2;
    ch.series.forEach((s, si) => {
      const v = s.values[i];
      if (v == null) return;
      const bh = (v / nice) * ph;
      out.push({ k: "rect", x: gx + si * bw + 0.01, y: bottom - bh, w: bw - 0.02, h: Math.max(bh, 0.01), fill: s.color });
      if (ch.showValues) out.push({ k: "text", x: gx + si * bw + bw / 2, y: bottom - bh - 0.06, text: formatValue(v, ch.unit), size: 9, color: BRAND.text, align: "center" });
    });
  });
  return out;
}

export function niceMax(v: number): number {
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / exp;
  const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 4 ? 4 : f <= 5 ? 5 : 10;
  return nf * exp;
}
