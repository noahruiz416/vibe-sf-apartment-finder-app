# Connecting an agent to Vibe

Use **Ask** to send listings to a chat service. To let a client search your desktop listings without opening Vibe, [configure MCP](#searching-vibe-from-an-agent).

## Consulting agents from Vibe

Add an endpoint in **Settings**. Every configured agent receives each question, up to 40 recent chat messages and the listing details below.

- **Ask** sends the first 20 results in your current sort order, including your notes.
- **Ask your agents** on a listing sends that home’s details, including your note and the listing description.
- Both include the names of [your places](user-guide.md#search-for-a-home), such as work, with the distance and travel time from each home.

Check the [message builder](../src/shared/agents.ts) before connecting a hosted service. Listing text comes from strangers. Vibe asks the agent to ignore instructions in that text, but an agent may still act on them. Use a read-only setup if the agent has access to tools.

Vibe supports any service with an OpenAI-compatible `POST /chat/completions` endpoint, including Ollama, LM Studio, vLLM and most hosted models. A custom harness must accept requests in this format:

```json
{"model": "skeptic", "messages": [{"role": "system", "content": "..."}, {"role": "user", "content": "..."}], "stream": false}
```

It must return responses in this format:

```json
{"choices": [{"message": {"role": "assistant", "content": "I would skip number 3."}}]}
```

### Reach a Mac from the iPhone app

- Use the local name of the Mac, for example `http://my-mac.local:11434/v1`. The name is listed under System Settings > General > Sharing.
- Connect both devices to the same Wi-Fi network, and allow local network access when the iPhone requests it.
- Allow connections only from trusted devices. For Ollama, `OLLAMA_HOST=0.0.0.0` listens on all interfaces, so restrict access with your firewall.

API keys and the app password for email alerts are stored without encryption. On a computer, they are kept in the `data` folder and are readable only by your user account. On the iPhone, API keys are kept in the private storage of the app.

## Searching Vibe from an agent

The [MCP](https://modelcontextprotocol.io) server exposes one read-only tool, `search_listings`. It searches the desktop copy of your listings. It can't read the iPhone database. Results include your notes and which homes you saved, but not your places.

If you used the installer on a Mac or Linux, add this entry to your MCP client. Replace `/Users/you` with your home folder.

```json
{"mcpServers": {"vibe": {"command": "/Users/you/.vibe-apartments/bin/vibe", "args": ["mcp"]}}}
```

On Windows, use the full path of `.vibe-apartments\node\node.exe` as the command, and the full path of `.vibe-apartments\app\build\main.js` followed by `mcp` as the arguments. In JSON, write each backslash twice.

In a clone, run `npm run build` in the repository root. Then replace the example path with the absolute path to `build/main.js`.

```json
{"mcpServers": {"vibe": {"command": "node", "args": ["/path/to/vibe-sf-apartment-finder-app/build/main.js", "mcp"]}}}
```
