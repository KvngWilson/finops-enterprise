import { reportColumns } from "./report-schema.js";

// A small, dependency-free PDF renderer for the six report schemas. PDF
// coordinates are expressed from the top-left, unlike the PDF coordinate system.
const W = 595, H = 842, M = 36, BODY = W - 2 * M, BOTTOM = H - 51;
const navy = "0.063 0.180 0.298", blue = "0.094 0.373 0.745";
const ink = "0.090 0.176 0.275", muted = "0.325 0.404 0.494";
const pale = "0.953 0.965 0.980", line = "0.863 0.894 0.925";
const white = "1 1 1", gold = "0.835 0.659 0.263";
const label = (key) => String(key).replace(/([a-z0-9])([A-Z])/g, "$1 $2")
  .replace(/^./, (s) => s.toUpperCase()).replace(/\bId\b/g, "ID").replace(/\bCad\b/g, "CAD").replace(/\bUsd\b/g, "USD");
const titles = { financial: "Financial report", transactions: "Transaction report", clients: "Client report", risk: "Risk report", approvals: "Approval report", integrations: "Integration report" };
const value = (v) => v == null || v === "" ? "-" : v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v);
// Standard PDF Helvetica supports WinAnsi, not arbitrary Unicode. Preserve
// unsupported characters as explicit code-point escapes rather than silently dropping them.
const winAnsi = new Map([..."€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ"].map((c,i)=>[c,[128,130,131,132,133,134,135,136,137,138,139,140,142,145,146,147,148,149,150,151,152,153,154,155,156,158,159][i]]));
const display = (s) => Array.from(String(s), c => {
  const n = c.codePointAt(0);
  return (n >= 32 && n <= 126) || (n >= 160 && n <= 255) || winAnsi.has(c) ? c : `\\u{${n.toString(16).toUpperCase()}}`;
}).join("");
const literal = (s) => Array.from(s, c => {
  const n = winAnsi.get(c) ?? c.codePointAt(0);
  if (n > 126) return "\\" + n.toString(8).padStart(3,"0");
  return /[\\()]/.test(c) ? "\\" + c : c;
}).join("");
// Maximum of standard Helvetica and Helvetica-Bold ASCII advance widths,
// measured in thousandths of an em. Fall back to 1 em for other characters.
const asciiWidths = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,1015,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
const glyphWidth = (c, size) => ((asciiWidths[c.codePointAt(0) - 32] ?? 1000) * size) / 1000;
function wrap(s, width, size) {
  const chars = Array.from(display(s));
  const lines = [];
  while (chars.length) {
    let used = 0, end = 0, space = -1;
    while (end < chars.length && used + glyphWidth(chars[end],size) <= width) {
      used += glyphWidth(chars[end],size);
      if (chars[end] === " ") space = end;
      end++;
    }
    if (end === chars.length) { lines.push(chars.join("")); break; }
    const cut = space > end / 2 ? space : Math.max(1,end);
    lines.push(chars.splice(0,cut).join(""));
    if (chars[0] === " ") chars.shift();
  }
  return lines.length ? lines : [""];
}
const metricValue = (key, v) => v == null ? "-" : key === "successRate" ? `${v}%` : ["responseTime", "averageResponseTime", "processingTimeMs", "averageProcessingTimeMs"].includes(key) ? `${v} ms` : value(v);
const money = (v) => {
  const s = String(v);
  if (!/^-?\d+$/.test(s)) return s;
  const n = BigInt(s), a = n < 0n ? -n : n;
  return `${n < 0n ? "-" : ""}${(a / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${(a % 100n).toString().padStart(2, "0")}`;
};
function entries(obj, path = []) {
  return Object.entries(obj ?? {}).flatMap(([k, v]) => {
    const keys = [...path, k];
    if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date)) return entries(v, keys);
    const monetary = k.endsWith("Minor");
    const currency = path[0] === "byCurrency" ? path[1] : null;
    return [[keys.map(x => label(x === k && monetary && currency ? x.slice(0,-5) : x)).join(" / "), monetary && currency ? `${currency} ${money(v)}` : metricValue(k, v)]];
  });
}
export function renderReportPdf(report, filters = {}, generatedAt = new Date()) {
  const keys = reportColumns[report.type];
  if (!keys) throw new Error("Unsupported report type");
  const title = titles[report.type];
  const pages = [];
  let ops, y;
  const rect = (x, top, w, h, color) => ops.push(`${color} rg ${x} ${H-top-h} ${w} ${h} re f`);
  const text = (s, x, top, size = 10, color = ink, bold = false) => ops.push(`${color} rg BT /${bold ? "F2" : "F1"} ${size} Tf 1 0 0 1 ${x} ${H-top-size} Tm (${literal(display(s))}) Tj ET`);
  const rule = (top) => rect(M, top, BODY, 0.6, line);
  function newPage() {
    ops = []; pages.push(ops);
    rect(0, 0, W, 86, navy);
    rect(M, 24, 30, 30, blue);
    // Vector diamond motif matching the portal's brand mark.
    ops.push(`${gold} rg ${M+15} ${H-29} m ${M+25} ${H-39} l ${M+15} ${H-49} l ${M+5} ${H-39} l h f`);
    text("FinOps Enterprise", M+43, 17, 18, white, true);
    text("FINANCIAL OPERATIONS  /  REPORTING", M+43, 43, 9, white);
    text(title, M, 101, 19, navy, true);
    text(`Generated ${generatedAt.toISOString().replace("T"," ").slice(0,19)} UTC`, M, 129, 9, muted);
    y = 153;
  }
  function section(name) {
    if (y + 54 > BOTTOM) newPage();
    rect(M,y,BODY,24,blue); text(name,M+9,y+5,11,white,true); y += 30;
  }
  function pair(name, val, continuation) {
    const a = wrap(name, 225, 9), b = wrap(val, BODY-245, 9);
    const total = Math.max(a.length,b.length);
    for(let i=0;i<total;) {
      if(y+24>BOTTOM) { newPage(); section(continuation); }
      const count=Math.min(total-i,Math.max(1,Math.floor((BOTTOM-y-8)/12)));
      const h=count*12+8;
      rect(M,y,BODY,h,pale);
      for(let j=0;j<count;j++) {
        if(a[i+j]!==undefined) text(a[i+j],M+7,y+4+j*12,9,muted,true);
        if(b[i+j]!==undefined) text(b[i+j],M+237,y+4+j*12,9,ink);
      }
      y+=h+2; i+=count;
    }
  }
  newPage(); section("Report scope");
  pair("Period", `${filters.from || "All dates"} to ${filters.to || "Present"}`, "Report scope (continued)");
  pair("Records", String(report.rows.length), "Report scope (continued)");
  for(const [k,v] of Object.entries(filters)) if(v && !["from","to"].includes(k)) pair(label(k),value(v),"Report scope (continued)");
  y+=10; section("Summary");
  const summary = entries(report.summary);
  for(const [k,v] of summary) pair(k,v,"Summary (continued)");
  if(!summary.length) pair("Summary", "No summary data", "Summary (continued)");
  y+=10;
  if(!report.rows.length) { section("Record details"); pair("Records", "No matching records", "Record details (continued)"); }
  // Each record is a compact labelled grid. Never omit identifiers, even when
  // they are long; oversized values continue onto subsequent pages.
  const cw=(BODY-16)/3;
  report.rows.forEach((row,index)=>{
    const groups=[];
    for(let i=0;i<keys.length;i+=3) groups.push(keys.slice(i,i+3).map(k=>{
      const v=row[k];
      const monetary=k==="amountMinor" && row.currency && v!=null;
      return {name: monetary?"Amount":label(k), lines:wrap(monetary?`${row.currency} ${money(v)}`:metricValue(k,v),cw-14,9)};
    }));
    const height=23+groups.reduce((n,g)=>n+22+Math.max(...g.map(c=>c.lines.length))*11,0);
    const sectionHeight=index===0 ? 30 : 0;
    if(y+height+sectionHeight>BOTTOM && (height<=BOTTOM-183 || y+sectionHeight+57>BOTTOM)) {
      newPage();
      if(index!==0) section("Record details (continued)");
    }
    if(index===0) section("Record details");
    const heading=()=>{
      if(y+57>BOTTOM) {newPage();section("Record details (continued)");}
      rect(M,y,BODY,20,navy); text(`Record ${index+1} of ${report.rows.length}`,M+8,y+3,10,white,true); y+=23;
    };
    heading();
    for(const group of groups) {
      let offset=0, total=Math.max(...group.map(c=>c.lines.length));
      while(offset<total) {
        if(y+34>BOTTOM) {newPage();section("Record details (continued)");heading();}
        const count=Math.min(total-offset,Math.max(1,Math.floor((BOTTOM-y-20)/11)));
        const h=20+count*11;
        group.forEach((c,i)=>{
          const x=M+i*(cw+8);
          rect(x,y,cw,h,pale); text(c.name,x+6,y+4,8,muted,true);
          for(let j=0;j<count;j++) if(c.lines[offset+j]!==undefined) text(c.lines[offset+j],x+6,y+17+j*11,9,ink);
        });
        y+=h+2; offset+=count;
      }
    }
    y+=8;
  });
  pages.forEach((p,i)=>{ops=p;rule(H-40);text("FinOps Enterprise  |  Financial operations",M,H-30,8,muted);text(`Page ${i+1} of ${pages.length}`,W-M-86,H-30,8,muted);});
  const objects=["<< /Type /Catalog /Pages 2 0 R >>","", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"];
  const kids=[];
  for(const p of pages){
    const n=objects.length+1, stream=p.join("\n");kids.push(`${n} 0 R`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${n+1} 0 R >>`, `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
  }
  objects[1]=`<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(" ")}] >>`;
  const info=objects.push(`<< /Title (${literal(title)}) /Author (FinOps Enterprise) /Creator (FinOps Enterprise) >>`);
  let out="%PDF-1.4\n", offsets=[0];
  objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(out));out+=`${i+1} 0 obj\n${o}\nendobj\n`;});
  const xref=Buffer.byteLength(out);
  out+=`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map(n=>`${String(n).padStart(10,"0")} 00000 n \n`).join("")}trailer\n<< /Size ${offsets.length} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out);
}
