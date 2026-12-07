# natural-TTS SAPI resources

Branch name: `resouce` (intentional). GitHub only; do not push this branch to Gitee.

Seven offline voices and NaturalVoiceSAPIAdapter 0.2.11 x64 runtime. Large objects are stored with Git LFS. `manifest.json` records every resource size and SHA256. Original third-party terms remain applicable; the adapter license is not a license for Microsoft models.

Use the code branch `scripts/fetch_resources.py` to restore a pinned resource commit into `avatar-basic/vendor`. Do not merge this branch into a code branch.

## 4.0 resources-2026-12-07.2

Adds whisper.cpp 1.8.3 CPU x64 CLI and tiny.en Q5_1 English ASR (MIT). DLLs and model bytes are LFS objects. The model revision and archive SHA256 are recorded in manifest.json. MSVC DLLs are shared from the existing adapter runtime and retain Microsoft terms. 3.0 remains pinned to its earlier resource commit. No recordings or generated answers are included.
