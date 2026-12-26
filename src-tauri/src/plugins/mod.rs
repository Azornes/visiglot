pub mod auto_build;
pub mod manager;

pub use auto_build::{auto_compile_plugins, is_cargo_available};
pub use manager::{NativePluginInfo, NativePluginManager, get_native_plugin_manager};

use abi_stable::std_types::{RBoxError, RResult, RStr, RString};

/// Runs a native C-ABI plugin call on `tokio::task::spawn_blocking`, handling plugin
/// instantiation, JSON config initialization, and `RResult` error mapping uniformly.
pub async fn run_native_plugin_task<E, CreateFn, InitFn, ExecFn>(
    plugin_id: String,
    config_json: String,
    not_found_prefix: &'static str,
    task_err_prefix: &'static str,
    create_fn: CreateFn,
    init_fn: InitFn,
    exec_fn: ExecFn,
) -> Result<String, String>
where
    E: 'static,
    CreateFn: FnOnce(&NativePluginManager, &str) -> Option<E> + Send + 'static,
    InitFn: FnOnce(&mut E, RStr<'_>) -> RResult<(), RBoxError> + Send + 'static,
    ExecFn: FnOnce(&mut E) -> Result<RResult<RString, RBoxError>, String> + Send + 'static,
{
    tokio::task::spawn_blocking(move || {
        let mgr = get_native_plugin_manager();
        let mut engine = create_fn(mgr, &plugin_id)
            .ok_or_else(|| format!("{not_found_prefix} '{plugin_id}'"))?;

        let _ = init_fn(&mut engine, RStr::from(config_json.as_str()));

        match exec_fn(&mut engine)? {
            RResult::ROk(result) => Ok(result.into_string()),
            RResult::RErr(err) => Err(err.to_string()),
        }
    })
    .await
    .map_err(|e| format!("{task_err_prefix}: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::run_native_plugin_task;
    use abi_stable::std_types::{RBoxError, RErr, ROk, RResult, RString};

    #[tokio::test]
    async fn run_native_plugin_task_maps_missing_error_and_success() {
        let missing = run_native_plugin_task::<(), _, _, _>(
            "demo_missing".to_string(),
            "{}".to_string(),
            "Nie znaleziono wtyczki",
            "Błąd zadania",
            |_, _| None,
            |_, _| ROk(()),
            |_| Ok(ROk(RString::from("ok"))),
        )
        .await
        .unwrap_err();
        assert_eq!(missing, "Nie znaleziono wtyczki 'demo_missing'");

        let plugin_err = run_native_plugin_task(
            "demo_err".to_string(),
            r#"{"k":1}"#.to_string(),
            "Nie znaleziono wtyczki",
            "Błąd zadania",
            |_, _| Some(String::new()),
            |state, cfg| {
                *state = cfg.as_str().to_string();
                ROk(())
            },
            |state| {
                assert_eq!(state, r#"{"k":1}"#);
                Ok(RResult::RErr(RBoxError::new(std::io::Error::other("boom"))))
            },
        )
        .await
        .unwrap_err();
        assert!(plugin_err.contains("boom"));

        let ok = run_native_plugin_task(
            "demo_ok".to_string(),
            r#"{"v":2}"#.to_string(),
            "Nie znaleziono wtyczki",
            "Błąd zadania",
            |_, _| Some(String::new()),
            |state, cfg| {
                *state = cfg.as_str().to_string();
                ROk(())
            },
            |state| Ok(ROk(RString::from(format!("got:{state}")))),
        )
        .await
        .unwrap();
        assert_eq!(ok, r#"got:{"v":2}"#);
        let _ = RErr::<(), RBoxError>;
    }
}
