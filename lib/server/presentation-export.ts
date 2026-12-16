import "server-only";
import { randomUUID } from "node:crypto";
import type PptxGenJS from "pptxgenjs";
import { jsPDF } from "jspdf";
import { sql, tx } from "./db";
import { UserError } from "./action";
import { getObject, putObject, signedReadUrl } from "./storage";
import { readLogo } from "./settings";
import { DEFAULT_LOGO } from "./default-logo";
import { logEvent } from "./log";
import { getPresentation } from "./presentations";
import { BRAND, SLIDE_H, SLIDE_W, type DeckMeta, type SlideContent, type SlideImage, type SlideLayout } from "@/lib/presentations/model";
import { LINE_H, chartPrims, containFit, layoutSlide, type Box, type Para } from "@/lib/presentations/layout";

interface Img { mime: string; base64: string; width: number | null; height: number | null }

/** Dimensões de PNG/JPEG/GIF lidas do cabeçalho (evita distorção quando o banco não tem width/height). */
export function imageSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf.length > 10 && buf.toString("ascii", 0, 3) === "GIF") return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length - 9) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      i += 2 + len;
    }
  }
  return null;
}

async function loadImages(slides: { content: SlideContent }[]): Promise<Map<string, Img | null>> {
  const map = new Map<string, Img | null>();
  const all = slides.flatMap((s) => s.content.images);
  for (const im of all) {
    if (map.has(im.evidenceId)) continue;
    map.set(im.evidenceId, await loadEvidenceImage(im));
  }
  return map;
}

async function loadEvidenceImage(im: SlideImage): Promise<Img | null> {
  // GIF animado não é suportado de forma consistente no PDF: usa a miniatura JPEG
  const useThumb = im.mime === "image/gif" && im.thumb;
  const path = useThumb ? im.thumb : im.path;
  if (!path) return null;
  try {
    const buf = await getObject("evidencias", path);
    const mime = useThumb ? "image/jpeg" : im.mime ?? "image/jpeg";
    if (!/^image\/(png|jpeg|gif)$/.test(mime)) return null;
    const size = imageSize(buf);
    return { mime, base64: buf.toString("base64"), width: size?.width ?? im.width, height: size?.height ?? im.height };
  } catch {
    return null; // arquivo removido do armazenamento: o slide mostra o aviso
  }
}

async function loadLogo(): Promise<Img> {
  try {
    const custom = await readLogo();
    if (custom && /^image\/(png|jpeg)$/.test(custom.mime)) {
      const s = imageSize(custom.data);
      return { mime: custom.mime, base64: custom.data.toString("base64"), width: s?.width ?? null, height: s?.height ?? null };
    }
  } catch { /* usa o padrão */ }
  return DEFAULT_LOGO;
}

interface Deck {
  meta: DeckMeta;
  slides: { layout: SlideLayout; content: SlideContent }[];
  images: Map<string, Img | null>;
  logo: Img;
}

async function loadDeck(id: string): Promise<Deck & { presentationId: string }> {
  const p = await getPresentation(id);
  if (!p || p.presentation.deleted_at) throw new UserError("Apresentação não encontrada.");
  const visible = p.slides.filter((s) => !s.hidden);
  if (!visible.length) throw new UserError("Nenhum slide visível para exportar.");
  return {
    presentationId: id,
    meta: { title: p.presentation.title as string, periodLabel: p.periodLabel, generatedAt: p.generatedAtLabel, appTitle: p.appTitle },
    slides: visible,
    images: await loadImages(visible),
    logo: await loadLogo(),
  };
}

