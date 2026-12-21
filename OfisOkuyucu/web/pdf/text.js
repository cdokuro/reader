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
export async function write(bytes,changes) {
  const fontData=new Uint8Array(await (await fetch('pdf/NotoSans.ttf')).arrayBuffer());
  return run(bytes,(a,m,d,t)=>{
    const b=m._malloc(fontData.length);m.HEAPU8.set(fontData,b);
    const font=a.FPDFText_LoadFont(d,b,fontData.length,2,true);m._free(b);check(font);
    try {
      for(const i of new Set(changes.map(x=>x.i))){
        const p=a.FPDF_LoadPage(d,i);check(p);
        try {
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
    } finally {a.FPDFFont_Close(font);}
  });
}
