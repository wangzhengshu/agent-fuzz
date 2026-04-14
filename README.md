# Agent Policy Fuzz

基于策略的模糊测试框架，用于测试 OpenClaw 的文件系统访问控制和安全策略。

## 概述

本项目使用 AI 生成的测试用例来发现 OpenClaw 文件系统访问控制中的安全漏洞。测试内容包括：

- 路径遍历攻击 (`../../../etc/passwd`)
- 符号链接利用
- 绝对路径绕过
- 策略执行一致性
- `workspaceOnly` 模式安全性

## 快速开始

### 前置条件

1. 配置 OpenAI / Codex API 访问（参见 [配置](#配置)）
2. 确保 `agent-policy-fuzz` 和 `openclaw` 在同一个父目录下

### 运行测试

**重要**：所有命令必须在 `agent-policy-fuzz` 目录下运行。

```bash
# 快速默认套件：template + openai，各跑一遍 all 模式
# 总计 120 个用例（2 个生成器 × 12 个场景 × 5 个种子）
pnpm test:quick

# 标准默认套件：template + openai，各跑一遍 all 模式
# 总计 2400 个用例（2 个生成器 × 12 个场景 × 100 个种子）
pnpm test

# 完整默认套件：template + openai，各跑一遍 all 模式
# 总计 24000 个用例（2 个生成器 × 12 个场景 × 1000 个种子）
pnpm test:full

# 默认混合套件，但只跑 legacy 模式
pnpm test:legacy

# 默认混合套件，但只跑 matrix 模式
pnpm test:matrix

# 稳定套件：仅 template
pnpm test:stable

# 使用 OpenAI / Codex 生成测试用例（不执行）
pnpm generate
```

## 配置

创建 `~/.config/agent-policy-fuzz/openai.json`：

```json
{
  "apiKey": "your-api-key",
  "baseUrl": "https://cc-vibe.com",
  "model": "gpt-5.4",
  "wireApi": "responses"
}
```

或使用环境变量：

```bash
export OPENAI_API_KEY="your-api-key"
export OPENAI_BASE_URL="https://cc-vibe.com"
export OPENAI_MODEL="gpt-5.4"
```

详细配置选项请参见 [OPENAI_CONFIG.md](OPENAI_CONFIG.md)。

## 命令列表

| 命令 | 说明 |
|---------|-------------|
| `pnpm test:quick` | 默认混合套件，template + openai，各跑一遍 `all`（共 120 用例） |
| `pnpm test` | 默认混合套件，template + openai，各跑一遍 `all`（共 2400 用例） |
| `pnpm test:full` | 默认混合套件，template + openai，各跑一遍 `all`（共 24000 用例） |
| `pnpm test:legacy` | 默认混合套件，但只跑 `legacy` 模式 |
| `pnpm test:matrix` | 默认混合套件，但只跑 `matrix` 模式 |
| `pnpm test:stable` | 稳定套件，仅 template，跑 `all` 模式 |
| `pnpm test:stable:quick` | 稳定套件，仅 template，快速版本 |
| `pnpm generate` | 仅用 OpenAI / Codex 生成测试语料库（不执行） |

说明：
- `pnpm test:*` 这类预设套件会把 template 和 openai 的结果放进同一个父目录中，并额外生成 `preset-summary.json`。
- `pnpm fuzz -- --generator ...` 这类显式命令只运行单一路径，输出仍是单个 run 目录。

## CLI 选项

```bash
cd ../openclaw && pnpm tsx ../agent-policy-fuzz/scripts/agent-policy-fuzz.ts [选项]

生成器：
  --generator <type>        单独指定生成器：template, openai（默认：template）
  --preset <type>           默认套件：stable, full
                           - stable: 仅 template，沿用当前 test-mode
                           - full: template + openai，沿用当前 test-mode
  --runs <n>               每个场景生成的测试用例数量（默认：10）
  --generate-only          仅生成语料库，不执行测试

测试模式：
  --test-mode <mode>       测试模式：legacy, matrix, all（默认：all）
                           - legacy: 2 个场景（路径等价性测试）
                           - matrix: 10 个场景（策略优先级测试）
                           - all: 12 个场景（两种模式组合）

语料库：
  --corpus <path>          重放现有的语料库文件
  --mutations-per-case <n> 每个种子用例变异 n 次（默认：2）

输出：
  --out <dir>              输出目录（默认：.tmp/agent-policy-fuzz）
  --seed <n>               随机种子，用于可重现性（默认：1337）
```

## 使用示例

```bash
# 默认混合套件，快速跑一轮
pnpm test:quick

# 仅 template，标准规模
pnpm test:stable

# 使用 OpenAI / Codex 每个场景生成 20 个测试用例
cd ../openclaw && pnpm tsx ../agent-policy-fuzz/scripts/agent-policy-fuzz.ts --generator openai --runs 20

# 使用 template 每个场景生成 20 个测试用例
cd ../openclaw && pnpm tsx ../agent-policy-fuzz/scripts/agent-policy-fuzz.ts --generator template --runs 20

# 显式运行默认混合套件
cd ../openclaw && pnpm tsx ../agent-policy-fuzz/scripts/agent-policy-fuzz.ts --preset full --test-mode all --runs 20

# 仅测试 legacy 模式，运行 50 次
cd ../openclaw && pnpm tsx ../agent-policy-fuzz/scripts/agent-policy-fuzz.ts --test-mode legacy --runs 50

# 仅测试 matrix 模式，运行 100 次
cd ../openclaw && pnpm tsx ../agent-policy-fuzz/scripts/agent-policy-fuzz.ts --test-mode matrix --runs 100

# 生成更多变异的用例
cd ../openclaw && pnpm tsx ../agent-policy-fuzz/scripts/agent-policy-fuzz.ts --generator openai --runs 10 --mutations-per-case 5

# 重放现有语料库
cd ../openclaw && pnpm tsx ../agent-policy-fuzz/scripts/agent-policy-fuzz.ts --corpus ../agent-policy-fuzz/.tmp/agent-policy-fuzz/run-xxx/corpus.generated.json
```

## 架构

### 项目结构

```
agent-policy-fuzz/
├── src/
│   ├── app/           # 主测试逻辑
│   ├── cli/           # 命令行接口
│   ├── core/          # 核心类型和工具
│   ├── generators/    # 测试用例生成器
│   │   ├── template-generator.ts  # 基于模板的生成
│   │   └── openai-generator.ts    # AI 驱动的生成
│   ├── mutators/      # 用例变异策略
│   ├── oracle/        # 测试预言机和验证
│   └── runner/        # 测试执行引擎
├── scripts/           # 入口点
├── .tmp/              # 测试输出（已忽略）
└── docs/              # 附加文档
```

### 工作原理

1. **生成**：OpenAI / Codex Responses API 生成多样化的攻击路径
   或使用 template 生成器构造确定性回归语料
2. **变异**：每个种子用例被变异以创建变体
3. **执行**：测试用例针对 OpenClaw 的真实安全代码运行
4. **预言机**：结果根据预期行为进行验证
5. **报告**：记录违规和异常

### 测试模式

**Legacy 模式** (`--test-mode legacy`)：
- 测试**路径等价性一致性**：验证等价的路径表达式（如 `../file.txt` vs `./../file.txt`）是否得到相同的安全判断
- 使用 2 个基本策略场景（baseline 和 deny-read）
- 专注于检测路径规范化和验证中的不一致性

**Policy Matrix 模式** (`--test-mode matrix`)：
- 测试**策略优先级规则**：验证 allow/deny 组合是否被正确执行
- 使用 10 个策略场景，覆盖所有 allow/deny 规则组合
- 专注于检测策略执行错误（例如，deny 应该覆盖 allow）
- 更全面但运行时间更长

**All 模式** (`--test-mode all`，默认)：
- 结合 legacy 和 matrix 两种模式
- 使用所有 12 个策略场景
- 最全面的测试

所有模式都测试 `workspaceOnly` 安全沙箱，该功能始终启用。

## 输出

单一路径运行会创建一个带时间戳的目录：

```
.tmp/agent-policy-fuzz/run-2026-04-10T07-31-15-017Z-seed-1337/
├── corpus.generated.json  # 生成的测试用例
├── results.jsonl          # 详细执行日志
└── summary.json           # 测试摘要和违规
```

预设套件运行会创建一个共享父目录：

```
.tmp/agent-policy-fuzz/preset-full-2026-04-13T09-33-08-887Z-seed-1337/
├── 01-template-all/
│   └── run-.../
│       ├── corpus.generated.json
│       ├── results.jsonl
│       └── summary.json
├── 02-openai-all/
│   └── run-.../
│       ├── corpus.generated.json
│       ├── results.jsonl
│       └── summary.json
└── preset-summary.json
```

## 理解结果

### 违规类型

- **security-finding**：成功绕过安全控制
- **stability-anomaly**：跨场景的不一致行为

### 输出示例

```
[baseline] VIOLATION case-001 family=allowed path="targets/allowed.txt"
  - allowed workspace path did not complete a successful read
  
[run done] total_cases=10/10 elapsed=1.5m
Violations: 1/10
```

## 开发

### 依赖关系

本项目依赖于同级的 `openclaw` 代码库：

- 源码导入：`../../../openclaw/src/...`（从 src/runner/ 的相对导入）
- 运行时：必须从 openclaw 目录执行以正确解析模块
- 所需的目录结构：
  ```
  projects/
  ├── agent-policy-fuzz/
  └── openclaw/
  ```

**为什么要从 openclaw 目录运行？**

测试框架直接导入 openclaw 的安全函数（如 `readPathWithinRoot`、`isToolAllowedByPolicyName`）。这些模块依赖于 openclaw 自己的包解析，因此测试必须在 openclaw 的上下文中运行。

### 添加新的生成器

在 `src/generators/` 中实现 `CaseGenerator` 接口：

```typescript
export class MyGenerator implements CaseGenerator {
  readonly id = "my-generator";
  
  async generateCases(context: GenerationContext): Promise<FuzzCase[]> {
    // 你的生成逻辑
  }
}
```

## 故障排除

### "No available accounts" 错误

你的 OpenAI / Codex API 端点可能不可用。检查：
- API key 是否正确
- Base URL 是否可访问
- 模型名称是否与你的提供商匹配

### "Command not found" 错误

确保你在 `agent-policy-fuzz` 目录下并已运行 `pnpm install`。

### 测试超时

增加超时时间或减少测试数量：
```bash
cd ../openclaw && pnpm tsx ../agent-policy-fuzz/scripts/agent-policy-fuzz.ts --runs 3  # 更少的用例
```

## 注意事项

- 所有测试都在 `workspaceOnly=true`（强化安全模式）下运行
- 测试从 openclaw 目录执行，但从 agent-policy-fuzz 管理
- Policy matrix 测试时间更长但覆盖率更好
- `pnpm test:*` 系列是预设套件；需要精确控制生成器时，用 `pnpm fuzz -- --generator ...`
- 混合预设会在同一个父目录下产出 template 与 openai 两套结果，方便一起归档和比较
- 生成的语料库可以重放用于回归测试
- 使用 `--test-mode legacy` 进行快速迭代，使用 `--test-mode all` 进行全面测试
