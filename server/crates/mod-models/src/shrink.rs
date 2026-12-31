//! 去掉贴图（DDS）里过大的几级，只发用得到的。
//!
//! 行星的贴图原图有 4096，网页上最多用 2048、星系内地图从 256 开始用；原图一张 7 到 21 MB，
//! 少一级只剩三成左右。前端 `scripts/model-preview/balls.mjs` 的 `shrinkDds` 规则一样。

use std::io::{Read, Write};

use flate2::{read::GzDecoder, write::GzEncoder, Compression};

use crate::upstream::Blob;

/// 只认这几种大小，免得同一张图存很多份。
pub const SIZES: &[u32] = &[256, 512, 1024, 2048];

const HEADER: usize = 128;
/// 第 84 字节是 `DX10` 的，后面还有 20 字节的扩展头。
const EXTENDED: usize = 148;
/// 解压后的上限，预览用到的都在 90 MB 以内。
const MAX_RAW: u64 = 192 * 1024 * 1024;

fn field(body: &[u8], at: usize) -> u32 {
    u32::from_le_bytes([body[at], body[at + 1], body[at + 2], body[at + 3]])
}

/// 扩展头里的格式（DXGI）：每个 4×4 块多少字节。不是二维的、立方体的、几张叠在一起的和别的格式不认。
fn extended_block(body: &[u8]) -> Option<u64> {
    if body.len() < EXTENDED
        || field(body, 132) != 3
        || field(body, 136) & 4 != 0
        || field(body, 140) > 1
    {
        return None;
    }
    match field(body, 128) {
        71 | 72 | 80 | 81 => Some(8),
        74 | 75 | 77 | 78 | 83 | 84 | 95 | 96 | 98 | 99 => Some(16),
        _ => None,
    }
}

/// 没有小图的、立体的、不认识的格式，以及本来就不大的返回 `None`。
fn cut(body: &[u8], max: u32) -> Option<Vec<u8>> {
    if body.len() < HEADER || &body[..4] != b"DDS " || field(body, 112) != 0 {
        return None;
    }
    let extended = &body[84..88] == b"DX10";
    let header = if extended { EXTENDED } else { HEADER };
    let block: Option<u64> = match &body[84..88] {
        b"DXT1" | b"ATI1" | b"BC4U" => Some(8),
        b"DXT3" | b"DXT5" | b"ATI2" | b"BC5U" => Some(16),
        b"DX10" => Some(extended_block(body)?),
        [0, 0, 0, 0] if field(body, 88) != 0 => None,
        _ => return None,
    };
    let bits = u64::from(field(body, 88));
    let (mut height, mut width, mut mips) = (field(body, 12), field(body, 16), field(body, 28));
    let mut offset = header as u64;
    while mips > 1 && width.max(height) > max {
        let (w, h) = (u64::from(width), u64::from(height));
        let size = match block {
            Some(block) => w
                .div_ceil(4)
                .checked_mul(h.div_ceil(4))?
                .checked_mul(block)?,
            None => w.checked_mul(h)?.checked_mul(bits)? / 8,
        };
        offset = offset.checked_add(size)?;
        width = (width >> 1).max(1);
        height = (height >> 1).max(1);
        mips -= 1;
    }
    let rest = body.get(usize::try_from(offset).ok()?..)?;
    if offset == header as u64 || rest.is_empty() {
        return None;
    }
    let mut small = Vec::with_capacity(header + rest.len());
    small.extend_from_slice(&body[..header]);
    small.extend_from_slice(rest);
    for (at, value) in [(12, height), (16, width), (28, mips)] {
        small[at..at + 4].copy_from_slice(&value.to_le_bytes());
    }
    Some(small)
}

