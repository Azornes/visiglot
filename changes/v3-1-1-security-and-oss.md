### Security

- **Hardened open-source governance and security scanning**: resolved all CodeQL findings across `Visiglot` and `shared-ui` (including replacing `dangerouslySetInnerHTML`/`DOMParser` in `GlobalTooltip` with a pure allowlist React tokenizer), added SHA-pinned CI workflows, `CODEOWNERS`, `GOVERNANCE.md`, `REVIEW.md`, `CodeQL`, `PR description` gate, `Comment guard`, `PR Labeler`, and automated `SHA256SUMS.txt` checksums for release installers.
