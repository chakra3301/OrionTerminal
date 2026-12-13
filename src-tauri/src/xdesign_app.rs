use super::*;
use parking_lot::Mutex;
use std::path::PathBuf;
use tauri::Emitter;

type PendingFiles = Mutex<Vec<PathBuf>>;

#[tauri::command]
fn xdesign_take_open_files(files: tauri::State<'_, PendingFiles>) -> Vec<PathBuf> {
    std::mem::take(&mut *files.lock())
}

pub fn run() {
    tauri::Builder::default()
        .manage(PendingFiles::default())
        .manage(quit_guard::QuitGuard::default())
        .manage(draft_recovery::Recovery::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:orion.db", database_migrations())
                .build(),
        )
        .setup(|app| {
            let dir = app.path().app_config_dir()?;
            std::fs::create_dir_all(&dir)?;
            std::env::set_var("ORION_DB_PATH", dir.join("orion.db"));
            std::env::set_var("ORION_CONTEXT_PATH", dir.join("orion-context.json"));
            cli_auth::init(app.handle())?;
            db_backup::run(app.handle());
            app_handle::set(app.handle().clone());
            #[cfg(target_os = "macos")]
            quit_guard_macos::install()?;
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                if let Err(error) = ui_bridge::start(handle).await {
                    eprintln!("[ui_bridge] failed to start: {error}");
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            xdesign_take_open_files,
            db_backup::database_backup_warning,
            draft_recovery::drafts_begin,
            draft_recovery::drafts_write,
            draft_recovery::drafts_list,
            draft_recovery::drafts_read,
            draft_recovery::drafts_discard,
            draft_recovery::drafts_export,
            quit_guard::app_quit_pending,
            quit_guard::app_quit_decide,
            fs_ops::read_file,
            fs_ops::read_file_base64,
            fs_ops::save_file_atomic,
            fs_ops::write_file_base64,
            fs_ops::analysis_work_dir,
            fs_ops::path_exists,
            fs_ops::reveal_in_os,
            ui_bridge::ui_bridge_respond,
            api_key::api_key_set,
            api_key::api_key_clear,
            api_key::api_key_status,
            api_key::github_token_set,
            api_key::github_token_clear,
            api_key::github_token_status,
            provider_keys::provider_key_set,
            provider_keys::provider_key_clear,
            provider_keys::provider_key_status,
            nous_oauth::nous_device_start,
            nous_oauth::nous_device_poll,
            nous_oauth::nous_oauth_status,
            nous_oauth::nous_oauth_clear,
            messages_chat::messages_chat_run,
            messages_chat::messages_chat_cancel,
            xdesign_fx_capabilities,
            connector_status::claude_status,
            claude_cli::claude_send,
            claude_cli::claude_cancel,
            runtime::runtime_send,
            runtime::runtime_send_reviewed,
            runtime::runtime_resume,
            runtime::runtime_steer,
            runtime::runtime_cancel,
            cli_engine::cli_status,
            cli_engine::cli_login,
            cli_auth::cli_auth_scope,
            cli_auth::cli_logout,
            cli_engine::cli_send,
            cli_engine::cli_subscription_fingerprint,
            cli_engine::cli_cancel,
            asset::asset_store_file,
            asset::asset_store_bytes,
            asset::asset_delete_file,
            asset::xdesign_snapshot_write,
            xdesign_preview::xdesign_preview_write,
            xdesign_preview::xdesign_preview_list,
            xdesign_preview::xdesign_preview_delete,
            xdesign_assets::xdesign_asset_request,
            xdesign_assets::xdesign_stock_image,
            xdesign_room::xdesign_room_open,
            xdesign_room::xdesign_room_request,
            xdesign_room::xdesign_room_image_file_request,
            xdesign_room::xdesign_room_cancel,
            xdesign_room::xdesign_room_close,
            xdesign_room::xdesign_room_key_set,
            xdesign_room::xdesign_room_key_clear,
            xdesign_room::xdesign_room_key_status,
            xdesign_image::xdesign_image_gen,
            xdesign_image::xdesign_generate_canvas_image,
            xdesign_image::xdesign_recover_canvas_image,
            xdesign_web::xdesign_fetch_url,
            xdesign_web::xdesign_save_bytes,
            xdesign_state::xdesign_state_commit,
            xdesign_archive::xdesign_project_export,
            xdesign_archive::xdesign_project_import,
            xdesign_archive::xdesign_project_clone,
            xdesign_project_imports::xdesign_project_import_control,
            xdesign_history::xdesign_state_save,
            xdesign_history::xdesign_checkpoint_create,
            xdesign_history::xdesign_checkpoint_list,
            xdesign_history::xdesign_checkpoint_delete,
            xdesign_history::xdesign_checkpoint_restore,
            xdesign_photo::xdesign_photo_open,
            xdesign_photo::xdesign_photo_color_settings,
            xdesign_photo::xdesign_photo_clipboard,
            xdesign_photo::xdesign_photo_copy_text,
            xdesign_photo::xdesign_photo_import_decision,
            xdesign_photo::xdesign_photo_font_faces,
            xdesign_photo::xdesign_photo_command,
            xdesign_photo::xdesign_photo_partner_apply,
            xdesign_photo::xdesign_photo_source_inspect,
            xdesign_photo::xdesign_storage_report,
            xdesign_photo::xdesign_storage_startup,
            xdesign_photo::xdesign_storage_schedule_compaction,
            xdesign_photo::xdesign_photo_channel_operation,
            xdesign_photo::xdesign_photo_new_documents,
            xdesign_photo::xdesign_photo_catalog,
            xdesign_photo::xdesign_photo_export,
            xdesign_photo::xdesign_photo_render,
            xdesign_photo::xdesign_photo_tile,
            xdesign_photo::xdesign_photo_layer_thumbnails,
            xdesign_photo::xdesign_photo_channel_thumbnails,
            xdesign_photo::xdesign_photo_histogram,
            xdesign_photo::xdesign_photo_auto_colors,
            xdesign_photo::xdesign_photo_sample,
            xdesign_photo::xdesign_photo_tone_pixels,
            xdesign_photo::xdesign_photo_view_preview,
            xdesign_photo::xdesign_photo_command_preview,
            xdesign_photo::xdesign_photo_magnetic_trace,
            xdesign_photo::xdesign_photo_preset_preview,
            xdesign_photo::xdesign_photo_stroke_preview,
            xdesign_photo::xdesign_photo_stroke_pixels,
            xdesign_photo::xdesign_photo_stroke_preview_pixels,
            xdesign_photo::xdesign_photo_stroke_end,
            xdesign_photo::xdesign_photo_smart_open,
            xdesign_photo::xdesign_photo_smart_apply,
            xdesign_fonts::xdesign_font_families,
            xdesign_fonts::xdesign_font_load,
        ])
        .build(tauri::generate_context!())
        .expect("build XDesign")
        .run(|app, event| match event {
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Opened { urls } => {
                let files = app.state::<PendingFiles>();
                files.lock().extend(urls.into_iter().filter_map(|url| {
                    let path = url.to_file_path().ok()?;
                    let extension = path.extension()?.to_str()?;
                    extension.eq_ignore_ascii_case("xdesign").then_some(path)
                }));
                let _ = app.emit("xdesign:open-files", ());
            }
            tauri::RunEvent::ExitRequested { api, .. } => {
                if !quit_guard::take_approval(app) {
                    api.prevent_exit();
                    quit_guard::request(app);
                }
            }
            tauri::RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::CloseRequested { api, .. },
                ..
            } if label == "main" => {
                api.prevent_close();
                quit_guard::request(app);
            }
            _ => {}
        });
}
