# Token Client — MEW 完整执行计划

> 版本: 1.0 ｜ 更新: 2026-08-16 ｜ 状态: 待评审

## 1. 需求概述

### 1.1 原始需求

| 模块 | 需求 |
|------|------|
| 仪表盘 | 现在需要可以看自己有多少模型可以用，如果有开启算力 |
| 模型 | 支持现在所有的厂家 |
| 智能路由 | 支持智能调度算法（这个先只需要有占位，可以通过逻辑将请求转发到不同梯度的模型）和模型接口转换 |
| 算力共享 | 现在的模型列表和挖矿列表 |
| 登录 | 现在不是必须的，只有需要算力共享的时候需要登录 |

> **需求澄清（2026-08-16）**：
> 1. **挖矿列表接口已存在**（服务端），客户端只需接入展示。
> 2. **共享模型本质 = 私有链接 + 无价格共享**；共享模型列表复用挖矿列表接口，无需新查询。

### 1.2 目标定义

把 Token Client 从「单模型单后端的本地转发器」升级为「本地 AI 网关」：

1. **免登录可用**：不登录也能浏览/启动本地模型；登录只解锁算力共享相关功能。
2. **统一入口**：本地 Relay Server（`:18080`）成为唯一请求入口，用户应用只对接 OpenAI 兼容接口。
3. **全厂家覆盖**：一个 Provider 注册表统一描述厂家 → 协议族 → 鉴权方式 → 模型列表端点。
4. **可插拔路由**：每个模型可配置多个后端 + 调度策略（优先/轮询/故障转移），后续可扩展延迟/成本感知。
5. **算力可视**：仪表盘展示模型统计与算力共享状态；算力共享页接入已有挖矿列表接口，并提供模型私有链接（无价格）共享能力。

### 1.3 核心用户场景

- **场景 A**：用户未登录 → 打开应用 → 配置本地 Ollama 模型 → 转发开启 → 应用通过 `127.0.0.1:18080` 调用。
- **场景 B**：用户登录 → 打开仪表盘 → 看到"可用模型 X 个 / 运行中 Y 个 / 算力共享已开启"。
- **场景 C**：用户为同一逻辑模型配置两个后端（本地 vllm + OpenAI 官方）→ 选择"优先级"策略 → 本地挂掉自动切到 OpenAI。
- **场景 D**：用户在算力共享页看到挖矿列表（复用已有接口），并可为模型开启共享生成私有链接，分享给他人免费调用。

---

## 2. 现状盘点

### 2.1 已有能力（可直接复用）

| 能力 | 位置 | 说明 |
|------|------|------|
| 本地模型可用性检查 | `internal/proxy/proxy.go` `CheckModelAvailable` | ollama /v1/models 均支持列表比对 |
| 商业模型 key 校验 | `internal/proxy/proxy.go` `CheckCommercialModelAvailable` | 目前仅 OpenAI / Claude / Gemini 三族 |
| 网关模型列表 | `internal/proxy/gateway_models.go` `FetchGatewayModels` | GraphQL `edge_models`，含 name/modelId/providerType/isActive |
| 协议转换（OpenAI→Anthropic/Gemini） | `internal/gateway/adaptor_*.go` + `internal/gateway/protocol` | 请求/响应/流式转换已实现 |
| 流量统计 | `internal/proxy/proxy.go` TrafficPoint | 每代理 10s 聚合，前端 TrafficChart 展示 |
| 健康检查 | `ProxyManager.StartHealthCheck` | 30s 周期，恢复后自动重注册网关 |
| 网关 TCP 隧道 | `internal/proxy/gateway.go` | yamux + localtunnel，模型注册/转发 |
| 登录体系 | `auth.go` + `AuthContext` | token 刷新、会话校验、登录回调 |
| 自动升级 | `update.go` + GitHub Actions | 三平台发布 |

### 2.2 缺口（本计划要补的）

