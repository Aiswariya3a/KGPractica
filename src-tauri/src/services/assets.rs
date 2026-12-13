//! The `kgpractica-asset:` protocol (ARCHITECTURE §7): serves validated course media to the main
//! window without an HTTP server. Every request is re-checked here even though content
//! validation already ran: path safety, an extension allowlist, magic bytes, and size limits.
//!
//! URL shape: `kgpractica-asset://localhost/<content_id>/<course-relative path>` (on Windows
//! `http://kgpractica-asset.localhost/...`).
//!
//! SVG is never served as SVG: it is rasterized to PNG with external references disabled, so
//! scripts, links, and external resources in an SVG cannot run or load.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};

use kgpractica_content::limits;
use kgpractica_content::path_safe;
use resvg::{tiny_skia, usvg};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AssetResponse {
    pub status: u16,
    pub headers: Vec<(&'static str, String)>,
    pub body: Vec<u8>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Kind {
    Image(&'static str),
    Svg,
    Video(&'static str),
    Captions,
    LottieJson,
    LottieZip,
}

fn kind_for(rel: &str) -> Option<Kind> {
    let ext = rel.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase())?;
    Some(match ext.as_str() {
        "png" => Kind::Image("image/png"),
        "jpg" | "jpeg" => Kind::Image("image/jpeg"),
        "gif" => Kind::Image("image/gif"),
        "webp" => Kind::Image("image/webp"),
        "svg" => Kind::Svg,
        "mp4" => Kind::Video("video/mp4"),
        "webm" => Kind::Video("video/webm"),
        "vtt" => Kind::Captions,
        "json" => Kind::LottieJson,
        "lottie" => Kind::LottieZip,
        _ => return None,
    })
}

fn max_bytes(kind: Kind) -> u64 {
    match kind {
        Kind::Image(_) | Kind::Svg => limits::MAX_IMAGE_BYTES,
        Kind::Video(_) => limits::MAX_VIDEO_BYTES,
        Kind::Captions => limits::MAX_TEXT_ASSET_BYTES,
        Kind::LottieJson | Kind::LottieZip => limits::MAX_ANIMATION_BYTES,
    }
}

fn magic_ok(kind: Kind, head: &[u8]) -> bool {
    match kind {
        Kind::Image("image/png") => head.starts_with(b"\x89PNG\r\n\x1a\n"),
        Kind::Image("image/jpeg") => head.starts_with(&[0xFF, 0xD8, 0xFF]),
        Kind::Image("image/gif") => head.starts_with(b"GIF87a") || head.starts_with(b"GIF89a"),
        Kind::Image("image/webp") => {
            head.len() >= 12 && &head[..4] == b"RIFF" && &head[8..12] == b"WEBP"
        }
        Kind::Image(_) => false,
        Kind::Svg => true, // Parsed by usvg; never served as SVG.
        Kind::Video("video/mp4") => head.len() >= 8 && &head[4..8] == b"ftyp",
        Kind::Video(_) => head.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]),
        Kind::Captions => head
            .strip_prefix(b"\xEF\xBB\xBF")
            .unwrap_or(head)
            .starts_with(b"WEBVTT"),
        Kind::LottieJson => head.iter().find(|b| !b.is_ascii_whitespace()) == Some(&b'{'),
        Kind::LottieZip => head.starts_with(b"PK\x03\x04"),
    }
}

fn base_headers(content_type: &str) -> Vec<(&'static str, String)> {
    vec![
        ("Content-Type", content_type.to_owned()),
        ("X-Content-Type-Options", "nosniff".to_owned()),
        // The app page is a different origin from this scheme; COEP (Phase 6) needs this.
        ("Cross-Origin-Resource-Policy", "cross-origin".to_owned()),
        ("Cache-Control", "no-cache".to_owned()),
        (
            "Content-Security-Policy",
            "default-src 'none'; sandbox".to_owned(),
        ),
    ]
}

fn error(status: u16, message: &str) -> AssetResponse {
    let mut headers = base_headers("text/plain; charset=utf-8");
    headers.retain(|(k, _)| *k != "Cache-Control");
    AssetResponse {
        status,
        headers,
        body: message.as_bytes().to_vec(),
    }
}

/// Splits `/<content_id>/<rel>` into its parts. Rejects any percent-encoding: valid content
/// paths never need it.
pub fn split_path(path: &str) -> Option<(&str, &str)> {
    if path.contains('%') || path.contains('\\') {
        return None;
    }
    let rest = path.strip_prefix('/')?;
    let (content_id, rel) = rest.split_once('/')?;
    let id_ok = !content_id.is_empty()
        && content_id.len() <= 64
        && content_id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    (id_ok && !rel.is_empty()).then_some((content_id, rel))
}

/// Parses a single `bytes=` range against `len`. `Ok(None)` means no range requested.
fn parse_range(header: Option<&str>, len: u64) -> Result<Option<(u64, u64)>, ()> {
    let Some(header) = header else {
        return Ok(None);
    };
    let spec = header.trim().strip_prefix("bytes=").ok_or(())?;
    if spec.contains(',') || len == 0 {
        return Err(());
    }
    let (start, end) = spec.split_once('-').ok_or(())?;
    let (start, end) = match (start.trim(), end.trim()) {
        ("", suffix) => {
            let n: u64 = suffix.parse().map_err(|_| ())?;
            if n == 0 {
                return Err(());
            }
            (len.saturating_sub(n), len - 1)
        }
        (s, "") => (s.parse().map_err(|_| ())?, len - 1),
        (s, e) => (
            s.parse().map_err(|_| ())?,
            e.parse::<u64>().map_err(|_| ())?.min(len - 1),
        ),
    };
    if start > end || start >= len {
        return Err(());
    }
    Ok(Some((start, end)))
}

/// Serves `rel` from the content directory `root`.
pub fn serve(root: &Path, rel: &str, range: Option<&str>) -> AssetResponse {
    let Some(kind) = kind_for(rel) else {
        return error(404, "not a course media file");
    };
    let Ok(path) = path_safe::resolve(root, rel) else {
        return error(404, "not found");
    };
    let Ok(mut file) = File::open(&path) else {
        return error(404, "not found");
    };
    let Ok(len) = file.metadata().map(|m| m.len()) else {
        return error(404, "not found");
    };
    if len > max_bytes(kind) {
        return error(413, "file is larger than the allowed size");
    }
    let mut head = [0u8; 16];
    let n = file.read(&mut head).unwrap_or(0);
    if !magic_ok(kind, &head[..n]) {
        return error(415, "file content does not match its type");
    }

    match kind {
        Kind::Svg => {
            let mut data = Vec::with_capacity(len as usize);
            if file
                .seek(SeekFrom::Start(0))
                .and_then(|_| file.read_to_end(&mut data))
                .is_err()
            {
                return error(500, "could not read file");
            }
            match rasterize_svg(&data) {
                Some(png) => AssetResponse {
                    status: 200,
                    headers: base_headers("image/png"),
                    body: png,
                },
                None => error(415, "the SVG image could not be drawn"),
            }
        }
        Kind::Video(mime) => {
            let range = match parse_range(range, len) {
                Ok(r) => r,
                Err(()) => {
                    let mut r = error(416, "invalid range");
                    r.headers.push(("Content-Range", format!("bytes */{len}")));
                    return r;
                }
            };
            let (start, end) = range.unwrap_or((0, len.saturating_sub(1)));
            let size = if len == 0 { 0 } else { end - start + 1 };
            let mut body = vec![0u8; size as usize];
            if file
                .seek(SeekFrom::Start(start))
                .and_then(|_| file.read_exact(&mut body))
                .is_err()
            {
                return error(500, "could not read file");
            }
            let mut headers = base_headers(mime);
            headers.push(("Accept-Ranges", "bytes".to_owned()));
            if range.is_some() {
                headers.push(("Content-Range", format!("bytes {start}-{end}/{len}")));
            }
            AssetResponse {
                status: if range.is_some() { 206 } else { 200 },
                headers,
                body,
            }
        }
        Kind::Image(mime) => read_all(file, len, mime),
        Kind::Captions => read_all(file, len, "text/vtt; charset=utf-8"),
        Kind::LottieJson => read_all(file, len, "application/json"),
        Kind::LottieZip => read_all(file, len, "application/zip"),
    }
}

fn read_all(mut file: File, len: u64, mime: &str) -> AssetResponse {
    let mut body = Vec::with_capacity(len as usize);
    if file
        .seek(SeekFrom::Start(0))
        .and_then(|_| file.read_to_end(&mut body))
        .is_err()
    {
        return error(500, "could not read file");
    }
    AssetResponse {
        status: 200,
        headers: base_headers(mime),
        body,
    }
}

fn fonts() -> &'static Arc<usvg::FontdbResolver> {
    static FONTS: OnceLock<Arc<usvg::FontdbResolver>> = OnceLock::new();
    FONTS.get_or_init(|| Arc::new(usvg::FontdbResolver::system()))
}

