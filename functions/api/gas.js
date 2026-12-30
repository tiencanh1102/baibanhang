/**
 * Cloudflare Pages Function — Proxy bảo mật tới Google Apps Script
 * Đọc trực tiếp biến môi trường (Secret) GAS_SCRIPT_URL trong Cloudflare Pages.
 * Đường dẫn tự động: /api/gas
 */

export async function onRequestPost(context) {
  const gasUrl = String((context.env && context.env.GAS_SCRIPT_URL) || "").trim();

  if (!gasUrl) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: "Chưa cấu hình biến môi trường GAS_SCRIPT_URL trong Cloudflare Pages (Settings > Variables and secrets)."
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store"
        }
      }
    );
  }

  try {
    const bodyText = await context.request.text();
    const upstream = await fetch(gasUrl, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: bodyText,
      redirect: "follow"
    });

    const respText = await upstream.text();
    return new Response(respText, {
      status: upstream.status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
      }
    });
  } catch (err) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: "Không thể kết nối tới Google Apps Script: " + (err && err.message ? err.message : String(err))
      }),
      {
        status: 502,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store"
        }
      }
    );
  }
}

export async function onRequestGet(context) {
  const configured = !!String((context.env && context.env.GAS_SCRIPT_URL) || "").trim();
  return new Response(
    JSON.stringify({
      ok: configured,
      configured
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
      }
    }
  );
}