// ------------------------------------------------------------------ PPTX
export async function renderPptx(deck: Deck): Promise<Buffer> {
  // carregado só na exportação: uma falha da biblioteca não afeta as demais telas
  const { default: Pptx } = await import("pptxgenjs");
  const pptx = new Pptx();
  pptx.layout = "LAYOUT_WIDE";
  pptx.title = deck.meta.title;
  pptx.company = "Danone";
  pptx.author = "sistema-local";
  pptx.theme = { headFontFace: "Arial", bodyFontFace: "Arial" };
  deck.slides.forEach((s, idx) => {
    const slide = pptx.addSlide();
    slide.background = { color: "FFFFFF" };
    const { boxes } = layoutSlide(s.content, s.layout, deck.meta, idx + 1);
    for (const b of boxes) pptxBox(pptx, slide, b, deck);
    if (s.content.notes) slide.addNotes(s.content.notes);
  });
  const out = (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
  return Buffer.from(out);
}

function pptxBox(pptx: PptxGenJS, slide: PptxGenJS.Slide, b: Box, deck: Deck) {
  switch (b.t) {
    case "rect":
      slide.addShape(pptx.ShapeType.rect, { x: b.x, y: b.y, w: b.w, h: b.h, fill: { color: b.fill }, line: { color: b.line ?? b.fill, width: 0 } });
      break;
    case "text":
      slide.addText(
        b.paras.map((p, i) => ({
          text: p.text,
          options: {
            fontSize: p.size, bold: !!p.bold, color: p.color, fontFace: "Arial",
            bullet: p.bullet ? { indent: 14 } : false,
            breakLine: i < b.paras.length - 1,
            paraSpaceBefore: (p.spaceBefore ?? 0) * 72,
          },
        })),
        { x: b.x, y: b.y, w: b.w, h: b.h, margin: 0, valign: b.valign ?? "top", align: b.align ?? "left", lineSpacingMultiple: LINE_H * 0.85, fit: "none" },
      );
      break;
    case "image": {
      const img = b.logo ? deck.logo : b.image ? deck.images.get(b.image.evidenceId) ?? null : null;
      if (!img) {
        slide.addText("Imagem indisponível", { x: b.x, y: b.y, w: b.w, h: b.h, align: "center", valign: "middle", fontSize: 10, color: BRAND.muted, fontFace: "Arial" });
        break;
      }
      const fit = containFit(img.width, img.height, b.w, b.h);
      slide.addImage({ data: `${img.mime};base64,${img.base64}`, x: b.x + fit.dx, y: b.y + fit.dy, w: fit.w, h: fit.h });
      break;
    }
    case "chart": {
      const ch = b.chart;
      const type = ch.kind === "line" ? pptx.ChartType.line : pptx.ChartType.bar;
      const data = ch.series.map((s) => ({ name: s.name, labels: ch.categories, values: s.values.map((v) => v ?? 0) }));
      const vals = ch.series.flatMap((x) => x.values.filter((v): v is number => v != null));
      const smallInts = ch.unit === "number" && vals.every((v) => Number.isInteger(v)) && Math.max(0, ...vals) <= 8;
      const fmt = ch.unit === "brl" ? '"R$" #,##0' : ch.unit === "percent" ? '0.0"%"' : "#,##0";
      slide.addChart(type, data, {
        x: b.x, y: b.y, w: b.w, h: b.h,
        barDir: ch.kind === "bar" ? "bar" : "col",
        ...(ch.kind === "bar" ? { catAxisOrientation: "maxMin", valAxisOrientation: "minMax" } : {}),
        barGapWidthPct: 70,
        chartColors: ch.series.map((s) => s.color),
        showValue: ch.showValues,
        dataLabelFontSize: 9, dataLabelColor: BRAND.text, dataLabelFormatCode: fmt, dataLabelPosition: ch.kind === "line" ? "t" : "outEnd",
        catAxisLabelFontSize: 9, catAxisLabelColor: BRAND.muted, catAxisLineShow: true, catAxisLineColor: "9AA8B6",
        valAxisLabelFontSize: 8, valAxisLabelColor: BRAND.muted, valAxisLabelFormatCode: fmt, valAxisLineShow: false,
        valGridLine: { color: "E3E9EF", size: 0.5 },
        ...(smallInts ? { valAxisMajorUnit: 1 } : {}),
        catGridLine: { style: "none" },
        showLegend: ch.series.length > 1, legendPos: "t", legendFontSize: 9, legendColor: BRAND.text,
        showTitle: !!ch.title, title: ch.title, titleFontSize: 12, titleColor: BRAND.navy, titleFontFace: "Arial",
        lineSize: 2, lineDataSymbol: "circle", lineDataSymbolSize: 7,
        fontFace: "Arial",
      } as PptxGenJS.IChartOpts);
      break;
    }
    case "table": {
      const head = b.table.columns.map((c) => ({ text: c, options: { bold: true, color: "FFFFFF", fill: { color: BRAND.navy } } }));
      const rows = b.table.rows.map((r, ri) => r.map((c) => ({ text: c, options: { color: BRAND.text, fill: { color: ri % 2 ? "F7FAFC" : "FFFFFF" } } })));
      slide.addTable([head, ...rows], {
        x: b.x, y: b.y, w: b.w, colW: b.colW, rowH: b.rowH, fontSize: b.size, fontFace: "Arial", valign: "middle",
        border: { type: "solid", pt: 0.5, color: BRAND.line }, margin: [0.02, 0.06, 0.02, 0.06], autoPage: false,
      });
      break;
    }
  }
}

// ------------------------------------------------------------------- PDF
const PDF_SAFE: [RegExp, string][] = [[/[“”]/g, '"'], [/[‘’]/g, "'"], [/ /g, " "]];
const safe = (s: string) => PDF_SAFE.reduce((acc, [re, to]) => acc.replace(re, to), s).replace(/[^\u0000-ÿ…—–•·€]/g, "");
const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];