| 缺口 | 现状 | 影响 |
|------|------|------|
| RelayServer 是占位符 | `app.go` 中只有 Port/Running 两个字段，无 HTTP 服务 | 智能路由无处挂载 |
| ProviderType 只有 4 值 | `0=local, 1=OpenAI, 2=Claude, 3=Gemini` | 无法配置 DeepSeek/Mistral/智谱等 17+ 厂家 |
| 前端 20+ 厂家标签 | `models.go providerPrefixMap` 只用于**显示**，无法**配置** | 显示与配置能力脱节 |
| LoginGuard 硬拦截 | `App.tsx` 未登录直接全屏拦截 | 与"登录非必须"矛盾 |
| 仪表盘无统计 | 只有模型卡片网格 | 看不到"多少模型可用/算力状态" |
| 无算力共享页 | 挖矿列表接口服务端已有，客户端未接入 | 需求缺失 |
| 无私有链接能力 | 无任何共享/链接生成逻辑 | 共享模型需求无法落地 |
| 单模型单代理 | `ProxyManager.proxies` 以 modelName 为 key | 同一模型多后端会互相覆盖，路由无法落地 |
| 网关注册指向直连端口 | `RegisterModel(modelName, mp.LocalURL)` | 多后端时网关不知道该指向谁 |

### 2.3 信息架构（方案 A 已确认 2026-08-18）

> 用户确认：**模型列表 = 算力共享**；**「模型」模块 = 各厂商 Key 配置**。

```
模型(配置层)         算力共享(使用层)
├─ 各厂商 Key 配置   ├─ 模型列表：选中/启用模型（配置好 key 的可用）
│  OpenAI/Anthropic…  ├─ 挖矿列表 + 私有链接共享
│  baseURL + apiKey   └─ 登录后可见
└─ 全局保存一次       
```

---

## 3. 总体架构

### 3.1 目标架构

```mermaid
flowchart TD
    A[用户应用] -->|OpenAI 兼容 API| B[Relay Server 127.0.0.1:18080]
    C[TEE 网关隧道] -->|模型请求| B
    B --> D[路由引擎 Router]
    D -->|策略选择| E[后端候选池]
    E --> F1[本地后端 ollama/vllm/...]
    E --> F2[商业后端 OpenAI 族]
    E --> F3[商业后端 Anthropic/Gemini 族]
    F2 --> G[协议转换 Adaptor]
    F3 --> G
    F1 --> H[反向代理直通]
    G --> I[上游 API]
    H --> F1
    J[健康检查 30s] --> E
    K[GraphQL 网关 API] -->|模型列表/算力/挖矿| L[Go 后端 App]
    L -->|事件推送| M[前端 React]
```

### 3.2 请求流程（统一入口后）

```mermaid
sequenceDiagram
    participant U as 用户应用
    participant R as Relay Server :18080
    participant RT as 路由引擎
    participant H as 健康检查
    participant B1 as 后端A vllm(本地)
    participant B2 as 后端B openai(商业)
    U->>R: POST /v1/chat/completions
    R->>RT: 模型名 + 策略取后端
    RT->>RT: 过滤 H 标记为健康的候选
    RT-->>R: 选中 B1
    alt 本地后端
        R->>B1: 原样转发
        B1-->>R: 响应
    else 商业后端
        R->>B2: Adaptor 转换后转发
        B2-->>R: 上游响应
        R->>R: 转换回 OpenAI 格式
    end
    R-->>U: 200 / SSE
```

> 设计决策：**Relay Server 成为唯一入口**。网关注册时把 `modelName → http://127.0.0.1:18080` 注册，网关来的请求也走同一条路由链路。各后端不再需要各自开本地端口（旧直连模式保留至路由稳定后下线）。

---

## 4. 分阶段执行计划

### 阶段 1：登录非必须化 + 本地模型可用（2 天）

**目标**：未登录用户可正常使用应用，看到并配置本地模型。

