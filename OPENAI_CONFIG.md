# OpenAI / Codex API Configuration

This document explains how to configure OpenAI-compatible Responses API access for the `agent-policy-fuzz` generator.

## Configuration Methods

### Method 1: Configuration File (Recommended)

Create `~/.config/agent-policy-fuzz/openai.json`:

```json
{
  "apiKey": "your-openai-api-key",
  "baseUrl": "https://cc-vibe.com",
  "model": "gpt-5.4",
  "wireApi": "responses"
}
```

Notes:
- `wireApi` should be `"responses"`.
- If `baseUrl` does not end with `/v1`, the tool will append `/v1` automatically for Responses API calls.

### Method 2: Environment Variables

Set these environment variables before running tests:

```bash
export OPENAI_API_KEY="your-api-key"
export OPENAI_BASE_URL="https://cc-vibe.com"
export OPENAI_MODEL="gpt-5.4"
```

Priority:
- Environment variables override config file values.

## Configuration Fields

| Field | Description | Default |
|-------|-------------|---------|
| `apiKey` | Your OpenAI-compatible API key | Required |
| `baseUrl` | API base URL | `https://api.openai.com` |
| `model` | Model id for generation | `gpt-5.4` |
| `wireApi` | Transport style | `responses` |

## Verification

Quick validation:

```bash
pnpm generate
```

Provider compatibility diagnostics:

```bash
pnpm diagnose:llm
```

## Troubleshooting

### "OpenAI generator requires authentication"

Cause:
- No API key was found in `openai.json` or `OPENAI_API_KEY`.

Solution:
1. Create `~/.config/agent-policy-fuzz/openai.json`, or
2. Set `OPENAI_API_KEY`.

### "Network error connecting to .../responses"

Cause:
- The configured proxy or endpoint is unreachable.

Solution:
1. Check `baseUrl`
2. Check network connectivity
3. Confirm the provider supports the Responses API

### Structured output fails on your proxy

Cause:
- Some proxies partially support the Responses API.

Solution:
- Run `pnpm diagnose:llm` first to verify sync and streaming compatibility.

## Security Notes

- Never commit `openai.json` to version control.
- Prefer env vars in CI/CD.
- Rotate keys regularly.
