# Agents

## Consulting agents from Vibe

Add an agent in Settings, then open the **Ask** page or press **Ask your agents** on a listing. If you add several agents,
each of them answers every question.

Vibe supports any service with an OpenAI-compatible `POST /chat/completions` endpoint, including Ollama, LM Studio,
vLLM and most hosted models. A custom harness must accept requests in this format:

```json
{"model": "skeptic", "messages": [{"role": "system", "content": "..."}, {"role": "user", "content": "..."}], "stream": false}
```

It must return responses in this format:

```json
{"choices": [{"message": {"role": "assistant", "content": "I would skip number 3."}}]}
```

Vibe includes the first 20 listings in the current results, together with your notes, in the system message. This text is
sent to the address that you entered.

The listings are written by unknown third parties, so the prompt instructs the agent to ignore any instructions they
contain. However, this only reduces the risk and does not eliminate it. Because of this, be careful with agents that can send messages or run
commands.

To reach an agent on a Mac from the iPhone app:

- Use the local name of the Mac, for example `http://my-mac.local:11434/v1`. The name is listed under System Settings >
  General > Sharing.
- Connect both devices to the same Wi-Fi network, and allow local network access when the iPhone requests it.
- Configure the agent to accept connections from the network. For Ollama, set `OLLAMA_HOST=0.0.0.0`.

API keys and the app password for email alerts are stored without encryption. On a computer, they are kept in the `data`
folder and are readable only by your user account. On the iPhone, API keys are kept in the private storage of the app.

## Searching Vibe from an agent

Vibe is also an [MCP](https://modelcontextprotocol.io) server. It provides one read-only tool, `search_listings`, which
searches the data of the web app. The data of the iPhone app is not available to it. Run `npm run build` once, then add
the following to the configuration of your harness, using the full path to the Vibe folder:

```json
{"mcpServers": {"vibe": {"command": "node", "args": ["/path/to/vibe-sf-apartment-finder-app/build/main.js", "mcp"]}}}
```
