window.__actualItemizerExtract = () => {
  const invoiceMatch = location.pathname.match(/^\/orders\/([^/]+)\/invoices\/([^/]+)\/?$/);
  if (invoiceMatch) {
    const [, orderId, invoiceId] = invoiceMatch;
    const meta = document.querySelector("[data-test='invoice-meta']");
    const dateLabel = [...(meta?.querySelectorAll("b") ?? [])]
      .find((el) => el.textContent.trim() === "Invoice date");
    const dateText = dateLabel?.parentElement?.textContent.replace(/^Invoice date\s*:\s*/, "").trim();
    const parsedDate = dateText ? new Date(`${dateText} 00:00:00 UTC`) : null;
    if (!parsedDate || Number.isNaN(parsedDate.getTime())) {
      throw new Error("Couldn't find a valid Target invoice date.");
    }

    const readLabeledAmount = (container, label) => {
      const heading = [...container.querySelectorAll("b")]
        .find((el) => el.textContent.trim() === label);
      const text = heading?.parentElement?.parentElement?.querySelector("p")?.textContent?.trim();
      if (!text || !/^\$\s*\d[\d,]*\.\d{2}$/.test(text)) {
        throw new Error(`Couldn't find a valid Target ${label.toLowerCase()}.`);
      }
      return parseCurrencyToCents(text);
    };

    const cards = [...document.querySelectorAll("[data-test='invoice-details-card']")];
    if (cards.length === 0) throw new Error("Couldn't find any Target invoice items.");
    const items = cards.map((card) => {
      const quantityEl = card.querySelector("[data-test='item-quantity']");
      const titleEl = quantityEl?.parentElement?.previousElementSibling;
      const titles = [...(titleEl?.querySelectorAll("p") ?? [])]
        .map((el) => el.textContent.trim())
        .filter((text) => text && text !== "Item");
      if (titles.length !== 1) {
        throw new Error("Couldn't identify a unique Target invoice item name.");
      }
      const name = titles[0];
      const quantityText = quantityEl.querySelector("b")?.textContent?.trim();
      const quantity = Number(quantityText);
      if (!quantityText || !Number.isSafeInteger(quantity) || quantity <= 0) {
        throw new Error("Couldn't read a Target invoice item's quantity.");
      }
      const lineTotal = readLabeledAmount(card, "Item total");
      return { name, quantity, price: lineTotal / quantity / 100, lineTotal };
    });

    return {
      retailer: "target",
      orderId: `${orderId}:invoice:${invoiceId}`,
      orderDate: parsedDate.toISOString().slice(0, 10),
      grandTotal: readLabeledAmount(document, "Invoice total"),
      taxAmount: 0,
      items,
    };
  }

  // Legacy order-details selectors are best-effort and may need updating.
  const orderId = location.pathname.split("/").filter(Boolean).pop();
  if (!orderId) return null;

  const dateEl = document.querySelector("[data-test='orderDate'], .order-date");
  const orderDate = dateEl ? new Date(dateEl.textContent.trim()).toISOString().slice(0, 10) : null;

  const itemEls = document.querySelectorAll("[data-test='orderLineItem'], .OrderLineItem");
  const items = [...itemEls]
    .map((el) => {
      const name = el.querySelector("[data-test='productTitle'], .item-title")?.textContent?.trim();
      const priceText = el.querySelector("[data-test='itemPrice'], .item-price")?.textContent ?? "0";
      if (!name) return null;
      return { name, quantity: 1, price: parseCurrencyToCents(priceText) / 100 };
    })
    .filter(Boolean);

  const totalEl = document.querySelector("[data-test='orderTotal'], .order-total");
  const grandTotal = totalEl ? parseCurrencyToCents(totalEl.textContent) : items.reduce((s, i) => s + i.price * 100, 0);

  if (!orderDate || items.length === 0) return null;

  return {
    retailer: "target",
    orderId,
    orderDate,
    grandTotal,
    items,
  };
};