| # | 任务 | 涉及文件 | 说明 |
|---|------|----------|------|
| P1-1 | 解除 LoginGuard 硬拦截 | `frontend/src/App.tsx`、`frontend/src/components/LoginGuard.tsx` | LoginGuard 改为"软提示"：未登录直接渲染 children，在页面内以横幅提示"登录解锁算力共享" |
| P1-2 | Go 侧无 token 兜底 | `models.go` | `GetModels()` 无 token 时不再返回 nil，改为返回本地配置模型（从 `modelConfigs` 构建）+ 运行中代理的合并列表 |
| P1-3 | 前端合并模型来源 | `frontend/src/contexts/ModelsContext.tsx` | `GetModels` 返回结构加 `source: "gateway" \| "local"` 字段，未登录模型可进入详情页配置 |
| P1-4 | 登录横幅组件 | 新增 `frontend/src/components/LoginBanner.tsx` | Dashboard 顶部提示 + "登录"按钮，点击走现有 `startLogin` 流程 |
| P1-5 | 启动流程容错 | `app.go` `startup()` | 无 token 时跳过 `checkSession/refreshToken/restoreProxies 网关部分`，仅恢复本地模型代理 |

**验收标准**：未登录启动应用 → 看到本地模型 → 可配置并开启转发 → 顶部有登录横幅；登录后横幅消失、网关模型出现。

---

### 阶段 2：Provider 注册表 + 全厂家支持（3 天）

**目标**：用数据表驱动的方式支持全部厂家，替代硬编码 switch。

| # | 任务 | 涉及文件 | 说明 |
|---|------|----------|------|
| P2-1 | Provider 注册表 | 新增 `internal/proxy/provider_registry.go` | 表项：`{ID, Name, APIFamily(openai/anthropic/gemini/custom), AuthScheme(bearer/x-api-key/query), DefaultBaseURL, ModelsEndpoint}` |
| P2-2 | ProviderType 扩展 | `internal/proxy/config.go` | 保持 0-3 不变（向后兼容），新增 4-21：deepseek/mistral/moonshot/zhipu/doubao/baichuan/yi/groq/together/fireworks/xai/perplexity/cohere/meta/azure/baidu/minimax/sensetime |
| P2-3 | 校验函数注册表化 | `internal/proxy/proxy.go` `CheckCommercialModelAvailable` | switch 改为查注册表：openai 族走 bearer `/v1/models`；anthropic 族走 x-api-key（404 容忍）；gemini/baidu 族走 `?key=`；azure 特殊处理 `api-key` header + `api-version` |
| P2-4 | Adaptor 工厂扩展 | `internal/gateway/adaptor.go` | `GetAdaptorForProviderType` 按注册表 APIFamily 返回 adaptor（openai 族直接 OpenAIAdaptor 换 baseURL） |
| P2-5 | 前端厂家下拉 | `frontend/src/pages/ModelDetail.tsx` `PROVIDER_OPTIONS` | 扩展到全部厂家，与 Go 注册表 ID 对齐；选厂家自动填默认 baseURL |
| P2-6 | CLI 同步支持 | `cmd/main.go` | `CheckCommercialModelAvailable` 自动覆盖新 providerType，无需改动（验证 P2-3 生效） |

**验收标准**：配置任一厂家（如 deepseek）→ key 校验通过 → 转发请求成功；配置错误 key → 显示 `SKIP / API key invalid`。旧配置文件（providerType 0-3）无需迁移即可用。

---

### 阶段 3：仪表盘统计（1.5 天）

**目标**：仪表盘顶部展示模型与算力状态统计。

| # | 任务 | 涉及文件 | 说明 |
|---|------|----------|------|
| P3-1 | 后端统计接口 | 新增 `dashboard.go` `App.GetDashboardStats()` | 返回 `{totalModels, activeModels, runningProxies, availableModels, computeSharing}` |
| P3-2 | 算力状态定义 | `dashboard.go` | `computeSharing = {enabled, relayRunning, miningActive, earningsToday}`；relayRunning 来自 RelayServer 真实状态，mining/earnings 阶段 5 前为占位 |
| P3-3 | 前端统计卡片行 | `frontend/src/pages/Dashboard.tsx` | 顶部 4 张 StatCard：可用模型 / 运行中 / 网关连接 / 算力共享（开/关徽章）；沿用现有 `StatCard` 组件 |
| P3-4 | 事件推送 | `dashboard.go` + `frontend/src/contexts/ModelsContext.tsx` | 复用 `proxy:changed` 事件触发统计刷新，15s 轮询兜底 |
| P3-5 | i18n 文案 | `frontend/src/i18n/*` | 新增统计卡片/算力状态文案（中英） |

