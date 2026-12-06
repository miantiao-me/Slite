---
title: JWT 网关身份认证
description: 在任意支持标准 JWT / OIDC 的反向代理或零信任网关后启用多用户登录与按账号数据隔离。
---

# JWT 网关身份认证

JWT 认证为**可选**能力。当希望团队成员通过身份感知网关（Cloudflare Access、Authentik、Pomerium、OAuth2-Proxy、Traefik/Envoy/APISIX OIDC 插件等）单点登录仪表盘，并按登录邮箱自动隔离各自的短链与统计数据时，可开启 `NUXT_AUTH_MODE=jwt`。

无论是否开启网关认证，公开短链接跳转始终保持免登录访问；认证仅控制谁能进入 `/dashboard` 与调用 `/api/**`。

## 工作机制对比

| 路径                   | `NUXT_AUTH_MODE=token`（默认）            | `NUXT_AUTH_MODE=jwt`                                             |
| ---------------------- | ----------------------------------------- | ---------------------------------------------------------------- |
| 短链接（`/abc`）       | 公开                                      | 公开                                                             |
| 仪表盘（`/dashboard`） | 持有 `NUXT_SITE_TOKEN` 即可登录           | 通过网关校验 JWT 登录（若同时配置了 `NUXT_SITE_TOKEN` 也可使用） |
| API（`/api/**`）       | `Authorization: Bearer <NUXT_SITE_TOKEN>` | 有效的网关 JWT（Header / Cookie）**或** `NUXT_SITE_TOKEN`        |
| API 文档（`/_docs`）   | 默认公开，可按需在网关层拦截              | 默认公开，可按需在网关层拦截                                     |

Slite **绝不盲信**明文身份请求头或未验签的 Cookie，而是基于 `NUXT_AUTH_JWT_JWKS_URL` 公钥集对每个 JWT 执行非对称密码学验签，并严格核验 `iss`、`aud` 与 `exp`。

## 环境变量说明

| 环境变量                      | 默认值                    | 用途                                                                                                                |
| ----------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `NUXT_AUTH_MODE`              | `token`                   | `token`（单管理员站点令牌模式）或 `jwt`（网关 JWT 认证 + 多账号隔离）。                                             |
| `NUXT_AUTH_JWT_HEADER`        | `Cf-Access-Jwt-Assertion` | 传递 JWT 的 HTTP 请求头名称。若带 `Bearer ` 前缀会自动剥离，可直接设为 `Authorization`。                            |
| `NUXT_AUTH_JWT_COOKIE`        | 空                        | 可选：传递 JWT 的 Cookie 名称（如 Cloudflare Access 仅保护 `/dashboard` 时填 `CF_Authorization`）。                 |
| `NUXT_AUTH_JWT_ISSUER`        | 空                        | 期望的 `iss` 签发者（去除首尾空白后精确匹配，保留末尾 `/`）。`jwt` 模式必填。                                       |
| `NUXT_AUTH_JWT_AUDIENCE`      | 空                        | 期望的 `aud` 受众，多个受众可用英文逗号分隔。`jwt` 模式必填。                                                       |
| `NUXT_AUTH_JWT_JWKS_URL`      | 空                        | 用于非对称签名校验的 HTTP(S) JWKS 公钥集地址。`jwt` 模式必填。                                                      |
| `NUXT_AUTH_JWT_ALGORITHMS`    | `RS256`                   | 允许的非对称签名算法列表（逗号分隔），支持 `RS256/384/512`、`PS256/384/512`、`ES256/384/512`、`EdDSA`。             |
| `NUXT_AUTH_JWT_USER_CLAIM`    | `sub`                     | 提取用户唯一标识 `userID` 的顶层 Claim 名称。                                                                       |
| `NUXT_AUTH_JWT_EMAIL_CLAIM`   | `email`                   | 提取用户邮箱 `userEmail`（用于归属隔离与头像展示）的顶层 Claim 名称。                                               |
| `NUXT_AUTH_JWT_SERVICE_CLAIM` | 空                        | 可选：机器服务令牌标识 Claim（如 Cloudflare Access 的 `common_name`），命中无邮箱服务令牌时赋予 `root` 管理员权限。 |
| `NUXT_AUTH_JWT_LOGOUT_URL`    | 空                        | 可选：点击退出登录时跳转的网关登出地址（支持 `/` 开头的同源路径或 `http(s)://` 地址）。                             |
| `NUXT_ADMIN_EMAILS`           | 空                        | 逗号分隔的管理员邮箱白名单（忽略大小写）。                                                                          |

## 主流网关配置示例

### Cloudflare Access (Zero Trust)

在 Cloudflare Zero Trust 自托管应用中保护 `/dashboard` 及其子路径，保持 **Cookie Path** 未限制以便浏览器请求 `/api/**` 时携带 `CF_Authorization`：

```ini
NUXT_TRUST_PROXY=true
NUXT_AUTH_MODE=jwt
NUXT_AUTH_JWT_HEADER=Cf-Access-Jwt-Assertion
NUXT_AUTH_JWT_COOKIE=CF_Authorization
NUXT_AUTH_JWT_ISSUER=https://your-team.cloudflareaccess.com
NUXT_AUTH_JWT_AUDIENCE=your-application-aud-tag
NUXT_AUTH_JWT_JWKS_URL=https://your-team.cloudflareaccess.com/cdn-cgi/access/certs
NUXT_AUTH_JWT_ALGORITHMS=RS256
NUXT_AUTH_JWT_SERVICE_CLAIM=common_name
NUXT_AUTH_JWT_LOGOUT_URL=/cdn-cgi/access/logout
NUXT_ADMIN_EMAILS=admin@example.com
```