/// 不用缩小、缩不了时返回 `None`，照原样发。
pub fn shrink(blob: &Blob, max: u32) -> Option<Blob> {
    let unpacked;
    let raw = if blob.gzip {
        let mut all = Vec::new();
        GzDecoder::new(blob.body.as_slice())
            .take(MAX_RAW)
            .read_to_end(&mut all)
            .ok()?;
        unpacked = all;
        &unpacked
    } else {
        &blob.body
    };
    let small = cut(raw, max)?;
    let mut packed = GzEncoder::new(Vec::new(), Compression::default());
    packed.write_all(&small).ok()?;
    Some(Blob {
        body: packed.finish().ok()?,
        gzip: true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dds(size: u32, mips: u32, code: &[u8; 4], bits: u32, data: usize) -> Vec<u8> {
        let mut body = vec![0; HEADER];
        body[..4].copy_from_slice(b"DDS ");
        for (at, value) in [(12, size), (16, size), (28, mips), (88, bits)] {
            body[at..at + 4].copy_from_slice(&value.to_le_bytes());
        }
        body[84..88].copy_from_slice(code);
        body.extend((0..data).map(|i| (i % 251) as u8));
        body
    }

    #[test]
    fn drops_the_levels_that_are_too_big() {
        // 16×16 的 DXT1：128、32、8 字节三级
        let body = dds(16, 3, b"DXT1", 0, 168);
        let small = cut(&body, 8).unwrap();
        assert_eq!(small.len(), HEADER + 40);
        assert_eq!(small[HEADER..], body[HEADER + 128..]);
        assert_eq!((field(&small, 12), field(&small, 16)), (8, 8));
        assert_eq!(field(&small, 28), 2);
        // 不压缩的 8 位
        let small = cut(&dds(4, 3, &[0; 4], 8, 21), 2).unwrap();
        assert_eq!(small.len(), HEADER + 5);
    }

    #[test]
    fn leaves_the_rest_alone() {
        assert!(cut(&dds(8, 2, b"DXT1", 0, 40), 8).is_none());
        assert!(cut(&dds(16, 1, b"DXT1", 0, 128), 8).is_none());
        // 文件比头里写的短
        assert!(cut(&dds(16, 3, b"DXT1", 0, 20), 8).is_none());
        assert!(cut(b"DDS ", 8).is_none());
        assert!(cut(b"not a texture", 8).is_none());
    }

    /// 带扩展头的：格式、维度、标志、张数
    fn dx10(format: u32, dimension: u32, flags: u32, count: u32, data: usize) -> Vec<u8> {
        let mut body = dds(16, 3, b"DX10", 0, 20 + data);
        for (at, value) in [(128, format), (132, dimension), (136, flags), (140, count)] {
            body[at..at + 4].copy_from_slice(&value.to_le_bytes());
        }
        body
    }

    #[test]
    fn keeps_the_longer_header() {
        // BC7 每块 16 字节，BC4 每块 8 字节
        for (format, block) in [(98, 16), (80, 8)] {
            let body = dx10(format, 3, 0, 1, 21 * block);
            let small = cut(&body, 8).unwrap();
            assert_eq!(small.len(), EXTENDED + 5 * block);
            assert_eq!(small[HEADER..EXTENDED], body[HEADER..EXTENDED]);
            assert_eq!(small[EXTENDED..], body[EXTENDED + 16 * block..]);
            assert_eq!((field(&small, 12), field(&small, 16)), (8, 8));
            assert_eq!(field(&small, 28), 2);
        }
    }

    #[test]
    fn leaves_other_extended_ones_alone() {
        // 不压缩的格式、立体的、立方体、几张叠在一起
        for (format, dimension, flags, count) in
            [(28, 3, 0, 1), (98, 4, 0, 1), (98, 3, 4, 1), (98, 3, 0, 2)]
        {
            assert!(cut(&dx10(format, dimension, flags, count, 336), 8).is_none());
        }
        // 扩展头不全
        assert!(cut(&dds(16, 3, b"DX10", 0, 10), 8).is_none());
    }

    #[test]
    fn unpacks_and_packs_again() {
        let body = dds(16, 3, b"DXT5", 0, 336);
        let plain = Blob {
            body: body.clone(),
            gzip: false,
        };
        let mut packed = GzEncoder::new(Vec::new(), Compression::fast());
        packed.write_all(&body).unwrap();
        let zipped = Blob {
            body: packed.finish().unwrap(),
            gzip: true,
        };
        let small = shrink(&zipped, 8).unwrap();
        assert_eq!(small, shrink(&plain, 8).unwrap());
        let mut raw = Vec::new();
        GzDecoder::new(small.body.as_slice())
            .read_to_end(&mut raw)
            .unwrap();
        assert_eq!(raw.len(), HEADER + 80);
        let broken = Blob {
            body: b"broken".to_vec(),
            gzip: true,
        };
        assert!(shrink(&broken, 8).is_none());
    }
}
