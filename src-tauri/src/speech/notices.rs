//! Persistent, per-source dictation/file/model notice store.
//! Holds at most one active notice per source (`dictation`, `file`, `model`),
//! newest-first, while `headline()` prioritizes errors over warnings.

use std::sync::{Mutex, MutexGuard, PoisonError};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DictationNoticeLevel {
    Error,
    Warning,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DictationNoticeSource {
    Dictation,
    File,
    Model,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DictationNotice {
    pub code: String,
    pub level: DictationNoticeLevel,
    pub source: DictationNoticeSource,
    pub detail: Option<String>,
}

impl DictationNotice {
    pub fn new(
        code: impl Into<String>,
        level: DictationNoticeLevel,
        source: DictationNoticeSource,
        detail: Option<String>,
    ) -> Self {
        Self {
            code: code.into(),
            level,
            source,
            detail,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DictationNoticesChangedEvent {
    pub notices: Vec<DictationNotice>,
    pub raised: Option<DictationNotice>,
}

#[derive(Default)]
pub struct DictationNoticeStore(Mutex<Vec<DictationNotice>>);

impl DictationNoticeStore {
    fn lock(&self) -> MutexGuard<'_, Vec<DictationNotice>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn list(&self) -> Vec<DictationNotice> {
        self.lock().clone()
    }

    pub fn headline(&self) -> Option<DictationNotice> {
        headline(&self.lock()).cloned()
    }

    pub fn insert_notice(&self, notice: DictationNotice) -> Vec<DictationNotice> {
        let mut active = self.lock();
        insert(&mut active, notice);
        active.clone()
    }

    pub fn remove_notice(
        &self,
        source: DictationNoticeSource,
        code: Option<&str>,
    ) -> Option<Vec<DictationNotice>> {
        let mut active = self.lock();
        if remove(&mut active, source, code) {
            Some(active.clone())
        } else {
            None
        }
    }
}

fn insert(active: &mut Vec<DictationNotice>, notice: DictationNotice) {
    remove(active, notice.source, None);
    active.insert(0, notice);
}

fn remove(
    active: &mut Vec<DictationNotice>,
    source: DictationNoticeSource,
    code: Option<&str>,
) -> bool {
    let before = active.len();
    active.retain(|n| n.source != source || code.is_some_and(|c| n.code != c));
    active.len() != before
}

fn headline(active: &[DictationNotice]) -> Option<&DictationNotice> {
    active
        .iter()
        .find(|n| n.level == DictationNoticeLevel::Error)
        .or_else(|| active.first())
}

fn publish(app: &AppHandle, notices: Vec<DictationNotice>, raised: Option<DictationNotice>) {
    let _ = app.emit(
        "dictation-notices-changed",
        DictationNoticesChangedEvent { notices, raised },
    );
}

pub fn raise(app: &AppHandle, notice: DictationNotice) {
    if let Some(store) = app.try_state::<DictationNoticeStore>() {
        let notices = store.insert_notice(notice.clone());
        publish(app, notices, Some(notice));
    }
}

pub fn clear(app: &AppHandle, source: DictationNoticeSource) {
    clear_matching(app, source, None);
}

pub fn clear_matching(app: &AppHandle, source: DictationNoticeSource, code: Option<&str>) {
    if let Some(store) = app.try_state::<DictationNoticeStore>()
        && let Some(notices) = store.remove_notice(source, code)
    {
        publish(app, notices, None);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn notice(
        code: &str,
        level: DictationNoticeLevel,
        source: DictationNoticeSource,
    ) -> DictationNotice {
        DictationNotice::new(code, level, source, None)
    }

    #[test]
    fn keeps_one_notice_per_source_and_prioritizes_errors() {
        let mut active = Vec::new();
        insert(
            &mut active,
            notice(
                "paste_failed",
                DictationNoticeLevel::Error,
                DictationNoticeSource::Dictation,
            ),
        );
        insert(
            &mut active,
            notice(
                "file_post_process_failed",
                DictationNoticeLevel::Warning,
                DictationNoticeSource::File,
            ),
        );
        insert(
            &mut active,
            notice(
                "post_process_failed",
                DictationNoticeLevel::Warning,
                DictationNoticeSource::Dictation,
            ),
        );
        assert_eq!(active.len(), 2);
        assert_eq!(active[0].code, "post_process_failed");

        insert(
            &mut active,
            notice(
                "model_load_failed",
                DictationNoticeLevel::Error,
                DictationNoticeSource::Model,
            ),
        );
        assert_eq!(headline(&active).unwrap().code, "model_load_failed");

        assert!(!remove(
            &mut active,
            DictationNoticeSource::Dictation,
            Some("paste_failed")
        ));
        assert!(remove(
            &mut active,
            DictationNoticeSource::Dictation,
            Some("post_process_failed")
        ));
        assert_eq!(active.len(), 2);
    }
}