**验收标准**：仪表盘顶部可见 4 项统计，随代理启停实时变化；算力共享徽章随 Relay/登录状态切换。

---

### 阶段 4：智能路由（占位版）+ RelayServer 落地（4 天）

**目标**：`:18080` 成为统一请求入口，按可配置策略在模型的多后端间调度；接口转换复用现有 Adaptor。

| # | 任务 | 涉及文件 | 说明 |
|---|------|----------|------|
| P4-1 | 路由引擎 | 新增 `internal/router/router.go` | `Policy` 接口：`Pick(modelName, candidates) *Candidate`；实现：`PriorityPolicy`（按配置顺序选第一个健康）、`RoundRobinPolicy`、`FailoverPolicy`（请求失败自动切下一个）。**占位**：延迟/成本感知留接口，阶段 6+ 实现 |
| P4-2 | 候选池 | `internal/router/pool.go` | 从 `modelConfigs` 收集模型全部 enabled 后端；健康状态复用 `ProxyManager` 健康检查结果（改造成共享 HealthRegistry，30s 探测） |
| P4-3 | Relay Server 实现 | 新增 `internal/relay/server.go`（替换 app.go 占位结构） | HTTP 服务监听 `127.0.0.1:18080`：`GET /v1/models`（聚合列表）、`POST /v1/chat/completions` 等 OpenAI 兼容路径 |
| P4-4 | 分发器 | `internal/relay/dispatcher.go` | 本地后端 → 反向代理直通；商业后端 → 复用 `internal/gateway` Adaptor 做接口转换（抽出 `proxy.go` commercialHandler 的逻辑为公共函数） |
| P4-5 | 配置扩展 | `internal/proxy/config.go` | `ModelBackendConfig` 增加 `Routing {Policy string, Priority []BackendType}`；旧配置缺省为 priority 按 map 顺序 |
| P4-6 | 网关注册改指 Relay | `internal/proxy/proxy.go` `StartProxy` / `model_config.go` | 有路由配置的模型注册 `modelName → 127.0.0.1:18080`，不再注册单后端端口；单后端模型行为不变（兼容期） |
| P4-7 | 前端路由配置 UI | `frontend/src/pages/ModelDetail.tsx` | 新 Tab「路由」：策略下拉（优先级/轮询/故障转移）+ 后端拖拽排序 + 测试按钮（发送 ping 请求） |
| P4-8 | 单元测试 | `internal/router/*_test.go` | 策略选择、健康过滤、故障转移的 table-driven 测试 |

**验收标准**：
- 同一模型配置 2 个后端（本地 vllm + openai），策略=优先级：本地在线走本地，杀掉本地进程 30s 内自动切 openai。
- 请求经 `:18080` 转发给商业后端时，Anthropic/Gemini 协议转换正常（流式 + 非流式）。
- 旧单后端配置路径不受影响，网关隧道请求正常。

---

### 阶段 5：算力共享页（2 天）

**目标**：接入已有挖矿列表接口；为模型提供「私有链接 + 无价格」共享能力。

**需求澄清**：挖矿列表接口服务端已存在，客户端只需接入；共享模型本质是私有链接 + 无价格共享，共享模型列表复用挖矿列表接口。

