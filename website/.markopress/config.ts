import { defineCollection, defineMarkoPressConfig, glob, search, sitemap } from "markopress";
import { z } from "zod";

export default defineMarkoPressConfig({
  base: "/document-viewer/docs",
  lang: "en",
  head: [
    {
      tag: "script",
      content: `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','GTM-N4MC8X9M');`,
    },
    {
      tag: "meta",
      attrs: { name: "msvalidate.01", content: "EF5BE1CFB010126F7E1CBCD05E624E67" },
    },
    {
      tag: "link",
      attrs: { rel: "stylesheet", href: "/viewer/generic/web/viewer.css" },
    },
    {
      tag: "link",
      attrs: { rel: "stylesheet", href: "/viewer/shell.css" },
    },
  ],
  collections: {
    docs: defineCollection({
      loader: glob({ pattern: "**/*.md", base: "./content" }),
      schema: z.object({
        title: z.string(),
        description: z.string().optional(),
        order: z.number().optional(),
        date: z.coerce.date().optional(),
        section: z.string().optional(),
      }),
    }),
  },
  theme: {
    name: "./theme",
    options: {
      site: "Document Viewer",
      titleTemplate: "%s · Document Viewer",
      css: "public/studio.css",
      sidebar: {
        collections: ["docs"],
      },
    },
  },
  markdown: {
    shiki: {
      themes: {
        light: "github-light",
        dark: "github-dark",
      },
    },
  },
  plugins: [
    // 顶栏 <mp-search> 槽位 + virtual:mp/plugin/search 索引数据模块都由本插件供给
    search({ lang: "en", collections: ["docs"] }),
    sitemap({
      site: "https://priestch.github.io",
    }),
  ],
});
