//! Reader (web) ↔ hayro köprüsü.
//!
//! iPhone'da (Safari) Android'in yerleşik PDF çizicisi yok; bu modül PDF sayfalarını tarayıcıda
//! JPEG olarak çizer ve arama için sayfa metnini çıkarır. Her şey cihazda çalışır.

use hayro::hayro_interpret::font::Glyph;
use hayro::hayro_interpret::hayro_cmap::BfString;
use hayro::hayro_interpret::hayro_syntax::Pdf;
use hayro::hayro_interpret::{
    BlendMode, ClipPath, Context, Device, GlyphDrawMode, Image, InterpreterCache, InterpreterSettings, Paint,
    PathDrawMode, SoftMask, interpret_page,
};
use hayro::vello_cpu::color::palette::css::WHITE;
use hayro::{RenderCache, RenderSettings};
use kurbo::{Affine, BezPath, Rect};
use serde_json::{Value as Json, json};
use wasm_bindgen::prelude::*;

const MAX_WIDTH: u32 = 3000;

fn err(e: impl std::fmt::Debug) -> JsError {
    JsError::new(&format!("{e:?}"))
}

#[wasm_bindgen]
pub struct PdfDoc {
    pdf: Pdf,
}

/// Glifleri konumlarıyla toplayan, hiçbir şey çizmeyen aygıt.
/// Satır: taban çizgisi değişince. Boşluk: iki glif arasındaki aralık, önceki glifin kendi
/// genişliğinden belirgin büyükse. Genişlikler 1/1000 em; em'in sayfadaki boyu satırdaki
/// en dar aralık/genişlik oranından kestirilir (yazı tipinin birimi bilinmediğinden).
struct TextDevice {
    out: String,
    last: Option<(f64, f64, f64)>, // önceki glifin (x, y, genişliği /1000 em)
    em: f64,                       // 1/1000 em'in sayfadaki boyu (satır başında sıfırlanır)
}

impl TextDevice {
    fn push(&mut self, s: &str, t: Affine, adv: f64) {
        let c = t.as_coeffs();
        let (x, y) = (c[4], c[5]);
        if let Some((lx, ly, ladv)) = self.last {
            let dx = x - lx;
            if (y - ly).abs() > 3.0 || dx < -2.0 {
                if !self.out.ends_with('\n') {
                    self.out.push('\n');
                }
                self.em = 0.0;
            } else if dx > 0.0 && ladv > 0.0 {
                let r = dx / ladv;
                if self.em <= 0.0 || r < self.em {
                    self.em = r;
                }
                let gap = dx / self.em - ladv; // 1/1000 em
                if gap > 170.0 && !self.out.ends_with(' ') && !s.starts_with(' ') {
                    self.out.push(' ');
                }
            }
        }
        if !(s == " " && self.out.ends_with(' ')) {
            self.out.push_str(s);
        }
        self.last = Some((x, y, adv));
    }
}

impl<'a> Device<'a> for TextDevice {
    fn set_soft_mask(&mut self, _: Option<SoftMask<'a>>) {}
    fn set_blend_mode(&mut self, _: BlendMode) {}
    fn draw_path(&mut self, _: &BezPath, _: Affine, _: &Paint<'a>, _: &PathDrawMode) {}
    fn push_clip_path(&mut self, _: &ClipPath) {}
    fn push_transparency_group(&mut self, _: f32, _: Option<SoftMask<'a>>, _: BlendMode) {}
    fn draw_glyph(&mut self, glyph: &Glyph<'a>, transform: Affine, glyph_transform: Affine, _: &Paint<'a>, _: &GlyphDrawMode) {
        let s = match glyph.as_unicode() {
            Some(BfString::Char(c)) => c.to_string(),
            Some(BfString::String(s)) => s,
            None => return,
        };
        let adv = match glyph {
            Glyph::Outline(g) => g.advance_width(),
            Glyph::Type3(g) => g.advance_width(),
        }
        .map(f64::from)
        .unwrap_or(500.0);
        self.push(&s, transform * glyph_transform, adv);
    }
    fn draw_image(&mut self, _: Image<'a, '_>, _: Affine) {}
    fn pop_clip_path(&mut self) {}
    fn pop_transparency_group(&mut self) {}
}

#[wasm_bindgen]
impl PdfDoc {
    #[wasm_bindgen(constructor)]
    pub fn open(bytes: Vec<u8>) -> Result<PdfDoc, JsError> {
        let pdf = Pdf::new(bytes).map_err(|e| {
            let m = format!("{e:?}");
            if m.contains("ncrypt") || m.contains("assword") {
                JsError::new("Bu PDF parola ile korunuyor.")
            } else {
                JsError::new(&format!("PDF açılamadı ({m})"))
            }
        })?;
        Ok(PdfDoc { pdf })
    }

    pub fn pages(&self) -> u32 {
        self.pdf.pages().len() as u32
    }

    /// Sayfa boyutları (punto, döndürme uygulanmış): `[[g, y], …]`.
    pub fn sizes(&self) -> String {
        let v: Vec<Json> = self.pdf.pages().iter().map(|p| {
            let (w, h) = p.render_dimensions();
            json!([w, h])
        }).collect();
        Json::Array(v).to_string()
    }

    /// `i`. sayfayı `width` piksel genişliğinde JPEG olarak çizer.
    pub fn render(&self, i: u32, width: u32, quality: u8) -> Result<Vec<u8>, JsError> {
        let pages = self.pdf.pages();
        let page = pages.get(i as usize).ok_or_else(|| JsError::new("sayfa yok"))?;
        let (pw, ph) = page.render_dimensions();
        let w = width.clamp(100, MAX_WIDTH) as f32;
        let mut scale = w / pw.max(1.0);
        if ph * scale > 8000.0 {
            scale = 8000.0 / ph.max(1.0);
        }
        let settings = RenderSettings { x_scale: scale, y_scale: scale, bg_color: WHITE, ..Default::default() };
        let cache = RenderCache::new();
        let pix = hayro::render(page, &cache, &InterpreterSettings::default(), &settings);
        let (pw, ph) = (pix.width() as u32, pix.height() as u32);
        // Önceden çarpılmış RGBA → RGB (arka plan beyaz olduğundan alfa hep 255)
        let data = pix.data_as_u8_slice();
        let mut rgb = Vec::with_capacity((pw * ph * 3) as usize);
        for px in data.chunks_exact(4) {
            rgb.extend_from_slice(&px[..3]);
        }
        let mut out = Vec::new();
        let enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality.clamp(40, 95));
        enc.write_image(&rgb, pw, ph, image::ExtendedColorType::Rgb8).map_err(err)?;
        Ok(out)
    }

    /// Bir sayfanın metni (arama için).
    pub fn page_text(&self, i: u32) -> String {
        let pages = self.pdf.pages();
        let Some(page) = pages.get(i as usize) else { return String::new() };
        let cache = InterpreterCache::default();
        let mut ctx = Context::new(
            Affine::IDENTITY.into(),
            Rect::new(-1e6, -1e6, 1e6, 1e6),
            &cache,
            page.xref(),
            InterpreterSettings { render_annotations: false, ..Default::default() },
        );
        let mut dev = TextDevice { out: String::new(), last: None, em: 0.0 };
        interpret_page(page, &mut ctx, &mut dev);
        dev.out
    }
}

use image::ImageEncoder;
