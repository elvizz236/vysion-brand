import { initializeShared } from "./shared.js?v=store4";

const statusMessage = document.querySelector("[data-payment-status]");
const retryButton = document.querySelector("[data-retry-capture]");
const heading = document.querySelector("[data-order-heading]");
const params = new URL(location.href).searchParams;
const reference = params.get("reference") || params.get("trxref");

async function confirmPayment() {
  if (!reference) {
    statusMessage.textContent = "We couldn’t find your Paystack payment reference. If you completed payment, contact the store with your receipt.";
    retryButton.classList.add("is-hidden");
    return;
  }
  retryButton.disabled = true;
  statusMessage.textContent = "Verifying your Paystack payment securely. Please keep this page open.";
  try {
    const response = await fetch("/api/paystack/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reference }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.paid !== true) throw new Error(result.error || "Paystack has not confirmed this payment yet.");
    heading.textContent = "Thank you for your order.";
    statusMessage.textContent = "Your Paystack payment is confirmed. Keep your payment receipt for your records.";
    retryButton.classList.add("is-hidden");
  } catch (error) {
    statusMessage.textContent = error.message;
    retryButton.classList.remove("is-hidden");
  } finally {
    retryButton.disabled = false;
  }
}
retryButton.addEventListener("click", confirmPayment);
await initializeShared();
await confirmPayment();
