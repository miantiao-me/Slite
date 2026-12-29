# ⚡ Slite

**A Simple, Self-Hosted Link Shortener with Analytics.**

[Website](https://slite.cool) · [Documentation](https://docs.slite.cool) · [API Reference](https://slite.cool/_docs/scalar)

![Docker Compose](https://img.shields.io/badge/Docker%20Compose-2496ED?style=flat&logo=docker&logoColor=white)
![Node.js 24](https://img.shields.io/badge/Node.js%2024-5FA04E?style=flat&logo=nodedotjs&logoColor=white)
![License](https://img.shields.io/badge/License-AGPL--3.0-blue?style=flat)

![Slite analytics dashboard](./docs/public/images/slite.cool_dashboard.png)

---

## ✨ What You Can Do

- **🔗 Shorten URLs on Your Own Domain:** Create short links under one or multiple custom domains, with optional case-sensitive slugs and UTM tracking.
- **📈 Understand Your Traffic:** Explore visit trends, 7×24 activity heatmaps, country maps, UTM attribution, and traffic breakdowns. DuckDB stores and queries analytics locally.
- **🌍 Watch Traffic Live:** Follow recent visits on an interactive 3D/2D globe with city pulses and event logs.
- **🏠 Run on Your Own Server:** Deploy with Docker Compose or Node.js 24+. SQLite, analytics, uploads, and backups live in your local data directory.
- **🪄 AI Slug & Preview Generation:** Connect an OpenAI-compatible provider to suggest slugs and OpenGraph titles and descriptions from destination URLs.
- **⏰ Control Every Link:** Set expiration dates, password protection, unsafe-link warnings, cloaking, or optional reverse proxying.
- **📱 Smart Routing:** Route visitors by device or country. The default Docker image includes geographic data for country routing and analytics.
- **🖼️ Custom Social Previews & QR Codes:** Set the title, description, preview image, and favicon, or share links with styled QR codes.
- **🛡️ Team Ready & Portable:** Sign in with a site token or use a JWT gateway for per-user link and analytics access. Check links in bulk, transfer them via JSON, and export analytics to CSV.
- **🌐 Multi-language:** Built-in localization across 12 languages for both the dashboard and redirect pages.

> [!TIP]
> **Who is Slite for?**
>
> Slite is built for **individuals and small teams** who want a self-hosted link shortener on their own server.
>
> For a managed service with team workspaces and an SLA, see **[S.EE](https://sink.cool/see)**.
>
> To deploy on Cloudflare Workers, see the sibling edition, **[Sink](https://github.com/miantiao-me/Sink)**.

## 📱 Clients & Integrations

Use your self-hosted Slite instance from anywhere. The official Sink clients connect with the instance URL and site token.

### Official

Join [sink-android-testers](https://groups.google.com/g/sink-android-testers) before installing the Android app.

| <a href="https://sink.cool/ios"><picture><source media="(prefers-color-scheme: dark)" srcset="https://api.iconify.design/devicon/apple.svg?height=40&color=%23ffffff" /><img alt="iOS" src="https://api.iconify.design/devicon/apple.svg?height=40" height="40" /></picture></a> | <a href="https://sink.cool/android"><img alt="Android" src="https://api.iconify.design/devicon/android.svg?height=40" height="40" /></a> | <a href="https://sink.cool/chrome"><img alt="Chrome, Edge & Arc" src="https://api.iconify.design/devicon/chrome.svg?height=40" height="40" /></a> | <a href="https://sink.cool/firefox"><img alt="Firefox" src="https://api.iconify.design/devicon/firefox.svg?height=40" height="40" /></a> |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------: | :--------------------------------------------------------------------------------------------------------------------------------------: | :-----------------------------------------------------------------------------------------------------------------------------------------------: | :--------------------------------------------------------------------------------------------------------------------------------------: |
|                                                                                                                        [App Store](https://sink.cool/ios)                                                                                                                        |                                                 [Google Play](https://sink.cool/android)                                                 |                                                   [Chrome Web Store](https://sink.cool/chrome)                                                    |                                               [Firefox Add-ons](https://sink.cool/firefox)                                               |

### Community

- [Raycast-Sink](https://github.com/foru17/raycast-sink) — Raycast extension
- [Apple Shortcuts](https://s.search1api.com/sink001) — Apple Shortcuts
- [Sink Tool](https://chromewebstore.google.com/detail/sink-tool/ddjddgjhkkpcgffnlbigbinddjldpnkn) ([GitHub](https://github.com/zhuzhuyule/sink-extension)) — Browser extension with link workspace, analytics, and QR studio
- [Sink Quick Shorten](https://chromewebstore.google.com/detail/sink-quick-shorten/emlojomjpenjgkaphajcokijobpkejih) — Chrome extension

## 🪧 Live Demo

Try the interactive demo at [Slite.Cool](https://slite.cool/dashboard) with the Site Token below.

```txt
Site Token: SliteCool
```

<details>
  <summary><b>Screenshots</b></summary>
  <img alt="Links" src="./docs/public/images/slite.cool_dashboard_links.png"/>
  <img alt="Link Analytics" src="./docs/public/images/slite.cool_dashboard_link_slug.png"/>
  <img alt="Realtime" src="./docs/public/images/slite.cool_dashboard_realtime.png"/>
</details>

## 🚀 Getting Started

- **Deploy with Docker Compose:** Set `SLITE_SITE_TOKEN` and start Slite with a persistent local volume. [Quick Start & Deploy](https://docs.slite.cool/deployment/docker)
- **Configure Your Instance:** Set up custom domains, JWT gateway authentication, retention, webhooks, and optional AI. [Configuration Docs](https://docs.slite.cool/configuration/)
- **Automate with the REST API:** Manage links, export data, and query analytics. [API Docs](https://docs.slite.cool/api/) · [Scalar API Reference](https://slite.cool/_docs/scalar)
- **Need Help?** [Troubleshooting & FAQs](https://docs.slite.cool/faqs)

## 🧰 Connect AI Assistants (MCP)

Slite includes a built-in MCP endpoint at `POST /api/mcp`. AI assistants can create, find, update, and analyze your short links.

> Replace the domain and bearer token below with your own Slite instance URL and `SLITE_SITE_TOKEN`.

```sh
claude mcp add --transport http slite https://your-domain/api/mcp --header "Authorization: Bearer YOUR_SITE_TOKEN"
```

Or add it to any MCP-compatible client:

```json
{
  "mcpServers": {
    "slite": {
      "type": "http",
      "url": "https://your-domain/api/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_SITE_TOKEN"
      }
    }
  }
}
```

The [Integrations & MCP documentation](https://docs.slite.cool/integrations/) includes the complete tool list and the Slite skill for coding assistants.

## 💖 Credits

1. [**Sink**](https://github.com/miantiao-me/Sink) — Cloudflare-based sibling edition.
2. [**Bklit**](https://bklit.com/) / [**Bklit UI**](https://github.com/bklit/bklit-ui) — Design inspiration and chart components.
3. [**React**](https://react.dev/), [**TanStack**](https://tanstack.com/), and [**Nitro**](https://v3.nitro.build/) — Dashboard and server.
4. [**Drizzle ORM**](https://orm.drizzle.team/), [**DuckDB**](https://duckdb.org/), and [**unstorage**](https://unstorage.unjs.io/) — Local storage and analytics.
5. [**DB-IP**](https://db-ip.com/) — City Lite database, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
6. [**shadcn/ui**](https://ui.shadcn.com/) and [**Tailwind CSS**](https://tailwindcss.com/) — UI components and styles.
7. [**xsai**](https://github.com/moeru-ai/xsai) — Optional AI integration.

## 📄 License

[AGPL-3.0-only](LICENSE) © [miantiao-me](https://github.com/miantiao-me)

## ☕ Sponsor

1. [Follow Me on X (Twitter)](https://404.li/x)
2. [Become a sponsor on GitHub](https://github.com/sponsors/miantiao-me)

---

<sub>Contributing or developing locally? See [AGENTS.md](./AGENTS.md), [DESIGN.md](./DESIGN.md), and the [Code of Conduct](./CODE_OF_CONDUCT.md).</sub>
