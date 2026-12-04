//! Reader ↔ GridCraft köprüsü.
//!
//! GridCraft'ın hesap tablosu motorunu (dosya okuma/yazma, formül hesaplama, biçimler, grafikler)
//! Reader'ın WebView sayfasına açar. Arayüz Reader'ın kendi JavaScript'inde kalır; buradan yalnız
//! veri ve hazır CSS/SVG metni döner. Her şey cihazda çalışır, ağ kullanılmaz.

use std::fmt::Write as _;

use gridcraft_core::{CellRef, RangeRef};
use gridcraft_engine::{DocState, Session, Trust, display, io};
use gridcraft_model::{BorderLine, BorderStyle, HAlign, Underline, VAlign, Workbook};
use serde_json::{Value as Json, json};
use wasm_bindgen::prelude::*;

/// Bir sayfada bir istekte dönen en fazla satır (bellek sınırı).
const MAX_ROWS_PER_CALL: u32 = 2000;
/// Bir satırda gösterilen en fazla sütun.
const MAX_COLS: u32 = 1000;
/// Aramada dönen en fazla sonuç.
const MAX_HITS: usize = 5000;

fn err(e: impl std::fmt::Display) -> JsError {
    JsError::new(&e.to_string())
}

#[wasm_bindgen]
pub struct Book {
    s: Session,
}

impl Book {
    fn wb(&self) -> Option<&Workbook> {
        self.s.active().map(|d| d.wb.as_ref())
    }
}

/// Bir sayfanın gösterilecek alanı: dolu alan, birleşik hücreler dahil.
fn shown_range(sh: &gridcraft_model::Sheet) -> Option<RangeRef> {
    let mut r = sh.used_range()?;
    for m in &sh.merges {
        if m.start.row < r.start.row || m.start.col < r.start.col {
            continue;
        }
        r.end.row = r.end.row.max(m.end.row);
        r.end.col = r.end.col.max(m.end.col);
    }
    r.end.col = r.end.col.min(r.start.col + MAX_COLS - 1);
    Some(r)
}

fn border_css(side: &str, b: &BorderLine, wb: &Workbook, out: &mut String) {
    if b.is_none() {
        return;
    }
    let w = b.style.width().max(1.0);
    let kind = match b.style {
        BorderStyle::Dashed | BorderStyle::MediumDashed | BorderStyle::DashDot | BorderStyle::MediumDashDot
        | BorderStyle::DashDotDot | BorderStyle::MediumDashDotDot | BorderStyle::SlantDashDot => "dashed",
        BorderStyle::Dotted | BorderStyle::Hair => "dotted",
        BorderStyle::Double => "double",
        _ => "solid",
    };
    let color = b.color.hex(&wb.theme).unwrap_or_else(|| "#000000".into());
    let _ = write!(out, "border-{side}:{w}px {kind} {color};");
}

/// Bir hücre biçiminin CSS karşılığı (yazı tipi, renkler, kenarlıklar, hizalama, kaydırma).
fn style_css(wb: &Workbook, id: u32) -> String {
    let st = wb.styles.get(gridcraft_model::StyleId(id));
    let mut css = String::new();
    let f = &st.font;
    if f.bold {
        css.push_str("font-weight:bold;");
    }
    if f.italic {
        css.push_str("font-style:italic;");
    }
    let mut deco = Vec::new();
    if f.underline != Underline::None {
        deco.push("underline");
    }
    if f.strike {
        deco.push("line-through");
    }
    if !deco.is_empty() {
        let _ = write!(css, "text-decoration:{};", deco.join(" "));
    }
    if f.size > 0.0 && (f.size - 11.0).abs() > 0.01 {
        // Hücre yüksekliği sabit olduğundan çok büyük yazılar sınırlanır.
        let _ = write!(css, "font-size:{:.1}pt;", f.size.clamp(6.0, 20.0));
    }
    if let Some(h) = f.color.hex(&wb.theme) {
        let _ = write!(css, "color:{h};");
    }
    if st.fill.pattern != gridcraft_model::PatternType::None
        && let Some(h) = st.fill.fg.hex(&wb.theme)
    {
        let _ = write!(css, "background:{h};");
    }
    border_css("left", &st.borders.left, wb, &mut css);
    border_css("right", &st.borders.right, wb, &mut css);
    border_css("top", &st.borders.top, wb, &mut css);
    border_css("bottom", &st.borders.bottom, wb, &mut css);
    match st.align.h {
        HAlign::Center | HAlign::CenterAcross => css.push_str("text-align:center;"),
        HAlign::Right => css.push_str("text-align:right;"),
        HAlign::Left => css.push_str("text-align:left;"),
        HAlign::Justify | HAlign::Distributed => css.push_str("text-align:justify;"),
        _ => {}
    }
    match st.align.v {
        VAlign::Top => css.push_str("vertical-align:top;"),
        VAlign::Center => css.push_str("vertical-align:middle;"),
        _ => {}
    }
    if st.align.indent > 0 {
        let _ = write!(css, "padding-left:{}px;", 4 + u32::from(st.align.indent) * 9);
    }
    if st.align.wrap {
        css.push_str("white-space:normal;");
    }
    css
}

