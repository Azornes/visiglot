use super::{find_project_root, tail_text, PythonSetupStatus};
use crate::runtime_utils::background_command;
use std::fs::OpenOptions;
use std::path::PathBuf;
use std::process::{Child, Stdio};

#[derive(Debug, Default)]
pub struct PythonSetupProcess {
    app_data_dir: Option<PathBuf>,
    child: Option<Child>,
    log_path: Option<PathBuf>,
    command: Option<String>,
    last_exit_code: Option<i32>,
}

impl PythonSetupProcess {
    pub fn set_app_data_dir(&mut self, app_data_dir: PathBuf) {
        self.app_data_dir = Some(app_data_dir);
    }

    pub fn start(&mut self) -> Result<PythonSetupStatus, String> {
        let current = self.status()?;
        if current.running {
            return Ok(current);
        }

        let root = find_project_root()?;
        let script = root.join("scripts").join("setup-python-backend-full.bat");
        if !script.is_file() {
            return Err(format!(
                "Python backend setup script was not found: {}",
                script.display()
            ));
        }
        if !cfg!(windows) {
            return Err(
                "Automatic Python backend setup is currently supported on Windows only. Run the documented uv commands manually on this platform."
                    .to_string(),
            );
        }

        let log_dir = self
            .app_data_dir
            .as_ref()
            .map(|dir| dir.join("logs"))
            .unwrap_or_else(std::env::temp_dir);
        let _ = std::fs::create_dir_all(&log_dir);
        let log_path = log_dir.join("visiglot-python-setup.log");
        let log_file = OpenOptions::new()
            .create(true)
            .truncate(true)
            .write(true)
            .open(&log_path)
            .map_err(|error| format!("Could not create the Python setup log: {error}"))?;
        let error_file = log_file
            .try_clone()
            .map_err(|error| format!("Could not prepare the Python setup log: {error}"))?;

        let mut command = background_command("cmd.exe");
        command
            .arg("/D")
            .arg("/C")
            .arg(&script)
            .current_dir(&root)
            .stdout(Stdio::from(log_file))
            .stderr(Stdio::from(error_file));
        if let Some(app_data) = &self.app_data_dir {
            command.env("VISIGLOT_VENV_DIR", app_data.join(".venv"));
        }
        let child = command
            .spawn()
            .map_err(|error| format!("Could not start the Python backend setup: {error}"))?;

        self.child = Some(child);
        self.log_path = Some(log_path);
        self.command = Some(script.to_string_lossy().into_owned());
        self.last_exit_code = None;
        self.status()
    }

    pub fn status(&mut self) -> Result<PythonSetupStatus, String> {
        let mut running = false;
        if let Some(child) = self.child.as_mut() {
            match child.try_wait() {
                Ok(None) => running = true,
                Ok(Some(status)) => {
                    self.last_exit_code = status.code().or(Some(-1));
                    self.child = None;
                }
                Err(error) => {
                    return Err(format!(
                        "Could not inspect the Python backend setup: {error}"
                    ));
                }
            }
        }

        let log = self
            .log_path
            .as_ref()
            .and_then(|path| std::fs::read_to_string(path).ok())
            .map(|value| tail_text(&value, 12_000))
            .unwrap_or_default();
        Ok(PythonSetupStatus {
            running,
            exit_code: self.last_exit_code,
            log,
            log_path: self
                .log_path
                .as_ref()
                .map(|path| path.to_string_lossy().into_owned()),
            command: self.command.clone(),
        })
    }
}
