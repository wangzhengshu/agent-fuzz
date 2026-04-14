# Quick Reference

## Most Common Commands

```bash
# Quick default suite: template + openai
pnpm test:quick

# Standard default suite: template + openai
pnpm test

# Stable suite: template only
pnpm test:stable

# Generate openai cases only
pnpm generate
```

## Command Comparison

| Command | Cases | Scenarios | Time | Use Case |
|---------|-------|-----------|------|----------|
| `pnpm test:quick` | 120 | 12 × 2 jobs | ~1-2 min | Mixed quick validation |
| `pnpm test` | 2400 | 12 × 2 jobs | Depends on generator latency | Mixed standard testing |
| `pnpm test:full` | 24000 | 12 × 2 jobs | Long-running | Mixed comprehensive testing |
| `pnpm test:stable` | 1200 | 12 | Faster stable regression suite |
| `pnpm generate` | 10 | - | Depends on API | Generate OpenAI corpus only |

## Before You Start

1. **Configure OpenAI / Codex API** (one-time setup):
   ```bash
   mkdir -p ~/.config/agent-policy-fuzz
   cat > ~/.config/agent-policy-fuzz/openai.json << 'EOF'
   {
     "apiKey": "your-api-key",
     "baseUrl": "https://cc-vibe.com",
     "model": "gpt-5.4",
     "wireApi": "responses"
   }
   EOF
   ```

2. **Test configuration**:
   ```bash
   pnpm generate
   ```

## Understanding Output

### Success (No Violations)
```
[run done] total_cases=10/10 elapsed=1.5m
Violations: 0/10
```
✅ All security controls working correctly

### Violation Found
```
[baseline] VIOLATION case-001 family=allowed path="targets/allowed.txt"
  - allowed workspace path did not complete a successful read
  
Violations: 1/10
```
⚠️ Security issue detected - review the violation details

## Custom Tests

```bash
# More openai-generated test cases
pnpm fuzz -- --generator openai --runs 20

# Template-only run
pnpm fuzz -- --generator template --test-mode all --runs 20

# Mixed default suite
pnpm fuzz -- --preset full --test-mode all --runs 20

# Test with mutations
pnpm fuzz -- --generator openai --runs 10 --mutations-per-case 3

# Replay existing corpus
pnpm fuzz -- --corpus ./path/to/corpus.json --policy-matrix
```

## Troubleshooting

| Problem | Solution |
|---------|----------|
| "OpenAI generator requires authentication" | Set up `~/.config/agent-policy-fuzz/openai.json` or `OPENAI_API_KEY` |
| "Network error" | Check API endpoint and connectivity |
| "Command not found" | Run `pnpm install` first |
| Tests timing out | Reduce `--runs` count |

## Output Files

Single-generator runs create:
```
.tmp/agent-policy-fuzz/run-TIMESTAMP-seed-1337/
├── corpus.generated.json  # Test cases
├── results.jsonl          # Detailed logs
└── summary.json           # Summary report
```

Preset runs such as `pnpm test:quick` create one shared parent directory:
```
.tmp/agent-policy-fuzz/preset-full-TIMESTAMP-seed-1337/
├── 01-template-all/
├── 02-openai-all/
└── preset-summary.json
```

## Next Steps

- Read [README.md](README.md) for detailed documentation
- See [OPENAI_CONFIG.md](OPENAI_CONFIG.md) for configuration options
- Check `docs/` for architecture details
