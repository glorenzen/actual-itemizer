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

  const storeMatch = location.pathname.match(/^\/orders\/stores\/([^/]+)\/?$/);
  if (storeMatch) {
    const money = (selector, { optional = false } = {}) => {
      const text = document.querySelector(selector)?.textContent?.trim();
      if (!text) {
        if (optional) return 0;
        throw new Error(`Couldn't find a Target store receipt value (${selector}).`);
      }
      if (!/^-?\$\s*\d[\d,]*\.\d{2}$/.test(text.replace(/^-\s*/, "-"))) {
        throw new Error(`Couldn't read a Target store receipt amount: "${text}".`);
      }
      const cents = parseCurrencyToCents(text.replace(/^-\s*/, ""));
      return text.startsWith("-") ? -cents : cents;
    };

    const heading = document.querySelector("[data-test='package-card-heading']");
    const dateMatch = [...(heading?.querySelectorAll("p") ?? [])]
      .map((el) => el.textContent.trim().match(/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2})(?:,\s*(\d{4}))?/))
      .find(Boolean);
    if (!dateMatch) throw new Error("Couldn't find a valid Target store purchase date.");
    const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
      .indexOf(dateMatch[1]);
    const day = Number(dateMatch[2]);
    // Store receipts omit the year, so assume the most recent past occurrence.
    const now = new Date();
    let year = dateMatch[3] ? Number(dateMatch[3]) : now.getUTCFullYear();
    let purchased = new Date(Date.UTC(year, month, day));
    if (!dateMatch[3] && purchased.getTime() > now.getTime() + 24 * 60 * 60 * 1000) {
      year -= 1;
      purchased = new Date(Date.UTC(year, month, day));
    }
    if (purchased.getUTCMonth() !== month || purchased.getUTCDate() !== day) {
      throw new Error("Couldn't find a valid Target store purchase date.");
    }

    // The item-row element wraps every item, so locate each item by its title.
    const rows = [...document.querySelectorAll("[data-test='package-card-item-row'] h3")]
      .map((title) => title.parentElement);
    if (rows.length === 0) throw new Error("Couldn't find any Target store items.");
    const gross = rows.map((row) => {
      const name = row.querySelector("h3")?.textContent.trim();
      const priceText = row.querySelector("[data-test='order-price']")?.textContent.trim();
      const quantityText = [...row.querySelectorAll("p")]
        .map((el) => el.textContent.trim().match(/^Qty\s+(\d+)$/)?.[1])
        .find(Boolean);
      const quantity = Number(quantityText);
      if (!name || !Number.isSafeInteger(quantity) || quantity <= 0) {
        throw new Error("Couldn't read a Target store item's name or quantity.");
      }
      if (!priceText || !/^\$\s*\d[\d,]*\.\d{2}( each)?$/.test(priceText)) {
        throw new Error("Couldn't read a Target store item's price.");
      }
      // "each" means the price is per unit; otherwise it is the line total.
      const price = parseCurrencyToCents(priceText);
      const lineTotal = priceText.endsWith("each") ? price * quantity : price;
      return { name, quantity, lineTotal };
    });

    const subtotal = money("[data-test='sub-total-value']");
    const discount = money("[data-test='discount-value']", { optional: true });
    const tax = money("[data-test='tax-total']", { optional: true });
    const grandTotal = money("[data-test='grand-total']");
    const grossSum = gross.reduce((sum, item) => sum + item.lineTotal, 0);
    if (grossSum !== subtotal) {
      throw new Error("Target store item prices don't add up to the receipt subtotal.");
    }
    if (subtotal + discount + tax !== grandTotal) {
      throw new Error("Target store subtotal, discounts and tax don't add up to the total.");
    }

    // Spread discounts and tax across items in proportion to price, then put
    // any rounding difference on the most expensive item so the total is exact.
    const adjustment = discount + tax;
    const shares = gross.map((item) => Math.round((adjustment * item.lineTotal) / subtotal));
    const remainder = adjustment - shares.reduce((sum, share) => sum + share, 0);
    const largest = gross.reduce((best, item, i) => (item.lineTotal > gross[best].lineTotal ? i : best), 0);
    shares[largest] += remainder;

    const items = gross.map((item, i) => {
      const lineTotal = item.lineTotal + shares[i];
      return { name: item.name, quantity: item.quantity, price: lineTotal / item.quantity / 100, lineTotal };
    });

    return {
      retailer: "target",
      orderId: `store:${storeMatch[1]}`,
      orderDate: purchased.toISOString().slice(0, 10),
      grandTotal,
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
