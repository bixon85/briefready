import type { NextRequest } from "next/server";

/**
 * Same-origin API proxy (single browser-visible origin).
 *
 * Browser calls go to https://<frontend-host>/api/* and are forwarded here to
 * the server-only backend origin (BACKEND_URL). Cookies, CSRF headers, request
 * bodies, multiple Set-Cookie headers, streaming (SSE) and binary responses
 * (PDF/ZIP) are passed through without buffering or text conversion.
 *
 * BACKEND_URL is deliberately not a NEXT_PUBLIC_* variable: it is read on the
 * server at request time and is never inlined into the client bundle.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function backendBase(): string {
  const raw =
    process.env.BACKEND_URL ||
    process.env.BRIEFREADY_BACKEND_URL ||
    process.env.API_PROXY_TARGET ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8000";
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error("BACKEND_URL must be an http(s) origin");
  }
  return trimmed;
}

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
  "accept-encoding",
]);

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

async function proxy(request: NextRequest, context: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const { path } = await context.params;
  const segments = (path || []).map((segment) => encodeURIComponent(segment)).join("/");
  const url = new URL(request.url);
  const target = `${backendBase()}/api/${segments}${url.search}`;
  const method = request.method.toUpperCase();

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!HOP_BY_HOP.has(key.toLowerCase())) headers.set(key, value);
  });
  headers.set("x-forwarded-host", request.headers.get("host") || url.host);
  headers.set("x-forwarded-proto", request.headers.get("x-forwarded-proto") || url.protocol.replace(":", ""));

  let body: ArrayBuffer | undefined;
  if (!SAFE_METHODS.has(method)) {
    body = await request.arrayBuffer();
  }

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method,
      headers,
      body,
      redirect: "manual",
      cache: "no-store",
    });
  } catch {
    return Response.json(
      { detail: "BriefReady API is temporarily unreachable. Please retry shortly." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }

  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || lower === "content-encoding" || lower === "set-cookie") return;
    responseHeaders.append(key, value);
  });
  const cookies =
    typeof upstream.headers.getSetCookie === "function" ? upstream.headers.getSetCookie() : [];
  responseHeaders.delete("set-cookie");
  for (const cookie of cookies) responseHeaders.append("set-cookie", cookie);

  const noBody = upstream.status === 204 || upstream.status === 304 || method === "HEAD";
  return new Response(noBody ? null : upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

export const GET = proxy;
export const HEAD = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
export const OPTIONS = proxy;
