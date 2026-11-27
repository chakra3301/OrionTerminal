use std::{
    path::Path,
    sync::Arc,
    time::{Duration, Instant},
};

use photocraft_engine::{
    doc::{LayerContent, LayerId, Rect},
    DocState, Session,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const PLACE_MARK: &str = "studio.placeMark";
const REPLACE_MARK: &str = "studio.replaceSelectedMark";

#[derive(Deserialize)]
pub struct Step {
    command: String,
    params: Value,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    step: usize,
    total: usize,
    label: String,
    layer: Option<String>,
    bounds: Option<[i32; 4]>,
    points: Vec<[f64; 2]>,
    setting: Option<String>,
    png: Option<String>,
}

impl Progress {
    fn for_step(step: &Step, index: usize, total: usize, state: &DocState) -> Self {
        let command = step.command.as_str();
        let label = match command {
            PLACE_MARK => "Place Studio mark",
            REPLACE_MARK => "Repair selection and place Studio mark",
            "layer.layerStyle.editEffect" => "Adjust layer effect",
            "layer.setProps" => "Adjust layer properties",
            _ => photocraft_engine::commands::find(command).map_or(command, |spec| spec.label),
        };
        let target = step.params["layer"]
            .as_u64()
            .map(LayerId)
            .or(state.active_layer);
        let layer = target.and_then(|id| state.doc.layer(id));
        let canvas = state.doc.bounds();
        let bounds = if command == PLACE_MARK {
            serde_json::from_value::<[i32; 4]>(step.params["bounds"].clone())
                .ok()
                .and_then(|[x, y, w, h]| {
                    Some(Rect::new(x, y, x.checked_add(w)?, y.checked_add(h)?))
                })
        } else if command == "select.rect" {
            let read = |key: &str| i32::try_from(step.params[key].as_i64()?).ok();
            let rect = || {
                let (x, y) = (read("x")?, read("y")?);
                Some(Rect::new(
                    x,
                    y,
                    x.checked_add(read("width")?)?,
                    y.checked_add(read("height")?)?,
                ))
            };
            rect()
        } else {
            None
        }
        .or_else(|| {
            state
                .doc
                .selection
                .as_ref()
                .map(|selection| selection.content_bounds())
        })
        .or_else(|| layer.and_then(|layer| photocraft_compose::composite_bounds(layer, canvas)))
        .map(|rect| rect.intersect(&canvas))
        .filter(|rect| !rect.is_empty())
        .map(|rect| [rect.x0, rect.y0, rect.width() as i32, rect.height() as i32]);
        let points = if matches!(command, "paint.stroke" | "paint.pencil") {
            step.params["points"]
                .as_array()
                .iter()
                .flat_map(|points| {
                    points
                        .iter()
                        .step_by(points.len().div_ceil(128).max(1))
                        .filter_map(|point| {
                            Some([point.get(0)?.as_f64()?, point.get(1)?.as_f64()?])
                        })
                })
                .collect()
        } else {
            Vec::new()
        };
        let setting = step.params["path"]
            .as_array()
            .and_then(|path| {
                let name = path.last()?.as_str()?;
                let value = step.params.get("value")?;
                (value.is_number() || value.is_boolean()).then(|| format!("{name} {value}"))
            })
            .or_else(|| {
                ["opacity", "amount", "radius", "size"]
                    .iter()
                    .find_map(|key| {
                        step.params[*key]
                            .as_f64()
                            .map(|value| format!("{key} {value}"))
                    })
            });
        Self {
            step: index + 1,
            total,
            label: label.into(),
            layer: layer.map(|layer| layer.name.clone()),
            bounds,
            points,
            setting,
            png: None,
        }
    }
}

#[derive(Debug)]
pub(super) enum PlanError {
    Rejected(String),
    Save(String),
}

fn effect_params(mut params: Value) -> Result<Value, String> {
    // Previous plans used the creation commands' percent shorthand for an
    // indexed effect. Convert it to the actual settings path and unit.
    if params["path"] == json!(["opacity"]) {
        let percent = params["value"]
            .as_f64()
            .filter(|value| (0.0..=100.0).contains(value))
            .ok_or("Effect opacity must be a percentage from 0 to 100")?;
        params["path"] = json!(["common", "opacity"]);
        params["value"] = json!(percent / 100.0);
    } else if params["path"] == json!(["common", "opacity"])
        && params["value"]
            .as_f64()
            .is_none_or(|value| !(0.0..=1.0).contains(&value))
    {
        return Err("Effect opacity at common.opacity must be a number from 0 to 1".into());
    }
    Ok(params)
}

// These commands need a dialog, another document, a user file or a shared
// library. Everything else is looked up in Photo's own document command catalog.
pub(super) fn supports(command: &str, params: &str) -> bool {
    let command_family = command.split('.').next().unwrap_or_default();
    let document_command = [
        "paint",
        "select",
        "layer",
        "image",
        "filter",
        "edit",
        "type",
        "vector",
        "path",
        "channel",
        "shape",
        "gradient",
        "layerComp",
        "count",
        "notes",
        "style",
        "cloneSource",
        "slice",
    ]
    .contains(&command_family)
        || command.starts_with("file.scripts.");
    document_command
        && super::command_supported(command)
        && ![
            ".import",
            ".export",
            ".load",
            ".save",
            ".presets.",
            ".smartObjects.relink",
            ".smartObjects.update",
            ".smartObjects.replace",
            ".colorLookup",
            "edit.purge",
            "edit.define",
            "edit.presets.",
            "edit.profileInfo",
            "edit.colorSettings",
        ]
        .iter()
        .any(|pattern| command.contains(pattern))
        && ![
            "edit.undo",
            "edit.redo",
            "image.adjustments.matchColor",
            "filter.lastFilter",
            "layer.smartObjects.convertToLinked",
            "layer.smartObjects.revealInFinder",
            "layer.videoLayers.newVideoLayerFromFile",
            "layer.videoLayers.replaceFootage",
        ]
        .contains(&command)
        && ![
            "\"path\":string",
            "\"file\":string",
            "\"filePath\"",
            "\"outputPath\"",
        ]
        .iter()
        .any(|field| params.contains(field))
}

pub(super) fn marks_catalog() -> [Value; 2] {
    [
        json!({"id":PLACE_MARK,"label":"Place a Studio mark","params":r#"{"mark":"archives|orion|xdesign","bounds":[x,y,width,height]? (defaults to current selection)}"#}),
        json!({"id":REPLACE_MARK,"label":"Replace selected raster icon with a Studio mark","params":r#"{"mark":"archives|orion|xdesign"} (uses the current selection; creates separate Content-Aware Fill and embedded mark layers)"#}),
    ]
}

fn mark(id: &str) -> Result<(&'static str, &'static [u8]), String> {
    match id {
        "archives" => Ok((
            "Archives 47.png",
            include_bytes!("../../src/assets/dock/glyph-archives.png"),
        )),
        "orion" => Ok((
            "Orion.png",
            include_bytes!("../../src/assets/dock/glyph-orion.png"),
        )),
        "xdesign" => Ok((
            "XDesign.png",
            include_bytes!("../../src/assets/dock/glyph-xdesign.png"),
        )),
        _ => Err("Choose a Studio mark from the catalog".into()),
    }
}

fn uses_file(params: &Value) -> bool {
    match params {
        Value::Object(fields) => fields.iter().any(|(name, value)| {
            let key = name.to_ascii_lowercase();
            let external = value.as_str().is_some_and(|text| {
                key.ends_with("path")
                    || matches!(key.as_str(), "file" | "filename" | "folder" | "directory")
                    || key == "profile"
                        && (text.contains(['/', '\\'])
                            || text.to_ascii_lowercase().ends_with(".icc")
                            || text.to_ascii_lowercase().ends_with(".icm"))
            });
            external || uses_file(value)
        }),
        Value::Array(values) => values.iter().any(uses_file),
        _ => false,
    }
}

fn validate(steps: &[Step]) -> Result<(), String> {
    if steps.is_empty() || steps.len() > 24 {
        return Err("A Photo edit needs between 1 and 24 steps".into());
    }
    let host = [super::layers::catalog(), super::styles::catalog()].concat();
    for step in steps {
        if !step.params.is_object() || step.params.to_string().len() > 1024 * 1024 {
            return Err(format!("Invalid parameters for {}", step.command));
        }
        if matches!(step.command.as_str(), PLACE_MARK | REPLACE_MARK) {
            mark(step.params["mark"].as_str().unwrap_or_default())?;
            continue;
        }
        let schema = photocraft_engine::commands::find(&step.command)
            .map(|spec| spec.params)
            .or_else(|| {
                host.iter()
                    .find(|entry| entry["id"] == step.command)
                    .and_then(|entry| entry["params"].as_str())
            });
        if !schema.is_some_and(|schema| supports(&step.command, schema)) || uses_file(&step.params)
        {
            return Err(format!(
                "{} requires a different Photo workflow",
                step.command
            ));
        }
    }
    Ok(())
}

fn place_mark(engine: &mut Session, params: &Value, replace: bool) -> Result<(), String> {
    let (name, bytes) = mark(params["mark"].as_str().unwrap_or_default())?;
    let view = engine.active().ok_or("Open a Photo document first")?;
    let canvas = view.doc.bounds();
    let bounds = if !replace && params.get("bounds").is_some() {
        let numbers: [i32; 4] = serde_json::from_value(params["bounds"].clone())
            .map_err(|_| "Mark bounds must be [x,y,width,height] in document pixels")?;
        let [x, y, width, height] = numbers;
        let right = x.checked_add(width).ok_or("Invalid mark width")?;
        let bottom = y.checked_add(height).ok_or("Invalid mark height")?;
        photocraft_engine::doc::Rect::new(x, y, right, bottom)
    } else {
        view.doc
            .selection
            .as_ref()
            .ok_or("Select the area for the mark first")?
            .content_bounds()
    }
    .intersect(&canvas);
    if bounds.is_empty() {
        return Err("The mark needs a nonempty area within the image".into());
    }
    if replace {
        let layer = view
            .active_layer
            .and_then(|id| view.doc.layer(id))
            .ok_or("Choose the pixel layer containing the icon")?;
        if !matches!(layer.content, LayerContent::Raster(_)) {
            return Err(
                "Choose the pixel layer containing the icon before using Content-Aware Fill".into(),
            );
        }
        let unlock = layer.locks.all || layer.locks.pixels;
        let original = layer.id.0;
        let locks = json!({"all":layer.locks.all,"pixels":layer.locks.pixels});
        if unlock {
            super::execute_view_command(
                engine,
                "layer.setProps",
                json!({"layer":original,"locks":{"all":false,"pixels":false}}),
            )?;
        }
        super::execute_view_command(
            engine,
            "edit.contentAwareFill",
            json!({"sampling":"auto","output":"new"}),
        )?;
        if unlock {
            super::execute_view_command(
                engine,
                "layer.setProps",
                json!({"layer":original,"locks":locks}),
            )?;
        }
        super::execute_view_command(engine, "select.deselect", json!({}))?;
    }
    // The published marks are transparent 512px square canvases. Uniform fit
    // keeps the shape and its clear space intact even on a non-square marquee.
    let scale = f64::from(bounds.width().min(bounds.height())) * 100.0 / 512.0;
    let center = [
        (f64::from(bounds.x0) + f64::from(bounds.x1)) / 2.0,
        (f64::from(bounds.y0) + f64::from(bounds.y1)) / 2.0,
    ];
    super::place::place_embedded_bytes(
        engine,
        name,
        bytes,
        &json!({"scale":scale,"center":center}),
    )?;
    Ok(())
}

fn apply(
    engine: &Session,
    steps: Vec<Step>,
    tool_dir: &Path,
    mut observe: Option<&mut dyn FnMut(Progress)>,
) -> Result<(DocState, photocraft_engine::color_cmds::ColorState), String> {
    validate(&steps)?;
    let before = engine.active().ok_or("Open a Photo document first")?;
    let mut draft = Session::new();
    draft.add_document((*before.doc).clone(), None);
    super::color_views::Snapshot::capture(engine)?.install(&mut draft)?;
    super::tools::preview_settings(tool_dir, &mut draft)?;
    let opening = before.history.past_len();
    let state = draft.active_mut().ok_or("No Photo draft")?;
    *state = before.clone();
    // Keep the opening snapshot even when the document is at its history limit.
    state.history.max_states = opening + steps.len() * 5 + 1;
    state.history.max_bytes = 0;
    state.coalesce = None;
    let total = steps.len();
    let mut rendered = None::<Instant>;
    for (index, step) in steps.into_iter().enumerate() {
        let progress = observe.as_deref_mut().and_then(|send| {
            let active = draft.active()?;
            let progress = Progress::for_step(&step, index, total, active);
            send(progress.clone());
            Some((progress, active.revision))
        });
        let result = (|| {
            let command = step.command.as_str();
            match command {
                PLACE_MARK => place_mark(&mut draft, &step.params, false),
                REPLACE_MARK => place_mark(&mut draft, &step.params, true),
                _ => {
                    let params = if command == "layer.layerStyle.editEffect" {
                        effect_params(step.params)?
                    } else {
                        step.params
                    };
                    super::validate_document_operation(&draft, command, &params)?;
                    super::execute_view_command(&mut draft, command, params).map(|_| ())
                }
            }
        })();
        result.map_err(|error| {
            format!(
                "Photo step {} ({}) could not run. {error}",
                index + 1,
                step.command
            )
        })?;
        if draft.documents().len() != 1 || draft.active_index() != Some(0) {
            return Err("A Photo edit must stay in the current document".into());
        }
        super::check_size(&draft)?;
        if let (Some(send), Some((mut progress, revision)), Some(active)) =
            (observe.as_deref_mut(), progress, draft.active())
        {
            // Reading back every operation can dominate the time spent on small edits.
            if active.revision != revision
                && active.doc.size == before.doc.size
                && rendered.is_none_or(|at| at.elapsed() >= Duration::from_millis(140))
            {
                rendered = Some(Instant::now());
                progress.png = super::display::View::new(&draft.color, &active.doc)
                    .ok()
                    .and_then(|view| {
                        super::render_bounded_view_preview(
                            &active.doc,
                            &active.channel_view,
                            Some(&view),
                            512,
                        )
                        .ok()
                    })
                    .map(|preview| preview.png);
                if progress.png.is_some() {
                    send(progress);
                }
            }
        }
    }
    super::layers::reveal_active(&mut draft, before.active_layer)?;
    super::history::fold(
        &mut draft,
        &json!({"from":opening,"label":"Design Partner edit"}),
    )?;
    let mut state = draft.close(0).ok_or("No completed Photo draft")?;
    state.history.max_states = before.history.max_states;
    state.history.max_bytes = before.history.max_bytes;
    if !Arc::ptr_eq(&before.doc, &state.doc) {
        state.history.trim(&state.doc);
    }
    Ok((state, draft.color))
}

pub(super) fn commit(
    dir: &Path,
    photo: &str,
    session: &mut super::PhotoSession,
    steps: Vec<Step>,
    tool_dir: &Path,
    observe: Option<&mut dyn FnMut(Progress)>,
) -> Result<(), PlanError> {
    let before = session
        .engine
        .active()
        .cloned()
        .ok_or_else(|| PlanError::Rejected("No image document".into()))?;
    let (edited, color) =
        apply(&session.engine, steps, tool_dir, observe).map_err(PlanError::Rejected)?;
    *session
        .engine
        .active_mut()
        .ok_or_else(|| PlanError::Rejected("No image document".into()))? = edited;
    let old_color = std::mem::replace(&mut session.engine.color, color);
    if let Err(error) = super::persist_command(dir, photo, session, &before, "Design Partner edit")
    {
        if let Some(active) = session.engine.active_mut() {
            *active = before;
        }
        session.engine.color = old_color;
        return Err(PlanError::Save(error));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use photocraft_engine::doc::{Rect, SmartSource};

    struct Directory(std::path::PathBuf);

    impl Directory {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("photo-partner-{}", ulid::Ulid::new()));
            std::fs::create_dir(&dir).unwrap();
            Self(dir)
        }
        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for Directory {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn step(command: &str, params: Value) -> Step {
        Step {
            command: command.into(),
            params,
        }
    }

    #[test]
    fn replaces_a_selected_flat_icon_with_the_embedded_archive_mark_and_undoes_in_one_step() {
        let temp = Directory::new();
        let mut engine = Session::new();
        engine
            .execute(
                "file.new",
                json!({"width":96,"height":72,"background":"#ffffff"}),
            )
            .unwrap();
        engine
            .edit("Original icon", |doc, active| {
                let layer = doc.layer_mut(active.unwrap()).unwrap();
                layer
                    .surface_mut()
                    .unwrap()
                    .fill_rect(Rect::new(35, 26, 47, 38), &[1., 0., 0., 1.]);
                layer.locks.all = true;
                Ok(())
            })
            .unwrap();
        engine
            .execute("select.rect", json!({"x":32,"y":22,"width":24,"height":20}))
            .unwrap();
        let opening = engine.active().unwrap().clone();
        let mut session = super::super::PhotoSession {
            engine,
            color_settings: None,
            version: String::new(),
            original_path: None,
            writer: Default::default(),
        };
        let photo = ulid::Ulid::new().to_string();
        super::super::publish(temp.path(), &photo, &mut session).unwrap();
        let old_version = session.version.clone();
        let mut progress = Vec::new();
        commit(
            temp.path(),
            &photo,
            &mut session,
            vec![step(REPLACE_MARK, json!({"mark":"archives"}))],
            temp.path(),
            Some(&mut |event| progress.push(event)),
        )
        .unwrap();
        assert_eq!(progress.first().unwrap().bounds, Some([32, 22, 24, 20]));
        assert!(progress.first().unwrap().png.is_none());
        assert!(progress.last().unwrap().png.is_some());
        assert_ne!(session.version, old_version);
        let mut reopened = super::super::restore(temp.path(), &session.version, None).unwrap();
        let state = reopened.engine.active().unwrap();
        assert_eq!(state.history.past_len(), opening.history.past_len() + 1);
        assert_eq!(state.history.undo_label(), Some("Design Partner edit"));
        assert!(state.doc.selection.is_none());
        let [base, fill, symbol] = state.doc.layers.as_slice() else {
            panic!("Expected base, repair, and mark")
        };
        assert!(base.locks.all);
        assert_eq!(base.surface().unwrap().sample_channel(40, 30, 1), 0.0);
        let repair = fill.surface().unwrap();
        assert!(
            repair.sample_channel(40, 30, 1) > 0.9,
            "The native fill removed the red icon"
        );
        assert_eq!(repair.sample_channel(5, 5, 3), 0.0);
        assert_eq!(symbol.name, "Archives 47");
        let LayerContent::Smart(smart) = &symbol.content else {
            panic!("Mark should stay editable")
        };
        let SmartSource::Embedded { bytes, .. } = &smart.source else {
            panic!("Mark should be embedded")
        };
        assert_eq!(bytes.as_slice(), mark("archives").unwrap().1);
        assert!(Rect::new(32, 22, 56, 42)
            .contains_rect(&smart.cache.as_ref().unwrap().content_bounds()));
        assert!(reopened.engine.undo());
        assert_eq!(reopened.engine.active().unwrap().doc.layers.len(), 1);
        assert_eq!(
            reopened
                .engine
                .active()
                .unwrap()
                .doc
                .selection
                .as_ref()
                .unwrap()
                .content_bounds(),
            Rect::new(32, 22, 56, 42)
        );
    }

    #[test]
    fn failed_command_does_not_apply_the_earlier_photo_steps() {
        let temp = Directory::new();
        let mut engine = Session::new();
        engine
            .execute(
                "file.new",
                json!({"width":24,"height":24,"background":"#fff"}),
            )
            .unwrap();
        let opening = engine.active().unwrap().clone();
        let steps = vec![
            step("select.rect", json!({"x":1,"y":1,"width":8,"height":6})),
            step("layer.select", json!({"layer":100000})),
        ];
        let error = apply(&engine, steps, temp.path(), None).err().unwrap();
        assert!(error.contains("Photo step 2"), "{error}");
        assert!(Arc::ptr_eq(&opening.doc, &engine.active().unwrap().doc));
        assert!(engine.active().unwrap().doc.selection.is_none());
    }

    #[test]
    fn refines_the_archives_mark_with_the_saved_effect_opacity_shorthand() {
        let temp = Directory::new();
        let mut engine = Session::new();
        engine
            .execute(
                "file.new",
                json!({"width":96,"height":72,"background":"#252525"}),
            )
            .unwrap();
        engine
            .execute("select.rect", json!({"x":32,"y":22,"width":24,"height":20}))
            .unwrap();
        place_mark(&mut engine, &json!({"mark":"archives"}), true).unwrap();
        let opening = engine.active().unwrap();
        let mark = opening.active_layer.unwrap();
        let repair = opening.doc.layers[1].id;
        let steps = vec![
            step(
                "layer.layerStyle.colorOverlay",
                json!({"layer":mark.0,"color":"#e8e7e5","opacity":100,"blend":"normal"}),
            ),
            step("layer.select", json!({"layer":repair.0})),
            step(
                "image.adjustments.curves",
                json!({"points":[[0,0],[24,16],[64,53],[128,117],[255,255]]}),
            ),
            step(
                "filter.noise.addNoise",
                json!({"amount":2.2,"distribution":"gaussian","monochromatic":true,"seed":47}),
            ),
            step(
                "select.rect",
                json!({"x":27,"y":17,"width":34,"height":30,"feather":4}),
            ),
            step("layer.layerMask.revealSelection", json!({"layer":repair.0})),
            step("select.deselect", json!({})),
            step("layer.select", json!({"layer":mark.0})),
            step(
                "filter.noise.addNoise",
                json!({"amount":2.8,"distribution":"gaussian","monochromatic":true,"seed":48}),
            ),
            step(
                "layer.layerStyle.editEffect",
                json!({"layer":mark.0,"index":0,"path":["opacity"],"value":75}),
            ),
        ];
        let (styled, _) = apply(&engine, steps, temp.path(), None).unwrap();
        let symbol = styled.doc.layer(mark).unwrap();
        assert_eq!(
            super::super::styles::settings(&symbol.effects.items[0])["settings"]["common"]
                ["opacity"],
            0.75
        );
        let LayerContent::Smart(smart) = &symbol.content else {
            panic!("The mark should stay editable")
        };
        assert_eq!(smart.smart_filters.len(), 1);
        assert!(styled.doc.layer(repair).unwrap().mask.is_some());
        assert_eq!(styled.history.undo_label(), Some("Design Partner edit"));
        assert_eq!(styled.history.past_len(), opening.history.past_len() + 1);
        assert!(effect_params(json!({"path":["common","opacity"],"value":75})).is_err());
    }

    #[test]
    fn transforms_placed_layers_with_existing_add_noise_in_one_undo_step() {
        let temp = Directory::new();
        let mut source = Session::new();
        source.execute("file.new", json!({"width":12,"height":8,"background":"#808080"})).unwrap();
        let source_path = temp.path().join("artwork.pcraft");
        let source_bytes = photocraft_engine::smart_cmds::encode_source(&source.active().unwrap().doc).unwrap();
        std::fs::write(&source_path, &source_bytes).unwrap();

        for place in ["file.placeLinked", "file.placeEmbedded"] {
            let mut engine = Session::new();
            engine.execute("file.new", json!({"width":64,"height":48})).unwrap();
            let placed = super::super::execute_view_command(
                &mut engine,
                place,
                json!({"path":source_path,"center":[16,12]}),
            ).unwrap();
            let layer = engine.active().unwrap().active_layer.unwrap();
            let noise = json!({"amount":24,"distribution":"gaussian","monochromatic":true,"seed":47});
            super::super::execute_view_command(&mut engine, "filter.noise.addNoise", noise.clone()).unwrap();
            let opening = engine.active().unwrap();
            let LayerContent::Smart(original) = &opening.doc.layer(layer).unwrap().content else {
                panic!("Expected a placed Smart Object");
            };
            assert_eq!(matches!(original.source, SmartSource::Linked { .. }), place == "file.placeLinked");

            let transform = json!({"layer":placed["layer"],"matrix":[1,0,0,1,18,9]});
            let (result, _) = apply(&engine, vec![step("edit.transform", transform)], temp.path(), None).unwrap();
            let LayerContent::Smart(transformed) = &result.doc.layer(layer).unwrap().content else {
                panic!("The transformed layer must remain a Smart Object");
            };
            assert_eq!(transformed.source, original.source);
            assert_eq!(transformed.smart_filters, original.smart_filters);
            assert_eq!(transformed.smart_filters[0].command, "filter.noise.addNoise");
            assert_eq!(transformed.smart_filters[0].params, noise);
            let cache = transformed.cache.as_ref().unwrap();
            assert_eq!(cache.content_bounds(), Rect::new(28, 17, 40, 25));
            assert!(cache.read_region(cache.content_bounds()).chunks_exact(4).any(|pixel| pixel != cache.pixel(28, 17)));
            assert_eq!(std::fs::read(&source_path).unwrap(), source_bytes);
            assert_eq!(result.history.undo_label(), Some("Design Partner edit"));
            assert_eq!(result.history.past_len(), opening.history.past_len() + 1);
            let before = opening.doc.clone();
            let after = result.doc.clone();
            *engine.active_mut().unwrap() = result;
            engine.execute("edit.undo", json!({})).unwrap();
            assert_eq!(engine.active().unwrap().doc, before);
            engine.execute("edit.redo", json!({})).unwrap();
            assert_eq!(engine.active().unwrap().doc, after);
        }
    }

    #[test]
    fn uses_photo_catalog_for_documents_but_leaves_file_operations_to_the_workspace() {
        let real_commands = photocraft_engine::command_specs();
        let offered = |id: &str| {
            real_commands
                .iter()
                .any(|spec| spec.id == id && supports(id, spec.params))
        };
        for id in [
            "edit.contentAwareFill",
            "select.rect",
            "layer.setProps",
            "paint.stroke",
            "type.edit",
            "edit.transform",
            "filter.blur.gaussianBlur",
            "image.adjustments.levels",
        ] {
            assert!(offered(id), "{id}");
        }
        for id in [
            "file.placeLinked",
            "file.placeEmbedded",
            "layer.smartObjects.convertToLinked",
            "edit.colorSettings",
        ] {
            assert!(!offered(id), "{id}");
        }
        assert!(validate(&[step(
            "filter.blur.gaussianBlur",
            json!({"params":{"path":"/tmp/test"}})
        )])
        .is_err());
        assert!(validate(&[step("layer.setProps", json!({"name":"Landing / hero"}))]).is_ok());
    }
}
