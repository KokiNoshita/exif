# EXIF JOURNEY

写真のEXIF情報から、旅のルート、タイムライン、アルバム、スライドショーを
ブラウザ上で作成するNext.jsアプリです。

## Prerequisites

- Node.js `22.x`
- npm `10.x`

## Quick Start

```bash
npm install
npm run dev
npm run build
```

開発サーバーは `http://localhost:3000` で起動します。

## Vercel

1. このリポジトリをGitHubへpushします。
2. Vercelで `Add New`、`Project`を開き、GitHubリポジトリをImportします。
3. Framework Presetが `Next.js`、Root Directoryがリポジトリ直下であることを確認します。
4. Build CommandとOutput Directoryは上書きせず、`Deploy`を実行します。

環境変数や外部データベースは現在の機能には不要です。写真はサーバーへ
アップロードされず、ブラウザ内で解析されます。

## Sites Build

既存のSites向けVinext構成も、以下のコマンドで引き続き利用できます。

```bash
npm run dev:sites
npm run build:sites
npm run start:sites
```

## Workspace Auth Headers

OpenAI workspace sites can read the current user's email from
`oai-authenticated-user-email`.

SIWC-authenticated workspace sites may also receive
`oai-authenticated-user-full-name` when the user's SIWC profile has a non-empty
`name` claim. The full-name value is percent-encoded UTF-8 and is accompanied by
`oai-authenticated-user-full-name-encoding: percent-encoded-utf-8`.

Treat the full name as optional and fall back to email when it is absent:

```tsx
import { headers } from "next/headers";

export default async function Home() {
  const requestHeaders = await headers();
  const email = requestHeaders.get("oai-authenticated-user-email");
  const encodedFullName = requestHeaders.get("oai-authenticated-user-full-name");
  const fullName =
    encodedFullName &&
    requestHeaders.get("oai-authenticated-user-full-name-encoding") ===
      "percent-encoded-utf-8"
      ? decodeURIComponent(encodedFullName)
      : null;

  const displayName = fullName ?? email;
  // ...
}
```

## Optional Dispatch-Owned ChatGPT Sign-In

Import the ready-to-use helpers from `app/chatgpt-auth.ts` when the site needs
optional or required ChatGPT sign-in:

- Use `getChatGPTUser()` for optional signed-in UI.
- Use `requireChatGPTUser(returnTo)` for server-rendered pages that should send
  anonymous visitors through Sign in with ChatGPT.
- Use `chatGPTSignInPath(returnTo)` and `chatGPTSignOutPath(returnTo)` for
  browser links or actions.
- Pass a same-origin relative `returnTo` path for the destination after sign-in
  or sign-out. The helper validates and safely encodes it.
- Mark protected pages with `export const dynamic = "force-dynamic"` because
  they depend on per-request identity headers.

Dispatch owns `/signin-with-chatgpt`, `/signout-with-chatgpt`, `/callback`, the
OAuth cookies, and identity header injection. Do not implement app routes for
those reserved paths. Routes that do not import and call the helper remain
anonymous-compatible.

SIWC establishes identity only; it does not prove workspace membership. Use the
Sites hosting platform's access policy controls for workspace-wide restrictions,
or enforce explicit server-side membership or allowlist checks.

Use SIWC for account pages, user-specific dashboards, saved records, and write
actions tied to the current ChatGPT user. Leave public content anonymous.

## Useful Commands

- `npm run dev`: start local development
- `npm run build`: verify the Next.js production build
- `npm test`: run ESLint and the Next.js production build
- `npm run build:sites`: verify the existing Vinext/Sites build
- `npm run db:generate`: generate Drizzle migrations after schema changes

## Learn More

- [Next.js Documentation](https://nextjs.org/docs)
- [Vercel Documentation](https://vercel.com/docs)
- [vinext Documentation](https://github.com/cloudflare/vinext)
- [Drizzle D1 Guide](https://orm.drizzle.team/docs/get-started/d1-new)
