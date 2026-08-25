import { z } from "zod";

const nonEmptyString = z.string().trim().min(1);

export const articleImageSourceSchema = z.enum(["user", "dreamina"]);
export type ArticleImageSource = z.infer<typeof articleImageSourceSchema>;

export const articleImageRatioSchema = z.enum(["16:9", "3:4", "1:1"]);
export type ArticleImageRatio = z.infer<typeof articleImageRatioSchema>;

export const articleFigureSchema = z
  .object({
    slot: nonEmptyString,
    alt: nonEmptyString,
    source: articleImageSourceSchema,
    path: z.string().trim().min(1).optional(),
    prompt: z.string().trim().min(1).optional(),
    ratio: articleImageRatioSchema.optional(),
  })
  .strict()
  .superRefine((figure, context) => {
    if (figure.source === "dreamina" && !figure.prompt) {
      context.addIssue({
        code: "custom",
        message: "dreamina figures require prompt",
        path: ["prompt"],
      });
    }
  });

export type ArticleFigure = z.infer<typeof articleFigureSchema>;

export const articleMetaSchema = z
  .object({
    title: nonEmptyString.max(64),
    digest: nonEmptyString.max(120),
    author: nonEmptyString,
    cover: articleFigureSchema,
    figures: z.array(articleFigureSchema).default([]),
    questions: z.array(z.string().trim().min(1)).default([]),
  })
  .strict();

export type ArticleMeta = z.infer<typeof articleMetaSchema>;

export const articleBriefFigureSchema = z
  .object({
    slot: z.string().trim().min(1).optional(),
    alt: nonEmptyString,
    source: articleImageSourceSchema.optional(),
    path: z.string().trim().min(1).optional(),
    prompt: z.string().trim().min(1).optional(),
    ratio: articleImageRatioSchema.optional(),
  })
  .strict();

export type ArticleBriefFigure = z.infer<typeof articleBriefFigureSchema>;

export const articleBriefSchema = z
  .object({
    id: z.string().trim().min(1).optional(),
    topic: nonEmptyString,
    audience: z.string().trim().min(1).optional(),
    facts: z.array(nonEmptyString).min(1),
    author: z.string().trim().min(1).optional(),
    image_mode: articleImageSourceSchema.default("user"),
    cover: articleBriefFigureSchema.optional(),
    figures: z.array(articleBriefFigureSchema).default([]),
  })
  .strict();

export type ArticleBrief = z.infer<typeof articleBriefSchema>;

export const articleDraftResultSchema = z
  .object({
    status: z.enum(["drafted", "blocked", "failed"]),
    media_id: z.string().nullable(),
    title: nonEmptyString,
    article_dir: nonEmptyString,
    error_code: z.string().nullable(),
    message: z.string(),
  })
  .strict();

export type ArticleDraftResult = z.infer<typeof articleDraftResultSchema>;
