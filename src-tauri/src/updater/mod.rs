//! Application auto-updater powered by Velopack (Windows) with delta `.nupkg` packages,
//! silent background checking, progress events, update channels (`stable`/`beta`),
//! "Later" dismissal persistence, and a native Win32 animated splash window on apply.
//!
//! On non-Windows platforms (or when a Windows binary was not installed via Velopack Setup.exe),
//! the manager gracefully falls back to `tauri-plugin-updater` if `VISIGLOT_UPDATER_PUBKEY` is
//! configured, or reports `not_installed` / `unconfigured` without panicking.

pub mod splash;

use std::sync::{Arc, Mutex, OnceLock, PoisonError};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::config::SettingsManager;
use crate::{cli, portable, speech};

pub const REPO_URL: &str = "https://github.com/Azornes/visiglot";
pub const PACK_ID: &str = "Visiglot";
pub const APP_ID: &str = "velopack.Visiglot";
pub const PORTABLE_APP_ID: &str = "velopack.Visiglot.portable";
pub const FAKE_UPDATE_VERSION: &str = "9.9.9-fake";
/// Hidden HTML comment placed in GitHub release notes to flag a critical/security update.
pub const IMPORTANT_MARK: &str = "<!-- visiglot: important -->";
pub const DEFAULT_FALLBACK_ENDPOINT: &str =
    "https://github.com/Azornes/visiglot/releases/latest/download/latest.json";
pub const UPDATE_EVENT_NAME: &str = "app-update-state";

const INITIAL_CHECK_DELAY: Duration = Duration::from_secs(30);
const PERIODIC_CHECK_INTERVAL: Duration = Duration::from_secs(2 * 3600);
const CHECK_TIMEOUT: Duration = Duration::from_secs(20);
const RATE_LIMIT_WAIT: Duration = Duration::from_secs(15 * 60);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum UpdatePhase {
    NotInstalled,
    Idle,
    Checking,
    UpToDate,
    Available,
    Downloading,
    Preparing,
    Ready,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppUpdateState {
    pub phase: UpdatePhase,
    /// `"velopack"` on Windows Velopack installs, `"tauri"` on fallback updater builds, or `"none"`.
    pub engine: String,
    pub installed: bool,
    pub is_portable: bool,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub release_notes: Option<String>,
    pub date: Option<String>,
    /// Download percentage `0..=100` while `phase == Downloading`.
    pub progress: Option<u8>,
    pub channel: String,
    pub endpoint: String,
    pub error: Option<String>,
    pub dismissed_version: Option<String>,
    #[serde(default)]
    pub important: bool,
}

/// Legacy-compatible response returned by `check_app_update`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppUpdateInfo {
    /// One of `"unconfigured"`, `"up_to_date"`, `"available"` (kept compatible with existing E2E contracts).
    pub status: String,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub release_notes: Option<String>,
    pub date: Option<String>,
    pub endpoint: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub engine: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub phase: Option<UpdatePhase>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub installed: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_portable: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub progress: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub channel: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub important: Option<bool>,
}

impl AppUpdateInfo {
    pub fn from_state(st: &AppUpdateState) -> Self {
        let status = match st.phase {
            UpdatePhase::Available
            | UpdatePhase::Downloading
            | UpdatePhase::Preparing
            | UpdatePhase::Ready => "available",
            UpdatePhase::UpToDate => "up_to_date",
            UpdatePhase::NotInstalled
            | UpdatePhase::Idle
            | UpdatePhase::Checking
            | UpdatePhase::Failed => "unconfigured",
        };
        Self {
            status: status.to_string(),
            current_version: st.current_version.clone(),
            latest_version: st.latest_version.clone(),
            release_notes: st.release_notes.clone(),
            date: st.date.clone(),
            endpoint: st.endpoint.clone(),
            engine: Some(st.engine.clone()),
            phase: Some(st.phase.clone()),
            installed: Some(st.installed),
            is_portable: Some(st.is_portable),
            progress: st.progress,
            channel: Some(st.channel.clone()),
            important: Some(st.important),
        }
    }
}

static STATE: OnceLock<Mutex<AppUpdateState>> = OnceLock::new();
static RATE_LIMITED_AT: Mutex<Option<Instant>> = Mutex::new(None);
static LAST_API_RELEASES: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());
static CHECK_IN_PROGRESS: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static BG_LOOP_STARTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[cfg(windows)]
#[derive(Clone)]
struct CachedUpdateInfo {
    channel: String,
    info: velopack::UpdateInfo,
}

#[cfg(windows)]
static PENDING_INFO: Mutex<Option<CachedUpdateInfo>> = Mutex::new(None);
#[cfg(windows)]
static AVAILABLE_INFO: Mutex<Option<CachedUpdateInfo>> = Mutex::new(None);

#[cfg(windows)]
fn normalize_channel(channel: &str) -> String {
    if channel.trim().eq_ignore_ascii_case("beta") {
        "beta".to_string()
    } else {
        "stable".to_string()
    }
}

#[cfg(windows)]
fn invalidate_cached_info_for_channel(channel: &str) {
    let norm = normalize_channel(channel);
    {
        let mut avail = AVAILABLE_INFO.lock().unwrap_or_else(PoisonError::into_inner);
        if avail.as_ref().is_some_and(|c| c.channel != norm) {
            *avail = None;
        }
    }
    {
        let mut pend = PENDING_INFO.lock().unwrap_or_else(PoisonError::into_inner);
        if pend.as_ref().is_some_and(|c| c.channel != norm) {
            *pend = None;
        }
    }
}

fn state_cell() -> &'static Mutex<AppUpdateState> {
    STATE.get_or_init(|| {
        let current_version = env!("CARGO_PKG_VERSION").to_string();
        let choices = read_startup_choices();
        let startup_channel = choices.update_channel.clone();
        let startup_dismissed = choices.dismissed_update_version.clone();
        #[cfg(windows)]
        let (engine, installed, is_portable, phase, pending_ver) = {
            match make_velopack_manager(&startup_channel) {
                Some(um) => {
                    let portable_flag = um.get_is_portable() || portable::is_portable();
                    if let Some(pending) = waiting_update(&um, &startup_channel, &current_version) {
                        log::info!("[Updater] Pending Velopack update found: {}", pending.Version);
                        (
                            "velopack".to_string(),
                            true,
                            portable_flag,
                            UpdatePhase::Ready,
                            Some(pending.Version),
                        )
                    } else {
                        (
                            "velopack".to_string(),
                            true,
                            portable_flag,
                            UpdatePhase::Idle,
                            None,
                        )
                    }
                }
                None => {
                    let has_fallback = resolve_updater_pubkey().is_some();
                    (
                        if has_fallback {
                            "tauri".to_string()
                        } else {
                            "velopack".to_string()
                        },
                        false,
                        portable::is_portable(),
                        UpdatePhase::NotInstalled,
                        None,
                    )
                }
            }
        };
        #[cfg(not(windows))]
        let (engine, installed, is_portable, phase, pending_ver) = {
            let has_fallback = resolve_updater_pubkey().is_some();
            (
                if has_fallback {
                    "tauri".to_string()
                } else {
                    "none".to_string()
                },
                has_fallback,
                portable::is_portable(),
                if has_fallback {
                    UpdatePhase::Idle
                } else {
                    UpdatePhase::NotInstalled
                },
                None,
            )
        };

        Mutex::new(AppUpdateState {
            phase,
            engine,
            installed,
            is_portable,
            current_version,
            latest_version: pending_ver,
            release_notes: None,
            date: None,
            progress: None,
            channel: startup_channel,
            endpoint: REPO_URL.to_string(),
            error: None,
            dismissed_version: startup_dismissed,
            important: false,
        })
    })
}

pub fn get_state() -> AppUpdateState {
    state_cell()
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .clone()
}

fn set_state(app: Option<&AppHandle>, mut next: AppUpdateState) {
    if next.phase != UpdatePhase::Downloading {
        next.progress = None;
    }
    if next.phase != UpdatePhase::Failed {
        next.error = None;
    }
    {
        let mut guard = state_cell().lock().unwrap_or_else(PoisonError::into_inner);
        *guard = next.clone();
    }
    if let Some(app_handle) = app {
        let _ = app_handle.emit(UPDATE_EVENT_NAME, &next);
    }
}

fn update_state(app: Option<&AppHandle>, f: impl FnOnce(&mut AppUpdateState)) -> AppUpdateState {
    let snapshot = {
        let mut guard = state_cell().lock().unwrap_or_else(PoisonError::into_inner);
        f(&mut guard);
        if guard.phase != UpdatePhase::Downloading {
            guard.progress = None;
        }
        if guard.phase != UpdatePhase::Failed {
            guard.error = None;
        }
        guard.clone()
    };
    if let Some(app_handle) = app {
        let _ = app_handle.emit(UPDATE_EVENT_NAME, &snapshot);
    }
    snapshot
}

/// Returns `true` when `version` carries a SemVer pre-release tag (e.g. `3.2.0-beta.1`).
/// Build metadata after `+` does not count.
pub fn is_prerelease(version: &str) -> bool {
    version
        .trim()
        .trim_start_matches(['v', 'V'])
        .split('+')
        .next()
        .unwrap_or("")
        .contains('-')
}

