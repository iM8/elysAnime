# Contributing / 贡献指南

感谢你愿意参与 `elysAnime`。

## Before You Start / 开始之前

- This project is for educational purposes.
- Please follow local laws and copyright rules.
- Do not submit hardcoded third-party copyrighted content.

本项目主要用于学习研究。请严格遵守你所在地区的法律法规与版权要求，不要提交任何硬编码的侵权资源内容。

## How To Contribute / 如何贡献

1. Fork this repository and create a feature branch.
2. Keep changes focused and small.
3. Add or update docs if behavior changes.
4. Run builds before opening PR:
   - `cd frontend && npm run build`
   - `cd admin && npm run build`
   - `cd backend && node --check src/server.js`
5. Open a PR with:
   - What changed
   - Why this change is needed
   - How it was tested

## Pull Request Rules / PR 要求

- No destructive git history rewrites.
- Do not commit secrets (`.env`, tokens, private keys).
- Keep user-facing Chinese copy consistent with current style.
- Security- and legal-related changes should include risk notes.

## Community Expectation / 社区协作

请尊重每位贡献者，讨论问题时聚焦事实与改进方案。  
项目后续就拜托各位了，欢迎通过 Issues 和 PR 一起把它打磨得更好。
