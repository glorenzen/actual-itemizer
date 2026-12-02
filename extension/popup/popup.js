const statusEl = document.getElementById("status");

document.getElementById("send").addEventListener("click", async () => {
  statusEl.textContent = "Extracting…";
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = tab?.url ? new URL(tab.url) : null;
    const isAmazon = url?.protocol === "https:" && url.hostname === "www.amazon.com" &&
      ["/gp/css/order-details", "/gp/your-account/order-details", "/gp/css/summary/print.html"]
        .some((prefix) => url.pathname.startsWith(prefix));
    const isTarget = url?.protocol === "https:" && url.hostname === "www.target.com" &&
      url.pathname.startsWith("/orders/");
    if (tab?.id == null || (!isAmazon && !isTarget)) {
      statusEl.textContent = "Couldn't find an order on this page.";
      return;
    }

    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content/common.js", isTarget ? "content/target.js" : "content/amazon.js"],
    });
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => window.__actualItemizerExtract?.() ?? null,
    });

    if (!result) {
      statusEl.textContent = "Couldn't find an order on this page.";
      return;
    }

    const { serverUrl, sharedSecret } = await chrome.storage.sync.get(["serverUrl", "sharedSecret"]);
    if (!serverUrl || !sharedSecret) {
      statusEl.textContent = "Set server URL and shared secret in the extension options first.";
      return;
    }

    const response = await fetch(`${serverUrl.replace(/\/$/, "")}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${sharedSecret}` },
      body: JSON.stringify(result),
    });

    if (response.ok) {
      statusEl.textContent = "Sent! Review it in the Actual Itemizer web UI.";
    } else {
      const body = await response.json().catch(() => ({}));
      statusEl.textContent = `Error: ${body.error ?? response.status}`;
    }
  } catch (err) {
    statusEl.textContent = `Error: ${err.message}`;
  }
});
