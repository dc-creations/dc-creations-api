const prisma = require("../config/prisma");
const config = require("../config/twilio");
const { sendWhatsApp, notifyBusiness, normalizeWhatsAppAddress } = require("./twilioService");

async function getUserPhone(userId) {
  // const user = await prisma.user.findUnique({
  //   where: { id: userId },
  //   select: { phone: true },
  // });
  // if (user?.phone) return user.phone;

  const address = await prisma.address.findFirst({
    where: { userId, phone: { not: null } },
    orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
    select: { phone: true },
  });
  return address?.phone || null;
}

async function safeNotify(fn) {
  if (!config.notificationsEnabled || !config.isConfigured()) return;
  try {
    await fn();
  } catch (err) {
    console.error("[notification]", err.message);
  }
}

async function notifyOrderPlaced(order) {
  await safeNotify(async () => {
    const user = await prisma.user.findUnique({
      where: { id: order.userId },
      select: { name: true },
    });
    const phone = order.shippingPhone || (await getUserPhone(order.userId));
    const isBulkReview = order.status === "pending_review" || order.isBulkOrder;

    const customerBody = isBulkReview
      ? `Hi ${user?.name || "there"}! We received your bulk order #${order.id}.\n` +
        `Total: ₹${Number(order.total).toLocaleString("en-IN")}.\n` +
        `Our team is reviewing it before we proceed to shipping. We'll notify you once it's approved.`
      : `Hi ${user?.name || "there"}! Your DC Creations order #${order.id} is confirmed.\n` +
        `Total: ₹${Number(order.total).toLocaleString("en-IN")}.\n` +
        `We'll notify you when it ships. Thank you for shopping with us!`;

    if (phone) await sendWhatsApp({ to: phone, body: customerBody });

    const businessBody = isBulkReview
      ? `Bulk order #${order.id} needs admin review\nCustomer: ${user?.name || "—"}\nTotal: ₹${Number(order.total).toLocaleString("en-IN")}\nReason: ${order.bulkReason || "Bulk thresholds met"}\nPhone: ${phone || "—"}`
      : `New order #${order.id}\nCustomer: ${user?.name || "—"}\nTotal: ₹${Number(order.total).toLocaleString("en-IN")}\nPhone: ${phone || "—"}`;

    await notifyBusiness(businessBody);
  });
}

async function notifyOrderStatusUpdated(order, previousStatus) {
  if (order.status === previousStatus) return;
  const notifyStatuses = ["confirmed", "shipped", "delivered", "cancelled"];
  if (!notifyStatuses.includes(order.status)) return;

  await safeNotify(async () => {
    const user = order.user || (await prisma.user.findUnique({
      where: { id: order.userId },
      select: { name: true },
    }));
    const phone = order.shippingPhone || (await getUserPhone(order.userId));
    if (!phone) return;

    const statusCopy = {
      confirmed:
        previousStatus === "pending_review"
          ? `Good news! Your bulk order #${order.id} has been approved and will move to shipping soon.`
          : `Order #${order.id} is confirmed and being prepared.`,
      shipped: `Great news! Order #${order.id} has shipped and is on its way to you.`,
      delivered: `Your DC Creations order #${order.id} has been delivered. We hope you love it!`,
      cancelled: `Order #${order.id} has been cancelled. If you have questions, reply on WhatsApp.`,
    };

    await sendWhatsApp({
      to: phone,
      body: `Hi ${user?.name || "there"}, ${statusCopy[order.status] || `Order #${order.id} is now ${order.status}.`}`,
    });
  });
}

async function notifyInquiryCreated(inquiry, user) {
  await safeNotify(async () => {
    await notifyBusiness(
      `New inquiry from ${user?.name || "customer"}\nSubject: ${inquiry.subject}\nEmail: ${user?.email || "—"}`,
    );
  });
}

async function notifyInquiryReply(inquiryId, replyText) {
  await safeNotify(async () => {
    const inquiry = await prisma.inquiry.findUnique({
      where: { id: inquiryId },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    if (!inquiry) return;
    const phone = await getUserPhone(inquiry.userId);
    if (!phone) return;
    const plain = String(replyText || "").replace(/<[^>]+>/g, " ").trim().slice(0, 500);
    await sendWhatsApp({
      to: phone,
      body:
        `Hi ${inquiry.user.name}, we've replied to your inquiry "${inquiry.subject}".\n\n${plain}\n\nView full reply in your account → Inquiries.`,
    });
  });
}

async function notifyCustomizationCreated(request, user, productName) {
  await safeNotify(async () => {
    await notifyBusiness(
      `New customization request #${request.id}\nCustomer: ${user?.name || "—"}\nProduct: ${productName || request.productId}`,
    );
    const phone = await getUserPhone(user?.id);
    if (phone) {
      await sendWhatsApp({
        to: phone,
        body:
          `Hi ${user?.name || "there"}! We received your customization request for ${productName || "your selected piece"}. Our team will review and share a quote soon.`,
      });
    }
  });
}

async function notifyCustomizationUpdate(requestId) {
  await safeNotify(async () => {
    const request = await prisma.customizationRequest.findUnique({
      where: { id: requestId },
      include: {
        user: { select: { id: true, name: true } },
        product: { select: { productName: true } },
      },
    });
    if (!request) return;
    const phone = await getUserPhone(request.userId);
    if (!phone) return;

    let body = `Hi ${request.user.name}, update on your customization for ${request.product.productName}:\nStatus: ${request.status}`;
    if (request.quotedPrice != null) {
      body += `\nQuote: ₹${Number(request.quotedPrice).toLocaleString("en-IN")}`;
    }
    if (request.leadTimeDays != null) {
      body += `\nLead time: ${request.leadTimeDays} days`;
    }
    body += "\n\nSee details in My customizations on the website.";

    await sendWhatsApp({ to: phone, body });
  });
}

async function notifyStockRestocked(skuId) {
  await safeNotify(async () => {
    const sku = await prisma.sKU.findUnique({
      where: { skuId: Number(skuId) },
      include: {
        product: { select: { productName: true } },
        color: { select: { colorName: true } },
        size: { select: { sizeName: true } },
      },
    });
    if (!sku) return;

    const alerts = await prisma.stockAlert.findMany({
      where: { skuId: Number(skuId), notifiedAt: null },
      include: { user: { select: { id: true, name: true } } },
    });
    if (!alerts.length) return;

    const variant = [sku.color?.colorName, sku.size?.sizeName].filter(Boolean).join(", ");
    const label = variant ? `${sku.product.productName} (${variant})` : sku.product.productName;

    for (const alert of alerts) {
      const phone = await getUserPhone(alert.userId);
      if (phone) {
        await sendWhatsApp({
          to: phone,
          body:
            `Hi ${alert.user.name}! Good news — ${label} is back in stock at DC Creations.\n` +
            `Shop now before it sells out again.`,
        });
      }
      await prisma.stockAlert.update({
        where: { id: alert.id },
        data: { notifiedAt: new Date() },
      });
    }
  });
}

module.exports = {
  normalizeWhatsAppAddress,
  notifyOrderPlaced,
  notifyOrderStatusUpdated,
  notifyInquiryCreated,
  notifyInquiryReply,
  notifyCustomizationCreated,
  notifyCustomizationUpdate,
  notifyStockRestocked,
};
