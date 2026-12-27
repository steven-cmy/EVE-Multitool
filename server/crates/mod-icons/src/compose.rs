//! 出图：叠角标、蓝图外观、缩放。
//!
//! 叠色的算术（单精度、截断）和原图标服务的 `compose.ts` 一致，而它是照 Rust 的 `image` 和
//! `image-blend` 写的，所以结果逐像素相同。

use std::io::Cursor;

use image::imageops::FilterType;
use image::{ImageFormat, RgbaImage};

use crate::layout::{badge_family, NATIVE_SIZE};

pub struct Badge {
    pub name: String,
    pub png: Vec<u8>,
}

pub struct BlueprintLayers {
    pub background: Vec<u8>,
    pub overlay: Vec<u8>,
}

pub fn decode(png: &[u8]) -> Result<RgbaImage, String> {
    image::load_from_memory_with_format(png, ImageFormat::Png)
        .map(|image| image.to_rgba8())
        .map_err(|error| error.to_string())
}

/// 编码成 PNG；尺寸不同时先用 Lanczos3 重采样。
pub fn encode(image: &RgbaImage, size: u32) -> Result<Vec<u8>, String> {
    let mut out = Cursor::new(Vec::new());
    if image.width() == size && image.height() == size {
        image.write_to(&mut out, ImageFormat::Png)
    } else {
        image::imageops::resize(image, size, size, FilterType::Lanczos3)
            .write_to(&mut out, ImageFormat::Png)
    }
    .map_err(|error| error.to_string())?;
    Ok(out.into_inner())
}

/// alpha “over”：把 `src` 画在 `dst` 上，左上角在 (x, y)。
pub fn over(dst: &mut RgbaImage, src: &RgbaImage, x: i64, y: i64) {
    for sy in 0..src.height() {
        let dy = i64::from(sy) + y;
        if dy < 0 || dy >= i64::from(dst.height()) {
            continue;
        }
        for sx in 0..src.width() {
            let dx = i64::from(sx) + x;
            if dx < 0 || dx >= i64::from(dst.width()) {
                continue;
            }
            let s = src.get_pixel(sx, sy).0;
            if s[3] == 0 {
                continue;
            }
            let d = dst.get_pixel_mut(dx as u32, dy as u32);
            if s[3] == 255 {
                d.0 = s;
                continue;
            }
            let fg_a = f32::from(s[3]) / 255.0;
            let bg_a = f32::from(d.0[3]) / 255.0;
            let out_a = (bg_a + fg_a) - (bg_a * fg_a);
            if out_a == 0.0 {
                continue;
            }
            for c in 0..3 {
                let fg = (f32::from(s[c]) / 255.0) * fg_a;
                let bg = (f32::from(d.0[c]) / 255.0) * bg_a;
                let out = fg + bg * (1.0 - fg_a);
                d.0[c] = (255.0 * (out / out_a)).min(255.0) as u8;
            }
            d.0[3] = (255.0 * out_a).min(255.0) as u8;
        }
    }
}

/// 把 `src` 的颜色按它的 alpha 加到 `dst` 上，`dst` 的 alpha 不变（`image-blend` 的 `pixel_add`，只混颜色）。
pub fn add_weighted(dst: &mut RgbaImage, src: &RgbaImage) {
    for (d, s) in dst.pixels_mut().zip(src.pixels()) {
        // 这里和原服务（JavaScript）一样用双精度；上面的 over 是单精度。
        let weight = f64::from(s.0[3]) / 255.0;
        if weight == 0.0 {
            continue;
        }
        for c in 0..3 {
            let a = f64::from(d.0[c]) / 255.0;
            let b = f64::from(s.0[c]) / 255.0;
            let value = (a + b) * weight + a * (1.0 - weight);
            d.0[c] = (value.clamp(0.0, 1.0) * 255.0) as u8;
        }
    }
}

const FAMILY_ORDER: [&str; 3] = ["meta", "module", "clone"];

/// 选出这个类型要画的角标，按画的顺序（meta、module、clone）：选中家族的全部角标，
/// 加上 `explicit` 里点名且类型确实有的。
pub fn select_badges(
    available: &[String],
    families: &[String],
    explicit: &[String],
) -> Vec<String> {
    let mut picked: Vec<String> = Vec::new();
    let has_meta = available.iter().any(|name| badge_family(name) == "meta");
    for name in available {
        let family = badge_family(name);
        if (families.iter().any(|f| f == family) || explicit.contains(name))
            && !picked.contains(name)
        {
            picked.push(name.clone());
        }
    }
    // meta-t1 不在类型数据里：没有别的 meta 角标的类型才有。
    if explicit.iter().any(|name| name == "meta-t1")
        && !has_meta
        && !picked.iter().any(|name| name == "meta-t1")
    {
        picked.push("meta-t1".to_owned());
    }
    let rank = |name: &String| {
        FAMILY_ORDER
            .iter()
            .position(|family| *family == badge_family(name))
            .unwrap_or(usize::MAX)
    };
    picked.sort_by_key(rank); // 稳定排序
    picked
}

