// استرجاع آمن: يعتمد على سجل الشراء المحفوظ في الخادم فقط، ولا يثق بأي مبلغ قادم من الزر.
const FINAL_STATUSES = ["cancelled", "refunded", "completed"];

function findPurchase(appStore, activationId) {
  const id = String(activationId || "");
  if (!id) return null;
  const list = appStore.transactions || [];
  let refunded = false;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const tx = list[i];
    if (String(tx.activationId || "") !== id) continue;
    if (String(tx.type || "").endsWith("_refund")) { refunded = true; continue; }
    return { tx, refunded };
  }
  return null;
}

// يعيد سجل الشراء إن كان يخص المستخدم وقابلاً للاسترجاع، وإلا null.
function peekRefundable(appStore, activationId, userId) {
  const found = findPurchase(appStore, activationId);
  if (!found || found.refunded) return null;
  const { tx } = found;
  if (Number(tx.userId) !== Number(userId)) return null;
  if (FINAL_STATUSES.includes(String(tx.status || "").toLowerCase())) return null;
  if (tx.activationNotified || tx.code) return null;
  if (!(Number(tx.amount) > 0)) return null;
  return tx;
}

// يحجز الاسترجاع بشكل متزامن (بدون await) فلا يمكن استرجاعه مرتين.
function claimRefund(appStore, activationId, userId) {
  const tx = peekRefundable(appStore, activationId, userId);
  if (!tx) return null;
  appStore.updateTransactionById(tx.id, { status: "refunded", refundedAt: new Date().toISOString() });
  return { tx, amount: Number(tx.amount) };
}

function ownsActivation(appStore, activationId, userId) {
  const found = findPurchase(appStore, activationId);
  return Boolean(found && Number(found.tx.userId) === Number(userId));
}

function providerCancelAccepted(response) {
  return /^(ACCESS_CANCEL|STATUS_CANCEL)/i.test(String(response || "").trim());
}

const REFUND_DENIED_AR = "⚠️ تعذر الإلغاء: الطلب لا يخص حسابك، أو تم إلغاؤه/استلام كوده مسبقاً، أو لم يوافق المزود بعد.";

module.exports = { peekRefundable, claimRefund, ownsActivation, providerCancelAccepted, findPurchase, REFUND_DENIED_AR };
