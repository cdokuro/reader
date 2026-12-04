//! Reader ↔ WordCraft köprüsü.
//!
//! Word belgesini (.docx) WordCraft'ın okuyucusuyla açar, gerçek sayfa düzenini hesaplar ve
//! sayfaları istenen genişlikte JPEG olarak çizer. Arama ve içindekiler için sayfa metni ve
//! başlıklar da buradan döner. Her şey cihazda çalışır, ağ kullanılmaz.

use serde_json::{Value as Json, json};
use wasm_bindgen::prelude::*;
use wordcraft_doc::Document;
use wordcraft_layout::{DocLayout, LayoutCache, LayoutOptions, Placed};
use wordcraft_render::RenderOptions;

/// Çizilen bir sayfanın en büyük genişliği (piksel); bellek için sınır.
const MAX_WIDTH: u32 = 3000;

fn err(e: impl std::fmt::Display) -> JsError {
    JsError::new(&e.to_string())
}

/// Telefonun yazı tiplerinden birini ekler (Roboto, Noto…). Eklenen yüz sayısını döner.
#[wasm_bindgen]
pub fn add_font(bytes: Vec<u8>) -> usize {
    wordcraft_fonts::FontDb::global().add_font(bytes)
}

#[wasm_bindgen]
pub struct WordDoc {
    doc: Document,
    layout: DocLayout,
}

/// Bir sayfadaki paragraf parçaları (iç içe kırpma alanları dahil), çizim sırasıyla.
fn each_lines<'a>(items: &'a [Placed], f: &mut dyn FnMut(&'a Placed)) {
    for it in items {
        match it {
            Placed::Lines { .. } => f(it),
            Placed::Clip { items, .. } => each_lines(items, f),
            _ => {}
        }
    }
}

#[wasm_bindgen]
impl WordDoc {
    /// .docx (veya .docm/.dotx) baytlarından açar ve sayfa düzenini hesaplar.
    #[wasm_bindgen(constructor)]
    pub fn open(bytes: &[u8]) -> Result<WordDoc, JsError> {
        if wordcraft_docx::is_encrypted(bytes) {
            return Err(err("Bu belge parola ile korunuyor."));
        }
        let doc = wordcraft_docx::read(bytes).map_err(err)?;
        // Belgeye gömülü yazı tipleri varsa onları da kullan
        let embedded = wordcraft_docx::embedded_fonts(&doc);
        for f in embedded {
            let _ = wordcraft_fonts::FontDb::global().add_font(f.data.to_vec());
        }
        let layout = wordcraft_layout::layout(&doc, &mut LayoutCache::new(), &LayoutOptions::default());
        Ok(WordDoc { doc, layout })
    }

    /// Sayfa sayısı.
    pub fn pages(&self) -> u32 {
        self.layout.pages.len() as u32
    }

    /// Sayfa boyutları (punto): `[[g, y], …]`.
    pub fn sizes(&self) -> String {
        let v: Vec<Json> = self.layout.pages.iter().map(|p| json!([p.w, p.h])).collect();
        Json::Array(v).to_string()
    }

    /// `i`. sayfayı `width` piksel genişliğinde JPEG olarak çizer.
    pub fn render(&self, i: u32, width: u32, quality: u8) -> Result<Vec<u8>, JsError> {
        let p = self.layout.pages.get(i as usize).ok_or_else(|| err("sayfa yok"))?;
        let w = width.clamp(100, MAX_WIDTH) as f32;
        let scale = w / p.w.max(1.0);
        let img = wordcraft_render::render_page(&self.doc, p, scale, &RenderOptions::default());
        Ok(img.to_jpeg(quality.clamp(40, 95)))
    }

    /// Bir sayfanın metni (arama için). Sayfaya bölünen paragrafın metni her iki sayfada da yer alır.
    pub fn page_text(&self, i: u32) -> String {
        let Some(p) = self.layout.pages.get(i as usize) else { return String::new() };
        let mut out = String::new();
        let mut last: Option<String> = None;
        each_lines(&p.items, &mut |it| {
            if let Placed::Lines { story, path, .. } = it
                && let Some(para) = self.doc.para(*story, path)
            {
                let key = format!("{story:?}{path:?}");
                if last.as_deref() == Some(key.as_str()) {
                    return;
                }
                last = Some(key);
                out.push_str(&para.plain_text());
                out.push('\n');
            }
        });
        out
    }

    /// Başlıklar: `[{"t": metin, "l": düzey, "p": sayfa}]` (içindekiler paneli için).
    pub fn outline(&self) -> String {
        let mut out = Vec::new();
        for (pi, p) in self.layout.pages.iter().enumerate() {
            each_lines(&p.items, &mut |it| {
                if let Placed::Lines { story, path, para, l0, .. } = it
                    && *l0 == 0
                    && let Some(level) = para.rp.outline_level
                    && level < 9
                    && let Some(par) = self.doc.para(*story, path)
                {
                    let t = par.plain_text();
                    let t = t.trim();
                    if !t.is_empty() {
                        let t: String = t.chars().take(80).collect();
                        out.push(json!({ "t": t, "l": u32::from(level) + 1, "p": pi }));
                    }
                }
            });
            if out.len() > 2000 {
                break;
            }
        }
        Json::Array(out).to_string()
    }
}
