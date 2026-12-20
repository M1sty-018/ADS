# ADS 学习助手 · v5.8.0 (RC1.3.0)

> **AI Driven Studying** — 面向学习通、智慧树新形态课程与自定义实验网站的多平台学习助手（Chrome Manifest V3）。

- **展示主页**：[m1sty-018.github.io](https://m1sty-018.github.io)
- **项目仓库**：[github.com/M1sty-018/ADS](https://github.com/M1sty-018/ADS)
- **原作者**：**M1sty**（基于[上游开源项目](https://github.com/dongfang281127/xuexitong_addon)的本地修改版本，保留上游署名）

---

## 界面预览

| 悬浮控制台（浅色） | 悬浮控制台（黑金深色） |
| :---: | :---: |
| ![ADS 悬浮控制台浅色](docs/images/dashboard-light.png) | ![ADS 悬浮控制台黑金深色](docs/images/dashboard-dark.png) |

| 设置中心（黑金深色） | 运行日志与诊断导出 |
| :---: | :---: |
| ![ADS 设置中心黑金深色](docs/images/settings-dark.png) | ![ADS 运行日志与诊断导出](docs/images/logs.png) |

---

## 核心特性

### 1. 多平台确定性流程 + 运行时 AI 兜底
- **学习通**（`*.chaoxing.com` / `*.erya100.com` / `*.xuexitong.com`）：自动视频播放、视频内弹题识别与提交、iframe 测验、繁体界面兼容、非典型页签动态 DOM 探测（`DISCOVER`）、双确认弹窗校验与连续跳章。
- **智慧树新形态 / AI 课程**（`ai-smart-course-student-pro.zhihuishu.com` / `studentexamcomh5.zhihuishu.com`）：知识点资源队列、外链自动打开关闭核验、跨域练习逐题保存提交、可选“自动学习选学模块 / 选学知识点”（默认关闭）、独立倍速选择（`保持平台默认 / 1× / 1.25× / 1.5× / 2×` + 可选自动最高倍速）。
- **实验平台（任意授权站点）**：逐站授权添加，内置广州大学 `mooc.gzhu.edu.cn` 视频与目录规则；支持手动分析生成选择器规则，也支持**零规则直接启动运行时 DeepSeek 语义兜底识别**（识别视频、非原生 `div/li` 选项、阻塞弹窗与下一页，按归一化路由与页面结构哈希自动缓存）。

### 2. DeepSeek / OpenAI 兼容 API 接入
- 支持 DeepSeek 官方预设（`deepseek-flash`）与任意 OpenAI 兼容网关。
- 支持文字与视觉模型（学习通自定义字体编码题、图片题），关闭视觉时自动暂停等待配置。
- 内置低置信度人工确认流程（是/否、手动选择、超时默认操作）与 JSON 容错提取 / HTTP 400 自动降级重试。
- 可选**本地脱敏题库答案记忆库**（默认关闭，开启后仅以双哈希键本地保存高置信度纯文本答案，最多 300 题 / 30 天过期，可一键清空）。

### 3. 稳健性与体验细节
- 多选题采用**逐项点击 + 80ms 状态稳定等待 + DOM 重读校验与重试**，避免 Vue / ElementUI 异步框架同步连点只保留最后一个选项。
- 悬浮控制台支持浅色靛紫 / 黑金深色 / 跟随网页或系统三模式、拖拽视口防丢吸附、自动折叠与实时边缘流光。
- 全局快捷键（焦点不在输入框时生效）：**`Alt + S`** 开始/停止运行，**`Alt + A`** 折叠/展开面板。
- 独立日志页实时展示运行阶段与脱敏记录，支持一键复制日志与导出脱敏诊断 JSON。
- 题库抓取支持 **Excel (`.xlsx`) / Word (`.doc`) / Markdown (`.md`) / JSON (`.json`)** 四格式导出。

---

## 快速安装与配置

1. 下载最新 [Release](https://github.com/M1sty-018/ADS/releases) 中的 `ADS-RC1.3.0-extension.zip` 并解压（或直接克隆本仓库）。
2. 打开 Chrome 地址栏进入 `chrome://extensions/`，开启右上角 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择包含 `manifest.json` 的目录。
4. 打开扩展 **设置 → API 配置**，填入你的 DeepSeek / 兼容 API Key，点击 **授权并保存**（配置文件示例见 [deepseek-config.example.json](deepseek-config.example.json)）。
5. 进入支持的课程页面，在右上角 **ADS** 控制台点击 **开始运行**（或按 `Alt + S`）。

> 不要与上游商店版同时启用。更新目录后请在 `chrome://extensions/` 点击 **重新加载** 并刷新课程网页。

---

## 安全与隐私边界

- API Key 仅保存于本机 `chrome.storage.local`（`TRUSTED_CONTEXTS` 访问级别），不暴露给页面内容脚本，配置导出不含密钥。
- API 请求不携带网站 Cookie，不跟随重定向；诊断 JSON 与运行日志自动隐藏当前 API Key、凭据与课程链接。
- 详见 [PRIVACY.md](PRIVACY.md) 与 [API-GUIDE.md](API-GUIDE.md)。

---

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `manifest.json` / `background.js` | MV3 清单与 Service Worker 后台调度 |
| `ai-core.js` / `ai-runner.js` | OpenAI 兼容协议、JSON 校验容错与通用答题运行器 |
| `core/` | 平台目录、任务状态机、外链协调、异常恢复、诊断、运行时 AI 兜底与题库记忆 |
| `platforms/chaoxing/` | 学习通适配器（视频、文档、弹题、题目与连续流程） |
| `platforms/zhihuishu/` | 智慧树新形态课程适配器（资源、选学模块、倍速、练习） |
| `platforms/experimental/` | 通用实验站适配器、语义 DOM 索引与广州大学预设 |
| `options.*` / `logs.*` / `lab.*` / `ui.js` | 设置页、日志诊断页、实验分析页与悬浮控制台 |
| `tests/` | 单元测试与 Playwright 无头 Chrome 端到端测试脚本 |

更多开发说明见 [ARCHITECTURE.md](ARCHITECTURE.md)。

---

## 本地测试

```sh
# 运行全部 64 项单元测试
npm test

# 可选：Playwright 无头 Chrome 端到端测试（不连接个人账户）
npm run test:settings
npm run test:experimental
npm run test:fallback
npm run test:zhihuishu
npm run test:flow
```

---

## 版本演进摘要

- **RC1.3.0 (v5.8.0)**：运行时 AI 语义兜底识别与缓存、学习通非典型页签动态探测、可选本地题库答案记忆、智慧树选学模块开关与独立倍速（含“保持平台默认”与强制 `1×`）、实验平台倍速、多选顺序防竞态、快捷键与四格式导出、全界面浅/黑金双主题打磨。
- **RC1.2.1 (v5.7.1)**：实验网站逐站授权与规则预览分析、广州大学 MOOC 内置视频规则、黑金深色外观与运行时间统计。
- **RC1.1**：拆分共用运行层与平台适配器，新增智慧树新形态课程与外链返回。

---

## 免责声明

本项目仅用于学习前端自动化、浏览器扩展架构与 LLM 结构化交互研究。请遵守所在学校与平台的相关规定，合理使用并自行核对模型输出结果。
