# elysAnime Admin (Vitesse-Admin 风格重构)

后台已按 Vitesse-Admin 常用规范重构：

- Vue 3 + Vite
- UnoCSS（原子化样式）
- Pinia（登录态与全局状态）
- 模块化目录（`pages / layouts / stores / services / router`）

## 开发

```bash
cd admin
npm install
npm run dev
```

## 构建

```bash
npm run build
```

## 目录

```text
src/
  components/
  constants/
  layouts/
  pages/
  router/
  services/
  stores/
  styles/
  utils/
```