| # | 任务 | 涉及文件 | 说明 |
|---|------|----------|------|
| P5-1 | 挖矿列表接入 | 新增 `compute_share.go` | `App.GetMiningTasks()` 对接已有接口，复用 `getGqlURL()` + token；字段以网关实际 schema 为准（§9 Q1） |
| P5-2 | 私有链接生成/撤销 | `compute_share.go` | `App.CreateShareLink(modelName)` / `App.RevokeShareLink(modelName)`；接口细节待确认（§9 Q2-Q4），可先 mock 开发 |
| P5-3 | 后端事件 | `compute_share.go` | 登录/登出时推送 `compute:changed` 事件；未登录调用返回 `{ok:false, reason:"not_logged_in"}` |
| P5-4 | 算力共享页面 | 新增 `frontend/src/pages/ComputeSharing.tsx` | 单一列表（挖矿列表）：每条含模型名/算力/收益/状态/共享开关；共享开启时显示私有链接 + 复制按钮；**无价格字段**（共享免费）；未登录显示登录引导卡 |
| P5-5 | 路由与侧边栏 | `frontend/src/components/PageRouter.tsx`、`Sidebar.tsx` | 侧边栏新增「算力共享」入口（未登录也可点入，页面内引导登录） |
| P5-6 | 仪表盘联动 | `dashboard.go` + `Dashboard.tsx` | `computeSharing` 占位数据替换为挖矿列表真实状态（活跃任务数/今日收益） |
| P5-7 | i18n | `frontend/src/i18n/*` | 新增页面全部文案 |

**验收标准**：
- 登录后点「算力共享」→ 看到挖矿列表（真实接口数据）。
- 对模型开启共享 → 生成私有链接可复制；他人通过链接免费调用该模型。
- 关闭共享/撤销链接 → 列表状态同步更新，链接失效。
- 未登录点入 → 登录引导卡；登录后页面自动刷新。

---

### 阶段 6：联调、测试与发布（2 天）

| # | 任务 | 涉及文件 | 说明 |
|---|------|----------|------|
| P6-1 | CLI 回归 | `cmd/main.go` | 全 provider 配置跑通（含错误 key 场景），确认 `not register` / `SKIP` 输出正确 |
| P6-2 | 桌面端手工测试矩阵 | 无 | 按 §8.2 矩阵逐项过 |
| P6-3 | 配置文件兼容测试 | `model_config.go` | 旧 `model_backends.json` 直接升级可用 |
| P6-4 | 文档更新 | `docs/DEPLOY.md`、`docs/MEW.md` | 部署文档补充 Relay 端口说明与防火墙注意 |
| P6-5 | 打 tag 发布 | `hack/bump_version.sh` | 走现有 GitHub Actions 三平台流程 |

---

## 5. 接口与数据模型定义

### 5.1 Provider 注册表（P2-1）

```go
// internal/proxy/provider_registry.go
type APIFamily int

const (
    FamilyOpenAI    APIFamily = iota // OpenAI 兼容（含 deepseek/mistral/moonshot 等）
    FamilyAnthropic                  // Anthropic Messages API
    FamilyGemini                     // Gemini generateContent（?key= 鉴权）
    FamilyAzure                      // Azure OpenAI（api-key + api-version）
)

type ProviderSpec struct {
    ID              uint16
    Name            string
    APIFamily       APIFamily
    AuthScheme      string // "bearer" | "x-api-key" | "query" | "azure"
    DefaultBaseURL  string
    ModelsEndpoint  string // "/v1/models" | "/v1beta/models" | ""
}

var ProviderRegistry = map[uint16]ProviderSpec{
    0:  {Name: "local",     APIFamily: FamilyOpenAI},                     // 本地，兼容保持
    1:  {Name: "OpenAI",    APIFamily: FamilyOpenAI,    AuthScheme: "bearer",   DefaultBaseURL: "https://api.openai.com"},
    2:  {Name: "Anthropic", APIFamily: FamilyAnthropic, AuthScheme: "x-api-key", DefaultBaseURL: "https://api.anthropic.com"},
    3:  {Name: "Google",    APIFamily: FamilyGemini,    AuthScheme: "query",    DefaultBaseURL: "https://generativelanguage.googleapis.com"},
    4:  {Name: "DeepSeek",  APIFamily: FamilyOpenAI,    AuthScheme: "bearer",   DefaultBaseURL: "https://api.deepseek.com"},
    // ... 5-21: mistral / moonshot / zhipu / doubao / baichuan / yi /
    //           groq / together / fireworks / xai / perplexity / cohere /
    //           meta / azure / baidu / minimax / sensetime
}
```

### 5.2 路由配置（P4-5）