#[wasm_bindgen]
impl Book {
    /// Dosyayı baytlarından açar (xlsx, xlsm, xls, ods, csv, tsv…). Formüller hemen hesaplanır.
    #[wasm_bindgen(constructor)]
    pub fn open(name: &str, bytes: &[u8]) -> Result<Book, JsError> {
        let (wb, _warnings) = io::open_bytes(name, bytes).map_err(err)?;
        let mut s = Session::new();
        let d = DocState::new(wb, None, name.to_string(), Trust::FromFile);
        let i = s.add_document(d);
        s.set_active(i);
        Ok(Book { s })
    }

    /// Sayfalar: ad, gizli mi, gösterilecek alan, sütun genişlikleri, birleşik hücreler,
    /// gizli satırlar, grafik ve resim sayısı. JSON.
    pub fn info(&self) -> String {
        let Some(wb) = self.wb() else { return "[]".into() };
        let mut out = Vec::new();
        for (i, sh) in wb.sheets.iter().enumerate() {
            let range = shown_range(sh);
            let (r0, c0, r1, c1) = range.map_or((0, 0, 0, 0), |r| (r.start.row, r.start.col, r.end.row, r.end.col));
            let empty = range.is_none();
            let widths: Vec<f32> = (0..=c1).map(|c| if sh.is_col_hidden(c) { 0.0 } else { sh.col_width(c) }).collect();
            // Gizli satırlar: aralık olarak (çok satırlı dosyalarda liste küçük kalsın)
            let mut hidden = Vec::new();
            if !empty {
                let mut run: Option<(u32, u32)> = None;
                for r in r0..=r1 {
                    if sh.is_row_hidden(r) {
                        run = Some(run.map_or((r, r), |(a, _)| (a, r)));
                    } else if let Some(x) = run.take() {
                        hidden.push(json!([x.0, x.1]));
                    }
                }
                if let Some(x) = run {
                    hidden.push(json!([x.0, x.1]));
                }
            }
            let merges: Vec<Json> =
                sh.merges.iter().take(20000).map(|m| json!([m.start.row, m.start.col, m.end.row, m.end.col])).collect();
            out.push(json!({
                "i": i,
                "name": sh.name,
                "hidden": sh.visibility != gridcraft_model::Visibility::Visible,
                "empty": empty,
                "r0": r0, "c0": c0, "r1": r1, "c1": c1,
                "widths": widths,
                "hiddenRows": hidden,
                "merges": merges,
                "freeze": sh.freeze,
                "charts": sh.charts.len(),
                "images": sh.images.len(),
                "rtl": sh.right_to_left,
            }));
        }
        Json::Array(out).to_string()
    }

    /// `r0..=r1` satırlarının `c0..=c1` sütunları: her satır için
    /// `[satır, [[sütun, metin, biçim, sayı mı], …]]`. Yalnız dolu ya da biçimli hücreler döner.
    pub fn rows(&self, sheet: usize, r0: u32, r1: u32, c0: u32, c1: u32) -> String {
        let Some(wb) = self.wb() else { return "[]".into() };
        let Some(sh) = wb.sheet(sheet) else { return "[]".into() };
        let r1 = r1.min(r0.saturating_add(MAX_ROWS_PER_CALL - 1));
        let mut out = Vec::new();
        for r in r0..=r1 {
            let mut cells = Vec::new();
            for c in c0..=c1 {
                let at = CellRef::new(r, c);
                let style = sh.style_id(at).0;
                let v = sh.value(at);
                let text = if v.is_empty() { String::new() } else { display::cell_text(wb, sh, at) };
                if text.is_empty() && style == 0 {
                    continue;
                }
                cells.push(json!([c, text, style, v.is_number()]));
            }
            if !cells.is_empty() {
                out.push(json!([r, cells]));
            }
        }
        Json::Array(out).to_string()
    }

    /// Biçim kimliğinden CSS: `{"kimlik": "css"}`. Yalnız istenen kimlikler.
    pub fn styles(&self, ids: &[u32]) -> String {
        let Some(wb) = self.wb() else { return "{}".into() };
        let mut m = serde_json::Map::new();
        for &id in ids {
            if (id as usize) < wb.styles.len() {
                m.insert(id.to_string(), Json::String(style_css(wb, id)));
            }
        }
        Json::Object(m).to_string()
    }