/// Rasterizes SVG to PNG (at most 4096 px per side). External files are never read: only
/// embedded `data:` images are drawn.
pub fn rasterize_svg(data: &[u8]) -> Option<Vec<u8>> {
    let options = usvg::Options {
        resources_dir: None::<PathBuf>,
        ..usvg::Options::default()
    };
    let image_href = usvg::ImageHrefResolver {
        resolve_data: usvg::ImageHrefResolver::default_data_resolver(),
        resolve_string: Box::new(|_, _, _| None),
    };
    let font: &dyn usvg::FontResolver = fonts().as_ref();
    let resolvers = usvg::Resolvers { image_href, font };
    let tree = usvg::Tree::from_data(data, &options, &resolvers).ok()?;
    let size = tree.size();
    let max = limits::MAX_IMAGE_DIMENSION as f32;
    let scale = (max / size.width()).min(max / size.height()).min(2.0);
    let width = (size.width() * scale).ceil().clamp(1.0, max) as u32;
    let height = (size.height() * scale).ceil().clamp(1.0, max) as u32;
    let mut pixmap = tiny_skia::Pixmap::new(width, height)?;
    resvg::render(
        &tree,
        tiny_skia::Transform::from_scale(scale, scale),
        &mut pixmap.as_mut(),
    );
    pixmap.encode_png().ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR";

    fn root() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("assets")).unwrap();
        fs::write(dir.path().join("assets/a.png"), PNG).unwrap();
        fs::write(
            dir.path().join("assets/fake.png"),
            b"<script>alert(1)</script>",
        )
        .unwrap();
        fs::write(dir.path().join("assets/notes.txt"), b"hello").unwrap();
        let mut mp4 = b"\0\0\0\x18ftypmp42".to_vec();
        mp4.extend((0u8..=255).cycle().take(1000));
        fs::write(dir.path().join("assets/v.mp4"), mp4).unwrap();
        fs::write(
            dir.path().join("assets/c.vtt"),
            b"WEBVTT\n\n00:00.000 --> 00:01.000\nHi\n",
        )
        .unwrap();
        dir
    }

    fn header<'a>(r: &'a AssetResponse, name: &str) -> Option<&'a str> {
        r.headers
            .iter()
            .find(|(k, _)| *k == name)
            .map(|(_, v)| v.as_str())
    }

    #[test]
    fn serves_images_with_safe_headers() {
        let dir = root();
        let r = serve(dir.path(), "assets/a.png", None);
        assert_eq!(r.status, 200);
        assert_eq!(header(&r, "Content-Type"), Some("image/png"));
        assert_eq!(header(&r, "X-Content-Type-Options"), Some("nosniff"));
        assert_eq!(r.body, PNG);
    }

    #[test]
    fn rejects_bad_requests() {
        let dir = root();
        assert_eq!(serve(dir.path(), "assets/fake.png", None).status, 415);
        assert_eq!(
            serve(dir.path(), "assets/notes.txt", None).status,
            404,
            "not a media type"
        );
        assert_eq!(serve(dir.path(), "../outside.png", None).status, 404);
        assert_eq!(serve(dir.path(), "assets/missing.png", None).status, 404);
        assert_eq!(serve(dir.path(), "/etc/x.png", None).status, 404);
    }

    #[test]
    fn video_ranges() {
        let dir = root();
        let full = serve(dir.path(), "assets/v.mp4", None);
        assert_eq!(full.status, 200);
        assert_eq!(full.body.len(), 1012);
        assert_eq!(header(&full, "Accept-Ranges"), Some("bytes"));

        let part = serve(dir.path(), "assets/v.mp4", Some("bytes=4-11"));
        assert_eq!(part.status, 206);
        assert_eq!(part.body, b"ftypmp42");
        assert_eq!(header(&part, "Content-Range"), Some("bytes 4-11/1012"));

        let tail = serve(dir.path(), "assets/v.mp4", Some("bytes=-24"));
        assert_eq!(tail.body.len(), 24);
        assert_eq!(header(&tail, "Content-Range"), Some("bytes 988-1011/1012"));
        assert_eq!(
            serve(dir.path(), "assets/v.mp4", Some("bytes=1000-"))
                .body
                .len(),
            12
        );
        assert_eq!(
            serve(dir.path(), "assets/v.mp4", Some("bytes=5000-6000")).status,
            416
        );
        assert_eq!(
            serve(dir.path(), "assets/v.mp4", Some("bytes=0-1,4-5")).status,
            416
        );
        assert_eq!(
            serve(dir.path(), "assets/v.mp4", Some("items=0-1")).status,
            416
        );
    }

    #[test]
    fn captions() {
        let dir = root();
        let r = serve(dir.path(), "assets/c.vtt", None);
        assert_eq!(r.status, 200);
        assert_eq!(header(&r, "Content-Type"), Some("text/vtt; charset=utf-8"));
    }

    #[test]
    fn svg_is_rasterized_and_never_reads_files() {
        let dir = root();
        let secret = dir.path().join("secret.png");
        fs::write(&secret, PNG).unwrap();
        let svg = format!(
            r#"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="40" height="20">
                 <script>alert(1)</script>
                 <rect width="40" height="20" fill="blue"/>
                 <image xlink:href="{}" width="10" height="10"/>
                 <image xlink:href="https://example.org/x.png" width="10" height="10"/>
               </svg>"#,
            secret.display()
        );
        fs::write(dir.path().join("assets/d.svg"), svg).unwrap();
        let r = serve(dir.path(), "assets/d.svg", None);
        assert_eq!(r.status, 200);
        assert_eq!(header(&r, "Content-Type"), Some("image/png"));
        assert!(r.body.starts_with(b"\x89PNG"));
        assert!(!String::from_utf8_lossy(&r.body).contains("script"));

        fs::write(dir.path().join("assets/bad.svg"), "not svg").unwrap();
        assert_eq!(serve(dir.path(), "assets/bad.svg", None).status, 415);
    }

    #[test]
    fn huge_svg_is_scaled_down() {
        let png = rasterize_svg(
            br#"<svg xmlns="http://www.w3.org/2000/svg" width="100000" height="10"/>"#,
        )
        .unwrap();
        let width = u32::from_be_bytes(png[16..20].try_into().unwrap());
        assert!(width <= 4096, "{width}");
    }

    #[test]
    fn path_splitting() {
        assert_eq!(
            split_path("/python-basics/assets/a.png"),
            Some(("python-basics", "assets/a.png"))
        );
        for bad in [
            "/",
            "/x",
            "/Bad/a.png",
            "/x/%2e%2e/a.png",
            "x/a.png",
            "/x/",
            "/a\\b/c.png",
        ] {
            assert_eq!(split_path(bad), None, "{bad}");
        }
    }
}
