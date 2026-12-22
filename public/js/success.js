import { initializeShared } from "./shared.js?v=store1";

const statusMessage = document.querySelector("[data-payment-status]");
const retryButton = document.querySelector("[data-retry-capture]");
const heading = document.querySelector("[data-order-heading]");
const paypalOrderId = new URL(location.href).searchParams.get("token");

async function confirmPayment() {
  if (!paypalOrderId) {
    statusMessage.textContent = "We couldn’t find the PayPal order reference. Check your PayPal activity before trying again.";
    retryButton.classList.add("is-hidden");
    return;
  }
  retryButton.disabled = true;
  statusMessage.textContent = "Confirming your PayPal payment. Please keep this page open for a moment.";
  try {
    const response = await fetch("/api/paypal/capture", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paypalOrderId }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.paid !== true) {
      throw new Error(result.error || "PayPal has not confirmed the payment yet.");
    }
    heading.textContent = "Thank you for your order.";
    statusMessage.textContent = "Your PayPal payment is confirmed. Keep the PayPal receipt for your records.";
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