```json
{
  "models": {
    "gpt-4o": {
      "backends": {
        "vllm":     { "url": "http://localhost:8000", "enabled": true, "providerType": 0 },
        "commercial": { "url": "https://api.openai.com", "enabled": true, "providerType": 1, "apiKey": "sk-..." }
      },
      "routing": { "policy": "priority", "priority": ["vllm", "commercial"] }
    }
  }
}
```

### 5.3 后端新增方法（Go → 前端绑定）

| 方法 | 返回 | 用途 |
|------|------|------|
| `GetDashboardStats()` | `DashboardStats` | 仪表盘统计 |
| `GetMiningTasks()` | `[]MiningTask` | 算力共享-挖矿列表（接入已有接口） |
| `CreateShareLink(modelName)` | `ShareLink` | 生成共享私有链接 |
| `RevokeShareLink(modelName)` | `{ok, error}` | 撤销共享链接 |
| `SetRoutingPolicy(modelName, policy, priority)` | `{ok, error}` | 路由配置 |
| `GetRelayStatus()` | 扩充 `{running, port, uptime, requestCount}` | 仪表盘算力徽章 |

### 5.4 DashboardStats 结构（P3-1）

```go
type DashboardStats struct {
    TotalModels     int  `json:"totalModels"`     // 网关注册总数
    ActiveModels    int  `json:"activeModels"`    // 已激活（isActive）
    RunningProxies  int  `json:"runningProxies"`  // 本地运行中代理数
    AvailableModels int  `json:"availableModels"` // running && 健康
    ComputeSharing  ComputeSharingStatus `json:"computeSharing"`
}

type ComputeSharingStatus struct {
    Enabled       bool    `json:"enabled"`       // 已登录 && relay 运行
    RelayRunning  bool    `json:"relayRunning"`  // :18080 服务状态
    MiningActive  bool    `json:"miningActive"`  // 阶段5接真实数据，之前 false
    EarningsToday float64 `json:"earningsToday"` // 阶段5接真实数据，之前 0
}
```

### 5.5 MiningTask 与 ShareLink（P5-1/P5-2，字段以网关实际 schema 为准）

```go
// MiningTask 挖矿列表条目（已有接口，字段对齐服务端响应）
type MiningTask struct {
    ModelName string  `json:"modelName"`
    Compute   string  `json:"compute"`  // 算力描述（GPU 型号/数量等）
    Earnings  float64 `json:"earnings"` // 收益（单位待确认）
    Status    string  `json:"status"`   // running / stopped ...
    ShareLink string  `json:"shareLink,omitempty"` // 共享私有链接（开启共享时非空）
}

// ShareLink 私有链接信息（无价格共享）
type ShareLink struct {
    URL       string `json:"url"`
    ModelName string `json:"modelName"`
    CreatedAt int64  `json:"createdAt"`
}

---

## 6. 里程碑时间线

```mermaid
gantt
    title MEW 里程碑（约 14 个工作日）
    dateFormat  YYYY-MM-DD
    section 阶段1 免登录
    登录非必须化       :p1, 2026-08-17, 2d
    section 阶段2 Provider
    Provider 注册表     :p2, 2026-08-17, 3d
    section 阶段3 仪表盘
    统计卡片           :p3, 2026-08-19, 2d
    section 阶段4 路由
    RelayServer + 路由  :p4, 2026-08-20, 4d
    section 阶段5 算力
    算力共享页         :p5, 2026-08-21, 2d
    section 阶段6 收尾
    联调测试发布       :p6, 2026-08-25, 2d
