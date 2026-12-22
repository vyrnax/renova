<div align="center">

# Renova

**把装修进度、预算和采购，收进一页纸。**

施工台账 · 进度看板 · 采购清单，三合一装修工作台。

[![GitHub Stars](https://img.shields.io/github/stars/vyrnax/renova?style=for-the-badge&logo=github)](https://github.com/vyrnax/renova/stargazers)
[![GitHub Forks](https://img.shields.io/github/forks/vyrnax/renova?style=for-the-badge&logo=github)](https://github.com/vyrnax/renova/forks)
[![GitHub Issues](https://img.shields.io/github/issues/vyrnax/renova?style=for-the-badge&logo=github)](https://github.com/vyrnax/renova/issues)
[![Last Commit](https://img.shields.io/github/last-commit/vyrnax/renova?style=for-the-badge&logo=git)](https://github.com/vyrnax/renova/commits)
[![License](https://img.shields.io/github/license/vyrnax/renova?style=for-the-badge)](https://github.com/vyrnax/renova/blob/main/LICENSE)

![React](https://img.shields.io/badge/React-前端-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-类型安全-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-构建-646CFF?style=flat-square&logo=vite&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-后端-3ECF8E?style=flat-square&logo=supabase&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-可安装-5A0FC8?style=flat-square&logo=pwa&logoColor=white)

[快速开始](#-快速开始) · [核心功能](#-核心功能) · [技术栈](#-技术栈) · [部署](#-部署) · [FAQ](#-faq) · [贡献](#-贡献)

---

## ✨ Renova 是什么？

Renova 是一个面向**个人与家庭装修场景**的轻量进度管理工具。

它不做大而全的工程管理系统，而是把装修中最容易散落的信息收拢到同一个工作台：

- **施工台账**：阶段 + 明细，进度不再靠反复问
- **进度看板**：项目总体 + 当前阶段，甘特图与环形图一眼看清
- **采购清单**：施工方 / 自购 / 待定，明细与采购任务联动
- **预算流水**：材料清单 + 支出流水双表模型，实际支出口径统一
- **多人协作**：多项目切换，管理员 / 编辑 / 只读三级权限

> 打开手机，就能看到一页纸式的装修状态。

---

## 🎯 为什么选择 Renova？

| 装修中的常见痛点         | Renova 的做法                                                |
| ------------------------ | ------------------------------------------------------------ |
| 进度靠问、状态靠猜       | 以「阶段 / 明细」为骨架，支持状态流转弹窗化与延期自动落库    |
| 预算和实际支出对不上     | 材料清单 + 支出流水双表模型，实际支出以流水为唯一口径        |
| 采购清单和施工明细两张皮 | 明细与采购合并，通过「施工方 / 自购 / 待定」字段切换视图     |
| 家人、施工方协作混乱     | 多项目切换 + 管理员 / 编辑 / 只读三级角色                    |
| 进度不直观               | 仪表盘采用「项目总体 + 当前阶段」双块布局，接入 G2 环形图与甘特图 |

---

## 🧭 工作模型

```mermaid
flowchart LR
  A[业主 / 家人 / 施工方] --> B[阶段与明细]
  B --> C[状态流转 & 延期记录]
  B --> D[仪表盘：项目总体 + 当前阶段]
  D --> E[G2 环形图 / 甘特图]
  B --> F[采购任务视图]
  B --> G[材料清单]
  G --> H[支出流水]
  H --> I[预算对比]
```

Renova 的核心不是“记录更多”，而是让**进度、预算、采购**在同一条数据链上流动。

---

## 🚀 核心功能

### 📋 结构化进度跟踪

- 以「阶段」和「明细」管理装修进度
- 阶段与明细支持启用 / 禁用，适应不同装修范围
- 状态流转弹窗化，变更路径更清晰
- 延期自动落库，方便追溯工期问题
- 已覆盖软装家电等装修阶段

### 📊 可视化仪表盘

- 「项目总体 + 当前阶段」双块布局
- 接入 G2 环形图与甘特图
- 直观展示阶段时间安排与整体进度
- 当前阶段聚焦，减少信息噪音

### 💰 预算与采购联动

- 材料清单 + 支出流水双表模型
- 实际支出以支出流水为唯一口径
- 明细与采购合并，通过字段区分「施工方 / 自购 / 待定」
- 同一页面切换「台账视图」与「采购任务视图」

### 👥 多人协作与权限

- 支持多项目切换
- 管理员 / 编辑 / 只读三级角色
- 适合业主、家人和施工方共同使用
- 不同角色看到和能改的内容清晰分离

### 📦 导入与 PWA

- 支持批量导入优化
- 支持 PWA，可安装到桌面 / 手机
- 纯前端 SPA，部署门槛低

---

## 🛠 技术栈

| 层级     | 技术                                |
| -------- | ----------------------------------- |
| 前端框架 | Vite + React + TypeScript           |
| 后端服务 | Supabase（数据库 / Auth / Storage） |
| 图表     | AntV G2                             |
| 应用形态 | 纯前端 SPA + PWA                    |
| 数据交互 | Supabase Client                     |

---

## ⚡ 快速开始

### 1. 克隆仓库

```bash
git clone https://github.com/vyrnax/renova.git
cd renova
```

### 2. 安装依赖

```bash
npm install
```

### 3. 配置环境变量

```bash
cp .env.example .env.local
```

在 `.env.local` 中填写 Supabase 配置：

```env
VITE_SUPABASE_URL=your-supabase-url
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
```

> 请先在 Supabase 中创建项目，并按仓库内的 SQL / 迁移文件完成数据库初始化与 Auth 配置。具体以仓库实际文件为准。

### 4. 启动开发环境

```bash
npm run dev
```

### 5. 构建生产版本

```bash
npm run build
npm run preview
```

---

## 📁 项目结构

```text
renova/
├─ src/             # React 前端源码
├─ docs/            # 产品计划与说明文档，如 PLAN.md
├─ public/          # 静态资源与 PWA 资源
├─ .env.example     # 环境变量示例
├─ package.json
└─ ...
```

> 目录与脚本以仓库实际内容为准。

---

## 🌐 部署

Renova 是纯前端 SPA，可部署到任意静态托管平台，例如 Vercel、Netlify、Cloudflare Pages 等。

部署时请确保：

1. 配置 `VITE_SUPABASE_URL` 与 `VITE_SUPABASE_ANON_KEY`
2. 构建命令使用 `npm run build`
3. 输出目录按构建工具默认配置
4. 为 SPA 路由配置 fallback 到 `index.html`

---

## 🗺 路线图

围绕 `docs/PLAN.md` 持续迭代，近期重点包括：

- 完善阶段 / 明细的启用与禁用体验
- 优化状态流转弹窗与延期自动落库
- 打磨「项目总体 + 当前阶段」仪表盘
- 增强 G2 环形图与甘特图的可读性
- 优化批量导入与 PWA 使用体验
- 持续完善多项目与权限协作细节

> 路线图可能随实际开发调整，以仓库 Issue 与 `docs/PLAN.md` 为准。

---

## ❓ FAQ

<details>
<summary><strong>Renova 是免费的吗？</strong></summary>

Renova 是开源项目，代码可自由查看与使用。具体授权范围请以仓库 `LICENSE` 文件为准。

<details>
<summary><strong>数据存储在哪里？</strong></summary>

数据存储在你自己配置的 Supabase 项目中。Renova 本身是前端应用，不提供官方托管数据库。

<details>
<summary><strong>支持多人一起管理装修吗？</strong></summary>

支持。Renova 提供多项目切换，以及管理员 / 编辑 / 只读三级角色，适合业主、家人和施工方协作。

<details>
<summary><strong>和 Excel / 表格相比有什么区别？</strong></summary>

Excel 更灵活，但需要自己设计字段、权限和视图。Renova 把「阶段进度、预算流水、采购任务、甘特图、权限协作」做成了结构化工作台，打开就能看，减少重复搭建成本。

<details>
<summary><strong>可以离线使用吗？</strong></summary>

Renova 支持 PWA，可安装到桌面或手机。离线能力取决于具体缓存策略与浏览器环境；数据读写仍需要连接 Supabase。

---

## 🤝 贡献

欢迎提交 Issue 和 PR。

```bash
# 1. Fork 仓库
# 2. 创建分支
git checkout -b feat/your-feature

# 3. 开发并提交
git commit -m "feat: your feature"

# 4. 推送并创建 Pull Request
git push origin feat/your-feature
```

提交前建议：

- 保持 TypeScript 类型清晰
- 尽量补充必要的说明或测试
- 涉及 UI 变更时附上截图或录屏
- 大改动先开 Issue 讨论

---

## 🙏 致谢

感谢以下开源项目与服务：

- [React](https://react.dev/)
- [Vite](https://vitejs.dev/)
- [TypeScript](https://www.typescriptlang.org/)
- [Supabase](https://supabase.com/)
- [AntV G2](https://g2.antv.antgroup.com/)

---

## 📄 License

以仓库 [LICENSE](https://github.com/vyrnax/renova/blob/main/LICENSE) 文件为准。

---

<div align="center">

**Renova — 装修进度，一页纸看清。**

如果这个项目对你有帮助，欢迎点一个 ⭐ Star。
