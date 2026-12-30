### Fixed

- **Startup settings hydration guard**: prevented early child effects in `App.tsx` (`settingsLoadedRef`) from persisting default `AppSettings` before `get_settings` finishes loading.
- **E2E CI stability**: raised `E2E Smoke` job timeout from 15 to 25 minutes for the 91-spec suite and updated specs for the post-split extension catalog and Linux `pp_ocrv6` fallback.
