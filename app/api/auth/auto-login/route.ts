import { getAutoLoginCredentials } from "@/lib/auto-login-config";
import { auth } from "@/models/Auth";
import { assertAuthCollectionsReady } from "@/models/AuthCollections";

export const runtime = "nodejs";

const privateHeaders = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  const credentials = getAutoLoginCredentials();
  if (!credentials) return new Response(null, { status: 404, headers: privateHeaders });

  const requestUrl = new URL(request.url);
  const host = request.headers.get("host") ?? requestUrl.host;
  if (request.headers.get("origin") !== `${requestUrl.protocol}//${host}` ||
      request.headers.get("x-portfolio-auto-login") !== "1") {
    return new Response(null, { status: 403, headers: privateHeaders });
  }

  try {
    await assertAuthCollectionsReady();
    const session = await auth.api.getSession({
      headers: request.headers, query: { disableRefresh: true },
    });
    if (session?.user.email.toLowerCase() === credentials.email) {
      return new Response(null, { status: 204, headers: privateHeaders });
    }

    const signedIn = await auth.api.signInEmail({ body: credentials, asResponse: true });
    const cookies = signedIn.headers.getSetCookie();
    if (signedIn.ok && cookies.length) {
      const response = new Response(null, { status: 204, headers: privateHeaders });
      for (const cookie of cookies) response.headers.append("Set-Cookie", cookie);
      return response;
    }
  } catch {
    // The response is deliberately generic and does not include credentials or tokens.
  }
  return Response.json({ error: "無法建立預設帳號的登入狀態" }, { status: 503, headers: privateHeaders });
}
