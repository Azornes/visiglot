### Changed

- **Repository & plugin split**: moved unofficial/experimental plugins (`captcha_resolver`, `grok_web_translator`, `one_ocr`, `google_vision_free`) to a private drop-in repository (`Azornes/visiglot-private-plugins`) and moved 21 unofficial web-scraper/proxy translator extensions, `ocr_space`, and `google_free_translator` to the public [`Azornes/visiglot-community-plugins`](https://github.com/Azornes/visiglot-community-plugins) repository.
- **Marketplace default index**: pointed the built-in Marketplace (`MarketplaceView.tsx` and `marketplace.rs`) to `https://raw.githubusercontent.com/Azornes/visiglot-community-plugins/main/marketplace.json` (22 one-click QuickJS extensions).
- **Generic drop-in hooks**: replaced plugin-specific hooks in core with generic `web_session_commands` (`WebSessionStatus`), `open_ocr_verification_helper` / `verification_helper_plugin`, and `context.token` session tokens; switched default translator for fresh installs to `mymemory`.
