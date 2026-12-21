// Annotations are drawn over the original PDF. Only modified pages need a canvas.
window.PdfEdit = {
  async start(bytes, container, dirty) {
    const pages = Array.from(container.querySelectorAll('.pdfPage'));
    const pdf = await PDFLib.PDFDocument.load(bytes);
    if (pages.length !== pdf.getPageCount()) throw new Error('Sayfa sayıları eşleşmedi.');
    const sizes = pdf.getPages().map(page => {
      const b = page.getCropBox(), angle = (page.getRotation().angle % 360 + 360) % 360;
      const w = angle % 180 ? b.height : b.width, h = angle % 180 ? b.width : b.height;
      return { w, h, angle, x: b.x + ([90,180].includes(angle) ? b.width : 0),
        y: b.y + (angle >= 180 ? b.height : 0) };
    });
    const tools = ReaderUI.tools(
      '<div class="toolRow"><select aria-label="PDF aracı"><option value="scroll">Kaydır</option>' +
      '<option value="text">Metin ekle</option><option value="pen">Kalem / İmza</option>' +
      '<option value="mark">Vurgula</option><option value="cover">Beyazla kapat</option></select>' +
      '<button disabled>Geri al</button><button disabled>Yinele</button></div>' +
      '<div class="toolRow"><input type="text" placeholder="Eklenecek metin" aria-label="Metin" hidden>' +
      '<select aria-label="Yazı boyutu" hidden><option>10</option><option selected>14</option><option>18</option><option>24</option><option>36</option></select>' +
      '<input type="color" aria-label="Renk" value="#163b78" hidden><span role="status"></span></div>');
    const [mode, size] = tools.querySelectorAll('select'), [input, color] = tools.querySelectorAll('input');
    const [undo, redo] = tools.querySelectorAll('button'), hint = tools.querySelector('span');
    const edits = [], future = [], layers = new Map();
    let current;
    mode.onchange = () => {
      input.hidden = size.hidden = mode.value !== 'text';
      color.hidden = !['pen','text'].includes(mode.value);
      hint.textContent = {scroll:'Araç seçin, sayfaya dokunun.',text:'',pen:'Çizmek için sürükleyin.',
        mark:'Vurgulanacak alanı sürükleyin.',cover:'Alttaki metin silinmez, kopyalanabilir.'}[mode.value];
      pages.forEach(p => {
        p.style.touchAction = mode.value === 'scroll' ? 'auto' : 'none';
        p.style.cursor = mode.value === 'scroll' ? '' : 'crosshair';
        p.style.userSelect = 'none';
        p.firstChild.draggable = false;
      });
      if (!input.hidden) input.focus();
    };
    mode.onchange();
    function paint(a) {
      const {i,points,kind} = a, {w,h} = sizes[i];
      if (!layers.has(i)) {
        const c = document.createElement('canvas'), scale = Math.min(2.5, 2400 / Math.max(w,h));
        c.width = Math.max(1,Math.round(w*scale)); c.height = Math.max(1,Math.round(h*scale));
        pages[i].appendChild(c); layers.set(i,c);
      }
      const c = layers.get(i), ctx = c.getContext('2d');
      ctx.setTransform(c.width/w,0,0,c.height/h,0,0);
      const [x,y] = points[0], [endX,endY] = points[points.length-1];
      if (kind === 'text') {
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
      if (current && current.i === i) paint(current);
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
        if (current || e.button !== 0 || mode.value === 'scroll') return;
        e.preventDefault();
        if (mode.value === 'text' && !input.value.trim()) { input.focus(); return; }
        p.setPointerCapture(e.pointerId);
        current = {i,id:e.pointerId,kind:mode.value,points:[point(e)],text:input.value,size:+size.value,color:color.value};
        refresh(i);
      };
      p.onpointermove = e => {
        if (!current || current.id !== e.pointerId || current.kind === 'text') return;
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
        if (e.type === 'pointerup') {
          current.points.push(point(e));
          edits.push(current); future.length = 0;
        }
        current = null; refresh(i);
      };
    });
    return {
      async save() {
        const out = await PDFLib.PDFDocument.load(bytes);
        for (const i of new Set(edits.map(a => a.i))) {
          const {x,y,w,h,angle} = sizes[i];
          const image = await out.embedPng(layers.get(i).toDataURL());
          out.getPage(i).drawImage(image,{ x,y,width:w,height:h,rotate:PDFLib.degrees(angle) });
        }
        return { bytes:await out.save(), mime:'application/pdf' };
      }
    };
  }
};
