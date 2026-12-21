// PDFium object indices refer to the untouched source, never to a previous save.
let engine;
async function run(bytes, operation) {
  if (!engine) engine = Promise.all([import('./pdfium.js'),fetch('pdf/pdfium.wasm').then(r=>r.arrayBuffer())])
    .then(async ([lib,wasmBinary])=>{const api=await lib.init({wasmBinary});api.PDFiumExt_Init();return api;});
  const api=await engine, m=api.pdfium, ptr=m._malloc(bytes.length), tmp=m._malloc(64);
  m.HEAPU8.set(bytes,ptr);
  const doc=api.FPDF_LoadMemDocument(ptr,bytes.length,'');
  try {
    if (!doc) throw Error('Metin katmanı açılamadı.');
    return operation(api,m,doc,tmp);
  } finally {
    if(doc) api.FPDF_CloseDocument(doc);
    m._free(tmp); m._free(ptr);
  }
}
function check(ok) { if(!ok) throw Error('Bu metin nesnesi değiştirilemedi.'); }
export function read(bytes,i) {
  return run(bytes,(a,m,d,t)=>{
    const p=a.FPDF_LoadPage(d,i); check(p);
    const tp=a.FPDFText_LoadPage(p), rows=[];
    try {
      check(tp);
      for(let j=0;j<a.FPDFPage_CountObjects(p);j++){
        const obj=a.FPDFPage_GetObject(p,j);
        if(a.FPDFPageObj_GetType(obj)!==1) continue;
        const n=a.FPDFTextObj_GetText(obj,tp,0,0);
        if(n<=2 || n>100000) continue;
        const b=m._malloc(n);
        a.FPDFTextObj_GetText(obj,tp,b,n);
        const text=new TextDecoder('utf-16le').decode(m.HEAPU8.slice(b,b+n-2));m._free(b);
        if(!text.trim() || !a.FPDFPageObj_GetBounds(obj,t,t+4,t+8,t+12)) continue;
        const [l,y,r,h]=new Float32Array(m.HEAPU8.buffer,t,4);
        rows.push({j,text,l,y,r,h});
      }
      return rows;
    } finally { if(tp)a.FPDFText_ClosePage(tp);a.FPDF_ClosePage(p); }
  });
}
// Page boxes in PDF units: CropBox (MediaBox when missing) and the /Rotate angle.
export function info(bytes) {
  return run(bytes,(a,m,d,t)=>{
    const out=[], n=a.FPDF_GetPageCount(d);
    for(let i=0;i<n;i++){
      const p=a.FPDF_LoadPage(d,i);check(p);
      try {
        let ok=a.FPDFPage_GetCropBox(p,t,t+4,t+8,t+12);
        if(!ok) ok=a.FPDFPage_GetMediaBox(p,t,t+4,t+8,t+12);
        let l,bt,r,tp;
        if(ok) [l,bt,r,tp]=new Float32Array(m.HEAPU8.buffer,t,4);
        else {l=0;bt=0;r=a.FPDF_GetPageWidthF(p);tp=a.FPDF_GetPageHeightF(p);}
        const angle=((a.FPDFPage_GetRotation(p)|0)%4+4)%4*90;
        out.push({b:{x:Math.min(l,r),y:Math.min(bt,tp),width:Math.abs(r-l),height:Math.abs(tp-bt)},angle});
      } finally {a.FPDF_ClosePage(p);}
    }
    return out;
  });
}
const rgb=hex=>[1,3,5].map(k=>parseInt(String(hex||'#000000').slice(k,k+2),16)||0);
// Draws one annotation as real PDF objects. Coordinates are display units (y down);
// cm maps them onto the rotated page.
function draw(a,m,d,p,font,t,x,cm,w,h){
  const add=obj=>{check(obj);a.FPDFPageObj_Transform(obj,...cm);a.FPDFPage_InsertObject(p,obj);};
  const pts=x.points, [x0,y0]=pts[0], [x1,y1]=pts[pts.length-1];
  if(x.kind==='text'){
    const obj=a.FPDFPageObj_CreateTextObj(d,font,x.size);check(obj);
    const s=m._malloc(2*(x.text.length+1)),u=new Uint16Array(m.HEAPU8.buffer,s,x.text.length+1);
    for(let k=0;k<x.text.length;k++)u[k]=x.text.charCodeAt(k);
    u[x.text.length]=0;
    const ok=a.FPDFText_SetText(obj,s);m._free(s);check(ok);
    a.FPDFPageObj_SetFillColor(obj,...rgb(x.color),255);
    let tw=x.size*x.text.length*.55;
    if(a.FPDFPageObj_GetBounds(obj,t,t+4,t+8,t+12)){const q=new Float32Array(m.HEAPU8.buffer,t,4);tw=q[2]-q[0];}
    const sx=tw>w-2?(w-2)/tw:1, left=Math.max(0,Math.min(x0,w-tw*sx-2)), top=Math.min(y0,h-x.size*1.25);
    a.FPDFPageObj_Transform(obj,sx,0,0,-1,left,top+x.size*.9);
    add(obj);return;
  }
  const path=a.FPDFPageObj_CreateNewPath(x0,y0);check(path);
  let fillMode=0, stroke=true;
  if(['square','circle','ellipse','rect'].includes(x.kind)){
    let dx=x1-x0,dy=y1-y0;
    if(x.kind==='circle'||x.kind==='square'){const side=Math.min(Math.abs(dx),Math.abs(dy));dx=Math.sign(dx)*side;dy=Math.sign(dy)*side;}
    if(x.kind==='circle'||x.kind==='ellipse'){
      const cx=x0+dx/2,cy=y0+dy/2,rx=Math.abs(dx/2),ry=Math.abs(dy/2),k=.5523;
      a.FPDFPageObj_Destroy(path);
      const e=a.FPDFPageObj_CreateNewPath(cx+rx,cy);check(e);
      a.FPDFPath_BezierTo(e,cx+rx,cy+ry*k,cx+rx*k,cy+ry,cx,cy+ry);
      a.FPDFPath_BezierTo(e,cx-rx*k,cy+ry,cx-rx,cy+ry*k,cx-rx,cy);
      a.FPDFPath_BezierTo(e,cx-rx,cy-ry*k,cx-rx*k,cy-ry,cx,cy-ry);
      a.FPDFPath_BezierTo(e,cx+rx*k,cy-ry,cx+rx,cy-ry*k,cx+rx,cy);
      a.FPDFPath_Close(e);
      return finish(e);
    }
    a.FPDFPath_LineTo(path,x0+dx,y0);a.FPDFPath_LineTo(path,x0+dx,y0+dy);a.FPDFPath_LineTo(path,x0,y0+dy);a.FPDFPath_Close(path);
    return finish(path);
  }
  if(x.kind==='pen'){
    for(const q of pts.slice(1))a.FPDFPath_LineTo(path,q[0],q[1]);
    a.FPDFPageObj_SetStrokeColor(path,...rgb(x.color),255);a.FPDFPageObj_SetStrokeWidth(path,2);
    a.FPDFPageObj_SetLineJoin(path,1);a.FPDFPageObj_SetLineCap(path,1);
    a.FPDFPath_SetDrawMode(path,0,true);add(path);return;
  }
  // mark / cover: filled rectangle without border
  a.FPDFPath_LineTo(path,x1,y0);a.FPDFPath_LineTo(path,x1,y1);a.FPDFPath_LineTo(path,x0,y1);a.FPDFPath_Close(path);
  if(x.kind==='mark')a.FPDFPageObj_SetFillColor(path,255,211,0,107);
  else a.FPDFPageObj_SetFillColor(path,255,255,255,255);
  a.FPDFPath_SetDrawMode(path,1,false);add(path);
  function finish(obj){
    if(x.style!=='edge'){a.FPDFPageObj_SetFillColor(obj,...rgb(x.fill),255);fillMode=1;}
    if(x.style!=='fill'){a.FPDFPageObj_SetStrokeColor(obj,...rgb(x.color),255);a.FPDFPageObj_SetStrokeWidth(obj,2);}
    else stroke=false;
    a.FPDFPath_SetDrawMode(obj,fillMode,stroke);add(obj);
  }
}
export async function write(bytes,changes,annotations=[],sizes=[]) {
  // The font is embedded whole, so load it only when new text is written.
  const needFont=annotations.some(x=>x.kind==='text') || changes.some(x=>x.text && x.text!==x.row.text);
  const fontData=needFont?new Uint8Array(await (await fetch('pdf/NotoSans.ttf')).arrayBuffer()):null;
  return run(bytes,(a,m,d,t)=>{
    let font=0;
    if(fontData){
      const b=m._malloc(fontData.length);m.HEAPU8.set(fontData,b);
      font=a.FPDFText_LoadFont(d,b,fontData.length,2,true);m._free(b);check(font);
    }
    try {
      for(const i of new Set([...changes,...annotations].map(x=>x.i))){
        const p=a.FPDF_LoadPage(d,i);check(p);
        try {
          const own=annotations.filter(x=>x.i===i);
          if(own.length){
            const {x,y,h,angle}=sizes[i], c=Math.round(Math.cos(angle*Math.PI/180)), s=Math.round(Math.sin(angle*Math.PI/180));
            own.cm=[c,s,s,-c,x-s*h,y+c*h]; // drawn after the text replacements below
          }
          const unique=new Map(changes.filter(x=>x.i===i).map(x=>[x.row.j,x]));
          for(const [j,x] of [...unique].sort((u,v)=>v[0]-u[0])){
            const old=a.FPDFPage_GetObject(p,j);check(old && a.FPDFPageObj_GetType(old)===1);
            if(x.text===x.row.text) continue;
            let obj;
            if(x.text){
              check(a.FPDFTextObj_GetFontSize(old,t));
              const size=new Float32Array(m.HEAPU8.buffer,t,1)[0];
              obj=a.FPDFPageObj_CreateTextObj(d,font,size);check(obj);
              const s=m._malloc(2*(x.text.length+1)),u=new Uint16Array(m.HEAPU8.buffer,s,x.text.length+1);
              for(let k=0;k<x.text.length;k++)u[k]=x.text.charCodeAt(k);
              u[x.text.length]=0;
              const ok=a.FPDFText_SetText(obj,s);m._free(s);check(ok);
              if(a.FPDFPageObj_GetFillColor(old,t,t+4,t+8,t+12))
                a.FPDFPageObj_SetFillColor(obj,...new Uint32Array(m.HEAPU8.buffer,t,4));
              check(a.FPDFPageObj_GetMatrix(old,t));
              const matrix=new Float32Array(m.HEAPU8.buffer,t,6);
              if(a.FPDFPageObj_GetBounds(obj,t+24,t+28,t+32,t+36)){
                const bounds=new Float32Array(m.HEAPU8.buffer,t+24,4);
                const ratio=(x.row.r-x.row.l)/((bounds[2]-bounds[0])*Math.abs(matrix[0]));
                if(!matrix[1] && ratio>0 && ratio<1) matrix[0]*=ratio;
              }
              check(a.FPDFPageObj_SetMatrix(obj,t));
            }
            check(a.FPDFPage_RemoveObject(p,old));a.FPDFPageObj_Destroy(old);
            if(obj) a.FPDFPage_InsertObject(p,obj);
          }
          for(const x of own) draw(a,m,d,p,font,t,x,own.cm,sizes[i].w,sizes[i].h);
          check(a.FPDFPage_GenerateContent(p));
        } finally {a.FPDF_ClosePage(p);}
      }
      const writer=a.PDFiumExt_OpenFileWriter();check(writer);
      try {
        check(a.FPDF_SaveAsCopy(d,writer,2));
        const n=a.PDFiumExt_GetFileWriterSize(writer);check(n);
        const buf=m._malloc(n);
        try {check(a.PDFiumExt_GetFileWriterData(writer,buf,n));return m.HEAPU8.slice(buf,buf+n);}
        finally {m._free(buf);}
      } finally {a.PDFiumExt_CloseFileWriter(writer);}
    } finally {if(font)a.FPDFFont_Close(font);}
  });
}