export async function renderPdf(deck: Deck): Promise<Buffer> {
  const doc = new jsPDF({ orientation: "landscape", unit: "in", format: [SLIDE_W, SLIDE_H], compress: true });
  doc.setProperties({ title: deck.meta.title, author: "sistema-local", creator: deck.meta.appTitle });
  deck.slides.forEach((s, idx) => {
    if (idx > 0) doc.addPage([SLIDE_W, SLIDE_H], "landscape");
    const { boxes } = layoutSlide(s.content, s.layout, deck.meta, idx + 1);
    for (const b of boxes) pdfBox(doc, b, deck);
  });
  return Buffer.from(doc.output("arraybuffer"));
}

function pdfText(doc: jsPDF, b: Extract<Box, { t: "text" }>) {
  const lines: { text: string; p: Para; x: number; bullet: boolean; gap: number }[] = [];
  for (const p of b.paras) {
    doc.setFont("helvetica", p.bold ? "bold" : "normal").setFontSize(p.size);
    const indent = p.bullet ? 0.22 : 0;
    const parts = doc.splitTextToSize(safe(p.text), b.w - indent) as string[];
    parts.forEach((t, i) => lines.push({ text: t, p, x: b.x + indent, bullet: p.bullet === true && i === 0, gap: i === 0 ? p.spaceBefore ?? 0 : 0 }));
  }
  const total = lines.reduce((a, l) => a + l.gap + (l.p.size * LINE_H) / 72, 0);
  let y = b.y + (b.valign === "middle" ? (b.h - total) / 2 : b.valign === "bottom" ? b.h - total : 0);
  for (const l of lines) {
    y += l.gap;
    const lh = (l.p.size * LINE_H) / 72;
    if (y + lh > b.y + b.h + 0.05) break; // não ultrapassa a caixa
    doc.setFont("helvetica", l.p.bold ? "bold" : "normal").setFontSize(l.p.size).setTextColor(...rgb(l.p.color));
    const base = y + (l.p.size * 0.95) / 72;
    if (l.bullet) {
      doc.setFillColor(...rgb(BRAND.blue));
      doc.circle(b.x + 0.07, base - (l.p.size * 0.3) / 72, 0.028, "F");
    }
    const align = b.align ?? "left";
    const tx = align === "center" ? b.x + b.w / 2 : align === "right" ? b.x + b.w : l.x;
    doc.text(l.text, tx, base, { align });
    y += lh;
  }
}

