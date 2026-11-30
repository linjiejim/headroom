# 账号服务（本地副本）

这里是 Jim 各站点共用的账号服务（`https://account.jimlin.me`）的**代码副本**，从 Ohmwork `aea0a01` 复制，只做两件事：

- `npm run dev:worker`：在本机起一个账号中心（Node 22 内置 SQLite，数据存在仓库根目录的 `.worker.sqlite`），配合 `npm run dev:account` 联调登录和进度同步；
- `src/tests/auth.test.tsx`：用真实的服务端逻辑（内存 SQLite）测站点的登录和同步。

**不要从这里部署。** 线上那份在 Ohmwork 仓库的 `worker/`，部署用 Jim 个人的 Cloudflare 账号；这里故意没有 `wrangler.toml`。协议、接入步骤、站点接口见 Ohmwork 的 `worker/README.md`。

## 本地联调

```bash
npm run dev:worker    # 账号中心 http://127.0.0.1:8797（Ohmwork 的本地服务用 8787，两个可以同时开）
npm run dev:account   # 站点 http://localhost:5283，VITE_ACCOUNT_BASE 指向上面的本地账号中心
```

本地账号中心默认只登记了 `headroom`（`http://localhost:5283`、`http://127.0.0.1:5283`），要改就设环境变量 `APPS`（JSON）。

只跑 `npm run dev` 时没有 `VITE_ACCOUNT_BASE`，站点是纯本地模式：进度存在浏览器里，侧栏和课程页都不出现登录入口。

## 线上开通（Jim 来做）

在 Ohmwork 仓库 `worker/wrangler.toml` 加一段登记，再 `npx wrangler deploy`：

```toml
[vars.APPS.headroom]
name = "Headroom"
origins = ["https://headroom.linjiejim.com"]
```

照 Ohmwork 的约定，线上只登记线上地址，不登记 localhost；本地联调用上面的 `npm run dev:worker`，它自己登记了本地地址。

然后在本仓库 Settings → Variables → Actions 加 `VITE_ACCOUNT_BASE = https://account.jimlin.me`，重新部署站点，登录入口才会出现。