/// Returns `true` when the selected channel (or running prerelease build) accepts prerelease updates.
pub fn channel_accepts_prerelease(channel: &str, current_version: &str) -> bool {
    channel.trim().eq_ignore_ascii_case("beta") || is_prerelease(current_version)
}

/// Returns `true` when `candidate_version` is allowed on `channel` for a build at `current_version`.
pub fn channel_accepts_version(
    channel: &str,
    current_version: &str,
    candidate_version: &str,
) -> bool {
    channel_accepts_prerelease(channel, current_version) || !is_prerelease(candidate_version)
}

/// Validates a GitHub release tag (`vMAJOR.MINOR.PATCH[-pre][+build]`) per SemVer 2.0.0.
pub fn parse_release_version(tag: &str) -> Option<&str> {
    let ver = tag.strip_prefix('v')?;
    let (without_build, build) = match ver.split_once('+') {
        Some((s, b)) => (s, Some(b)),
        None => (ver, None),
    };
    let (core, pre) = match without_build.split_once('-') {
        Some((s, p)) => (s, Some(p)),
        None => (without_build, None),
    };
    let mut core_it = core.split('.');
    let major = core_it.next()?;
    let minor = core_it.next()?;
    let patch = core_it.next()?;
    if core_it.next().is_some() {
        return None;
    }
    let is_valid_core_num = |s: &str| {
        !s.is_empty()
            && s.bytes().all(|b| b.is_ascii_digit())
            && (s.len() == 1 || !s.starts_with('0'))
    };
    if !is_valid_core_num(major) || !is_valid_core_num(minor) || !is_valid_core_num(patch) {
        return None;
    }
    let valid_ids = |part: &str, prerelease: bool| {
        !part.is_empty()
            && part.split('.').all(|id| {
                let leading_zero = id.len() > 1
                    && id.starts_with('0')
                    && id.bytes().all(|b| b.is_ascii_digit());
                !id.is_empty()
                    && !(prerelease && leading_zero)
                    && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
            })
    };
    if pre.is_some_and(|p| !valid_ids(p, true)) || build.is_some_and(|b| !valid_ids(b, false)) {
        return None;
    }
    Some(ver)
}

/// Extracts valid release tags from a GitHub `releases.atom` feed.
/// Inspects only each `<entry>` header before `<content>` so links inside release notes are ignored.
pub fn atom_release_tags<'a>(repo: &str, atom: &'a str) -> Vec<&'a str> {
    let prefix = format!("{}/releases/tag/", repo.trim_end_matches('/'));
    let mut tags = Vec::new();
    for entry in atom.split("<entry>").skip(1) {
        let Some((entry, _)) = entry.split_once("</entry>") else {
            continue;
        };
        let header = entry.split("<content").next().unwrap_or_default();
        for link in header.split("<link ").skip(1) {
            let Some((link, _)) = link.split_once('>') else {
                continue;
            };
            let Some((_, href)) = link.split_once("href=") else {
                continue;
            };
            let Some(quote @ ('"' | '\'')) = href.chars().next() else {
                continue;
            };
            let Some((url, _)) = href[1..].split_once(quote) else {
                continue;
            };
            if let Some(tag) = url
                .strip_prefix(&prefix)
                .filter(|t| parse_release_version(t).is_some())
            {
                if !tags.contains(&tag) {
                    tags.push(tag);
                }
                break;
            }
        }
    }
    tags
}

/// Returns `true` for a safe single-segment `.nupkg` filename matching the release tag and pack ID.
pub fn is_valid_nupkg_asset(tag: &str, version: &str, package_id: &str, file_name: &str) -> bool {
    tag.strip_prefix('v') == Some(version)
        && package_id.eq_ignore_ascii_case(PACK_ID)
        && file_name.ends_with(".nupkg")
        && !file_name.contains(['/', '\\', ':'])
        && !file_name.contains("..")
}

/// Chooses release tags from GitHub REST API JSON, falling back to the public `releases.atom`
/// feed when the API is rate-limited or returns an empty list (e.g. shared NAT IPs).
pub fn select_release_tags(
    repo: &str,
    accept_prerelease: bool,
    api_result: Result<Vec<serde_json::Value>, String>,
    read_atom: impl FnOnce(&str) -> Result<String, String>,
) -> Result<Vec<String>, String> {
    let raw_tags = match api_result {
        Ok(list) if !list.is_empty() => {
            let mut tags = Vec::new();
            for item in list {
                if item["draft"] == true {
                    continue;
                }
                if !accept_prerelease && item["prerelease"] == true {
                    continue;
                }
                let tag = item["tag_name"]
                    .as_str()
                    .ok_or_else(|| "Unreadable GitHub release feed (missing tag_name).".to_string())?;
                tags.push(tag.to_string());
            }
            tags
        }
        Err(err) if !is_rate_limit_error(&err) => return Err(err),
        api_outcome => {
            let limit_err = api_outcome.err();
            let atom_url = format!("{}/releases.atom", repo.trim_end_matches('/'));
            log::info!(
                "[Updater] GitHub API {}. Falling back to {atom_url}",
                if limit_err.is_some() {
                    "rate limited"
                } else {
                    "returned no releases"
                }
            );
            let atom = match read_atom(&atom_url) {
                Ok(text) => text,
                Err(atom_err) => {
                    log::warn!("[Updater] Failed to read {atom_url}: {atom_err}");
                    return Err(limit_err
                        .unwrap_or_else(|| "Could not read GitHub releases feed.".to_string()));
                }
            };
            let tags = atom_release_tags(repo, &atom);
            if tags.is_empty() {
                return Err(limit_err
                    .unwrap_or_else(|| "Could not read GitHub releases feed.".to_string()));
            }
            tags.into_iter().map(str::to_string).collect()
        }
    };

    let accepted = raw_tags
        .into_iter()
        .filter(|tag| {
            let Some(version) = parse_release_version(tag) else {
                return false;
            };
            accept_prerelease || !is_prerelease(version)
        })
        .collect();
    Ok(accepted)
}

/// Fetches the newest matching release manifest first so a broken newest manifest surfaces as an
/// error instead of looking "up to date". Missing intermediate manifests only disable deltas.
pub fn select_release_assets<A>(
    repo: &str,
    channel: &str,
    current_version: &str,
    mut tags: Vec<String>,
    fetch_manifest: impl Fn(&str) -> Result<Vec<A>, String>,
    is_full: impl Fn(&A) -> bool,
    is_delta: impl Fn(&A) -> bool,
) -> Result<Vec<A>, String> {
    tags.retain(|t| is_version_newer(t, current_version));
    let Some(latest) = tags
        .iter()
        .reduce(|a, b| if is_version_newer(b, a) { b } else { a })
        .cloned()
    else {
        return Ok(Vec::new());
    };

    let base = repo.trim_end_matches('/');
    let manifest_url = |tag: &str| format!("{base}/releases/download/{tag}/releases.{channel}.json");

    let mut assets = fetch_manifest(&manifest_url(&latest)).map_err(|e| {
        log::warn!("[Updater] Cannot read manifest for {latest} ({channel}): {e}");
        format!("Could not read release manifest for {latest}: {e}")
    })?;
    if !assets.iter().any(&is_full) {
        return Err(format!(
            "Release manifest for {latest} ({channel}) contains no Full package."
        ));
    }

    if assets.iter().any(&is_delta) {
        for tag in tags.iter().filter(|t| **t != latest) {
            match fetch_manifest(&manifest_url(tag)) {
                Ok(more) => assets.extend(more),
                Err(e) => {
                    log::info!(
                        "[Updater] Missing {tag} in delta chain; falling back to full package: {e}"
                    );
                    assets.retain(&is_full);
                    break;
                }
            }
        }
    }
    Ok(assets)
}

/// Chooses delta packages only when their combined download size is strictly smaller than the full package.
pub fn deltas_are_the_smaller_download(deltas: &[u64], full: u64) -> bool {
    if full == 0 || deltas.is_empty() {
        return false;
    }
    let sum = deltas
        .iter()
        .fold(0u64, |acc, size| acc.saturating_add(*size));
    sum < full
}

#[cfg(windows)]
const PREPARING_SENTINEL: i16 = velopack::PROGRESS_PREPARING;
#[cfg(not(windows))]
const PREPARING_SENTINEL: i16 = -1;

/// Maps a Velopack download callback percentage (`0..=99`, `100`, or `PROGRESS_PREPARING`) to UI phase and percent.
pub fn progress_phase_and_pct(raw_pct: i16) -> (UpdatePhase, Option<u8>) {
    if raw_pct == PREPARING_SENTINEL || !(0..100).contains(&raw_pct) {
        (UpdatePhase::Preparing, None)
    } else {
        (UpdatePhase::Downloading, Some(raw_pct.clamp(0, 99) as u8))
    }
}

