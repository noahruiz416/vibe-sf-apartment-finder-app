# Reporting a security issue in Vibe

Keep vulnerability details out of issues, pull requests and build logs. If GitHub shows **Report a vulnerability** under **Security**, use it. Otherwise, contact the maintainer privately. If you have no private channel, open an issue asking only for a private contact method. Wait for one before sharing details.

In private, include the affected commit, platform, impact and the smallest example that reproduces the issue with fictional data. If a credential was exposed, revoke or rotate it first.

The web server has no login. Keep it on loopback and preserve the host and content checks. Treat listing text as untrusted. Omit `data/`, addresses, notes, mail credentials, API keys and agent tokens from reports. Use a fictional listing to reproduce a problem.
