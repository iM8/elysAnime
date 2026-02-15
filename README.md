# elysAnime

一个用于学习全栈工程实践的动漫内容平台样例项目，包含前台、后台和后端 API。  
核心目标是展示采集、匹配、审核、发布、权限控制等工程化流程。

## 中文说明

### 项目定位

- `elysAnime` 仅用于学习研究与工程实践演示。
- 项目不面向商业运营场景，不提供任何法律保证。

### 技术架构

- `frontend`: Vue 3 + Vite
- `admin`: Vue 3 + Vite + Pinia + UnoCSS
- `backend`: Node.js + Express + Prisma + MySQL

### 核心能力

- 公共站点：首页、目录、详情、搜索、播放页
- 管理后台：资源 API 管理、采集任务、匹配任务、手动检索、审核队列、栏目管理、RBAC
- 数据层：MySQL + Prisma 模型与种子初始化

### 快速开始

1. 安装依赖

```bash
cd backend && npm install
cd ../frontend && npm install
cd ../admin && npm install
```

2. 准备后端环境变量

```bash
cd ../backend
cp .env.example .env
```

3. 启动数据库（Docker）

```bash
cd ..
npm run dev:full
```

或者使用本地 MySQL，并手动执行：

```bash
cd backend
npm run prisma:push
npm run seed
cd ..
npm run dev:all
```

4. 访问地址

- 前台: [http://localhost:5173](http://localhost:5173)
- 后台: [http://localhost:5174](http://localhost:5174)
- 后端: [http://localhost:3000](http://localhost:3000)

### 合规与版权声明

- 请严格遵守你所在地区法律法规。
- 请仅接入你已获得合法授权的数据来源。
- 禁止将本项目用于未授权版权内容的抓取、传播或商业化分发。
- `/api/proxy` 默认受白名单约束，请在后端按合规要求配置 `PROXY_ALLOWED_HOSTS`。

### AI 声明

本项目代码主要由 AI 生成，作者未逐行审阅或手工改写。  
请仅用于学习研究，并在使用前自行完成安全、法律与版权合规审查。

### 贡献

欢迎通过 Issue 和 PR 参与改进。提交前请阅读：

- `CONTRIBUTING.md`
- `CODE_OF_CONDUCT.md`
- `SECURITY.md`

项目后续就拜托各位了，欢迎通过 Issues 和 PR 一起把它打磨得更好。

---

## English

### Project Positioning

- `elysAnime` is an educational full-stack sample project.
- It demonstrates engineering workflows, not production/legal readiness.

### Stack

- `frontend`: Vue 3 + Vite
- `admin`: Vue 3 + Vite + Pinia + UnoCSS
- `backend`: Node.js + Express + Prisma + MySQL

### Features

- Public site: home, catalog, detail, search, player
- Admin system: resource API management, ingest jobs, match jobs, manual match, review queue, columns, RBAC
- Data layer: Prisma schema and seed workflow

### Quick Start

1. Install dependencies

```bash
cd backend && npm install
cd ../frontend && npm install
cd ../admin && npm install
```

2. Prepare backend env

```bash
cd ../backend
cp .env.example .env
```

3. Start with Docker

```bash
cd ..
npm run dev:full
```

Or run with local MySQL:

```bash
cd backend
npm run prisma:push
npm run seed
cd ..
npm run dev:all
```

### Legal and Copyright Notice

- Follow all applicable laws in your jurisdiction.
- Only connect to data sources that you are legally authorized to use.
- Do not use this project to distribute or access unauthorized copyrighted content.
- `/api/proxy` is restricted by allowlisted hosts via `PROXY_ALLOWED_HOSTS`.

### AI Notice

This codebase is primarily AI-generated, and the maintainer has not manually reviewed or hand-edited every line.  
Use it for educational purposes only, and conduct your own security/legal/compliance review before any use.

### Contributing

Please read `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, and `SECURITY.md` before submitting changes.

From here on, the project is in your hands - issues and PRs are warmly welcome.
