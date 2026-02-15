## Skills
A skill is a set of local instructions to follow that is stored in a `SKILL.md` file.

### Available skills
- animeflux-expert: AnimeFlux 项目专家技能，覆盖框架结构、设计风格、代码规范、播放与资源路线改造流程。用于本仓库的功能开发、修复和重构。 (file: /Users/elammamat/Projects/AnimeFlux/.codex/skills/animeflux-expert/SKILL.md)

### How to use skills
- Trigger rules: If user mentions `animeflux-expert` (or asks for AnimeFlux project-standard implementation/refactor), use this skill.
- Load order: Read `SKILL.md` first, then only read referenced files needed for the task.
- Scope: Keep decisions consistent with AnimeFlux existing architecture and style unless user explicitly requests a deviation.
- Color source of truth: All color updates must be made in `frontend/src/common/colors.scss` first. Prefer consuming `--af-*` / generated palette variables from `colors.scss`. Do not define or fetch new color values from `frontend/uno.config.js` except variable wiring.
- Episode/completion source of truth: For Bangumi episode metadata, prefer `eps_count` over `total_episodes`; determine aired episodes from main episode list (`type=0`, `status/airdate`) and, when `v0/subjects` lacks episode array, fetch `/v0/episodes` and merge before computing. Frontend status text must use `episodes/totalEpisodes/isFinished` only, and must not infer completion from `remarks`.
- Content sync safety: In ingest/followup update paths, merge episode fields with existing DB values to prevent regression (`episodes` accidentally dropping to `0`, `remarks` regressing from `更新至X集` to `更新中`).
- Alias workflow: Keep aliases as first-class metadata across Bangumi detail parse, DB persistence, resource match keyword generation, and admin content editing/card display.
