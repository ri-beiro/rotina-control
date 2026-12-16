"use client";
import * as React from "react";
import { BRAND, SLIDE_H, SLIDE_W, type DeckMeta, type SlideContent, type SlideLayout } from "@/lib/presentations/model";
import { LINE_H, chartPrims, layoutSlide, type Box } from "@/lib/presentations/layout";
import { cn } from "@/lib/utils";

/**
 * Renderização HTML de um slide a partir das mesmas caixas usadas no PPTX e no PDF.
 * Coordenadas em polegadas, convertidas pela escala do contêiner.
 */
export function SlideCanvas({ content, layout, meta, pageNo, imageUrls, className, onWarnings }: {
  content: SlideContent; layout: SlideLayout; meta: DeckMeta; pageNo: number; imageUrls: Record<string, string | null>;
  className?: string; onWarnings?: (w: string[]) => void;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [scale, setScale] = React.useState(0);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / SLIDE_W));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { boxes, warnings } = React.useMemo(() => layoutSlide(content, layout, meta, pageNo), [content, layout, meta, pageNo]);
  const warnKey = warnings.join("|");
  React.useEffect(() => { onWarnings?.(warnKey ? warnKey.split("|") : []); }, [warnKey, onWarnings]);
  const px = (inch: number) => inch * scale;
  const pt = (p: number) => (p / 72) * scale;

  return (
    <div ref={ref} className={cn("relative w-full overflow-hidden bg-white", className)} style={{ aspectRatio: `${SLIDE_W} / ${SLIDE_H}`, fontFamily: "Arial, Helvetica, sans-serif" }}>
      {scale > 0 && boxes.map((b, i) => <BoxView key={i} b={b} px={px} pt={pt} imageUrls={imageUrls} />)}
    </div>
  );
}

function pos(b: { x: number; y: number; w: number; h: number }, px: (n: number) => number): React.CSSProperties {
  return { position: "absolute", left: px(b.x), top: px(b.y), width: px(b.w), height: px(b.h) };
}

function BoxView({ b, px, pt, imageUrls }: { b: Box; px: (n: number) => number; pt: (n: number) => number; imageUrls: Record<string, string | null> }) {
  switch (b.t) {
    case "rect":
      return <div style={{ ...pos(b, px), background: `#${b.fill}` }} />;
    case "text":
      return (
        <div style={{ ...pos(b, px), display: "flex", flexDirection: "column", justifyContent: b.valign === "middle" ? "center" : b.valign === "bottom" ? "flex-end" : "flex-start", textAlign: b.align ?? "left", overflow: "hidden" }}>
          {b.paras.map((p, i) => (
            <div key={i} style={{ fontSize: pt(p.size), lineHeight: LINE_H, fontWeight: p.bold ? 700 : 400, color: `#${p.color}`, marginTop: px(p.spaceBefore ?? 0), paddingLeft: p.bullet ? px(0.22) : 0, position: "relative", overflowWrap: "anywhere" }}>
              {p.bullet && <span style={{ position: "absolute", left: px(0.07) - pt(p.size) * 0.12, top: pt(p.size) * 0.5, width: px(0.056), height: px(0.056), borderRadius: "50%", background: `#${BRAND.blue}` }} />}
              {p.text}
            </div>
          ))}
        </div>
      );
    case "image": {
      const src = b.logo ? "/api/brand/logo" : b.image ? imageUrls[b.image.evidenceId] ?? null : null;
      if (!src) return <div style={{ ...pos(b, px), display: "grid", placeItems: "center", fontSize: pt(10), color: `#${BRAND.muted}` }}>Imagem indisponível</div>;
      // eslint-disable-next-line @next/next/no-img-element
      return <img src={src} alt={b.image?.caption || b.image?.title || "Logotipo"} style={{ ...pos(b, px), objectFit: "contain" }} draggable={false} />;
    }
    case "chart": {
      const prims = chartPrims(b.chart, b.x, b.y, b.w, b.h);
      return (
        <svg style={pos(b, px)} viewBox={`${b.x} ${b.y} ${b.w} ${b.h}`} role="img" aria-label={b.chart.title}>
          {prims.map((p, i) => {
            if (p.k === "rect") return <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} fill={`#${p.fill}`} rx={0.02} />;
            if (p.k === "line") return <line key={i} x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} stroke={`#${p.color}`} strokeWidth={p.width} />;
            if (p.k === "poly") return <polyline key={i} points={p.pts.map((q) => q.join(",")).join(" ")} fill="none" stroke={`#${p.color}`} strokeWidth={p.width} strokeLinejoin="round" />;
            if (p.k === "dot") return <circle key={i} cx={p.x} cy={p.y} r={p.r} fill={`#${p.fill}`} stroke="#fff" strokeWidth={0.02} />;
            return <text key={i} x={p.x} y={p.y} fontSize={p.size / 72} fill={`#${p.color}`} fontWeight={p.bold ? 700 : 400} textAnchor={p.align === "center" ? "middle" : p.align === "right" ? "end" : "start"}>{p.text}</text>;
          })}
          {/* rótulos acessíveis com os valores */}
          <title>{b.chart.title}: {b.chart.categories.map((c, i) => `${c} ${b.chart.series.map((s) => s.values[i] ?? "—").join("/")}`).join("; ")}</title>
        </svg>
      );
    }
    case "table":
      return (
        <table style={{ ...pos(b, px), borderCollapse: "collapse", tableLayout: "fixed", fontSize: pt(b.size) }}>
          <colgroup>{b.colW.map((w, i) => <col key={i} style={{ width: px(w) }} />)}</colgroup>
          <thead>
            <tr style={{ height: px(b.rowH), background: `#${BRAND.navy}`, color: "#fff" }}>
              {b.table.columns.map((c, i) => <th key={i} style={{ textAlign: "left", padding: `0 ${px(0.06)}px`, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden" }}>{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {b.table.rows.map((r, ri) => (
              <tr key={ri} style={{ height: px(b.rowH), background: ri % 2 ? "#F7FAFC" : "#fff", borderBottom: `1px solid #${BRAND.line}`, color: `#${BRAND.text}` }}>
                {r.map((c, ci) => <td key={ci} style={{ padding: `0 ${px(0.06)}px`, whiteSpace: "nowrap", overflow: "hidden" }}>{c}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      );
  }
}