    /// Düzenleme kutusunda gösterilecek metin: formülse `=…`, değilse değer.
    pub fn edit_text(&self, sheet: usize, row: u32, col: u32) -> String {
        let Some(wb) = self.wb() else { return String::new() };
        let Some(sh) = wb.sheet(sheet) else { return String::new() };
        display::edit_text(wb, sh, CellRef::new(row, col))
    }

    /// Hücreye yazar (değer ya da `=formül`); bağlı tüm formüller yeniden hesaplanır.
    pub fn set_cell(&mut self, sheet: usize, row: u32, col: u32, input: &str) -> Result<(), JsError> {
        let a1 = CellRef::new(row, col).a1();
        self.s.execute("cell.set", json!({ "sheet": sheet, "cell": a1, "input": input })).map_err(err)?;
        Ok(())
    }

    /// Geri al (son düzenleme).
    pub fn undo(&mut self) -> bool {
        self.s.execute("edit.undo", json!({})).is_ok()
    }

    /// Bir sayfanın grafikleri ve resimleri: `[{"svg"|"img", left, top, w, h}]`; konumlar
    /// hücre + kayma olarak (`row`, `col`, `dx`, `dy`), Reader kendi ızgarasına yerleştirir.
    pub fn drawings(&self, sheet: usize) -> String {
        let Some(wb) = self.wb() else { return "[]".into() };
        let Some(sh) = wb.sheet(sheet) else { return "[]".into() };
        let mut out = Vec::new();
        let place = |a: &gridcraft_model::Anchor| {
            json!({ "row": a.cell.row, "col": a.cell.col, "dx": a.dx, "dy": a.dy, "w": a.width.max(0.0), "h": a.height.max(0.0) })
        };
        let mut budget = 16 * 1024 * 1024usize;
        for ch in &sh.charts {
            let style = format!("width:{}px;height:{}px", ch.anchor.width.max(0.0), ch.anchor.height.max(0.0));
            if let Ok(Some(svg)) = gridcraft_engine::chart_svg::chart_svg(wb, sheet, ch, &style, budget) {
                budget = budget.saturating_sub(svg.len());
                let mut o = place(&ch.anchor);
                o["svg"] = Json::String(svg);
                out.push(o);
            }
        }
        for im in sh.images.iter().take(200) {
            if im.data.len() > 8 * 1024 * 1024 {
                continue;
            }
            let mut o = place(&im.anchor);
            o["img"] = Json::String(format!("data:{};base64,{}", im.mime, io::base64_encode(&im.data)));
            out.push(o);
        }
        Json::Array(out).to_string()
    }

    /// Tüm sayfalarda metin arar (büyük/küçük harf duyarsız). `[[sayfa, satır, sütun], …]`
    pub fn find(&self, query: &str) -> String {
        let Some(wb) = self.wb() else { return "[]".into() };
        let q = query.to_lowercase();
        let q_tr = turkish_lower(query);
        let mut out = Vec::new();
        'all: for (si, sh) in wb.sheets.iter().enumerate() {
            if sh.visibility != gridcraft_model::Visibility::Visible {
                continue;
            }
            let mut hits: Vec<(u32, u32)> = Vec::new();
            for (at, _) in sh.cells.iter() {
                let t = display::cell_text(wb, sh, at);
                if t.is_empty() {
                    continue;
                }
                let l = turkish_lower(&t);
                if l.contains(&q_tr) || t.to_lowercase().contains(&q) {
                    hits.push((at.row, at.col));
                }
            }
            hits.sort_unstable();
            for (r, c) in hits {
                out.push(json!([si, r, c]));
                if out.len() >= MAX_HITS {
                    break 'all;
                }
            }
        }
        Json::Array(out).to_string()
    }

    /// Kaydetme: `name` uzantısına göre (xlsx, xlsm, csv, tsv, ods…) dosya baytları.
    /// Biçimler, formüller, grafikler korunur.
    pub fn save(&self, name: &str) -> Result<Vec<u8>, JsError> {
        let wb = self.wb().ok_or_else(|| err("açık dosya yok"))?;
        io::save_bytes(wb, name).map_err(err)
    }

    /// Bir hücrenin gösterilen metni (yeniden çizim için).
    pub fn text(&self, sheet: usize, row: u32, col: u32) -> String {
        let Some(wb) = self.wb() else { return String::new() };
        let Some(sh) = wb.sheet(sheet) else { return String::new() };
        display::cell_text(wb, sh, CellRef::new(row, col))
    }
}

/// Türkçe büyük/küçük harf: İ→i, I→ı.
fn turkish_lower(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            'İ' => "i".to_string(),
            'I' => "ı".to_string(),
            c => c.to_lowercase().collect(),
        })
        .collect()
}