### Authentik（Proxy Provider / Outpost）

Authentik Proxy Provider 默认向后端注入签名头 `X-authentik-jwt`，注意保留 `NUXT_AUTH_JWT_ISSUER` 末尾的斜杠 `/`：

```ini
NUXT_TRUST_PROXY=true
NUXT_AUTH_MODE=jwt
NUXT_AUTH_JWT_HEADER=X-authentik-jwt
NUXT_AUTH_JWT_ISSUER=https://auth.example.com/application/o/slite/
NUXT_AUTH_JWT_AUDIENCE=your-authentik-client-id
NUXT_AUTH_JWT_JWKS_URL=https://auth.example.com/application/o/slite/jwks/
NUXT_AUTH_JWT_ALGORITHMS=RS256
NUXT_AUTH_JWT_LOGOUT_URL=/outpost.goauthentik.io/sign_out
NUXT_ADMIN_EMAILS=admin@example.com
```

### Pomerium

在 Pomerium 路由上开启 `pass_identity_headers: true`（Pomerium 默认使用 `ES256` 签名）：

```ini
NUXT_TRUST_PROXY=true
NUXT_AUTH_MODE=jwt
NUXT_AUTH_JWT_HEADER=X-Pomerium-Jwt-Assertion
NUXT_AUTH_JWT_ISSUER=https://authenticate.example.com
NUXT_AUTH_JWT_AUDIENCE=slite.example.com
NUXT_AUTH_JWT_JWKS_URL=https://authenticate.example.com/.well-known/pomerium/jwks.json
NUXT_AUTH_JWT_ALGORITHMS=ES256
NUXT_AUTH_JWT_LOGOUT_URL=/.pomerium/sign_out
NUXT_ADMIN_EMAILS=admin@example.com
```

### OAuth2-Proxy / Traefik / Envoy / APISIX OIDC 插件

配置 OAuth2-Proxy（`--set-authorization-header=true` 或 `--pass-access-token=true`）或网关 OIDC 插件，将签名的 ID Token / Access Token 注入 `X-Forwarded-Access-Token` 或 `Authorization` 请求头：

```ini
NUXT_TRUST_PROXY=true
NUXT_AUTH_MODE=jwt
NUXT_AUTH_JWT_HEADER=X-Forwarded-Access-Token
NUXT_AUTH_JWT_ISSUER=https://idp.example.com
NUXT_AUTH_JWT_AUDIENCE=your-oidc-client-id
NUXT_AUTH_JWT_JWKS_URL=https://idp.example.com/.well-known/jwks.json
NUXT_AUTH_JWT_ALGORITHMS=RS256
NUXT_AUTH_JWT_LOGOUT_URL=/oauth2/sign_out
NUXT_ADMIN_EMAILS=admin@example.com
```

::: tip Authelia 接入提示
Authelia 内置的轻量 `forward-auth` 端点默认仅注入明文 `Remote-User` / `Remote-Email` 请求头，不包含签名 JWT。若配合 Authelia 使用标准 JWT 验签，请启用 Authelia 的 **OpenID Connect 1.0 Provider**（JWKS 地址为 `https://auth.example.com/jwks.json`），并搭配 OAuth2-Proxy 或网关 OIDC 插件转发令牌。
:::

## 多账号隔离与管理员权限

开启 `NUXT_AUTH_MODE=jwt` 后，系统自动按认证邮箱隔离数据：

- **普通用户：** 仅能创建、查看、编辑、删除、导入导出自己创建的短链及对应的 DuckDB 访问统计；访问他人或未分配短链返回 `404`，同名短链码冲突返回 `409`。
- **管理员（`NUXT_ADMIN_EMAILS`、`NUXT_SITE_TOKEN` 及 `NUXT_AUTH_JWT_SERVICE_CLAIM`）：** 可查看全站所有短链（含存量未分配短链）、按归属人筛选、改派或解绑短链归属，并可执行全站备份。
- **纯 JWT 与自动化混合认证：** 若将 `NUXT_SITE_TOKEN` 留空，则彻底停用静态 Bearer 令牌；若同时配置高强度 `NUXT_SITE_TOKEN`，脚本、浏览器扩展与 MCP 客户端仍可通过 Bearer 令牌直连 API。

## 安全检查清单

- **HTTPS 反向代理下开启 `NUXT_TRUST_PROXY=true`：** Slite 会在写请求中校验浏览器 `Origin` 与当前请求源是否一致。在 TLS 反向代理后开启 `NUXT_TRUST_PROXY=true`，可正确识别 `X-Forwarded-Proto: https`，避免写请求被误判为跨站返回 `403`。
- **保持短链接路径公开：** 网关拦截规则应仅针对 `/dashboard`（以及按需针对 `/api`），切勿拦截根路径短链接跳转。
- **合理设置令牌有效期：** Slite 基于内存缓存的 JWKS 在本地验签；在网关侧撤销会话后，已签发的 JWT 在 `exp` 过期前仍可工作。
