// Annotations are drawn over the original PDF. Only modified pages need a canvas.
window.PdfEdit = {
  async start(bytes, container, dirty) {
    const pages = Array.from(container.querySelectorAll('.pdfPage'));
    const pdf = await PDFLib.PDFDocument.load(bytes);
    if (pages.length !== pdf.getPageCount()) throw new Error('Sayfa sayıları eşleşmedi.');
    const sizes = pdf.getPages().map(page => {
      const b = page.getCropBox(), angle = (page.getRotation().angle % 360 + 360) % 360;
      const w = angle % 180 ? b.height : b.width, h = angle % 180 ? b.width : b.height;
      return { b, w, h, angle, x: b.x + ([90,180].includes(angle) ? b.width : 0),
        y: b.y + (angle >= 180 ? b.height : 0) };
    });
    const tools = ReaderUI.tools(
      '<div class="toolRow"><select aria-label="PDF aracı"><option value="scroll">Kaydır</option>' +
      '<option value="replace">Metni değiştir</option><option value="square">Kare</option><option value="rect">Dikdörtgen</option><option value="circle">Daire</option><option value="ellipse">Elips</option><option value="text">Metin ekle</option><option value="pen">Kalem / İmza</option>' +
      '<option value="mark">Vurgula</option><option value="cover">Beyazla kapat</option></select>' +
      '<button disabled aria-label="Geri al">↶</button><button disabled aria-label="Yinele">↷</button><button aria-label="Kaydır" id="panPdf">Taşı</button></div>' +
      '<div class="toolRow"><input type="text" placeholder="Eklenecek metin" aria-label="Metin" hidden>' +
      '<select aria-label="Yazı boyutu" hidden><option>10</option><option selected>14</option><option>18</option><option>24</option><option>36</option></select>' +
      '<label id="edgeLabel" hidden>Kenar <input type="color" aria-label="Kenar rengi" value="#163b78" hidden></label><select id="paintMode" aria-label="Şekil biçimi" hidden><option value="edge">Sadece kenar</option><option value="fill">Sadece dolgu</option><option value="both">Kenar + dolgu</option></select><label hidden>İç <input type="color" aria-label="Dolgu rengi" value="#ffe192"></label><span role="status"></span></div>');
    const [mode, size] = tools.querySelectorAll('select'), [input, color] = tools.querySelectorAll('input');
    const [undo, redo] = tools.querySelectorAll('button'), hint = tools.querySelector('span');
    const edits = [], future = [], layers = new Map();
    const shape = k => ['square','circle','ellipse','rect'].includes(k);
    const fill = tools.querySelector('input[aria-label="Dolgu rengi"]'), style = tools.querySelector('#paintMode');
    const pan=tools.querySelector('#panPdf');
    let previous='pen';
    pan.onclick=()=>{
      if(mode.value==='scroll')mode.value=previous;
      else {previous=mode.value;mode.value='scroll';}
      mode.onchange();
    };
    style.onchange = () => {
      fill.parentElement.hidden = !shape(mode.value) || style.value === 'edge';
      color.hidden = shape(mode.value) ? style.value === 'fill' : !['pen','text'].includes(mode.value);
      color.parentElement.hidden=color.hidden;
      color.parentElement.firstChild.nodeValue=shape(mode.value)?'Kenar ':'Renk ';
      color.setAttribute('aria-label',shape(mode.value)?'Kenar rengi':'Renk');
    };
    const cache = new Map();
    let current, busy=false;
    async function replace(i,[px,py]) {
      if (busy) return;
      busy=true;
      hint.textContent='Metin aranıyor…';
      try {
        const lib=await import('./pdf/text.js');
        if (!cache.has(i)) cache.set(i,await lib.read(bytes,i));
        const {b,angle}=sizes[i];
        const display=(x,y)=> {
          const u=x-b.x,v=y-b.y;
          return angle===90?[v,u]:angle===180?[b.width-u,v]:angle===270?[b.height-v,b.width-u]:[u,b.height-v];
        };
        const hits=[];
        for (const row of cache.get(i)) {
          const [x1,y1]=display(row.l,row.y),[x2,y2]=display(row.r,row.h);
          const x=Math.min(x1,x2), y=Math.min(y1,y2), w=Math.abs(x1-x2), h=Math.abs(y1-y2);
          if(px>=x-3 && px<=x+w+3 && py>=y-3 && py<=y+h+3) hits.push({row,x,y,w,h});
        }
        if(!hits.length){hint.textContent=cache.get(i).length?'Yazının üzerine dokunun.':'Bu sayfada düzenlenebilir yazı yok.';return;}
        const hit=hits.sort((a,b)=>a.w*a.h-b.w*b.h)[0];
        const prev=edits.filter(a=>a.i===i && a.row===hit.row).pop();
        const old=prev?prev.text:hit.row.text;
        hint.textContent='Değiştirmek için yazıya dokunun.';
        const text=prompt('Metni değiştir · Silmek için boş bırakın',old);
        if(text===null || text===old)return;
        edits.push({...hit,i,text,kind:'replace'});future.length=0;refresh(i);
      } catch(e){hint.textContent='Metin açılamadı. Bağlantıyı kontrol edin.';console.error(e);}
      finally {busy=false;}
    }
    mode.onchange = () => {
      pan.textContent=mode.value==='scroll'?'Araç':'Taşı';
      pan.setAttribute('aria-label',mode.value==='scroll'?'Önceki araca dön':'Sayfayı kaydır');
      input.hidden = size.hidden = mode.value !== 'text';
      style.hidden=!shape(mode.value); style.onchange();
      hint.textContent = shape(mode.value)?'':{replace:'Değiştirmek için yazıya dokunun.',scroll:'Araç seçin, sayfaya dokunun.',text:'',pen:'Çizmek için sürükleyin.',
        mark:'Vurgulanacak alanı sürükleyin.',cover:'Alttaki metin silinmez, kopyalanabilir.'}[mode.value];
      pages.forEach(p => {
        p.style.touchAction = mode.value === 'scroll' ? 'auto' : 'pinch-zoom';
        p.style.cursor = mode.value === 'scroll' ? '' : 'crosshair';
        p.style.userSelect = 'none';
        p.firstChild.draggable = false;
      });
      if (!input.hidden) input.focus();
    };
    mode.onchange();
    function paint(a,exporting=false) {
      if(exporting && a.kind === "replace") return;
      const {i,points,kind} = a, {w,h} = sizes[i];
      if (!layers.has(i)) {
        const c = document.createElement('canvas'), scale = Math.min(2.5, 2400 / Math.max(w,h));
        c.width = Math.max(1,Math.round(w*scale)); c.height = Math.max(1,Math.round(h*scale));
        pages[i].appendChild(c); layers.set(i,c);
      }
      const c = layers.get(i), ctx = c.getContext('2d');
      ctx.setTransform(c.width/w,0,0,c.height/h,0,0);
      if(kind==='replace'){
        ctx.fillStyle='#fff';ctx.fillRect(a.x,a.y,a.w,a.h);
        ctx.font=(a.h*.94)+'px sans-serif';ctx.textBaseline='middle';ctx.fillStyle='#182638';
        ctx.fillText(a.text,a.x,a.y+a.h/2,a.w);return;
      }
      const [x,y] = points[0], [endX,endY] = points[points.length-1];
      if(shape(kind)) {
        let dx=endX-x,dy=endY-y;
        if(kind==='circle'||kind==='square'){
          const side=Math.min(Math.abs(dx),Math.abs(dy));
          dx=Math.sign(dx)*side;dy=Math.sign(dy)*side;
        }
        ctx.beginPath();
        if(kind==='circle'||kind==='ellipse') ctx.ellipse(x+dx/2,y+dy/2,Math.abs(dx/2),Math.abs(dy/2),0,0,2*Math.PI);
        else ctx.rect(x,y,dx,dy);
        if(a.style!=='edge'){ctx.fillStyle=a.fill;ctx.fill();}
        if(a.style!=='fill'){ctx.strokeStyle=a.color;ctx.lineWidth=2;ctx.stroke();}
      } else if (kind === 'text') {
        ctx.fillStyle = a.color; ctx.font = a.size + 'px sans-serif'; ctx.textBaseline = 'top';
        ctx.fillText(a.text,Math.max(0,Math.min(x,w-ctx.measureText(a.text).width-2)),Math.min(y,h-a.size*1.25),w-2);
      } else if (kind === 'pen') {
        ctx.lineWidth = 2; ctx.strokeStyle = a.color; ctx.lineJoin = ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x,y); points.forEach(p => ctx.lineTo(...p)); ctx.stroke();
      } else {
        ctx.fillStyle = kind === 'mark' ? 'rgba(255,211,0,.42)' : '#fff';
        ctx.fillRect(x,y,endX-x,endY-y);
      }
    }
    function refresh(i) {
      const c = layers.get(i);
      if (c) c.getContext('2d').clearRect(0,0,sizes[i].w+1,sizes[i].h+1);
      for (const a of edits) if (a.i === i) paint(a);
      if (current && current.i === i && current.kind!=='replace') paint(current);
      undo.disabled = !edits.length; redo.disabled = !future.length;
      dirty(!!edits.length);
    }
    undo.onclick = () => { const a = edits.pop(); future.push(a); refresh(a.i); };
    redo.onclick = () => { const a = future.pop(); edits.push(a); refresh(a.i); };
    pages.forEach((p,i) => {
      function point(e) {
        const r = p.getBoundingClientRect();
        return [(e.clientX-r.left)*sizes[i].w/r.width,(e.clientY-r.top)*sizes[i].h/r.height];
      }
      p.onpointerdown = e => {
        if(!e.isPrimary && e.pointerType==='touch'){
          if(current){const page=current.i;current=null;refresh(page);}
          return;
        }
        if (current || e.button !== 0 || mode.value === 'scroll') return;
        e.preventDefault();
        if (mode.value === 'text' && !input.value.trim()) { input.focus(); return; }

        p.setPointerCapture(e.pointerId);
        current = {i,style:style.value,fill:fill.value,id:e.pointerId,kind:mode.value,points:[point(e)],text:input.value,size:+size.value,color:color.value};
        if(current.kind!=='replace')refresh(i);
      };
      p.onpointermove = e => {
        if (!current || current.id !== e.pointerId || ['text','replace'].includes(current.kind)) return;
        const previous = current.points[current.points.length-1], next = point(e);
        if (current.kind === 'pen') {
          current.points.push(next);
          paint({...current,points:[previous,next]});
        } else if (current.kind !== 'text') {
          current.points[1] = next; refresh(i);
        }
      };
      p.onpointerup = p.onpointercancel = p.onlostpointercapture = e => {
        if (!current || current.id !== e.pointerId) return;
        if(current.kind==='replace'){
          current=null;
          if(e.type==='pointerup')replace(i,point(e));
          return;
        }
        if (e.type === 'pointerup') {
          current.points.push(point(e));
          edits.push(current); future.length = 0;
        }
        current = null; refresh(i);
      };
    });
    return {
      async save() {
        const changes=edits.filter(a=>a.kind==='replace'), annotations=edits.filter(a=>a.kind!=='replace');
        const base=changes.length?await (await import('./pdf/text.js')).write(bytes,changes):bytes;
        if(!annotations.length)return {bytes:base,mime:'application/pdf'};
        const out = await PDFLib.PDFDocument.load(base);
        for (const i of new Set(annotations.map(a => a.i))) {
          const {x,y,w,h,angle} = sizes[i];
          const c=layers.get(i);
          let data;
          try {
            c.getContext('2d').clearRect(0,0,w+1,h+1);
            annotations.filter(a=>a.i===i).forEach(a=>paint(a,true));
            data=c.toDataURL();
          } finally {refresh(i);}
          const image = await out.embedPng(data);
          out.getPage(i).drawImage(image,{ x,y,width:w,height:h,rotate:PDFLib.degrees(angle) });
        }
        return { bytes:await out.save(), mime:'application/pdf' };
      }
    };
  }
};