fn badge_position(name: &str) -> (i64, i64) {
    match badge_family(name) {
        "module" => (48, 48),
        "clone" => (48, 0),
        _ => (0, 0),
    }
}

fn draw_badges(image: &mut RgbaImage, badges: &[Badge]) -> Result<(), String> {
    for badge in badges {
        let (x, y) = badge_position(&badge.name);
        over(image, &decode(&badge.png)?, x, y);
    }
    Ok(())
}

/// 按预乘 alpha 缩放，放大角标时透明像素不会在边缘带出黑边。
fn resize_alpha(image: &RgbaImage, width: u32, height: u32) -> RgbaImage {
    let mut premultiplied = image.clone();
    for pixel in premultiplied.pixels_mut() {
        let alpha = u16::from(pixel.0[3]);
        for channel in pixel.0.iter_mut().take(3) {
            *channel = ((u16::from(*channel) * alpha + 127) / 255) as u8;
        }
    }
    let mut resized = image::imageops::resize(&premultiplied, width, height, FilterType::Lanczos3);
    for pixel in resized.pixels_mut() {
        let alpha = u32::from(pixel.0[3]);
        if alpha == 0 {
            continue;
        }
        for channel in pixel.0.iter_mut().take(3) {
            *channel = ((u32::from(*channel) * 255 + alpha / 2) / alpha).min(255) as u8;
        }
    }
    resized
}

/// 原生大图（PNG 或 JPEG）缩到 `size`，再画角标。角标按 `size / 64` 放大，大小和位置与 64 像素图标的比例一致。
pub fn compose_large(source: &[u8], badges: &[Badge], size: u32) -> Result<Vec<u8>, String> {
    let mut image = image::load_from_memory(source)
        .map_err(|error| error.to_string())?
        .to_rgba8();
    if image.dimensions() != (size, size) {
        image = image::imageops::resize(&image, size, size, FilterType::Lanczos3);
    }
    let scale = |value: u32| value * size / NATIVE_SIZE;
    for badge in badges {
        let art = decode(&badge.png)?;
        let art = resize_alpha(&art, scale(art.width()), scale(art.height()));
        let (x, y) = badge_position(&badge.name);
        over(
            &mut image,
            &art,
            x * i64::from(size) / i64::from(NATIVE_SIZE),
            y * i64::from(size) / i64::from(NATIVE_SIZE),
        );
    }
    encode(&image, size)
}

/// 在 64x64 图标上按给定顺序画角标，再缩放到 `size`（角标按原尺寸画，其他尺寸是同一张图缩放）。
pub fn compose_icon(base: &[u8], badges: &[Badge], size: u32) -> Result<Vec<u8>, String> {
    let mut image = decode(base)?;
    draw_badges(&mut image, badges)?;
    encode(&image, size)
}

/// 自由组合：背景、图标、叠加层、角标都可以没有。
/// 没有背景时直接用图标本身，不经过叠色，结果和普通图标逐像素相同。
pub fn compose_layers(
    background: Option<&[u8]>,
    icon: Option<&[u8]>,
    overlay: Option<&[u8]>,
    badges: &[Badge],
    size: u32,
) -> Result<Vec<u8>, String> {
    let mut image = match (background, icon) {
        (Some(background), Some(icon)) => {
            let mut image = decode(background)?;
            over(&mut image, &decode(icon)?, 0, 0);
            image
        }
        (Some(only), None) | (None, Some(only)) => decode(only)?,
        (None, None) => RgbaImage::new(NATIVE_SIZE, NATIVE_SIZE),
    };
    if let Some(overlay) = overlay {
        add_weighted(&mut image, &decode(overlay)?);
    }
    draw_badges(&mut image, badges)?;
    encode(&image, size)
}

/// 蓝图外观：背景、图标、叠加层加在上面，再画角标。
pub fn compose_blueprint(
    icon: &[u8],
    layers: &BlueprintLayers,
    badges: &[Badge],
    size: u32,
) -> Result<Vec<u8>, String> {
    compose_layers(
        Some(&layers.background),
        Some(icon),
        Some(&layers.overlay),
        badges,
        size,
    )
}

/// 缩放到 `size`；原尺寸原样返回。
pub fn resize_icon(png: &[u8], size: u32) -> Result<Vec<u8>, String> {
    if size == NATIVE_SIZE {
        return Ok(png.to_vec());
    }
    encode(&decode(png)?, size)
}