```

**里程碑定义**：

| 里程碑 | 标志 |
|--------|------|
| M1（阶段1+2） | 未登录可用 + 任意厂家可配置转发 |
| M2（阶段3） | 仪表盘统计上线 |
| M3（阶段4） | `:18080` 统一入口 + 占位路由生效（含自动故障转移） |
| M4（阶段5） | 算力共享页上线 |
| M5（阶段6） | 三平台发布 |

---

## 7. 风险与对策

| 风险 | 影响 | 对策 |
|------|------|------|
| 网关 GraphQL 无「我的模型/挖矿」schema | 阶段5 阻塞 | 阶段1 即向网关团队确认（见 §9），预留 mock 数据开发，接口就绪后切换 |
| 多后端改造破坏现有单后端路径 | 回归故障 | 兼容期双模式（§4 P4-6），P6 手工测试矩阵覆盖 |
| 端口 18080 被占用 | Relay 启动失败 | 启动时探测，占用则报错并支持配置端口；文档说明 |
| Azure/Cohere 等协议细节差异 | 个别厂家转发失败 | 注册表按"以实测为准"逐厂家验收，优先保证 openai 族 |
| 商业模型流式转换 bug | 用户体验差 | 复用已上线 Adaptor，P4 只做抽出不重写；流式/非流式双测试 |
| 免登录后 GetModels 语义变化 | 前端逻辑混乱 | P1-3 加 `source` 字段区分来源，单测覆盖无 token 分支 |

---

## 8. 测试与验收

### 8.1 自动化测试

| 范围 | 类型 | 覆盖 |
|------|------|------|
| `internal/router` | Go 单测 | 三策略选择、健康过滤、故障转移、空候选 |
| `internal/proxy` | Go 单测 | 注册表查询、校验函数（mock HTTP）、旧配置兼容解析 |
| `internal/relay` | Go 单测 | `/v1/models` 聚合、分发器分流（httptest 打桩上游） |
| 前端 | 手工为主 | 路由配置 UI、算力共享页交互 |

### 8.2 手工测试矩阵

| 场景 | 步骤 | 预期 |
|------|------|------|
| 免登录本地模型 | 未登录 → 配置 ollama → 开启 | 横幅提示登录，转发正常 |
| 免登录商业模型 | 未登录 → 配置 deepseek + key | 校验通过，转发正常 |
| 错误 key | 配置错误 key → 保存 | 显示 key invalid，不启动代理 |
| 双后端优先级 | vllm + openai，策略 priority | 本地在线走本地；杀本地 30s 内切 openai |
| 协议转换 | 经 :18080 调 claude 模型（流式） | SSE 正常返回 OpenAI 格式 |
| 网关隧道 | 网关侧请求模型 | 走 Relay 路由，响应正确 |
| 算力共享未登录 | 未登录点算力共享 | 引导登录卡 |
| 挖矿列表 | 登录后点入 | 列表正常展示（已有接口数据） |
| 私有链接共享 | 开启共享 → 复制链接 → 他人调用 | 免费可调通（无价格）；撤销后链接失效 |
| 旧配置升级 | 用 0-3 providerType 的旧 json | 启动无报错，功能不变 |

---

## 9. 待确认事项（需网关/产品团队答复）

| # | 问题 | 阻塞阶段 | 建议 |
|---|------|----------|------|
| Q1 | 挖矿列表接口的 GraphQL 查询名与返回字段？（需提供 schema 或示例响应） | 阶段5 P5-1 | 请网关团队提供查询名 + 字段清单 |
| Q2 | 私有链接由服务端生成还是客户端生成？生成接口是什么？ | 阶段5 P5-2 | 建议服务端生成（与网关鉴权打通），客户端只调接口 |
| Q3 | 私有链接的撤销/失效机制？接口？ | 阶段5 P5-2 | 需明确撤销接口与链接时效 |
| Q4 | 无价格共享在挖矿列表里如何标记（price=0？shared 字段？） | 阶段5 P5-4 | 需明确字段，前端据此显示共享状态 |
| Q5 | `edge_models.providerType` 的编号规则与客户端注册表是否对齐？ | 阶段2 | 以 `name` 字段匹配为准，`providerType` 仅显示用 |
| Q6 | 网关对"同一模型注册 Relay 地址"是否有限制（握手 ModelURLs）？ | 阶段4 | 需确认一个 model 一条 ModelURL 即可 |
| Q7 | "开启算力"的判定标准是什么？链上激活？Relay 运行？ | 阶段3/5 | 需产品定义，当前按 `登录 && relayRunning` 占位 |
| Q8 | 挖矿收益精度/单位（token？USDT？） | 阶段5 | 需产品定义 |

---

## 10. 变更记录

| 日期 | 版本 | 内容 |
|------|------|------|
| 2026-08-16 | 1.0 | 初版：基于原始 MEW 需求扩写为完整执行计划 |