/// Lightweight SemVer 2.0.0 comparator returning `true` when `candidate` is strictly newer than `current`.
pub fn is_version_newer(candidate: &str, current: &str) -> bool {
    #[derive(Debug, PartialEq, Eq)]
    struct Parsed<'a> {
        core: [u64; 3],
        pre: Vec<&'a str>,
    }

    fn parse(raw: &str) -> Option<Parsed<'_>> {
        let stripped = raw
            .trim()
            .trim_start_matches(['v', 'V'])
            .split('+')
            .next()?;
        if stripped.is_empty() {
            return None;
        }
        let (core_s, pre_s) = match stripped.split_once('-') {
            Some((c, p)) => (c, Some(p)),
            None => (stripped, None),
        };
        let mut core_it = core_s.split('.');
        let major = core_it.next()?.parse::<u64>().ok()?;
        let minor = core_it.next().unwrap_or("0").parse::<u64>().ok()?;
        let patch = core_it.next().unwrap_or("0").parse::<u64>().ok()?;
        if core_it.next().is_some() {
            return None;
        }
        let pre = match pre_s {
            Some(p) => {
                if p.is_empty() {
                    return None;
                }
                let parts: Vec<&str> = p.split('.').collect();
                if parts.iter().any(|s| s.is_empty()) {
                    return None;
                }
                parts
            }
            None => Vec::new(),
        };
        Some(Parsed {
            core: [major, minor, patch],
            pre,
        })
    }

    let (Some(a), Some(b)) = (parse(candidate), parse(current)) else {
        return false;
    };
    if a.core != b.core {
        return a.core > b.core;
    }
    match (a.pre.is_empty(), b.pre.is_empty()) {
        (true, true) => false,
        (true, false) => true,
        (false, true) => false,
        (false, false) => {
            for (pa, pb) in a.pre.iter().zip(b.pre.iter()) {
                if pa == pb {
                    continue;
                }
                match (pa.parse::<u64>(), pb.parse::<u64>()) {
                    (Ok(na), Ok(nb)) => return na > nb,
                    (Ok(_), Err(_)) => return false,
                    (Err(_), Ok(_)) => return true,
                    (Err(_), Err(_)) => return pa > pb,
                }
            }
            a.pre.len() > b.pre.len()
        }
    }
}

/// Decides whether startup may auto-apply a waiting Velopack update.
///
/// Never auto-apply during headless CLI calls, STT worker launches, minimized autostart,
/// splash window launches, when the user explicitly clicked "Later" for the exact waiting version,
/// or when the waiting package on disk does not match the active update channel.
pub fn should_auto_apply_at_start(
    args: &[String],
    pending_version: Option<&str>,
    dismissed_version: Option<&str>,
    channel: &str,
    current_version: &str,
) -> bool {
    if splash::is_splash_process(args)
        || cli::is_headless_request(args)
        || args
            .iter()
            .any(|a| a == speech::transcribe_worker::WORKER_FLAG || a == "--minimized")
    {
        return false;
    }
    if let Some(pending) = pending_version.map(str::trim).filter(|s| !s.is_empty()) {
        if !channel_accepts_version(channel, current_version, pending) {
            return false;
        }
        if let Some(dismissed) = dismissed_version.map(str::trim).filter(|s| !s.is_empty())
            && pending == dismissed
        {
            return false;
        }
    }
    true
}

/// Returns distinct Windows taskbar `AppUserModelID` values so portable windows do not group
/// under an installed copy's pinned shortcut.
pub fn app_user_model_id(is_portable: bool) -> &'static str {
    if is_portable {
        PORTABLE_APP_ID
    } else {
        APP_ID
    }
}

/// Returns `true` when any release strictly newer than `current` and up to `target`
/// carries [`IMPORTANT_MARK`] in its release notes (handles skipped intermediate versions).
pub fn any_release_important(releases: &[(String, String)], current: &str, target: &str) -> bool {
    releases.iter().any(|(tag, notes)| {
        notes.contains(IMPORTANT_MARK)
            && is_version_newer(tag, current)
            && !is_version_newer(tag, target)
    })
}

fn is_update_important(current_version: &str, target_version: &str, notes: Option<&str>) -> bool {
    if notes.is_some_and(|n| n.contains(IMPORTANT_MARK)) {
        return true;
    }
    let cached = LAST_API_RELEASES
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    any_release_important(&cached, current_version, target_version)
}

fn fake_update_is_important() -> bool {
    std::env::var("VISIGLOT_FAKE_UPDATE")
        .is_ok_and(|v| v.trim().eq_ignore_ascii_case("important"))
}

