# Agents

## Ask agents from Vibe

Add an agent in Settings, then open **Ask**, or press **Ask your agents** on a listing. If you
add several, they all answer the same question.

Vibe talks to anything with an OpenAI-style `POST /chat/completions` endpoint, which includes
Ollama, LM Studio, vLLM and most hosted models. For your own harness, accept this:

```json
{"model": "skeptic", "messages": [{"role": "system", "content": "..."}, {"role": "user", "content": "..."}], "stream": false}
```

and return this:

```json
{"choices": [{"message": {"role": "assistant", "content": "I would skip number 3."}}]}
```

Vibe puts the first 20 listings on your screen, with your notes, in the system message. That text goes to
whatever address you entered. Listings are written by strangers, so the prompt tells the agent not to
follow instructions inside them. That helps but isn't a guarantee, so be careful with an agent that
can send messages or run commands.

To reach an agent on your Mac from the iPhone:

- Use the Mac's local name, such as `http://my-mac.local:11434/v1`. It's under System Settings >
  General > Sharing.
- Put both on the same Wi-Fi, and allow local network access when the iPhone asks.
- Make the agent listen on the network and not just localhost. For Ollama, set `OLLAMA_HOST=0.0.0.0`.

API keys, and the app password for email alerts, are stored unencrypted. On a computer they're in the
`data` folder, readable only by your user. On the iPhone, API keys are in the app's private storage.

## Let agents search Vibe

Vibe is also an [MCP](https://modelcontextprotocol.io) server with one read-only tool,
`search_listings`. It reads the web app's data, not the iPhone's. Run `npm run build` once, then add
this to your harness with the full path to the Vibe folder:

```json
{"mcpServers": {"vibe": {"command": "node", "args": ["/path/to/vibe-sf-apartment-finder-app/build/main.js", "mcp"]}}}
```
