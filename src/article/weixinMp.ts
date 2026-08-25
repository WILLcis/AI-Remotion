import { readFileSync } from "node:fs";
import path from "node:path";

export type WeixinMpCredentials = {
  appId: string;
  appSecret: string;
};

export type WeixinUploadedFile = {
  filename: string;
  bytes: Buffer;
  mime: string;
};

export type WeixinMpClient = {
  getJson: (url: string) => Promise<unknown>;
  postJson: (url: string, body: unknown) => Promise<unknown>;
  postFile: (url: string, file: WeixinUploadedFile) => Promise<unknown>;
};

const WEIXIN_API = "https://api.weixin.qq.com";

const asRecord = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Weixin MP returned a non-object payload.");
  }
  return value as Record<string, unknown>;
};

export const assertWeixinOk = (payload: unknown): Record<string, unknown> => {
  const record = asRecord(payload);
  const errcode = record.errcode;
  if (typeof errcode === "number" && errcode !== 0) {
    const errmsg = typeof record.errmsg === "string" ? record.errmsg : "unknown";
    throw new Error(`Weixin MP error ${errcode}: ${errmsg}`);
  }
  return record;
};

const mimeFor = (filePath: string): string => {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") {
    return "image/png";
  }
  if (ext === ".jpg" || ext === ".jpeg") {
    return "image/jpeg";
  }
  throw new Error(`Weixin MP only accepts png/jpg: ${filePath}`);
};

export const createFetchWeixinMpClient = (request: typeof fetch = fetch): WeixinMpClient => ({
  getJson: async (url) => {
    const response = await request(url);
    return response.json() as Promise<unknown>;
  },
  postJson: async (url, body) => {
    const response = await request(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return response.json() as Promise<unknown>;
  },
  postFile: async (url, file) => {
    const form = new FormData();
    form.append(
      "media",
      new Blob([new Uint8Array(file.bytes)], { type: file.mime }),
      file.filename,
    );
    const response = await request(url, { method: "POST", body: form });
    return response.json() as Promise<unknown>;
  },
});

export const getWeixinAccessToken = async (
  credentials: WeixinMpCredentials,
  client: WeixinMpClient,
): Promise<string> => {
  const url =
    `${WEIXIN_API}/cgi-bin/token?grant_type=client_credential` +
    `&appid=${encodeURIComponent(credentials.appId)}` +
    `&secret=${encodeURIComponent(credentials.appSecret)}`;
  const payload = assertWeixinOk(await client.getJson(url));
  const token = payload.access_token;
  if (typeof token !== "string" || token.length < 8) {
    throw new Error("Weixin MP token response missing access_token.");
  }
  return token;
};

export const uploadWeixinArticleImage = async (input: {
  accessToken: string;
  filePath: string;
  client: WeixinMpClient;
}): Promise<string> => {
  const url = `${WEIXIN_API}/cgi-bin/media/uploadimg?access_token=${encodeURIComponent(input.accessToken)}`;
  const payload = assertWeixinOk(
    await input.client.postFile(url, {
      filename: path.basename(input.filePath),
      bytes: readFileSync(input.filePath),
      mime: mimeFor(input.filePath),
    }),
  );
  const imageUrl = payload.url;
  if (typeof imageUrl !== "string" || !imageUrl.startsWith("http")) {
    throw new Error("Weixin MP uploadimg did not return a url.");
  }
  return imageUrl;
};

export const addWeixinThumbMaterial = async (input: {
  accessToken: string;
  filePath: string;
  client: WeixinMpClient;
}): Promise<string> => {
  const url =
    `${WEIXIN_API}/cgi-bin/material/add_material?access_token=${encodeURIComponent(input.accessToken)}&type=image`;
  const payload = assertWeixinOk(
    await input.client.postFile(url, {
      filename: path.basename(input.filePath),
      bytes: readFileSync(input.filePath),
      mime: mimeFor(input.filePath),
    }),
  );
  const mediaId = payload.media_id;
  if (typeof mediaId !== "string" || mediaId.length < 4) {
    throw new Error("Weixin MP add_material did not return media_id.");
  }
  return mediaId;
};

export type WeixinDraftArticle = {
  title: string;
  author: string;
  digest: string;
  content: string;
  thumbMediaId: string;
  contentSourceUrl?: string;
};

export const addWeixinDraft = async (input: {
  accessToken: string;
  article: WeixinDraftArticle;
  client: WeixinMpClient;
}): Promise<string> => {
  const url = `${WEIXIN_API}/cgi-bin/draft/add?access_token=${encodeURIComponent(input.accessToken)}`;
  const payload = assertWeixinOk(
    await input.client.postJson(url, {
      articles: [
        {
          article_type: "news",
          title: input.article.title,
          author: input.article.author,
          digest: input.article.digest,
          content: input.article.content,
          content_source_url: input.article.contentSourceUrl ?? "",
          thumb_media_id: input.article.thumbMediaId,
          need_open_comment: 0,
          only_fans_can_comment: 0,
        },
      ],
    }),
  );
  const mediaId = payload.media_id;
  if (typeof mediaId !== "string" || mediaId.length < 4) {
    throw new Error("Weixin MP draft/add did not return media_id.");
  }
  return mediaId;
};
