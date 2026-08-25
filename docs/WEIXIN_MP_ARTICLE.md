# 微信公众号图文（草稿箱）

> 你应来自根目录 [`AGENTS.md`](../AGENTS.md)。本文件不是总入口。口播 / 数字人仍走即梦视频链路，不要把公众号文章当成短视频 Job。

父单 **YES-549**。本轮只写入公众号**草稿箱**（`draft/add`），不调用 `freepublish/submit`，不做公众号后台 RPA。

## 开关（默认关）

```bash
FLAG_article={"enabled":false}
FLAG_article_weixin_mp={"enabled":false}
```

Kill：`FLAG_article={"enabled":false}`。只关草稿 API：`FLAG_article_weixin_mp={"enabled":false}`。

凭证只放本机 `.env.local`（不要提交）：

- `AI_REMOTION_WEIXIN_MP_APP_ID`
- `AI_REMOTION_WEIXIN_MP_APP_SECRET`
- `AI_REMOTION_WEIXIN_MP_AUTHOR`（可选，默认「编辑」）

需要 **已认证** 的订阅号或服务号，并已开通草稿箱。公众号后台把**本机公网 IP** 加进 IP 白名单，否则 `cgi-bin/token` 会失败。未认证个人号往往没有 `draft/add`。

## 人审

- 「用即梦配图」= 只批准配图付费（`FLAG_dreamina_media` + `--i-approve-paid`）。**不等于**写入草稿。
- 「批准发布到公众号」或「写入草稿箱」才允许 `--i-approve-draft`。
- `drafted` ≠ 已群发给粉丝。群发在公众号后台人工点。

## 产物

`articles/<id>/`

- `brief.yaml` 主题、受众、必须引用的事实、配图来源
- `article.md` 人可审正文
- `article.json` 标题 / 摘要 / 作者 / 封面 / 配图槽
- `images/` 解析后的本地图（不入库）
- `weixin/content.html` 上传用 HTML（不入库）
- `weixin/draft.json` 成功后的草稿 `media_id`（不入库）

不要编造 brief 里没有的事实。不确定写「待核实」。

## 命令（Agent 自己跑，不要甩回给人）

```bash
FLAG_article='{"enabled":true}' \
  npm run article -- compose --brief articles/<id>/brief.yaml --out articles/<id>

FLAG_article='{"enabled":true}' \
FLAG_dreamina_media='{"enabled":true}' \
  npm run article -- build --dir articles/<id> --i-approve-paid

FLAG_article='{"enabled":true}' \
FLAG_article_weixin_mp='{"enabled":true}' \
  npm run article -- draft --dir articles/<id> --i-approve-draft
```

`compose` 可用现有 `AI_REMOTION_LLM_*`；失败则报错，不编造。也可以手写 `article.md` + `article.json` 再 `build`。

配图：`source=user` 复制本地 png/jpg；`source=dreamina` 走 `text2image`。即梦只画场景，禁止在图上写字。封面默认 16:9，配图默认 3:4。单张 TNS 失败记入 `questions`，不中断其余槽。

`draft`：`access_token` → `media/uploadimg`（正文图）→ `material/add_material`（封面 thumb）→ `draft/add`。审计 `state/article/audit.jsonl`（无 secret）。

## 给 Agent

1. 配图未说明时问一句：即梦，还是本地图。
2. **不问** `generation.service`。
3. 不要让人敲 `FLAG_` / `curl` / `npm`。
4. 不要把公众号草稿并进 `video:publish --platform all`。
