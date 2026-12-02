# Renova · 装修进度管理软件 MVP 产品计划书

> 版本：v1.0　　编写日期：2026-12-01　　状态：已定稿，可直接交付实施
>
> 技术约束：**纯前端 SPA + Supabase**（PostgreSQL / Auth / Storage / RLS），不自建后端、不写 Edge Function。

---

## 目录

- [一、摘要与已确认决策](#一摘要与已确认决策)
- [二、信息架构与导航](#二信息架构与导航)
- [三、页面功能规格](#三页面功能规格)
- [四、数据模型（Supabase PostgreSQL）](#四数据模型supabase-postgresql)
- [五、权限与协作](#五权限与协作)
- [六、计算口径](#六计算口径数据库端实现前端只渲染)
- [七、技术实现](#七技术实现)
- [八、里程碑与验收标准](#八里程碑与验收标准)
- [九、测试计划](#九测试计划)
- [十、假设与已知边界](#十假设与已知边界)

---

## 一、摘要与已确认决策

### 1.1 产品定义

面向个人/家庭装修场景的 **「施工台账 + 进度看板 + 采购清单」三合一** 移动端优先工具，支持多人（业主 / 家人 / 施工方）按角色协作。

### 1.2 要解决的问题

装修过程中信息分散在聊天记录、备忘录、表格和脑子里，导致：

- 进度靠问，不知道现在到底做到哪一步；
- 预算和实际支出对不上，花超了才发现；
- 该自己买的东西没有清单，到了现场才想起漏了；
- 图纸、方案、材料信息散落各处，要用时找不到。

目标不是做「大而全的工程管理系统」，而是让装修状态从「脑子里的模糊印象」变成「打开手机就能看到的一页纸」。

### 1.3 已确认决策

| 项 | 决策 |
|---|---|
| 技术栈 | Vite + React + TypeScript + Tailwind CSS + shadcn/ui |
| 终端 | 移动优先，桌面自适应（不做 PWA / 离线包） |
| 预算模型 | `materials`（清单）+ `expenses`（支出流水）双表，实际支出以流水为唯一口径 |
| 使用范围 | 多项目 + 多人共享协作 |
| 角色 | 三级：管理员 admin / 编辑 editor / 只读 viewer |
| 邀请方式 | 直接输入邮箱添加（纯前端可行，无需 Edge Function） |
| 模板 | 预置完整中文系统模板 + 用户可自建模板 |
| 图纸 | MVP 即支持 Supabase Storage 本地拍照 / 上传 |
| 提醒 | 仅页面内（仪表盘风险区 + 待办区 + 页面徽标），不做推送 / 邮件 |
| 明细 vs 采购 | **合并**：一张 `materials` 表 + `procurement_type` 字段 + 页内分段控件切换视图 |

### 1.4 关于「明细」与「采购」为何合并

「采购」不是独立于「明细」的一类数据，而是明细的一种**使用场景**——就像购物清单不是和商品目录并列的东西，而是商品目录按「我要买」筛选出来的视图。

因此采用 **一份数据 + 一个归属字段 + 一个视图开关**：

- 一张 `materials` 表，用 `procurement_type`（施工方 / 自购 / 待定）表达归属；
- 明细页顶部放分段控件 `[全部] [自购] [待定]`，一次点击即可在「台账视图」与「采购任务视图」之间切换；
- 手机上 **一个页面、一次点击** 完成切换，既不用在两个菜单间来回跳转，也不会出现「明细里改了价格、采购里还是旧数据」的一致性问题。

### 1.5 三个必须提前规避的坑（本计划已内建对策）

1. **实际支出只能有一个口径** —— `materials` 不存 `actual_amount` 字段，实际金额一律由关联 `expenses` 汇总派生（视图计算），杜绝双口径导致的数据打架。
2. **纯前端下的邮箱邀请** —— 靠 `auth.jwt() ->> 'email'` 比对 + `auth.users` 触发器回填 `user_id`，全程不依赖 `service_role` key。
3. **照片必须前端压缩** —— 否则 Supabase 免费 1GB Storage 额度会被十几张现场照片吃满。

---

## 二、信息架构与导航

### 2.1 路由表

```text
未登录     /login  /register  /forgot-password

已登录     /projects                        项目列表（多项目切换）
           /p/:pid                          仪表盘（主页）
           /p/:pid/phases                   阶段总览
           /p/:pid/phases/:phId?tab=        阶段详情：plan | drawings | items
           /p/:pid/expenses                 支出流水（全局台账）
           /p/:pid/budget                   预算分析（类别对比）
           /p/:pid/todos                    待办与验收（跨阶段汇总）
           /p/:pid/members                  成员与权限
           /p/:pid/settings                 项目设置
           /templates                       模板管理（系统只读 + 我的模板）
```

### 2.2 导航结构

**手机端底部导航（5 个）**：仪表盘 / 阶段 / 待办 / 支出 / 更多（成员、设置、模板、切换项目、账号）。

**桌面端**：左侧固定边栏展开全部条目，内容区最大宽度 1200px 居中。

**阶段内导航采用钻取式（Drill-Down）**：进入阶段后顶部为「返回 + 阶段切换器（横向滚动标签）」，下方为「方案 / 图纸 / 明细」三个 Tab，一次只渲染一个 Tab。

> 不使用多层汉堡菜单：7 个阶段 × 3 个二级页面塞进汉堡菜单会变成「一堵可滚动的列表墙」，发现性差。钻取式「一次一层、每层有明确返回路径」更符合移动端原生导航习惯。

### 2.3 阶段二级菜单：3 个而非 4 个

```text
├── 仪表盘（主页）
└── 阶段菜单
     ├── 拆改        ├── 方案  ├── 图纸  └── 明细（内含采购视图）
     ├── 水电改造    ├── 方案  ├── 图纸  └── 明细
     └── 泥瓦 / 木工 / 油漆 / 安装 / 收尾验收   （同上）
```

---

## 三、页面功能规格

### 3.1 仪表盘（主页）

仪表盘回答四个问题：**做到哪了？钱花超没有？哪里拖了？我现在要干什么？**

| 卡片 | 内容 |
|---|---|
| 总进度 | 加权总进度环形图 + 当前阶段名 + 剩余天数（超期显示负数红标） |
| 阶段进度条 | 各阶段横向进度条列表，延期项标红，点击进阶段 |
| 预算概览 | 总预算 / 已支出 / 剩余 三数字 + 按类别「预算 vs 实际」双向条形图，超支类别标红 |
| 风险提示 | 延期阶段、超预算类别、计划结束日 7 天内仍未完成的进行中阶段 |
| 待办事项 | 未完成验收项、`procurement_type=自购` 且状态为待选/已选（未下单）的明细、暂停超过 7 天的阶段 |
| 项目动态 | 最近 20 条协作活动日志（谁在何时改了什么） |

数据统一由 RPC `get_dashboard(project_id)` 一次返回，**前端不做全量聚合**。首屏请求数 ≤ 3。

> 不要把仪表盘汇总计算放在 React 组件里：用视图 / RPC 在数据库端算好总进度、分类合计、延期列表，前端只渲染。这样口径统一，打开速度也不会随明细条数线性变差。

### 3.2 阶段总览

按 `sort_order` 列出阶段卡片：名称、状态徽标、计划 / 实际起止日期、工期、进度条、权重、该阶段自购待办数角标。

支持：拖拽排序、新增空白阶段、从模板追加阶段、删除（二次确认，提示会级联删除明细 / 支出 / 文件）。

### 3.3 阶段详情 · 方案 Tab

回答「这个阶段**做什么、改什么、怎么做**」。结构化展示，全部可编辑（只读角色隐藏编辑控件）：

| 内容块 | 数据来源 | 说明 |
|---|---|---|
| 工作范围 | `phases.scope` | 本阶段包含哪些施工 / 改造项（如水电改造：水路布管、电路布线、开关插座定位） |
| 方案要点 | checklist `type=key_point` | 该阶段关键决策与专业设计规划要点，可勾选 |
| 前置条件 | `type=precondition` | 进入本阶段前必须完成的事（如「拆改完成并清运垃圾」） |
| 注意事项 | `type=notice` | 施工过程需要留意的事项 |
| 风险提醒 | `type=risk` | 容易踩坑的点（如水电阶段点位确认清单） |
| 验收标准 | `type=acceptance` | 勾选式验收清单，未完成数在待办中心汇总 |

另设阶段基础信息折叠区：状态、实际开始日期、预计工期、进度来源（自动 / 手动）、权重。

> 方案内容来自**阶段模板**（创建项目时一键生成标准内容），也允许用户编辑追加。模板解决「小白不知道每个阶段该写什么」，编辑能力解决「我家有特殊情况」。

### 3.4 阶段详情 · 图纸 Tab

- Supabase Storage 私有桶上传，支持**手机拍照直传**、多选、粘贴；
- 缩略图网格（手机 2 列 / 桌面 4–6 列），点击全屏预览 + 左右滑动；
- 类型筛选：设计图 / 效果图 / 施工图 / 现场照片 / 合同报价 / 其他；
- 每条可加备注，显示上传者与上传时间；
- 上传前前端强制压缩（见 7.5），显示进度条，失败可重试。

### 3.5 阶段详情 · 明细 Tab（含采购视图）

**整个工具使用频率最高的页面**，需重点打磨手机端交互。

- 顶部分段控件（Segmented Control）：**[全部] [自购] [待定]**（按 `procurement_type` 过滤）
  - **全部**：该阶段所有材料 / 物品，完整台账，用于核对数量和预算；
  - **自购**：`procurement_type = 自购`，即采购清单，按 `procurement_status` 分组，**逛建材市场时打开这一屏即可**；
  - **待定**：还没决定由谁提供的项，避免遗漏。
- 次级筛选：类别、采购状态；
- 手机行展示：名称 / 品牌型号 / 数量+单位 / 采购状态徽标 / 自购标记；
- 编辑用**底部抽屉（Sheet）**，不跳页；
- 完整字段：名称、类别、品牌型号、规格尺寸、数量、单位、单价、预算金额、实际金额（**只读派生**）、采购归属、采购状态、商家 / 链接、下单日期、到货日期、安装日期、**是否计入预算**、备注；
- 「自购」分段下按 `procurement_status` 分组展示（待选 → 已选 → 已下单 → 已到货 → 已安装），支持**单击徽标快速流转到下一状态**；
- 行内「记一笔支出」快捷入口：预填 `material_id`、`phase_id`、金额；
- 支持导出 CSV（UTF-8 BOM，兼容 Excel）。

### 3.6 支出流水

全局台账（跨阶段）：日期、标题、类别、金额、关联阶段、关联明细、支付方式、商家、票据照片、备注、录入人。

支持按类别 / 阶段 / 日期区间筛选，月度小计。**这是唯一的实际支出口径**，人工费、设计费、垃圾清运等非实物支出都在这里录入。

### 3.7 预算分析

按类别的「预算 / 实际 / 差额 / 使用率」表格 + 占比环形图：

```text
预算 = materials.budget_amount（counts_in_budget = true）汇总
实际 = expenses.amount 汇总
差额 = 预算 - 实际（负数即超支）
```

点击类别钻取到对应明细与流水列表。

### 3.8 待办与验收

跨阶段汇总三处：未完成验收项、自购未下单明细、归属待定明细。按紧急度排序（延期阶段优先），点击直达对应阶段 Tab 并定位到该行。

### 3.9 成员与权限

- 输入邮箱 + 选角色 → 添加成员（写入 `project_members.user_email`）；
- 成员列表：显示名（未注册显示「待注册」）、邮箱、角色下拉、移除按钮；
- 项目所有者（owner）**不可被降级或移除**，UI 显示皇冠标识；
- 明确提示文案：「对方需使用该邮箱注册 / 登录后才能看到本项目」。

### 3.10 项目设置

项目名称、地址、总预算、开工 / 预计完工日期、项目状态、**进度口径**（含开始当天 / 不含开始当天）、**总进度算法**（加权 / 平均）、阶段模板选择、类别管理（追加自定义类别）、Storage 已用容量、危险操作（归档 / 删除项目）。

### 3.11 模板管理

- **系统模板（只读）**：拆改、水电改造、泥瓦、木工、油漆、安装、收尾验收等 7–9 个，每个含默认工期、默认权重、工作范围、方案要点、前置条件、注意事项、验收项；
- **我的模板**：可从现有阶段「另存为模板」，可增删改、排序、删除。

---

## 四、数据模型（Supabase PostgreSQL）

### 4.1 枚举类型

> 数据库存英文 code，中文文案统一放 `src/lib/dict.ts` 字典，**禁止中英混杂**。

```text
project_status        : planning | in_progress | paused | completed | archived
phase_status          : not_started | in_progress | paused | completed | delayed
progress_source       : auto | manual
progress_mode         : include_start_day | exclude_start_day
weight_mode           : weighted | average
member_role           : admin | editor | viewer
procurement_type      : contractor | self | pending      -- 施工方提供 / 自购 / 待定
procurement_status    : to_select | selected | ordered | arrived | installed | cancelled
checklist_item_type   : key_point | precondition | notice | risk | acceptance
checklist_status      : pending | done | skipped
file_type             : design | render | construction | site_photo | contract | quote | receipt | other
payment_method        : cash | wechat | alipay | card | loan | other
```

### 4.2 中文文案映射（示例）

```text
procurement_type   : contractor=施工方提供  self=自购  pending=待定
procurement_status : to_select=待选  selected=已选  ordered=已下单
                     arrived=已到货  installed=已安装  cancelled=已取消
phase_status       : not_started=未开始  in_progress=进行中  paused=暂停
                     completed=已完成  delayed=延期
```

### 4.3 表结构

```text
profiles              id(pk, = auth.users.id), display_name, avatar_url, created_at, updated_at

projects              id, owner_id(→auth.users), name, address, total_budget numeric(12,2),
                      start_date, expected_end_date, status, progress_mode, weight_mode,
                      created_at, updated_at

project_members       id, project_id, user_email(lower), user_id(nullable), role,
                      invited_by, created_at, joined_at
                      unique(project_id, user_email)

phases                id, project_id, name, description, scope text, status,
                      planned_start_date, actual_start_date, planned_duration_days int,
                      weight numeric(5,2), progress_source, manual_progress int,
                      sort_order, created_at, updated_at, created_by

phase_checklist_items id, project_id, phase_id, title, detail, type, required bool,
                      status, sort_order, created_at, updated_at

materials             id, project_id, phase_id, name, category_id, brand_model, spec,
                      quantity numeric(10,2), unit, unit_price numeric(12,2),
                      budget_amount numeric(12,2),
                      procurement_type, procurement_status, supplier, supplier_url,
                      order_date, arrival_date, install_date,
                      counts_in_budget bool default true,
                      notes, sort_order, created_at, updated_at, created_by

expenses              id, project_id, phase_id(nullable), material_id(nullable),
                      title, category_id, amount numeric(12,2), paid_date,
                      payment_method, supplier, receipt_file_id(nullable),
                      notes, created_at, updated_at, created_by

categories            id, project_id(nullable = 系统类别), name, kind(material|expense|both),
                      sort_order, created_at

project_files         id, project_id, phase_id(nullable), file_type, storage_path,
                      file_name, mime_type, size_bytes, notes, uploaded_by, created_at

phase_templates       id, name, description, is_system bool, owner_id(nullable),
                      default_duration_days, default_weight, sort_order, created_at, updated_at

phase_template_items  id, template_id, type(checklist_item_type), title, detail,
                      required bool, sort_order

activity_logs         id, project_id, actor_id, action, entity_type, entity_id,
                      summary text, created_at
```

### 4.4 关键约束

- 除 `phases` 外，所有子表（`materials` / `expenses` / `phase_checklist_items` / `project_files` / `activity_logs`）**冗余存 `project_id NOT NULL`**，使 RLS 策略无需多级 join，同时避免策略递归。
- 子表 `project_id` 由触发器校验与父行一致（如 `materials.phase_id` 所属阶段的 `project_id` 必须等于 `materials.project_id`）。
- 级联删除：`projects → phases → (materials / phase_checklist_items)`、`project_files`、`expenses` 全部 `ON DELETE CASCADE`。
- `materials` **不存 `actual_amount`**，实际金额一律由关联 `expenses` 汇总派生（见 6.4），杜绝双口径。
- `expenses.amount` 加 `CHECK (amount > 0)`；`materials.quantity / unit_price / budget_amount` 加 `CHECK (>= 0)`。
- `project_members` 加 `unique(project_id, user_email)` 防重复邀请；`user_email` 统一 `lower()` 存储。

### 4.5 视图（`security_invoker = on`，继承 RLS）

> 约定：**前端读视图、写基表**。视图统一 `v_` 前缀。

```text
v_projects   projects + my_role(project_role(id)) + member_count
             + total_progress + planned_total + actual_total + is_delayed

v_phases     phases + progress(计算) + planned_end_date + is_delayed + days_left
             + self_purchase_pending_count + acceptance_pending_count

v_materials  materials + actual_amount(lateral sum expenses) + category_name
             + budget_diff + is_over_budget

v_costs      按 project_id + category 聚合：planned / actual / diff / usage_rate
```

### 4.6 函数与 RPC

```sql
-- SECURITY DEFINER + STABLE + SET search_path = ''，供 RLS 策略调用，避免递归
public.current_email()      returns text          -- lower(auth.jwt() ->> 'email')
public.project_role(p uuid) returns member_role
    -- owner_id = auth.uid() → 'admin'；否则查 project_members
    -- 优先按 user_id 匹配，回退按 user_email 匹配
public.can_view(p uuid)     returns bool
public.can_edit(p uuid)     returns bool          -- role in (admin, editor)
public.can_admin(p uuid)    returns bool          -- role = admin 或本人是 owner
public.calc_phase_progress(
    p_status phase_status, p_source progress_source, p_manual int,
    p_start date, p_duration int, p_mode progress_mode, p_today date
) returns int                                     -- 口径见 6.1

-- 业务 RPC
public.instantiate_templates(p_project uuid, p_template_ids uuid[]) returns setof uuid
    -- 单事务批量生成 phases + checklist_items，避免 N+1 与半成功
public.get_dashboard(p_project uuid) returns jsonb
    -- { total_progress, phases[], budget{planned,actual,remaining,by_category[]},
    --   risks[], todos[], activities[] }
public.my_projects() returns setof v_projects
```

### 4.7 触发器

| 触发器 | 时机 | 行为 |
|---|---|---|
| `on_auth_user_created` | auth.users INSERT | 创建 `profiles` 行；回填 `project_members.user_id`（where `lower(user_email) = lower(new.email)`）并写 `joined_at` |
| `set_updated_at` | 各表 UPDATE | 自动写 `updated_at = now()` |
| `write_activity_log` | phases / materials / expenses / project_files / project_members 的增删改 | 写入 `activity_logs`（SECURITY DEFINER，中文 summary，如「张三 更新了明细『瓷砖』的采购状态为已下单」） |
| `ensure_project_id_match` | materials / expenses / checklist / files 的 INSERT+UPDATE | 校验 `project_id` 与父行一致，不一致则 RAISE |

### 4.8 Storage

- 私有桶 `project-files`，路径 `{project_id}/{phase_id|'general'}/{uuid}.{ext}`；
- 策略：读 `can_view((storage.foldername(name))[1]::uuid)`；写 / 删 `can_edit(...)`；
- 前端一律用 `createSignedUrl`（有效期 3600s），TanStack Query 缓存，**不暴露永久公开链接**。

### 4.9 种子数据

`supabase/seed.sql`：

- **系统阶段模板**（7–9 个，含完整中文方案要点 / 前置条件 / 注意事项 / 验收项）：拆改(5%)、水电改造(20%)、泥瓦(20%)、木工(15%)、油漆(15%)、安装(20%)、收尾验收(5%)；
- **系统类别**：建材、主材、辅料、家具、家电、软装、五金、智能设备、人工费、设计费、拆改清运、管理费、其他；
- **演示项目**：仅本地开发环境。

---

## 五、权限与协作

### 5.1 RLS 策略矩阵

所有表 `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`，**默认拒绝**。

| 表 | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| profiles | 本人 or 同项目成员 | 触发器 | 本人 | — |
| projects | `can_view(id)` | `owner_id = auth.uid()` | `can_admin(id)` | `owner_id = auth.uid()` |
| project_members | `can_view(project_id)` | `can_admin(project_id)` | `can_admin(project_id)` | `can_admin(project_id)` 且目标非 owner |
| phases | `can_view(project_id)` | `can_edit(project_id)` | `can_edit(project_id)` | `can_edit(project_id)` |
| phase_checklist_items | 同上 | 同上 | 同上 | 同上 |
| materials | 同上 | 同上 | 同上 | 同上 |
| expenses | 同上 | 同上 | 同上 | 同上 |
| project_files | 同上 | 同上 | 同上 | 同上 |
| categories | 系统行 `true`；项目行 `can_view(project_id)` | `can_edit(project_id)` | `can_edit(project_id)` | `can_edit(project_id)` |
| phase_templates | `is_system` or `owner_id = auth.uid()` | `owner_id = auth.uid()` | `owner_id = auth.uid()` | `owner_id = auth.uid()` |
| phase_template_items | 随父模板可见性 | `owner_id` 校验 | `owner_id` 校验 | `owner_id` 校验 |
| activity_logs | `can_view(project_id)` | 仅触发器 | — | — |

**安全要点**

- 成员表 INSERT 必须校验 `can_admin(project_id)`，防止任意用户把自己插成 admin；
- 用户不能修改自己的 `role` 提权（UPDATE 策略要求 `can_admin`，且禁止非 owner 修改 owner 行）；
- `service_role` key **严禁**进入前端仓库；`.env` 仅存 `VITE_SUPABASE_URL` 与 `VITE_SUPABASE_ANON_KEY`；`.env.example` 入库、`.env*` 加入 `.gitignore`；
- 前端隐藏按钮只是体验，**权限以 RLS 为准**；所有 mutation 需处理 403 / RLS 拒绝并给出中文提示；
- helper 函数必须 `SECURITY DEFINER` + `STABLE` + `SET search_path = ''`，否则子表策略会递归查询 `project_members` 造成性能塌陷或死循环。

### 5.2 邮箱邀请流程（纯前端可行）

```text
① 管理员在成员页输入邮箱 + 角色
   → INSERT project_members(user_email = lower(邮箱), user_id = null, role)
② 对方用该邮箱注册 / 登录
   → on_auth_user_created 触发器回填 user_id 与 joined_at
③ 对方访问 /projects，通过 my_projects() 直接看到该项目
   → 无需邀请码，无需 Edge Function，无需 service_role key
④ 若对方用了别的邮箱注册
   → 成员列表显示「待注册」，管理员可改邮箱或移除后重加
⑤ OAuth 登录（如 Google）同样走 auth.jwt() ->> 'email'，统一 lower() 比较
   → 邮箱未验证时给出提示
```

> 为什么不能用 Supabase 自带的 `inviteUserByEmail`：它需要 `service_role` key，纯前端项目无法安全调用。邮箱预授权 + 触发器回填是纯前端下唯一可行且安全的方案。

### 5.3 角色能力对照

| 能力 | owner | admin | editor | viewer |
|---|---|---|---|---|
| 查看仪表盘 / 阶段 / 明细 / 支出 / 图纸 | ✓ | ✓ | ✓ | ✓ |
| 新增 / 修改 / 删除阶段、明细、支出、验收项、文件 | ✓ | ✓ | ✓ | ✗ |
| 修改项目设置（预算、工期、进度口径） | ✓ | ✓ | ✗ | ✗ |
| 管理成员（添加 / 改角色 / 移除） | ✓ | ✓ | ✗ | ✗ |
| 归档项目 | ✓ | ✓ | ✗ | ✗ |
| 删除项目 / 移除 owner | ✓ | ✗ | ✗ | ✗ |

### 5.4 前端角色 gating

`useProjectRole(projectId)` 从 `v_projects.my_role` 读取并放入 Query 缓存，派生 `canEdit` / `canAdmin` 布尔量，控制编辑控件、成员管理入口、设置页写操作的显隐与禁用态。

只读角色进入编辑态时展示锁定图标 + 说明气泡：「当前角色为只读，无法修改。请联系项目管理员」。

---

## 六、计算口径（数据库端实现，前端只渲染）

### 6.1 阶段进度

```text
status = completed                              → 100
status = not_started                            → 0
progress_source = manual                        → clamp(manual_progress, 0, 100)
progress_source = auto 且 actual_start_date 为空 → 0
auto 且 include_start_day                       → 已过天数 = floor((today - actual_start) / 1d) + 1
auto 且 exclude_start_day                       → 已过天数 = floor((today - actual_start) / 1d)
progress = clamp(round(已过天数 / planned_duration_days * 100), 0, 100)
duration <= 0 或 NULL                           → 0
```

**示例校验**（11-01 开工、工期 10 天）：

| 口径 | 11-03 | 11-05 |
|---|---|---|
| 含开始当天（默认） | 3/10 = **30%** | 5/10 = **50%** |
| 不含开始当天 | 2/10 = **20%** | 4/10 = **40%** |

默认 `include_start_day`，更符合「11月1日当天已经开始施工」的直觉。项目设置中可切换。

### 6.2 计划结束日与延期

```text
基准日            = coalesce(actual_start_date, planned_start_date)
planned_end_date  = 基准日 + duration - 1 天   （含开始当天口径）
                  = 基准日 + duration     天   （不含开始当天口径）
is_delayed        = status <> 'completed' AND planned_end_date < today
days_left         = planned_end_date - today   （可为负）
```

### 6.3 总进度

```text
weighted : Σ(progress × weight) / Σ(weight)；Σweight = 0 时回退 average
average  : Σ progress / 阶段数（无阶段 → 0）
```

系统模板默认权重：拆改 5、水电改造 20、泥瓦 20、木工 15、油漆 15、安装 20、收尾验收 5，用户可调整。

> 不建议简单平均：装修中水电、泥瓦、木工的工作量和重要性天然不同，加权更贴近真实体感。默认使用加权模式。

### 6.4 预算与实际（唯一口径）

```text
planned(类别) = Σ materials.budget_amount where counts_in_budget = true，按 category 分组
actual(类别)  = Σ expenses.amount，按 category 分组
diff          = planned - actual          （负数即超支）
usage_rate    = actual / nullif(planned, 0)

material.actual_amount = Σ expenses.amount where material_id = 该明细   ← 派生，不落库
项目已支出   = Σ 全部 expenses.amount（含未关联明细的人工费 / 设计费等）
```

`counts_in_budget = false` 的明细：**预算不计入，但关联支出仍计入实际**（对齐同类产品做法，例如某些赠品或甲供材）。

### 6.5 风险与待办生成规则

```text
风险：
  - is_delayed 的阶段
  - usage_rate > 1 的类别（超预算）
  - days_left <= 7 且 status = in_progress 的阶段（工期临近）
  - paused 超过 7 天的阶段

待办：
  - checklist type in (acceptance, precondition) 且 status = pending
  - procurement_type = self 且 procurement_status in (to_select, selected)
  - procurement_type = pending（归属未定，需尽快确认）
```

排序：延期阶段 > 工期临近 > 待下单自购 > 归属待定 > 验收项。

### 6.6 时区

统一 `Asia/Shanghai`。所有「今天」按该时区计算，日期字段存 `date` 而非 `timestamptz`，避免跨时区偏移导致进度差一天。

---

## 七、技术实现

### 7.1 技术栈与依赖

```text
构建   Vite 7 + @vitejs/plugin-react + TypeScript(strict)
路由   react-router-dom v7（createBrowserRouter）
数据   @supabase/supabase-js v2 + @tanstack/react-query v5（缓存、乐观更新、失效）
UI     Tailwind CSS v4 + shadcn/ui + lucide-react + recharts（图表）
表单   react-hook-form + zod（schema 与数据库枚举对齐）
状态   zustand（当前项目、阶段 Tab、明细分段等 UI 状态）
工具   date-fns（日期口径计算）、browser-image-compression、clsx / tailwind-merge
测试   vitest + @testing-library/react + playwright（E2E）
规范   ESLint + Prettier；pnpm 作为唯一包管理器（Node 24 已就绪）
```

- 路由级 `lazy()` 拆包；
- `queryClient` 默认 `staleTime: 30s`、`refetchOnWindowFocus: true`（回到前台即刷新进度与提醒）；
- shadcn/ui 按需引入组件，移动端组件优先用 `Sheet`（底部抽屉）、`Tabs`、`SegmentedControl` 模式。

### 7.2 目录结构

```text
src/
  app/            router.tsx, providers.tsx, queryClient.ts
  lib/            supabase.ts, dict.ts(中文字典), dates.ts, format.ts,
                  csv.ts, image.ts, utils.ts
  hooks/          useAuth, useProject, useProjectRole, usePhases,
                  useMaterials, useExpenses, useDashboard, useTodos
  features/
    auth/         login, register, forgot-password, AuthGuard
    projects/     列表、创建、切换
    dashboard/    仪表盘各卡片
    phases/       阶段总览、阶段详情外壳、阶段切换器
    plan/         方案 Tab
    drawings/     图纸 Tab + 上传
    items/        明细 Tab（含采购分段视图）
    expenses/     支出流水
    budget/       预算分析
    todos/        待办与验收
    members/      成员与权限
    settings/     项目设置
    templates/    模板管理
  components/     ui/(shadcn) + 共享业务组件
                  (ProgressRing, StatusBadge, EmptyState, PageHeader, AmountText)
  types/          database.ts（supabase gen types 生成，禁止手写）
                  views.ts（视图与 RPC 返回类型手写补充）

supabase/
  migrations/     0001_init_schema.sql     表、枚举、索引、约束
                  0002_rls_helpers.sql     helper 函数
                  0003_policies.sql        RLS 策略
                  0004_views_rpc.sql       视图与业务 RPC
                  0005_triggers.sql        触发器
                  0006_storage.sql         Storage 桶与策略
  seed.sql        系统模板、系统类别、演示项目
  config.toml
```

**按 feature 组织**（组件 / hooks / api / 类型同目录），避免大杂烩 `components/`。

### 7.3 类型安全

用 `supabase gen types typescript` 生成 `src/types/database.ts`，并在本地脚本 / CI 中校验是否与线上 schema 同步。视图与 RPC 返回类型手写补充到 `src/types/views.ts`。

### 7.4 乐观更新与错误处理

- 明细状态流转、验收项勾选、支出录入采用**乐观更新 + 失败回滚 + 中文 toast**；
- RLS 拒绝（403）单独提示：「你没有该操作的权限（当前角色：只读）」；
- 网络异常统一提示「网络异常，请重试」，并保留用户输入；
- 并发编辑：更新时带原 `updated_at` 作为条件（乐观并发），冲突则提示「数据已被他人修改，请刷新后重试」。

### 7.5 图片压缩（必做）

上传前：最长边 > 1600px 或体积 > 800KB 时，压缩到**最长边 1600px、JPEG quality 0.82**，原图不上传。

> 免费额度 1GB Storage，不压缩的话十几张现场照片就会吃满。设置页需显示已用容量并提供批量删除。

上传显示进度条，失败可单张重试；多图并行上传并发数限制为 3。

### 7.6 中文与编码规范（强制）

- 所有界面文案、代码注释、JSDoc、错误提示、Git 提交信息使用**简体中文**；标识符用英文；
- 全部源码文件使用 **UTF-8 without BOM**，严禁在文件起始写入 `\uFEFF`；
- **例外**：CSV 导出为兼容 Excel 需在数据流开头写入 UTF-8 BOM（这是数据文件，非源码文件）；
- 在 Windows 上通过 PowerShell 读写中文时显式指定 `-Encoding utf8NoBOM`；
- 所有 `interface` / `class` / `public` 方法必须有完整 JSDoc，`@param`、`@returns`、`@throws` 描述用简体中文。

### 7.7 部署

- Vercel（或 Cloudflare Pages）+ 环境变量注入；
- `supabase link` 管理云端项目；迁移用 `supabase db push`，本地开发用 `supabase start`；
- SPA 路由需配置 fallback 到 `index.html`（Vercel 用 `vercel.json` rewrites）；
- 生产环境开启 Supabase Auth 邮箱验证，配置 Site URL 与 Redirect URL。

### 7.8 性能预算

| 指标 | 目标 |
|---|---|
| 仪表盘首屏网络请求 | ≤ 3 次 |
| 100 条明细 + 10 阶段下打开仪表盘 | < 1s |
| 首屏 JS bundle（gzip） | < 250KB |
| 明细列表滚动 | 60fps，超过 50 条启用虚拟滚动 |

---

## 八、里程碑与验收标准

| 阶段 | 工期 | 内容 | 验收标准 |
|---|---|---|---|
| **M0 基建** | 2–3 天 | Vite/TS/Tailwind/shadcn 脚手架、路由骨架、Supabase client、Auth（注册 / 登录 / 找回密码）、profiles 触发器、env 校验、错误边界、中文字典 | 可注册登录，刷新保持会话，未登录访问受保护路由自动跳转 `/login` |
| **M1 数据层与项目** | 3–4 天 | 6 个迁移脚本（表 / 枚举 / RLS helper / 策略 / 视图 / RPC / 触发器 / Storage）、系统模板与类别种子、项目 CRUD、项目列表、设置页 | 本地 `supabase start` 后迁移全部通过；建项目后 `v_projects.my_role` 返回 `admin` |
| **M2 阶段与进度** | 4–5 天 | 模板一键生成阶段（RPC 单事务）、阶段总览、状态维护、进度自动计算、口径切换、延期标记、拖拽排序 | 修改实际开始日期 / 工期后进度条与延期标记即时正确；两种口径结果与 6.1 示例完全一致 |
| **M3 明细+采购+支出** | 5–7 天 | materials CRUD、分段视图、类别 / 状态筛选、底部抽屉编辑、expenses 流水 CRUD、派生实际金额、预算分析页、CSV 导出 | 「自购」分段只显示自购项；记一笔支出后明细实际金额与预算对比同步变化，**无重复计算** |
| **M4 协作与权限** | 3–4 天 | 成员管理（邮箱添加 / 改角色 / 移除）、三级角色 gating、`my_projects()`、活动日志展示、越权提示 | 用 viewer 账号登录看不到任何编辑控件，直接调 API 写入被 RLS 拒绝；新注册用户凭邮箱自动看到被邀请项目 |
| **M5 方案/图纸/待办** | 4–5 天 | 方案页结构化编辑 + 验收勾选、Storage 上传 / 预览 / 删除 / 筛选、图片压缩、待办中心 | 手机拍照 3 张上传耗时可接受且总增量 < 2MB；验收勾选后仪表盘待办数减少 |
| **M6 仪表盘与打磨** | 3–4 天 | `get_dashboard` RPC、四类卡片、图表、风险区、空状态、骨架屏、四档响应式回归 | 仪表盘首屏 ≤ 3 次网络请求；100 条明细 + 10 阶段下打开 < 1s |
| **M7 模板管理与收尾** | 3–4 天 | 我的模板 CRUD、从阶段另存为模板、E2E、部署上线 | 自建模板可被新项目一键生成；生产环境完成一次完整流程验证 |

**单人合计约 28–36 个工作日。**

**关键路径**：M1 → M2 → M3。

**并行提示**：M4（协作）可与 M3 部分并行，但 **RLS helper 函数必须在 M1 一次做对**，否则后续返工成本极高（所有子表策略都依赖它）。

**建议提交节奏**：每个里程碑一个 `codex/` 前缀分支，合并前跑通对应验收标准 + 单元测试。

---

## 九、测试计划

### 9.1 单元测试（Vitest）

| 被测对象 | 用例覆盖 |
|---|---|
| `calcPhaseProgress` | 两种口径 × { 今天=开始日、开始日前一天、工期中段、超出工期、duration=0/null、status=completed/not_started、manual 模式 } 全组合 |
| 预算汇总 | 含 `counts_in_budget=false` 的明细、无预算只有支出、超支负差额、类别为空 |
| 延期判定 | `planned_end_date` 两种口径计算、恰好等于今天（不算延期）、明天到期（工期临近） |
| CSV 导出 | BOM 存在、含逗号 / 引号 / 换行的中文文本转义、金额格式、空数据导出 |
| 角色派生 | owner / admin / editor / viewer / 非成员 五种身份下 `canEdit`、`canAdmin` 结果 |
| 图片压缩 | 小于阈值不压缩、超过阈值压缩到 1600px、非图片文件跳过 |
| 日期工具 | 时区固定在 Asia/Shanghai 下的「今天」取值、跨月 / 跨年边界 |

### 9.2 数据层测试（SQL，`supabase start` 本地跑）

- **RLS 覆盖矩阵**：5 种身份（owner / admin / editor / viewer / 非成员）× 11 张表 × 4 种操作，逐条断言允许 / 拒绝；
- **越权用例**：
  - viewer 尝试 `UPDATE materials` → 拒绝
  - 普通成员尝试 `INSERT project_members` → 拒绝
  - 用户尝试把自己的 `role` 改成 `admin` → 拒绝
  - editor 尝试修改 `projects` 设置 → 拒绝
  - 非成员尝试 `SELECT` 他人项目 → 返回 0 行
- **触发器**：新注册用户后 `project_members.user_id` 被回填；子表 `project_id` 与父阶段不一致时被拒；`updated_at` 自动刷新；`activity_logs` 正确记录中文 summary；
- **RPC**：`instantiate_templates` 中途失败时事务整体回滚，无残留阶段；`get_dashboard` 返回结构与前端类型一致；
- **级联删除**：删除项目后 phases / materials / expenses / checklist / files / logs 全部清空。

### 9.3 组件测试（Testing Library）

- 明细分段控件切换后列表内容与 URL query 同步（刷新后保持所选分段）；
- 成员角色下拉在 viewer 下禁用；
- 底部抽屉表单校验（名称必填、数量 / 单价非负、预算金额自动 = 数量 × 单价且可覆盖）；
- 采购状态徽标单击流转到下一状态，cancelled 为终止态；
- 空数据状态、加载骨架屏、错误提示均正确渲染。

### 9.4 E2E（Playwright，M7）

主流程：**注册 → 建项目 → 选模板生成阶段 → 设实际开始日期 → 加明细（自购）→ 记一笔支出 → 校验仪表盘数字 → 邀请第二账号 → 以 viewer 身份验证只读 → 退出**。

### 9.5 手工验收

- **四档响应式**：375px（iPhone SE）/ 390px / 768px（iPad）/ 1440px；
- **弱网**：Slow 3G 下照片上传与列表加载表现；
- **中文长文本溢出**：阶段名、明细名、备注超长时截断与换行；
- **空数据状态**：新项目无阶段 / 无明细 / 无支出时不出现空白页；
- **离线与失败回滚**：断网时 mutation 失败回滚并提示，不留下脏 UI 状态；
- **微信内置浏览器**：拍照上传与日期选择器可用性（国内用户常用入口）。

---

## 十、假设与已知边界

### 10.1 假设（按推荐值执行，如需调整请提出）

1. **认证方式**：邮箱密码为主，Supabase Auth 内置邮箱验证开启；不接微信 / 短信登录（国内短信需额外付费服务）。
2. **币种精度**：单币种人民币，金额精度 `numeric(12,2)`，前端显示千分位，小数部分为 0 时不显示尾数。
3. **模板内容**：默认 7 个中文阶段，内容与权重按 6.3 / 4.9 预置，全部可编辑。
4. **部署平台**：默认 Vercel，Supabase 使用官方云托管（非自建 Docker）。
5. **时区**：统一 `Asia/Shanghai`，日期存 `date` 类型。
6. **图片**：仅存私有桶 + 签名 URL，不做 CDN 与图片变换服务。
7. **浏览器**：近两年移动端 Safari / Chrome / 微信内置浏览器 + 桌面 Chrome / Edge。
8. **数据规模**：单项目阶段 ≤ 30、明细 ≤ 500、支出 ≤ 1000、文件 ≤ 500，在此规模下不做分页优化以外的性能处理。

### 10.2 MVP 明确不做

- **用户未打开网页时的定时推送**（短信 / 邮件 / 微信 / 钉钉）——需 Edge Function + Cron + 外部服务，留待二期；
- **离线可用与本地数据同步**（PWA / IndexedDB）；
- **按阶段分权**、审批流、施工方对账结算；
- **工期甘特图拖拽排程**、资源 / 工人调度；
- **多语言**（仅简体中文）、**多币种**；
- **数据导入**（从 Excel / 其他 App 迁移历史数据）。

### 10.3 已知技术风险与对策

| 风险 | 对策 |
|---|---|
| RLS 策略递归导致查询报错或性能塌陷 | 子表冗余 `project_id`；helper 函数一律 `SECURITY DEFINER + STABLE + SET search_path=''` |
| 前端误用视图写入 | 约定「读视图、写基表」，视图统一 `v_` 前缀，基表类型与视图类型分离 |
| Storage 免费额度 1GB 被照片吃满 | 上传前强制压缩（7.5）；设置页显示已用容量；提供批量删除 |
| 邮箱邀请后对方用其他邮箱注册 | 成员列表显示「待注册」+ 改邮箱能力 + 明确引导文案 |
| 实际支出双口径导致数据不一致 | `materials` 不存 `actual_amount`，只由 `expenses` 派生（视图计算） |
| 仪表盘前端全量聚合变慢 | 汇总全部下沉到 `get_dashboard` RPC 与视图，首屏 ≤ 3 次请求 |
| 多人同时编辑同一条明细 | 依赖 `updated_at` 乐观并发：更新时带原 `updated_at` 条件，冲突则提示刷新 |
| 迁移脚本在云端与本地不一致 | 迁移文件全部纳入 Git，禁止在 Studio 手改 schema；`supabase db pull` 前先确认无冲突 |
| 中文在 Windows 构建 / 脚本环节乱码 | 遵守 7.6 编码规范，脚本一律 `utf8NoBOM`，验证字节头无 `EF BB BF` |

### 10.4 二期扩展路线（仅记录，不在本计划范围）

```text
二期 A：Supabase Edge Functions + Cron 定时扫描 → 邮件 / 微信推送提醒（工期临近、延期、超支）
二期 B：项目成员按阶段分权 + 施工方只读分享链接
二期 C：PWA 离线可用（IndexedDB 缓存 + 冲突合并）
二期 D：Excel 导入历史清单、PDF 报表导出、年度装修成本复盘
```

---

## 附录 A：迁移脚本落盘顺序

```text
supabase/migrations/
  0001_init_schema.sql   枚举类型 → categories/projects/phases → 其余子表 → 索引 → 约束
  0002_rls_helpers.sql   current_email / project_role / can_view / can_edit / can_admin / calc_phase_progress
  0003_policies.sql      11 张表的 RLS 策略（先 ENABLE + FORCE，再逐表建策略）
  0004_views_rpc.sql     v_projects / v_phases / v_materials / v_costs
                         + instantiate_templates / get_dashboard / my_projects
  0005_triggers.sql      on_auth_user_created / set_updated_at / write_activity_log / ensure_project_id_match
  0006_storage.sql       project-files 私有桶 + 读写删策略
supabase/seed.sql        系统模板（含模板明细项）+ 系统类别 + 演示项目
```

**顺序不可调换**：`0002` 必须先于 `0003`（策略依赖 helper 函数）；`0005` 的 `write_activity_log` 需在 `0003` 之后（活动日志表已有策略）。

## 附录 B：关键索引

```text
projects          (owner_id), (status)
project_members   (project_id), (user_id), (lower(user_email))
phases            (project_id, sort_order), (project_id, status)
phase_checklist   (project_id, type, status), (phase_id)
materials         (project_id, phase_id, sort_order), (project_id, procurement_type, procurement_status),
                  (project_id, category_id), (phase_id)
expenses          (project_id, paid_date desc), (project_id, category_id), (material_id)
project_files     (project_id, phase_id), (project_id, file_type)
activity_logs     (project_id, created_at desc)
phase_templates   (is_system), (owner_id)
```

## 附录 C：术语表

| 术语 | 含义 |
|---|---|
| 明细 | `materials` 表中的一条材料 / 家具 / 家电 / 物品记录，即完整台账 |
| 采购视图 | 明细按 `procurement_type` 过滤后的展示模式，非独立数据 |
| 自购 | `procurement_type = self`，需业主自行购买的项 |
| 施工方提供 | `procurement_type = contractor`，由施工队包工包料提供 |
| 支出流水 | `expenses` 表记录，实际花费的唯一口径 |
| 验收项 | `checklist type = acceptance`，阶段完工检查项 |
| 进度口径 | 进度计算是否包含开工当天，由 `projects.progress_mode` 控制 |
| 阶段权重 | `phases.weight`，用于加权计算总进度 |

---

**文档结束。** 本计划书为决策完整版本，可直接交付实施；如需调整范围（例如先砍掉协作模块做单人版，或将图纸延到二期以压缩工期），请在实施前提出。

---

## 十一、吸收筑记（renovation-progress-tracker）的能力 · v1.1 增补

对照另一个开源装修工具「筑记」后吸收的 8 项能力。取舍原则：**能派生的不加字段，能用状态表达的不另建表，避免两套并行体系**。

| # | 能力 | 来源 | 我们的实现 | 为什么不照搬 |
|---|---|---|---|---|
| 1 | 空间维度 | 筑记 task/inspection 带 `space` | `materials` / `expenses` / `phase_checklist_items` / `site_logs` 加 `space text` | 做成文本 + 常用房间胶囊，不建空间表——每家户型叫法不同 |
| 2 | 品类选购要点 | 筑记 `MaterialCategory.guidance` | `categories.guidance`，明细抽屉选完类别就地显示 | 筑记有「预算类别」+「材料品类」两套类别体系；我们只有一套 `categories`，要点挂在它上面 |
| 3 | 交期 / 最晚下单日 | 筑记 `lead_time` | `lead_time text` + `order_deadline date`，视图派生 `is_order_overdue` → 仪表盘风险 | 交期是自由文本（"定制 45 天"），只有可判定的截止日才建 date 列 |
| 4 | 增项单列 | 筑记 `BudgetItem.adjustment` | `expenses.is_adjustment`，`v_costs` 拆出 `adjustment`，仪表盘显示增项占已支出比 | 增项本质是一笔支出，不该是预算项上的数字 |
| 5 | 已承诺口径 | 筑记 `committed` | **不加字段**，由 `procurement_status in (ordered,arrived,installed)` 的预算合计派生 | 存两份必然漂移；状态已经表达了这件事 |
| 6 | 验收→整改闭环 | 筑记独立 `Issue` 表 | `checklist_status` 加 `failed` + `fail_note`，触发器 `stamp_fix_time` 在 failed→done 时写 `fixed_at` | 一条验收项就是一个实体，拆成两张表会出现"改了验收忘了问题单" |
| 7 | 现场记录 | 筑记 `JournalEntry` | 新表 `site_logs` + 照片复用 `project_files.site_log_id`；阶段详情同级新增「现场」导航 | 复用既有上传/压缩/签名链路，不另造一套附件 |
| 8 | 备份与导出 | 筑记 JSON 备份/CSV | 导出 JSON 全量 + 明细/支出 CSV；导入**新建项目**而非覆盖 | 导入沿用备份里的原始 id，新项目下不冲突，省掉整套 id 重映射 |

### 资金口径（v1.1 定稿，四个数字各答一个问题）

```text
总预算   = projects.total_budget                    你打算花多少
已承诺   = Σ 明细预算 where 状态 ∈ 已下单/到货/安装   钱已经退不掉了
已支出   = Σ 全部支出流水                            钱实际掏出去了
还可用   = 总预算 - max(已承诺, 已支出)               还能计划花多少
增项     = Σ 支出流水 where is_adjustment             合同外多花了多少
```

「还可用」按 `max(承诺, 实付)` 扣：已下单未付款的钱不能当没发生，这是装修超支最常见的错觉。

### 导航调整

移动端底部 4 项按真实使用频率定为 **首页 / 阶段 / 现场 / 支出**；「待办与验收」收进「更多」——它是仪表盘的衍生视图，首页已有完整卡片。桌面侧栏展开全部 9 项。

### 迁移文件

`0008_absorb_schema`（结构）→ `0009_absorb_logic`（视图/RPC/触发器）→ `0010_category_guidance`（列）→ `0011_v_materials_guidance`（视图透出要点）。

两条硬约束（踩过）：
1. `ALTER TYPE ADD VALUE` 新增的枚举值**不能在同一事务内被使用**，所以依赖 `failed` 的视图/RPC 必须放 0009；
2. 类别要点属**种子数据**，写在 0010 的 UPDATE 里会因迁移早于 seed 执行而全部落空。

所有 `ADD VALUE` / `ADD COLUMN` 均已包成条件式，`bootstrap_all.sql` 与 `init_db_local.py` 可重复执行。
