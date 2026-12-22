let cachedToken;

export function paypalApiBase() {
  const environment = process.env.PAYPAL_ENV;
  if (environment === "sandbox") return "https://api-m.sandbox.paypal.com";
  if (environment === "live") return "https://api-m.paypal.com";
  throw new Error("PAYPAL_ENV must be set to sandbox or live.");
}

async function accessToken() {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("PayPal client credentials are not configured.");
  }
  const cacheKey = `${process.env.PAYPAL_ENV}:${clientId}`;
  if (cachedToken?.key === cacheKey && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.value;
  }

  const response = await fetch(`${paypalApiBase()}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || typeof result.access_token !== "string") {
    throw new Error(`PayPal authentication failed (${response.status}).`);
  }
  cachedToken = {
    key: cacheKey,
    value: result.access_token,
    expiresAt: Date.now() + Number(result.expires_in || 0) * 1000,
  };
  return cachedToken.value;
}

export async function paypalRequest(path, { method = "GET", body, requestId, prefer } = {}) {
  const headers = {
    Authorization: `Bearer ${await accessToken()}`,
    Accept: "application/json",
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (requestId) headers["PayPal-Request-Id"] = requestId;
  if (prefer) headers.Prefer = prefer;

  const response = await fetch(`${paypalApiBase()}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.message || `PayPal request failed (${response.status}).`);
    error.status = response.status;
    error.details = result;
    throw error;
  }
  return result;
}

export async function verifyPayPalWebhook(event, headers) {
  const webhookId = process.env.PAYPAL_WEBHOOK_ID;
  if (!webhookId) throw new Error("PAYPAL_WEBHOOK_ID is not configured.");
  const result = await paypalRequest("/v1/notifications/verify-webhook-signature", {
    method: "POST",
    body: {
      auth_algo: headers["paypal-auth-algo"],
      cert_url: headers["paypal-cert-url"],
      transmission_id: headers["paypal-transmission-id"],
      transmission_sig: headers["paypal-transmission-sig"],
      transmission_time: headers["paypal-transmission-time"],
      webhook_id: webhookId,
      webhook_event: event,
    },
  });
  return result.verification_status === "SUCCESS";
}

export function paypalMoney(cents) {
  return (cents / 100).toFixed(2);
}