function pdfBox(doc: jsPDF, b: Box, deck: Deck) {
  switch (b.t) {
    case "rect":
      doc.setFillColor(...rgb(b.fill));
      doc.rect(b.x, b.y, b.w, b.h, "F");
      break;
    case "text":
      pdfText(doc, b);
      break;
    case "image": {
      const img = b.logo ? deck.logo : b.image ? deck.images.get(b.image.evidenceId) ?? null : null;
      if (!img) {
        pdfText(doc, { t: "text", x: b.x, y: b.y, w: b.w, h: b.h, align: "center", valign: "middle", paras: [{ text: "Imagem indisponível", size: 10, color: BRAND.muted }] });
        break;
      }
      const fit = containFit(img.width, img.height, b.w, b.h);
      const fmt = img.mime === "image/png" ? "PNG" : img.mime === "image/gif" ? "GIF" : "JPEG";
      doc.addImage(img.base64, fmt, b.x + fit.dx, b.y + fit.dy, fit.w, fit.h, b.logo ? "logo" : b.image!.evidenceId, "FAST");
      break;
    }
    case "chart":
      for (const p of chartPrims(b.chart, b.x, b.y, b.w, b.h)) {
        if (p.k === "rect") { doc.setFillColor(...rgb(p.fill)); doc.rect(p.x, p.y, p.w, p.h, "F"); }
        else if (p.k === "line") { doc.setDrawColor(...rgb(p.color)).setLineWidth(p.width); doc.line(p.x1, p.y1, p.x2, p.y2); }
        else if (p.k === "poly") { doc.setDrawColor(...rgb(p.color)).setLineWidth(p.width); for (let i = 1; i < p.pts.length; i++) doc.line(p.pts[i - 1][0], p.pts[i - 1][1], p.pts[i][0], p.pts[i][1]); }
        else if (p.k === "dot") { doc.setFillColor(...rgb(p.fill)); doc.circle(p.x, p.y, p.r, "F"); }
        else { doc.setFont("helvetica", p.bold ? "bold" : "normal").setFontSize(p.size).setTextColor(...rgb(p.color)); doc.text(safe(p.text), p.x, p.y, { align: p.align }); }
      }
      break;
    case "table": {
      let y = b.y;
      const row = (cells: string[], head: boolean, ri: number) => {
        doc.setFillColor(...rgb(head ? BRAND.navy : ri % 2 ? "F7FAFC" : "FFFFFF"));
        doc.rect(b.x, y, b.w, b.rowH, "F");
        doc.setDrawColor(...rgb(BRAND.line)).setLineWidth(0.007);
        doc.line(b.x, y + b.rowH, b.x + b.w, y + b.rowH);
        let x = b.x;
        doc.setFont("helvetica", head ? "bold" : "normal").setFontSize(b.size).setTextColor(...rgb(head ? "FFFFFF" : BRAND.text));
        cells.forEach((c, ci) => {
          doc.text(safe(c), x + 0.06, y + b.rowH / 2 + (b.size * 0.35) / 72);
          x += b.colW[ci];
        });
        y += b.rowH;
      };
      row(b.table.columns, true, 0);
      b.table.rows.forEach((r, i) => row(r, false, i));
      break;
    }
  }
}

// --------------------------------------------------------------- export
export async function exportPresentation(id: string, format: "pdf" | "pptx") {
  const deck = await loadDeck(id);
  const started = Date.now();
  const buf = format === "pptx" ? await renderPptx(deck) : await renderPdf(deck);
  const exportId = randomUUID();
  const path = `exports/${id}/${exportId}.${format}`;
  const mime = format === "pptx" ? "application/vnd.openxmlformats-officedocument.presentationml.presentation" : "application/pdf";
  await putObject("apresentacoes", path, new Uint8Array(buf), mime);
  await tx(async (t) => {
    await t`insert into presentation_exports (id, presentation_id, format, storage_path, size_bytes, slide_count)
            values (${exportId}, ${id}, ${format}, ${path}, ${buf.length}, ${deck.slides.length})`;
  });
  await logEvent("info", "presentations", `Exportação ${format.toUpperCase()} gerada`, { presentationId: id, bytes: buf.length, slides: deck.slides.length, ms: Date.now() - started });
  const missing = [...deck.images.values()].filter((v) => v === null).length;
  const [p] = await sql()`select title from presentations where id = ${id}`;
  const name = `${String(p.title).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w]+/g, "_")}.${format}`;
  return { exportId, url: await signedReadUrl("apresentacoes", path, { expiresIn: 300, download: name }), size: buf.length, missingImages: missing };
}