pub fn fake_update_enabled() -> bool {
    std::env::var("VISIGLOT_FAKE_UPDATE").is_ok_and(|v| {
        matches!(
            v.trim().to_ascii_lowercase().as_str(),
            "1" | "true" | "yes" | "important"
        )
    })
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct StartupUpdateChoices {
    pub dismissed_update_version: Option<String>,
    pub update_channel: String,
    pub autostart_enabled: bool,
    pub start_minimized: bool,
}

pub fn parse_update_choices_json(raw: &str) -> StartupUpdateChoices {
    let Ok(val) = serde_json::from_str::<serde_json::Value>(raw) else {
        return StartupUpdateChoices {
            dismissed_update_version: None,
            update_channel: "stable".to_string(),
            autostart_enabled: false,
            start_minimized: false,
        };
    };
    let ui = val.get("ui");
    let dismissed = ui
        .and_then(|u| u.get("dismissed_update_version"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let channel = ui
        .and_then(|u| u.get("update_channel"))
        .and_then(|v| v.as_str())
        .map(|s| {
            if s.trim().eq_ignore_ascii_case("beta") {
                "beta".to_string()
            } else {
                "stable".to_string()
            }
        })
        .unwrap_or_else(|| "stable".to_string());
    let autostart_enabled = ui
        .and_then(|u| u.get("autostart_enabled"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let start_minimized = ui
        .and_then(|u| u.get("start_minimized"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    StartupUpdateChoices {
        dismissed_update_version: dismissed,
        update_channel: channel,
        autostart_enabled,
        start_minimized,
    }
}

fn read_startup_choices() -> StartupUpdateChoices {
    let mut candidates = Vec::new();
    const CONFIG_FILENAMES: &[&str] = &["visiglot_config.json", "ocr_subtitle_config.json"];
    if let Some(p) = portable::data_dir() {
        for name in CONFIG_FILENAMES {
            candidates.push(p.join(name));
        }
    }
    if let Some(cfg) = dirs::config_dir() {
        for name in CONFIG_FILENAMES {
            candidates.push(cfg.join("com.azornes.visiglot").join(name));
        }
    }
    if let Some(data) = dirs::data_dir() {
        for name in CONFIG_FILENAMES {
            candidates.push(data.join("com.azornes.visiglot").join(name));
        }
    }
    for path in candidates {
        if let Ok(raw) = std::fs::read_to_string(&path) {
            return parse_update_choices_json(&raw);
        }
    }
    StartupUpdateChoices {
        dismissed_update_version: None,
        update_channel: "stable".to_string(),
        autostart_enabled: false,
        start_minimized: false,
    }
}

pub fn is_rate_limit_error(msg: &str) -> bool {
    let lower = msg.to_ascii_lowercase();
    lower.contains("rate limit") || lower.contains("429") || lower.contains("403")
}

pub fn rate_limit_remaining(recorded_at: Option<Instant>, now: Instant) -> Option<Duration> {
    let at = recorded_at?;
    let elapsed = now.saturating_duration_since(at);
    RATE_LIMIT_WAIT.checked_sub(elapsed).filter(|d| !d.is_zero())
}

fn within_timeout<T: Send + 'static>(
    timeout: Duration,
    f: impl FnOnce() -> T + Send + 'static,
) -> Option<T> {
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::Builder::new()
        .name("visiglot-update-check".into())
        .spawn(move || {
            let _ = tx.send(f());
        })
        .ok()?;
    rx.recv_timeout(timeout).ok()
}

fn resolve_updater_pubkey() -> Option<String> {
    let env_key = std::env::var("VISIGLOT_UPDATER_PUBKEY").ok();
    let compiled_key = option_env!("VISIGLOT_UPDATER_PUBKEY").map(str::to_string);
    env_key
        .or(compiled_key)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn resolve_fallback_endpoint() -> String {
    std::env::var("VISIGLOT_UPDATER_ENDPOINT")
        .ok()
        .or_else(|| option_env!("VISIGLOT_UPDATER_ENDPOINT").map(str::to_string))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_FALLBACK_ENDPOINT.to_string())
}

#[cfg(windows)]
struct ChannelSource {
    accept_prerelease: bool,
}

#[cfg(windows)]
impl ChannelSource {
    fn fetch_api_releases() -> Result<Vec<serde_json::Value>, String> {
        let api_url = format!(
            "https://api.github.com/repos/{}/releases?per_page=10&page=1",
            REPO_URL
                .trim_end_matches('/')
                .strip_prefix("https://github.com/")
                .unwrap_or("Azornes/visiglot")
        );
        let options = velopack::HttpOptions {
            Headers: vec![velopack::HttpHeader {
                Name: "Accept".to_string(),
                Value: "application/vnd.github.v3+json".to_string(),
            }],
            TimeoutMilliseconds: CHECK_TIMEOUT.as_millis() as u64,
        };
        let body = velopack::download::download_url_as_string(&api_url, Some(&options))
            .map_err(|e| e.to_string())?;
        let parsed = serde_json::from_str::<Vec<serde_json::Value>>(&body)
            .map_err(|e| e.to_string())?;
        let summaries: Vec<(String, String)> = parsed
            .iter()
            .filter(|r| r["draft"] != true)
            .filter_map(|r| {
                Some((
                    r["tag_name"].as_str()?.to_string(),
                    r["body"].as_str().unwrap_or("").to_string(),
                ))
            })
            .collect();
        *LAST_API_RELEASES
            .lock()
            .unwrap_or_else(PoisonError::into_inner) = summaries;
        Ok(parsed)
    }

    fn read_public(url: &str) -> Result<String, String> {
        let options = velopack::HttpOptions {
            Headers: vec![],
            TimeoutMilliseconds: CHECK_TIMEOUT.as_millis() as u64,
        };
        velopack::download::download_url_as_string(url, Some(&options)).map_err(|e| e.to_string())
    }
}

#[cfg(windows)]
impl velopack::sources::UpdateSource for ChannelSource {
    fn get_release_feed(
        &self,
        channel: &str,
        app: &velopack::bundle::Manifest,
        _staged_user_id: &str,
    ) -> Result<velopack::VelopackAssetFeed, velopack::Error> {
        let tags = select_release_tags(
            REPO_URL,
            self.accept_prerelease,
            Self::fetch_api_releases(),
            Self::read_public,
        )
        .map_err(velopack::Error::Other)?;

        let current_ver = app.version.to_string();
        let assets = select_release_assets(
            REPO_URL,
            channel,
            &current_ver,
            tags,
            |url| {
                let tag = url
                    .rsplit('/')
                    .nth(1)
                    .unwrap_or_default();
                let json = Self::read_public(url)?;
                let mut feed: velopack::VelopackAssetFeed =
                    serde_json::from_str(&json).map_err(|e| e.to_string())?;
                feed.Assets
                    .retain(|a| is_valid_nupkg_asset(tag, &a.Version, &a.PackageId, &a.FileName));
                Ok(feed.Assets)
            },
            |a| a.Type.eq_ignore_ascii_case("Full"),
            |a| a.Type.eq_ignore_ascii_case("Delta"),
        )
        .map_err(velopack::Error::Other)?;

        Ok(velopack::VelopackAssetFeed { Assets: assets })
    }

    fn download_release_entry(
        &self,
        asset: &velopack::VelopackAsset,
        local_file: &std::path::Path,
        progress_sender: Option<std::sync::mpsc::Sender<i16>>,
    ) -> Result<(), velopack::Error> {
        let tag = format!("v{}", asset.Version);
        if !is_valid_nupkg_asset(&tag, &asset.Version, &asset.PackageId, &asset.FileName) {
            return Err(velopack::Error::Other(format!(
                "Refusing to download invalid update asset '{}'",
                asset.FileName
            )));
        }
        let url = format!("{REPO_URL}/releases/download/{tag}/{}", asset.FileName);
        velopack::download::download_url_to_file(&url, local_file, None, |pct| {
            if let Some(tx) = &progress_sender {
                let _ = tx.send(pct);
            }
        })
    }
}

#[cfg(windows)]
fn make_velopack_manager(channel: &str) -> Option<velopack::UpdateManager> {
    let accept_prerelease = channel_accepts_prerelease(channel, env!("CARGO_PKG_VERSION"));
    velopack::UpdateManager::new(ChannelSource { accept_prerelease }, None, None).ok()
}

/// Returns the downloaded update waiting on disk only if it belongs to `channel`.
#[cfg(windows)]
fn waiting_update(
    um: &velopack::UpdateManager,
    channel: &str,
    current_version: &str,
) -> Option<velopack::VelopackAsset> {
    um.get_update_pending_restart()
        .filter(|asset| channel_accepts_version(channel, current_version, &asset.Version))
}

#[cfg(windows)]
fn set_process_app_user_model_id(id: &str) {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    let wide: Vec<u16> = OsStr::new(id)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    unsafe {
        let _ = windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID(
            windows::core::PCWSTR(wide.as_ptr()),
        );
    }
}

/// Refreshes autostart registration after Velopack install/update when the user already opted in.
#[cfg(windows)]
fn after_install_or_update() {
    let choices = read_startup_choices();
    if choices.autostart_enabled {
        crate::autostart::apply_autostart(true, choices.start_minimized);
    }
}

/// Removes Windows startup entries and best-effort splash temp artifacts before Velopack uninstall.
#[cfg(windows)]
fn before_uninstall() {
    crate::autostart::apply_autostart(false, false);
    let splash_dir = std::env::temp_dir().join("visiglot-update");
    if splash_dir.exists() {
        let _ = std::fs::remove_dir_all(&splash_dir);
    }
}

/// Runs Velopack install/update/uninstall hooks as early as possible in `main()`.
/// Must NOT be called when `--update-splash` is present.
pub fn startup_hooks() {
    #[cfg(windows)]
    {
        let args: Vec<String> = std::env::args().collect();
        if splash::is_splash_process(&args) {
            return;
        }
        portable::init();
        let current_version = env!("CARGO_PKG_VERSION");
        let choices = read_startup_choices();
        let um = make_velopack_manager(&choices.update_channel);
        let is_portable = portable::is_portable() || um.as_ref().is_some_and(|m| m.get_is_portable());
        if is_portable || um.is_some() {
            set_process_app_user_model_id(app_user_model_id(is_portable));
        }

        let pending_ver = um.and_then(|m| m.get_update_pending_restart().map(|a| a.Version));
        let auto_apply = should_auto_apply_at_start(
            &args,
            pending_ver.as_deref(),
            choices.dismissed_update_version.as_deref(),
            &choices.update_channel,
            current_version,
        );
        velopack::VelopackApp::build()
            .set_auto_apply_on_startup(auto_apply)
            .on_after_install_fast_callback(|_| after_install_or_update())
            .on_after_update_fast_callback(|_| after_install_or_update())
            .on_before_uninstall_fast_callback(|_| before_uninstall())
            .run();
    }
}

fn run_fake_download(app: &AppHandle, channel: &str, dismissed: Option<&str>) -> AppUpdateState {
    let ver = FAKE_UPDATE_VERSION.to_string();
    let important = fake_update_is_important();
    let engine = if cfg!(windows) { "velopack" } else { "tauri" };
    for pct in (0..=100u8).step_by(10) {
        update_state(Some(app), |st| {
            st.engine = engine.to_string();
            st.installed = true;
            st.is_portable = portable::is_portable();
            st.phase = UpdatePhase::Downloading;
            st.latest_version = Some(ver.clone());
            st.release_notes = Some("Simulated update for UI verification.".to_string());
            st.progress = Some(pct.min(99));
            st.channel = channel.to_string();
            st.dismissed_version = dismissed.map(str::to_string);
            st.important = important;
        });
        std::thread::sleep(Duration::from_millis(120));
    }
    update_state(Some(app), |st| {
        st.phase = UpdatePhase::Preparing;
        st.latest_version = Some(ver.clone());
        st.important = important;
    });
    std::thread::sleep(Duration::from_millis(800));
    update_state(Some(app), |st| {
        st.phase = UpdatePhase::Ready;
        st.latest_version = Some(ver.clone());
        st.progress = None;
        st.important = important;
    })
}

fn run_fake_check(
    app: &AppHandle,
    channel: &str,
    auto_download: bool,
    dismissed: Option<&str>,
) -> AppUpdateState {
    let ver = FAKE_UPDATE_VERSION.to_string();
    let important = fake_update_is_important();
    let engine = if cfg!(windows) { "velopack" } else { "tauri" };
    update_state(Some(app), |st| {
        st.engine = engine.to_string();
        st.installed = true;
        st.is_portable = portable::is_portable();
        st.phase = UpdatePhase::Checking;
        st.channel = channel.to_string();
        st.dismissed_version = dismissed.map(str::to_string);
        st.important = false;
    });
    std::thread::sleep(Duration::from_millis(700));
    if !auto_download {
        return update_state(Some(app), |st| {
            st.phase = UpdatePhase::Available;
            st.latest_version = Some(ver);
            st.release_notes = Some("Simulated update for UI verification.".to_string());
            st.important = important;
        });
    }
    run_fake_download(app, channel, dismissed)
}

fn read_settings_snapshot(settings_manager: Option<&Arc<SettingsManager>>) -> (bool, bool, bool, String, Option<String>) {
    if let Some(sm) = settings_manager {
        let ui = sm.get().ui;
        let dismissed = (!ui.dismissed_update_version.trim().is_empty())
            .then(|| ui.dismissed_update_version.trim().to_string());
        let channel = if ui.update_channel.trim().eq_ignore_ascii_case("beta") {
            "beta".to_string()
        } else {
            "stable".to_string()
        };
        return (
            ui.offline_mode,
            ui.auto_check_updates,
            ui.auto_download_updates,
            channel,
            dismissed,
        );
    }
    let choices = read_startup_choices();
    (
        false,
        true,
        true,
        choices.update_channel,
        choices.dismissed_update_version,
    )
}

/// Starts the quiet background updater loop (30s initial delay, then every 2 hours).
pub fn start_background_checker(app: AppHandle, settings_manager: Arc<SettingsManager>) {
    if std::env::var("VISIGLOT_DISABLE_UPDATER")
        .is_ok_and(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
    {
        return;
    }
    if BG_LOOP_STARTED.swap(true, std::sync::atomic::Ordering::AcqRel) {
        return;
    }

    // Hydrate initial channel & dismissal info immediately so frontend gets accurate state on mount
    let (_offline, _auto_check, _auto_dl, channel, dismissed) =
        read_settings_snapshot(Some(&settings_manager));
    let _ = update_state(Some(&app), |st| {
        st.channel = channel;
        st.dismissed_version = dismissed;
    });

    let _ = std::thread::Builder::new()
        .name("visiglot-update-scheduler".into())
        .spawn(move || {
            if fake_update_enabled() {
                std::thread::sleep(Duration::from_secs(2));
                let (_offline, _auto_check, auto_dl, channel, dismissed) =
                    read_settings_snapshot(Some(&settings_manager));
                let _ = run_fake_check(&app, &channel, auto_dl, dismissed.as_deref());
                return;
            }

            let mut wait = INITIAL_CHECK_DELAY;
            loop {
                std::thread::sleep(wait);
                wait = PERIODIC_CHECK_INTERVAL;

                let (offline, auto_check, auto_dl, channel, dismissed) =
                    read_settings_snapshot(Some(&settings_manager));
                let _ = update_state(Some(&app), |st| {
                    st.channel = channel.clone();
                    st.dismissed_version = dismissed.clone();
                });

                if offline || !auto_check {
                    continue;
                }
                #[cfg(windows)]
                {
                    if make_velopack_manager(&channel).is_some() {
                        let _ =
                            check_sync(Some(&app), &channel, auto_dl, true, dismissed.as_deref());
                        continue;
                    }
                }
                let _ = auto_dl;
                if resolve_updater_pubkey().is_some() {
                    let _ = tauri::async_runtime::block_on(check_tauri_fallback(
                        &app,
                        channel,
                        dismissed,
                        true,
                    ));
                } else {
                    let _ = check_sync(Some(&app), &channel, auto_dl, true, dismissed.as_deref());
                }
            }
        });
}

#[cfg(windows)]
fn download_with_velopack(
    app: Option<&AppHandle>,
    um: &velopack::UpdateManager,
    mut info: velopack::UpdateInfo,
    channel: &str,
    dismissed: Option<&str>,
) -> AppUpdateState {
    let target_ver = info.TargetFullRelease.Version.clone();
    let release_notes = (!info.TargetFullRelease.NotesMarkdown.trim().is_empty())
        .then(|| info.TargetFullRelease.NotesMarkdown.clone())
        .or_else(|| {
            (!info.TargetFullRelease.NotesHtml.trim().is_empty())
                .then(|| info.TargetFullRelease.NotesHtml.clone())
        });
    let important = is_update_important(
        env!("CARGO_PKG_VERSION"),
        &target_ver,
        release_notes.as_deref(),
    );

    let delta_sizes: Vec<u64> = info.DeltasToTarget.iter().map(|d| d.Size).collect();
    if !delta_sizes.is_empty()
        && !deltas_are_the_smaller_download(&delta_sizes, info.TargetFullRelease.Size)
    {
        log::info!(
            "[Updater] {} delta(s) exceed full package size ({} bytes); downloading full package",
            delta_sizes.len(),
            info.TargetFullRelease.Size
        );
        info.DeltasToTarget.clear();
        info.BaseRelease = None;
    }

    update_state(app, |st| {
        st.engine = "velopack".to_string();
        st.installed = true;
        st.is_portable = um.get_is_portable() || portable::is_portable();
        st.phase = UpdatePhase::Downloading;
        st.latest_version = Some(target_ver.clone());
        st.release_notes = release_notes.clone();
        st.progress = Some(0);
        st.channel = channel.to_string();
        st.endpoint = REPO_URL.to_string();
        st.dismissed_version = dismissed.map(str::to_string);
        st.important = important;
    });

    let (tx, rx) = std::sync::mpsc::channel::<i16>();
    let app_clone = app.cloned();
    let progress_ver = target_ver.clone();
    let forwarder = std::thread::Builder::new()
        .name("visiglot-update-progress".into())
        .spawn(move || {
            let mut last_phase = UpdatePhase::Downloading;
            let mut last_pct: Option<u8> = Some(0);
            while let Ok(raw) = rx.recv() {
                let (phase, pct) = progress_phase_and_pct(raw);
                if phase == last_phase && pct == last_pct {
                    continue;
                }
                last_phase = phase.clone();
                last_pct = pct;
                let _ = update_state(app_clone.as_ref(), |st| {
                    if st.latest_version.as_deref() == Some(progress_ver.as_str()) {
                        st.phase = phase.clone();
                        st.progress = pct;
                    }
                });
            }
        })
        .ok();

    let result = um.download_updates(&info, Some(tx));
    if let Some(handle) = forwarder {
        let _ = handle.join();
    }

    match result {
        Ok(()) => {
            let cached = CachedUpdateInfo {
                channel: normalize_channel(channel),
                info,
            };
            *PENDING_INFO.lock().unwrap_or_else(PoisonError::into_inner) = Some(cached);
            *AVAILABLE_INFO
                .lock()
                .unwrap_or_else(PoisonError::into_inner) = None;
            update_state(app, |st| {
                st.phase = UpdatePhase::Ready;
                st.latest_version = Some(target_ver.clone());
                st.release_notes = release_notes.clone();
                st.progress = None;
            })
        }
        Err(err) => {
            let msg = err.to_string();
            log::warn!("[Updater] Download failed: {msg}");
            let cached = CachedUpdateInfo {
                channel: normalize_channel(channel),
                info,
            };
            *AVAILABLE_INFO
                .lock()
                .unwrap_or_else(PoisonError::into_inner) = Some(cached);
            update_state(app, |st| {
                st.phase = UpdatePhase::Failed;
                st.error = Some(msg);
            })
        }
    }
}

#[cfg(windows)]
fn check_velopack_sync(
    app: Option<&AppHandle>,
    channel: &str,
    auto_download: bool,
    quiet: bool,
    dismissed: Option<&str>,
) -> Option<AppUpdateState> {
    invalidate_cached_info_for_channel(channel);
    let current_version = env!("CARGO_PKG_VERSION");
    let um = make_velopack_manager(channel)?;

    if let Some(remaining) = rate_limit_remaining(
        *RATE_LIMITED_AT
            .lock()
            .unwrap_or_else(PoisonError::into_inner),
        Instant::now(),
    ) {
        let mins = remaining.as_secs().div_ceil(60).max(1);
        let msg = format!("GitHub API rate limit active; retry in ~{mins} min.");
        if !quiet {
            return Some(update_state(app, |st| {
                st.engine = "velopack".to_string();
                st.installed = true;
                st.is_portable = um.get_is_portable() || portable::is_portable();
                st.channel = channel.to_string();
                st.endpoint = REPO_URL.to_string();
                st.phase = UpdatePhase::Failed;
                st.error = Some(msg);
            }));
        }
        return Some(get_state());
    }

    let pending_asset = waiting_update(&um, channel, current_version);
    if !quiet {
        update_state(app, |st| {
            st.engine = "velopack".to_string();
            st.installed = true;
            st.is_portable = um.get_is_portable() || portable::is_portable();
            st.channel = channel.to_string();
            st.endpoint = REPO_URL.to_string();
            st.dismissed_version = dismissed.map(str::to_string);
            st.phase = UpdatePhase::Checking;
        });
    }

    let um_for_check = um.clone();
    let check_res = within_timeout(CHECK_TIMEOUT, move || um_for_check.check_for_updates());
    match check_res {
        Some(Ok(velopack::UpdateCheck::UpdateAvailable(info))) => {
            *RATE_LIMITED_AT
                .lock()
                .unwrap_or_else(PoisonError::into_inner) = None;
            let new_ver = info.TargetFullRelease.Version.clone();
            // If an already-downloaded update is equal or newer than the feed version, stay Ready
            if let Some(pending) = pending_asset.as_ref()
                && !is_version_newer(&new_ver, &pending.Version)
            {
                let pending_notes = (new_ver == pending.Version)
                    .then(|| {
                        if !info.TargetFullRelease.NotesMarkdown.trim().is_empty() {
                            info.TargetFullRelease.NotesMarkdown.as_str()
                        } else {
                            info.TargetFullRelease.NotesHtml.as_str()
                        }
                    })
                    .filter(|s| !s.trim().is_empty());
                let important =
                    is_update_important(current_version, &pending.Version, pending_notes);
                return Some(update_state(app, |st| {
                    st.phase = UpdatePhase::Ready;
                    st.latest_version = Some(pending.Version.clone());
                    st.channel = channel.to_string();
                    st.important = important;
                }));
            }
            if !auto_download {
                let notes = (!info.TargetFullRelease.NotesMarkdown.trim().is_empty())
                    .then(|| info.TargetFullRelease.NotesMarkdown.clone())
                    .or_else(|| {
                        (!info.TargetFullRelease.NotesHtml.trim().is_empty())
                            .then(|| info.TargetFullRelease.NotesHtml.clone())
                    });
                let important = is_update_important(current_version, &new_ver, notes.as_deref());
                let cached = CachedUpdateInfo {
                    channel: normalize_channel(channel),
                    info: *info,
                };
                *AVAILABLE_INFO
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner) = Some(cached);
                return Some(update_state(app, |st| {
                    st.phase = UpdatePhase::Available;
                    st.latest_version = Some(new_ver);
                    st.release_notes = notes;
                    st.channel = channel.to_string();
                    st.dismissed_version = dismissed.map(str::to_string);
                    st.important = important;
                }));
            }
            Some(download_with_velopack(app, &um, *info, channel, dismissed))
        }
        Some(Ok(_)) => {
            *RATE_LIMITED_AT
                .lock()
                .unwrap_or_else(PoisonError::into_inner) = None;
            if let Some(pending) = pending_asset {
                let important = is_update_important(current_version, &pending.Version, None);
                Some(update_state(app, |st| {
                    st.phase = UpdatePhase::Ready;
                    st.latest_version = Some(pending.Version);
                    st.channel = channel.to_string();
                    st.important = important;
                }))
            } else {
                Some(update_state(app, |st| {
                    st.phase = UpdatePhase::UpToDate;
                    st.latest_version = Some(st.current_version.clone());
                    st.release_notes = None;
                    st.channel = channel.to_string();
                    st.important = false;
                }))
            }
        }
        Some(Err(err)) => {
            let msg = err.to_string();
            if is_rate_limit_error(&msg) {
                *RATE_LIMITED_AT
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner) = Some(Instant::now());
            }
            log::warn!("[Updater] Check failed: {msg}");
            if let Some(pending) = pending_asset {
                return Some(update_state(app, |st| {
                    st.phase = UpdatePhase::Ready;
                    st.latest_version = Some(pending.Version);
                }));
            }
            if !quiet {
                return Some(update_state(app, |st| {
                    st.phase = UpdatePhase::Failed;
                    st.error = Some(msg);
                }));
            }
            Some(get_state())
        }
        None => {
            let msg = "GitHub did not respond within 20 seconds; check your connection.".to_string();
            log::warn!("[Updater] {msg}");
            if let Some(pending) = pending_asset {
                return Some(update_state(app, |st| {
                    st.phase = UpdatePhase::Ready;
                    st.latest_version = Some(pending.Version);
                }));
            }
            if !quiet {
                return Some(update_state(app, |st| {
                    st.phase = UpdatePhase::Failed;
                    st.error = Some(msg);
                }));
            }
            Some(get_state())
        }
    }
}

fn check_sync(
    app: Option<&AppHandle>,
    channel: &str,
    auto_download: bool,
    quiet: bool,
    dismissed: Option<&str>,
) -> AppUpdateState {
    if CHECK_IN_PROGRESS.swap(true, std::sync::atomic::Ordering::AcqRel) {
        return get_state();
    }
    struct Guard;
    impl Drop for Guard {
        fn drop(&mut self) {
            CHECK_IN_PROGRESS.store(false, std::sync::atomic::Ordering::Release);
        }
    }
    let _guard = Guard;

    #[cfg(windows)]
    if let Some(res) = check_velopack_sync(app, channel, auto_download, quiet, dismissed) {
        return res;
    }

    let _ = (channel, auto_download, quiet, dismissed);
    // Not installed via Velopack (or non-Windows): check fallback Tauri pubkey configuration
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let endpoint = resolve_fallback_endpoint();
    if resolve_updater_pubkey().is_none() {
        let st = AppUpdateState {
            phase: UpdatePhase::NotInstalled,
            engine: if cfg!(windows) {
                "velopack".to_string()
            } else {
                "tauri".to_string()
            },
            installed: false,
            is_portable: portable::is_portable(),
            current_version,
            latest_version: None,
            release_notes: None,
            date: None,
            progress: None,
            channel: channel.to_string(),
            endpoint,
            error: None,
            dismissed_version: dismissed.map(str::to_string),
            important: false,
        };
        set_state(app, st.clone());
        return st;
    }

    get_state()
}

async fn check_tauri_fallback(
    app: &AppHandle,
    channel: String,
    dismissed: Option<String>,
    quiet: bool,
) -> Result<AppUpdateState, String> {
    let current_version = app.package_info().version.to_string();
    let endpoint = resolve_fallback_endpoint();
    let Some(pubkey) = resolve_updater_pubkey() else {
        let st = AppUpdateState {
            phase: UpdatePhase::NotInstalled,
            engine: if cfg!(windows) {
                "velopack".to_string()
            } else {
                "tauri".to_string()
            },
            installed: false,
            is_portable: portable::is_portable(),
            current_version,
            latest_version: None,
            release_notes: None,
            date: None,
            progress: None,
            channel,
            endpoint,
            error: None,
            dismissed_version: dismissed,
            important: false,
        };
        set_state(Some(app), st.clone());
        return Ok(st);
    };

    if !quiet {
        update_state(Some(app), |s| {
            s.engine = "tauri".to_string();
            s.installed = true;
            s.phase = UpdatePhase::Checking;
            s.current_version = current_version.clone();
            s.channel = channel.clone();
            s.endpoint = endpoint.clone();
            s.dismissed_version = dismissed.clone();
        });
    }

    use tauri_plugin_updater::UpdaterExt;
    let parsed_url: reqwest::Url = endpoint
        .parse()
        .map_err(|e| format!("Invalid update endpoint '{endpoint}': {e}"))?;
    let updater = app
        .updater_builder()
        .endpoints(vec![parsed_url])
        .map_err(|e| format!("Failed to configure update endpoint: {e}"))?
        .pubkey(pubkey)
        .build()
        .map_err(|e| format!("Failed to initialize updater: {e}"))?;

    match updater.check().await {
        Ok(Some(update)) => {
            let important = is_update_important(
                &current_version,
                &update.version,
                update.body.as_deref(),
            );
            Ok(update_state(Some(app), |s| {
                s.engine = "tauri".to_string();
                s.installed = true;
                s.phase = UpdatePhase::Available;
                s.current_version = current_version;
                s.latest_version = Some(update.version.clone());
                s.release_notes = update.body.clone();
                s.date = update.date.map(|d| d.to_string());
                s.endpoint = endpoint;
                s.channel = channel;
                s.dismissed_version = dismissed;
                s.important = important;
            }))
        }
        Ok(None) => Ok(update_state(Some(app), |s| {
            s.engine = "tauri".to_string();
            s.installed = true;
            s.phase = UpdatePhase::UpToDate;
            s.current_version = current_version.clone();
            s.latest_version = Some(current_version);
            s.release_notes = None;
            s.date = None;
            s.endpoint = endpoint;
            s.channel = channel;
            s.important = false;
        })),
        Err(err) => {
            let msg = format!("Failed to check for updates: {err}");
            log::warn!("[Updater] {msg}");
            if !quiet {
                let _ = update_state(Some(app), |s| {
                    s.phase = UpdatePhase::Failed;
                    s.error = Some(msg.clone());
                });
                return Err(msg);
            }
            Ok(get_state())
        }
    }
}

pub async fn check_app_update(
    app: &AppHandle,
    settings_manager: Option<&Arc<SettingsManager>>,
) -> Result<AppUpdateInfo, String> {
    let (_offline, _auto_check, auto_dl, channel, dismissed) =
        read_settings_snapshot(settings_manager);

    if fake_update_enabled() {
        let app_clone = app.clone();
        let st = tokio::task::spawn_blocking(move || {
            run_fake_check(&app_clone, &channel, auto_dl, dismissed.as_deref())
        })
        .await
        .map_err(|e| e.to_string())?;
        return Ok(AppUpdateInfo::from_state(&st));
    }

    #[cfg(windows)]
    if make_velopack_manager(&channel).is_some() {
        // Manual check re-surfaces previously dismissed updates when requested explicitly.
        if !dismissed.is_none()
            && let Some(sm) = settings_manager
        {
            let _ = dismiss_update(app, sm, String::new());
        }
        let app_clone = app.clone();
        let st = tokio::task::spawn_blocking(move || {
            check_sync(Some(&app_clone), &channel, auto_dl, false, None)
        })
        .await
        .map_err(|e| e.to_string())?;
        if st.phase == UpdatePhase::Failed {
            return Err(st.error.unwrap_or_else(|| "Update check failed".to_string()));
        }
        return Ok(AppUpdateInfo::from_state(&st));
    }

    // Fallback: Tauri plugin updater (Linux/macOS or non-Velopack build with VISIGLOT_UPDATER_PUBKEY)
    let _ = auto_dl;
    let st = check_tauri_fallback(app, channel, dismissed, false).await?;
    Ok(AppUpdateInfo::from_state(&st))
}

pub async fn download_app_update(
    app: &AppHandle,
    settings_manager: Option<&Arc<SettingsManager>>,
) -> Result<AppUpdateState, String> {
    let (_offline, _auto_check, _auto_dl, channel, dismissed) =
        read_settings_snapshot(settings_manager);

    if fake_update_enabled() {
        let app_clone = app.clone();
        return tokio::task::spawn_blocking(move || {
            run_fake_download(&app_clone, &channel, dismissed.as_deref())
        })
        .await
        .map_err(|e| e.to_string());
    }

    #[cfg(windows)]
    {
        invalidate_cached_info_for_channel(&channel);
        if let Some(um) = make_velopack_manager(&channel) {
            let app_clone = app.clone();
            let st = tokio::task::spawn_blocking(move || {
                let norm = normalize_channel(&channel);
                let cached = AVAILABLE_INFO
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .take()
                    .filter(|c| c.channel == norm)
                    .map(|c| c.info);
                if let Some(info) = cached {
                    download_with_velopack(Some(&app_clone), &um, info, &channel, dismissed.as_deref())
                } else {
                    check_sync(Some(&app_clone), &channel, true, false, dismissed.as_deref())
                }
            })
            .await
            .map_err(|e| e.to_string())?;
            if st.phase == UpdatePhase::Failed {
                return Err(st.error.unwrap_or_else(|| "Update download failed".to_string()));
            }
            return Ok(st);
        }
    }

    let _ = (app, channel, dismissed);
    Err("Delta auto-updater is only active in Windows Velopack-installed builds.".to_string())
}

pub fn restart_to_apply_update(
    app: &AppHandle,
    settings_manager: Option<&Arc<SettingsManager>>,
) -> Result<bool, String> {
    if fake_update_enabled() {
        log::info!("[Updater] Simulated restart-to-apply completed (VISIGLOT_FAKE_UPDATE)");
        update_state(Some(app), |st| {
            st.phase = UpdatePhase::UpToDate;
            st.latest_version = Some(st.current_version.clone());
            st.release_notes = None;
            st.progress = None;
        });
        return Ok(true);
    }

    #[cfg(windows)]
    {
        let (_offline, _auto_check, _auto_dl, channel, _dismissed) =
            read_settings_snapshot(settings_manager);
        let current_version = env!("CARGO_PKG_VERSION");
        invalidate_cached_info_for_channel(&channel);
        let Some(um) = make_velopack_manager(&channel) else {
            return Err("This Visiglot copy was not installed with the Velopack installer.".to_string());
        };
        let norm = normalize_channel(&channel);
        let cached_asset = PENDING_INFO
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
            .filter(|c| c.channel == norm)
            .map(|c| c.info.TargetFullRelease)
            .filter(|a| channel_accepts_version(&channel, current_version, &a.Version));
        let Some(asset) = cached_asset.or_else(|| waiting_update(&um, &channel, current_version))
        else {
            return Ok(false);
        };

        let target_version = asset.Version.clone();
        let splash_proc = splash::launch(Some(&target_version));
        let silent = splash_proc.is_some();
        // Spawn Update.exe --waitPid BEFORE shutting down subsystems so a spawn error
        // never leaves the running application in a permanently cleaned-up zombie state.
        match um.wait_exit_then_apply_updates(&asset, silent, true, Vec::<String>::new()) {
            Ok(()) => {
                crate::tray::mark_exiting();
                crate::cleanup_before_exit(app);
                std::process::exit(0);
            }
            Err(err) => {
                if let Some(mut child) = splash_proc {
                    let _ = child.kill();
                }
                let msg = err.to_string();
                let _ = update_state(Some(app), |st| {
                    st.phase = UpdatePhase::Failed;
                    st.error = Some(msg.clone());
                });
                Err(format!("Failed to apply update: {msg}"))
            }
        }
    }

    #[cfg(not(windows))]
    {
        let _ = (app, settings_manager);
        Err("Velopack silent restart-to-update is currently enabled on Windows installs.".to_string())
    }
}

pub async fn install_app_update(
    app: &AppHandle,
    settings_manager: Option<&Arc<SettingsManager>>,
) -> Result<bool, String> {
    #[cfg(windows)]
    {
        let (_offline, _auto_check, _auto_dl, channel, _dismissed) =
            read_settings_snapshot(settings_manager);
        let current_version = env!("CARGO_PKG_VERSION");
        if make_velopack_manager(&channel).is_some() {
            let current = get_state();
            let ready_matches_channel = current.phase == UpdatePhase::Ready
                && current
                    .latest_version
                    .as_deref()
                    .is_some_and(|v| channel_accepts_version(&channel, current_version, v));
            if !ready_matches_channel {
                let st = download_app_update(app, settings_manager).await?;
                if st.phase != UpdatePhase::Ready {
                    return Ok(false);
                }
            }
            return restart_to_apply_update(app, settings_manager);
        }
    }

    // Fallback Tauri updater path (with live progress events!)
    let endpoint = resolve_fallback_endpoint();
    let Some(pubkey) = resolve_updater_pubkey() else {
        return Err(
            "In-app updater is not configured for this build (install via Setup.exe or set VISIGLOT_UPDATER_PUBKEY)."
                .to_string(),
        );
    };

    use tauri_plugin_updater::UpdaterExt;
    let parsed_url: reqwest::Url = endpoint
        .parse()
        .map_err(|e| format!("Invalid update endpoint '{endpoint}': {e}"))?;
    let updater = app
        .updater_builder()
        .endpoints(vec![parsed_url])
        .map_err(|e| format!("Failed to configure update endpoint: {e}"))?
        .pubkey(pubkey)
        .build()
        .map_err(|e| format!("Failed to initialize updater: {e}"))?;

    let Some(update) = updater
        .check()
        .await
        .map_err(|e| format!("Failed to check for updates: {e}"))?
    else {
        return Ok(false);
    };

    let target_ver = update.version.clone();
    let mut downloaded = 0u64;
    let app_prog = app.clone();
    let app_prep = app.clone();
    let mut last_pct: u8 = 0;

    update_state(Some(app), |s| {
        s.phase = UpdatePhase::Downloading;
        s.latest_version = Some(target_ver.clone());
        s.progress = Some(0);
    });

    update
        .download_and_install(
            move |chunk_len, content_len| {
                downloaded = downloaded.saturating_add(chunk_len as u64);
                if let Some(total) = content_len.filter(|t| *t > 0) {
                    let pct = ((downloaded as f64 / total as f64) * 100.0).clamp(0.0, 99.0) as u8;
                    if pct != last_pct {
                        last_pct = pct;
                        let _ = update_state(Some(&app_prog), |s| {
                            s.phase = UpdatePhase::Downloading;
                            s.progress = Some(pct);
                        });
                    }
                }
            },
            move || {
                let _ = update_state(Some(&app_prep), |s| {
                    s.phase = UpdatePhase::Preparing;
                });
            },
        )
        .await
        .map_err(|e| format!("Failed to download or install update: {e}"))?;

    crate::tray::mark_exiting();
    crate::cleanup_before_exit(app);
    app.restart();
}

pub fn dismiss_update(
    app: &AppHandle,
    settings_manager: &Arc<SettingsManager>,
    version: String,
) -> Result<(), String> {
    let trimmed = version.trim().to_string();
    let mut next = settings_manager.get();
    next.ui.dismissed_update_version = trimmed.clone();
    settings_manager.save(next.clone())?;
    let _ = app.emit("settings-updated-from-backend", next);
    let _ = update_state(Some(app), |st| {
        st.dismissed_version = (!trimmed.is_empty()).then_some(trimmed);
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prerelease_and_channel_detection() {
        assert!(is_prerelease("3.2.0-beta.1"));
        assert!(is_prerelease("v3.2.0-rc.2"));
        assert!(!is_prerelease("3.2.0"));
        assert!(!is_prerelease("3.2.0+build.123"));
        assert!(!channel_accepts_prerelease("stable", "3.1.4"));
        assert!(channel_accepts_prerelease("beta", "3.1.4"));
        assert!(channel_accepts_prerelease("stable", "3.2.0-beta.1"));
    }

    #[test]
    fn deltas_chosen_only_when_smaller_than_full() {
        assert!(deltas_are_the_smaller_download(&[12, 10], 45));
        assert!(!deltas_are_the_smaller_download(&[25, 25], 45));
        assert!(!deltas_are_the_smaller_download(&[45], 45));
        assert!(!deltas_are_the_smaller_download(&[], 45));
        assert!(!deltas_are_the_smaller_download(&[5], 0));
        assert!(!deltas_are_the_smaller_download(&[u64::MAX, 1], u64::MAX));
    }

    #[test]
    fn semver_ordering_handles_stable_and_prerelease() {
        assert!(is_version_newer("3.2.0", "3.1.4"));
        assert!(is_version_newer("v3.2.0", "3.1.4"));
        assert!(is_version_newer("3.2.0", "3.2.0-beta.5"));
        assert!(is_version_newer("3.2.0-beta.10", "3.2.0-beta.2"));
        assert!(is_version_newer("3.2.0-rc.1", "3.2.0-beta.9"));
        assert!(!is_version_newer("3.2.0-beta.1", "3.2.0"));
        assert!(!is_version_newer("3.1.4", "3.1.4"));
        assert!(!is_version_newer("3.1.4+new", "3.1.4+old"));
        assert!(!is_version_newer("invalid", "3.1.4"));
    }

    #[test]
    fn progress_mapping_enters_preparing_at_patch_stage() {
        assert_eq!(
            progress_phase_and_pct(0),
            (UpdatePhase::Downloading, Some(0))
        );
        assert_eq!(
            progress_phase_and_pct(42),
            (UpdatePhase::Downloading, Some(42))
        );
        assert_eq!(
            progress_phase_and_pct(100),
            (UpdatePhase::Preparing, None)
        );
        assert_eq!(progress_phase_and_pct(-1), (UpdatePhase::Preparing, None));
    }

    #[test]
    fn auto_apply_guard_respects_flags_and_dismissed_version() {
        let normal = vec!["visiglot.exe".to_string()];
        assert!(should_auto_apply_at_start(
            &normal,
            Some("3.2.0"),
            None,
            "stable",
            "3.1.4"
        ));
        assert!(!should_auto_apply_at_start(
            &normal,
            Some("3.2.0"),
            Some("3.2.0"),
            "stable",
            "3.1.4"
        ));
        assert!(should_auto_apply_at_start(
            &normal,
            Some("3.2.1"),
            Some("3.2.0"),
            "stable",
            "3.1.4"
        ));
        // Off-channel prerelease waiting on disk must not auto-apply after switching to stable.
        assert!(!should_auto_apply_at_start(
            &normal,
            Some("3.2.0-beta.1"),
            None,
            "stable",
            "3.1.4"
        ));
        assert!(should_auto_apply_at_start(
            &normal,
            Some("3.2.0-beta.1"),
            None,
            "beta",
            "3.1.4"
        ));
        assert!(should_auto_apply_at_start(
            &normal,
            Some("3.2.0-beta.2"),
            None,
            "stable",
            "3.2.0-beta.1"
        ));
        assert!(!should_auto_apply_at_start(
            &["visiglot.exe".into(), "--minimized".into()],
            Some("3.2.0"),
            None,
            "stable",
            "3.1.4"
        ));
        assert!(!should_auto_apply_at_start(
            &["visiglot.exe".into(), "--list-models".into()],
            Some("3.2.0"),
            None,
            "stable",
            "3.1.4"
        ));
        assert!(!should_auto_apply_at_start(
            &["visiglot.exe".into(), splash::ARG.into()],
            Some("3.2.0"),
            None,
            "stable",
            "3.1.4"
        ));
    }

    #[test]
    fn parses_release_tags_and_atom_feed_ignoring_notes_links() {
        assert_eq!(parse_release_version("v3.2.0"), Some("3.2.0"));
        assert_eq!(parse_release_version("v3.2.0-beta.1"), Some("3.2.0-beta.1"));
        assert_eq!(parse_release_version("v3.2.0+build.5"), Some("3.2.0+build.5"));
        assert_eq!(parse_release_version("3.2.0"), None);
        assert_eq!(parse_release_version("v03.2.0"), None);
        assert_eq!(parse_release_version("v3.2.0-beta.01"), None);
        assert_eq!(parse_release_version("models-v1"), None);

        let atom = r#"
        <feed>
          <entry>
            <link rel="alternate" href="https://github.com/Azornes/visiglot/releases/tag/v3.2.0-beta.1"/>
            <content type="html"><a href="https://github.com/Azornes/visiglot/releases/tag/v9.9.9">note</a></content>
          </entry>
          <entry>
            <link rel="alternate" href='https://github.com/Azornes/visiglot/releases/tag/v3.1.5'/>
          </entry>
          <entry>
            <link rel="alternate" href="https://github.com/Azornes/visiglot/releases/tag/not-a-version"/>
          </entry>
        </feed>"#;
        assert_eq!(
            atom_release_tags("https://github.com/Azornes/visiglot", atom),
            vec!["v3.2.0-beta.1", "v3.1.5"]
        );
    }

    #[test]
    fn select_release_tags_falls_back_to_atom_on_rate_limit() {
        let atom = r#"
        <feed>
          <entry>
            <link rel="alternate" href="https://github.com/Azornes/visiglot/releases/tag/v3.2.0-beta.1"/>
          </entry>
          <entry>
            <link rel="alternate" href="https://github.com/Azornes/visiglot/releases/tag/v3.1.5"/>
          </entry>
        </feed>"#;

        let stable = select_release_tags(
            REPO_URL,
            false,
            Err("HTTP 403 rate limit exceeded".to_string()),
            |_| Ok(atom.to_string()),
        )
        .unwrap();
        assert_eq!(stable, vec!["v3.1.5"]);

        let beta = select_release_tags(
            REPO_URL,
            true,
            Err("HTTP 429 Too Many Requests".to_string()),
            |_| Ok(atom.to_string()),
        )
        .unwrap();
        assert_eq!(beta, vec!["v3.2.0-beta.1", "v3.1.5"]);

        // Non-rate-limit errors must not mask failure with an Atom fetch.
        let mut atom_called = false;
        let err = select_release_tags(
            REPO_URL,
            false,
            Err("DNS lookup failed".to_string()),
            |_| {
                atom_called = true;
                Ok(atom.to_string())
            },
        );
        assert!(err.is_err());
        assert!(!atom_called);

        // API empty list falls back to Atom too.
        let from_empty =
            select_release_tags(REPO_URL, false, Ok(Vec::new()), |_| Ok(atom.to_string()))
                .unwrap();
        assert_eq!(from_empty, vec!["v3.1.5"]);

        // If Atom also fails, return the original rate-limit error.
        let both_fail = select_release_tags(
            REPO_URL,
            false,
            Err("HTTP 403 rate limit exceeded".to_string()),
            |_| Err("timeout".to_string()),
        )
        .unwrap_err();
        assert!(both_fail.contains("403"));
    }

    #[test]
    fn select_release_assets_checks_newest_and_drops_broken_deltas() {
        #[derive(Debug, Clone, PartialEq, Eq)]
        struct FakeAsset {
            tag: String,
            kind: &'static str,
        }

        let assets = select_release_assets(
            REPO_URL,
            "win",
            "3.1.4",
            vec!["v3.1.5".into(), "v3.2.0".into(), "v3.1.3".into()],
            |url| {
                if url.contains("/v3.2.0/") {
                    Ok(vec![
                        FakeAsset {
                            tag: "v3.2.0".into(),
                            kind: "Full",
                        },
                        FakeAsset {
                            tag: "v3.2.0".into(),
                            kind: "Delta",
                        },
                    ])
                } else {
                    Err("missing intermediate release".into())
                }
            },
            |a| a.kind == "Full",
            |a| a.kind == "Delta",
        )
        .unwrap();
        assert_eq!(
            assets,
            vec![FakeAsset {
                tag: "v3.2.0".into(),
                kind: "Full",
            }]
        );

        let err = select_release_assets::<FakeAsset>(
            REPO_URL,
            "win",
            "3.1.4",
            vec!["v3.2.0".into()],
            |_| Err("corrupt json".into()),
            |a| a.kind == "Full",
            |a| a.kind == "Delta",
        )
        .unwrap_err();
        assert!(err.contains("v3.2.0"));

        assert!(is_valid_nupkg_asset(
            "v3.2.0",
            "3.2.0",
            "Visiglot",
            "Visiglot-3.2.0-full.nupkg"
        ));
        assert!(!is_valid_nupkg_asset(
            "v3.2.0",
            "3.2.0",
            "OtherApp",
            "OtherApp-3.2.0-full.nupkg"
        ));
        assert!(!is_valid_nupkg_asset(
            "v3.2.0",
            "3.2.0",
            "Visiglot",
            "../evil.nupkg"
        ));
        assert!(!is_valid_nupkg_asset(
            "v3.2.0",
            "3.1.9",
            "Visiglot",
            "Visiglot-3.1.9-full.nupkg"
        ));
    }

    #[test]
    fn channel_normalization_and_cache_invalidation() {
        assert_eq!(normalize_channel("beta"), "beta");
        assert_eq!(normalize_channel("BETA"), "beta");
        assert_eq!(normalize_channel("stable"), "stable");
        assert_eq!(normalize_channel("other"), "stable");
    }

    #[test]
    fn detects_important_updates_across_skipped_versions() {
        let releases = vec![
            (
                "v3.1.4".to_string(),
                format!("old {IMPORTANT_MARK}"),
            ),
            (
                "v3.1.5".to_string(),
                format!("Critical fix\n{IMPORTANT_MARK}"),
            ),
            (
                "v3.2.0".to_string(),
                "Regular follow-up".to_string(),
            ),
            (
                "v3.3.0".to_string(),
                format!("Future {IMPORTANT_MARK}"),
            ),
        ];
        assert!(any_release_important(&releases, "3.1.4", "3.2.0"));
        assert!(any_release_important(&releases, "3.1.4", "3.1.5"));
        assert!(!any_release_important(&releases, "3.1.5", "3.2.0"));
        assert!(any_release_important(&releases, "3.0.0", "3.1.4"));
    }

    #[test]
    fn parses_startup_choices_and_rate_limits() {
        let parsed = parse_update_choices_json(
            r#"{"ui":{"dismissed_update_version":"3.2.0","update_channel":"beta","autostart_enabled":true,"start_minimized":true}}"#,
        );
        assert_eq!(parsed.dismissed_update_version.as_deref(), Some("3.2.0"));
        assert_eq!(parsed.update_channel, "beta");
        assert!(parsed.autostart_enabled);
        assert!(parsed.start_minimized);

        let fallback = parse_update_choices_json("not json");
        assert_eq!(fallback.dismissed_update_version, None);
        assert_eq!(fallback.update_channel, "stable");
        assert!(!fallback.autostart_enabled);
        assert!(!fallback.start_minimized);

        assert_eq!(app_user_model_id(false), "velopack.Visiglot");
        assert_eq!(app_user_model_id(true), "velopack.Visiglot.portable");

        assert!(is_rate_limit_error("GitHub API rate limit exceeded"));
        assert!(is_rate_limit_error("HTTP 429 Too Many Requests"));
        assert!(!is_rate_limit_error("connection reset"));

        let now = Instant::now();
        assert!(rate_limit_remaining(Some(now), now).is_some());
        assert!(rate_limit_remaining(Some(now), now + RATE_LIMIT_WAIT).is_none());
    }
}
