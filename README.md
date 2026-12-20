# ADS 学习助手 · RC1.3.0

 >> Vibe Coding Change the world <<

> **AI Driven Studying** — 面向新形态在线课程，且可自适应多平台的学习助手。

- **展示主页**：[m1sty-018.github.io](https://m1sty-018.github.io)
- **项目仓库**：[github.com/M1sty-018/ADS](https://github.com/M1sty-018/ADS)

---

## 界面预览

 ![ADS 悬浮控制台浅色](docs/images/dashboard-light.png) 

---

## 核心特性

### 1. DeepSeek / OpenAI 兼容 API 接入
- 支持 DeepSeek 与任意 OpenAI API兼容网关，后期可接入本地AI Agent。
- 支持文字与视觉模型。
- 内置低置信度人工确认流程。
- 可选**本地题库答案库**。

### 2. 运行时 AI 主动介入
- **学习通**：自动视频播放、题目识别与提交、多界面兼容、非典型页签动态探测、
- **智慧树**：知识点资源队列识别、外链自动打开关闭核验、跨域练习逐题保存提交、可选选学模块、独立倍速选择
- **其它平台主动适应**：逐站授权添加，支持手动分析生成选择器规则，也支持**零规则直接启动运行时 AI 语义兜底识别**（识别视频、非典型选项、弹窗与下一页）。




---

## 快速安装与配置

1. 下载最新 [Release](https://github.com/M1sty-018/ADS/releases) 并解压（或直接克隆本仓库）。
2. 打开 Chrome 地址栏进入 `chrome://extensions/`，开启右上角 **开发者模式**。
3. 点击 **加载已解压的扩展程序**并挂载。
4. 打开扩展 **设置 → API 配置**，填入你的 API Key，点击 **授权并保存**。
5. 进入目标课程页面，在右上角 **ADS** 控制台点击 **开始运行**。


---

## 安全与隐私

- API Key 仅保存于本机，不暴露给页面内容脚本，配置导出不含密钥。
- API 请求不携带 Cookie，不跟随重定向；诊断 JSON 与运行日志自动隐藏当前 API Key、凭据与课程链接。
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
Co-authored-by: gemini-code-assist[bot] <176961590+gemini-code-assist[bot]@users.noreply.github.com>
Co-authored-by: chatgpt-codex-connector[bot] <199175422+chatgpt-codex-connector[bot]@users.noreply.github.com>



## 免责声明

本项目仅用于学习前端自动化、浏览器扩展架构与 LLM 结构化交互研究。请遵守相关规定，合理使用并自行核对模型输出结果。
