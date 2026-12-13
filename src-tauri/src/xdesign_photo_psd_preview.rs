//! Compare the editable import with the saved composite once, while the first
//! full-size preview is already available. Never flatten the editable document.
use photocraft_psd::{ColorMode, PsdFile};

const UNKNOWN: &str = "The saved Photoshop image could not be compared with these layers. Use Save a Copy to keep the original.";
const DIFFERENT: &str = "The editable layers look different from the saved Photoshop image. Use Save a Copy to keep the original.";
const TOLERANCE: f32 = 2.0 / 255.0 + 1e-5;

#[derive(Default)]
pub(super) enum Reference {
    #[default]
    Other,
    Unverified,
    Pixels {
        data: Vec<[f32; 4]>,
        alpha: bool,
    },
}

impl Reference {
    pub(super) fn read(bytes: &[u8]) -> Self {
        if !photocraft_io::is_psd(bytes) {
            return Self::Other;
        }
        Self::decode(bytes).unwrap_or(Self::Unverified)
    }

    fn decode(bytes: &[u8]) -> Option<Self> {
        // The decoded reference uses 16 bytes per pixel. Keep it under 32 MiB
        // and avoid comparing reduced previews with full resolution pixels.
        if bytes.len() > 16 * 1024 * 1024 {
            return None;
        }
        let file = PsdFile::from_bytes(bytes).ok()?;
        let h = &file.header;
        let count = u64::from(h.width) * u64::from(h.height);
        if !matches!(h.color_mode, ColorMode::Rgb | ColorMode::Grayscale)
            || count == 0
            || count > 2_097_152
            || h.channels > 8
            || super::preview_size(h.width, h.height) != (h.width, h.height)
            || file.has_real_merged_data() == Some(false)
        {
            return None;
        }
        let data = photocraft_io::merged_composite(&file).ok()?;
        (data.len() as u64 == count).then(|| Self::Pixels {
            data,
            alpha: file.merged_has_alpha(),
        })
    }

    pub(super) fn warn(self, rendered: &[[f32; 4]], warnings: &mut Vec<String>) {
        let message = match self {
            Self::Other => return,
            Self::Pixels { data, alpha } if data.len() == rendered.len() => {
                if rendered
                    .iter()
                    .zip(data)
                    .all(|(pixel, target)| matches_saved(*pixel, target, alpha))
                {
                    return;
                }
                DIFFERENT
            }
            _ => UNKNOWN,
        };
        warnings.push(message.into());
    }
}

fn matches_saved(pixel: [f32; 4], target: [f32; 4], alpha: bool) -> bool {
    // A merged image without transparency is stored against white. Otherwise
    // premultiply both colors so hidden RGB does not trigger a false warning.
    let white = if alpha { 0.0 } else { 1.0 - pixel[3] };
    let opacity = if alpha { pixel[3] } else { 1.0 };
    (opacity - target[3]).abs() <= TOLERANCE
        && (0..3).all(|i| (pixel[i] * pixel[3] + white - target[i] * target[3]).abs() <= TOLERANCE)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_visible_color_and_alpha_at_the_saved_precision() {
        assert!(matches_saved([0., 0., 0., 0.5], [0.5, 0.5, 0.5, 1.], false));
        assert!(matches_saved([1., 0., 0., 0.], [0., 1., 1., 0.], true));
        assert!(matches_saved(
            [2. / 255., 0., 0., 1.],
            [0., 0., 0., 1.],
            true
        ));
        assert!(!matches_saved(
            [3. / 255., 0., 0., 1.],
            [0., 0., 0., 1.],
            true
        ));
        assert!(!matches_saved([0., 0., 0., 1.], [0., 0., 0., 0.], true));
    }

    #[test]
    fn a_missing_reference_never_claims_that_layers_differ() {
        let mut warnings = Vec::new();
        Reference::read(b"an ordinary image").warn(&[], &mut warnings);
        assert!(warnings.is_empty());
        Reference::read(b"8BPS").warn(&[], &mut warnings);
        assert_eq!(warnings, [UNKNOWN]);
        let source = || Reference::Pixels {
            data: vec![[1.; 4]],
            alpha: true,
        };
        source().warn(&[], &mut warnings);
        source().warn(&[[1.; 4]], &mut warnings);
        source().warn(&[[0.; 4]], &mut warnings);
        assert_eq!(warnings, [UNKNOWN, UNKNOWN, DIFFERENT]);
    }
}
