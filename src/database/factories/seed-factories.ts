import { createHash } from 'node:crypto';

export type SeedContext = {
  tenantId: string;
  ownerId: string;
  adminId: string;
  cashierId: string;
};

export type SeedDataset = ReturnType<typeof createSeedDataset>;

function id(seed: string, name: string): string {
  const bytes = createHash('sha256').update(`${seed}:${name}`).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function createDemoUsers(tenantId: string, seed = 'banyu-bening-dev') {
  const passwordHash =
    '$2b$12$dKvAgsCjjOzSZz2.TIP/SuwtxoWWgjKpBYLlTKXNYO1qP2Ta6EHhy';
  const pinHash =
    '$2b$12$iPvNein9RemeHoc4Bf2n3uCln2WpdV3o/bF28Nu4A0ajWYDpb2Sau';
  return ['owner', 'admin', 'cashier'].map((role) => ({
    id: id(seed, `user:${role}`),
    tenantId,
    email: `${role}@banyubening.com`,
    displayName: `Banyu Bening ${role[0].toUpperCase()}${role.slice(1)}`,
    role,
    status: 'active',
    passwordHash,
    pinHash,
    mustChangePassword: false,
  }));
}

export function createSeedDataset(
  context: SeedContext,
  seed = 'banyu-bening-dev',
) {
  const categories = ['Makanan', 'Minuman', 'Snack'].map((name, index) => ({
    id: id(seed, `category:${index}`),
    tenantId: context.tenantId,
    name,
    description: `Demo ${name.toLowerCase()}`,
    sortOrder: index,
    isActive: true,
  }));
  const menu = [
    ['Nasi Goreng Banyu', 22000, 0],
    ['Mie Goreng Jawa', 20000, 0],
    ['Ayam Bakar Madu', 28000, 0],
    ['Es Teh Manis', 6000, 1],
    ['Kopi Susu Gula Aren', 15000, 1],
    ['Pisang Goreng', 12000, 2],
  ].map(([name, price, category], index) => ({
    id: id(seed, `menu:${index}`),
    tenantId: context.tenantId,
    categoryId: categories[Number(category)].id,
    name: String(name),
    description: `Demo ${String(name)}`,
    price: Number(price),
    sortOrder: index,
    isActive: true,
    isAvailable: true,
  }));
  const optionGroups = menu.slice(0, 3).map((item, index) => ({
    id: id(seed, `option-group:${index}`),
    tenantId: context.tenantId,
    menuItemId: item.id,
    name: 'Level Pedas',
    minSelections: 0,
    maxSelections: 1,
    sortOrder: 0,
    isActive: true,
  }));
  const optionChoices = optionGroups.flatMap((group, index) =>
    ['Tidak Pedas', 'Pedas'].map((name, choiceIndex) => ({
      id: id(seed, `option-choice:${index}:${choiceIndex}`),
      tenantId: context.tenantId,
      groupId: group.id,
      name,
      priceDelta: choiceIndex * 2000,
      sortOrder: choiceIndex,
      isActive: true,
    })),
  );
  const tables = Array.from({ length: 6 }, (_, index) => ({
    id: id(seed, `table:${index}`),
    tenantId: context.tenantId,
    code: `O${String(index + 1).padStart(2, '0')}`,
    name: `Meja ${String(index + 1).padStart(2, '0')}`,
    qrToken: id(seed, `qr:${index}`),
    sortOrder: index,
    isActive: true,
  }));
  const ingredients = [
    ['Beras', 'gram', 5000, false],
    ['Ayam', 'gram', 2000, true],
    ['Telur', 'piece', 10, true],
    ['Teh', 'gram', 1000, false],
    ['Gula', 'gram', 1000, false],
  ].map(([name, unit, threshold, expiry], index) => ({
    id: id(seed, `ingredient:${index}`),
    tenantId: context.tenantId,
    name,
    baseUnit: unit,
    requiresExpiry: expiry,
    lowStockThreshold: Number(threshold),
    isActive: true,
  }));
  const purchase = {
    id: id(seed, 'purchase:0'),
    tenantId: context.tenantId,
    status: 'received',
    purchasedOn: '2026-11-15',
    supplierName: 'Supplier Demo',
    referenceNumber: 'PO-DEMO-001',
    note: 'Generated development data',
    createdBy: context.adminId,
    receivedBy: context.adminId,
    receivedAt: '2026-11-15T04:00:00.000Z',
    recordedReceivedAt: '2026-11-15T04:00:00.000Z',
    cancelledBy: null,
    cancelledAt: null,
    receiveIdempotencyKey: id(seed, 'receive:0'),
    receiveRequestHash: 'demo-seed'.padEnd(64, '0'),
  };
  const purchaseItems = ingredients.map((ingredient, index) => ({
    id: id(seed, `purchase-item:${index}`),
    tenantId: context.tenantId,
    purchaseId: purchase.id,
    ingredientId: ingredient.id,
    ingredientNameSnapshot: ingredient.name,
    baseUnitSnapshot: ingredient.baseUnit,
    quantity: 10000,
    totalCost: 100000 + index * 25000,
    expiresOn: ingredient.requiresExpiry ? '2026-12-15' : null,
  }));
  const batches = purchaseItems.map((item, index) => ({
    id: id(seed, `batch:${index}`),
    tenantId: context.tenantId,
    ingredientId: item.ingredientId,
    purchaseItemId: item.id,
    originalQuantity: item.quantity,
    remainingQuantity: item.quantity - (index === 1 ? 1500 : 0),
    originalCost: item.totalCost,
    remainingCost: item.totalCost - (index === 1 ? 15000 : 0),
    expiresOn: item.expiresOn,
    receivedAt: purchase.receivedAt,
  }));
  const ledger = batches.map((batch, index) => ({
    id: id(seed, `ledger:${index}`),
    tenantId: context.tenantId,
    ingredientId: batch.ingredientId,
    batchId: batch.id,
    movementType: 'purchase_received',
    quantityDelta: batch.originalQuantity,
    costDelta: batch.originalCost,
    sourceType: 'purchase',
    sourceId: purchase.id,
    actorUserId: context.adminId,
    requestId: `seed-${index}`,
    effectiveAt: purchase.receivedAt,
  }));
  const recipes = menu.slice(0, 3).map((item, index) => ({
    menuItemId: item.id,
    tenantId: context.tenantId,
    revision: 1,
    updatedBy: context.adminId,
    components: ingredients.slice(0, 3).map((ingredient, ingredientIndex) => ({
      id: id(seed, `recipe-component:${index}:${ingredientIndex}`),
      tenantId: context.tenantId,
      menuItemId: item.id,
      ingredientId: ingredient.id,
      quantity: 100 + index * 25 + ingredientIndex * 25,
    })),
  }));
  const orders = [
    'pending_payment',
    'paid',
    'processing',
    'ready',
    'delivered',
    'expired',
  ].map((status, index) => {
    const item = menu[index % menu.length];
    const table = tables[index % tables.length];
    const subtotal = item.price * ((index % 2) + 1);
    const tax = Math.floor(subtotal * 0.11);
    return {
      id: id(seed, `order:${index}`),
      tenantId: context.tenantId,
      tableId: table.id,
      tableCodeSnapshot: table.code,
      tableNameSnapshot: table.name,
      publicToken: id(seed, `public:${index}`),
      customerName: `Demo Customer ${index + 1}`,
      customerPhone: `0812345678${index}`,
      status,
      paymentMethod: index % 2 ? 'qris' : 'cash',
      paymentStatus:
        status === 'expired'
          ? 'expired'
          : status === 'pending_payment'
            ? index % 2
              ? 'pending_proof'
              : 'pending_payment'
            : 'paid',
      invoiceDate: '2026-11-16',
      invoiceNumber: `20261116-${String(index + 1).padStart(4, '0')}`,
      subtotal,
      taxRateBps: 1100,
      taxAmount: tax,
      grandTotal: subtotal + tax,
      actualHpp: status === 'delivered' ? 9000 : null,
      hppComplete: status === 'delivered',
      paidAt:
        status !== 'pending_payment' && status !== 'expired'
          ? '2026-11-16T04:30:00.000Z'
          : null,
      paidBy:
        status !== 'pending_payment' && status !== 'expired'
          ? context.cashierId
          : null,
      expiresAt: '2026-11-16T06:00:00.000Z',
    };
  });
  const orderItems = orders.map((order, index) => {
    const item = menu[index % menu.length];
    const quantity = (index % 2) + 1;
    return {
      id: id(seed, `order-item:${index}`),
      tenantId: context.tenantId,
      orderId: order.id,
      menuItemId: item.id,
      menuNameSnapshot: item.name,
      unitPrice: item.price,
      optionPriceDelta: 0,
      quantity,
      lineTotal: item.price * quantity,
      note: null,
      sortOrder: 0,
      inventoryTracked: index < 3,
      actualHpp: index < 3 ? 9000 : null,
      hppComplete: index < 3,
    };
  });
  const payments = orders.map((order, index) => ({
    id: id(seed, `payment:${index}`),
    tenantId: context.tenantId,
    orderId: order.id,
    method: order.paymentMethod,
    status: order.paymentStatus,
    amount: order.grandTotal,
    verifiedBy: order.paymentStatus === 'paid' ? context.cashierId : null,
    verifiedAt:
      order.paymentStatus === 'paid' ? '2026-11-16T04:30:00.000Z' : null,
    externalVerificationConfirmed:
      order.paymentMethod === 'qris' && order.paymentStatus === 'paid',
    externalReference:
      order.paymentMethod === 'qris' && order.paymentStatus === 'paid'
        ? `QR-DEMO-${index}`
        : null,
  }));
  const orderHistory = orders.map((order, index) => ({
    id: id(seed, `order-history:${index}`),
    tenantId: context.tenantId,
    orderId: order.id,
    fromStatus: null,
    toStatus: order.status,
    actorKind: 'system',
    actorUserId: null,
    reason: 'development_seed',
    requestId: `seed-order-${index}`,
  }));
  const paymentHistory = payments.map((payment) => ({
    id: id(seed, `payment-history:${payment.id}`),
    tenantId: context.tenantId,
    paymentId: payment.id,
    fromStatus: null,
    toStatus: payment.status,
    actorKind: 'system',
    actorUserId: null,
    reason: 'development_seed',
    requestId: null,
  }));
  const snapshots = orderItems
    .filter((item) => item.inventoryTracked)
    .map((item, index) => ({
      id: id(seed, `snapshot:${index}`),
      tenantId: context.tenantId,
      orderItemId: item.id,
      ingredientId: ingredients[index % ingredients.length].id,
      ingredientNameSnapshot: ingredients[index % ingredients.length].name,
      baseUnitSnapshot: ingredients[index % ingredients.length].baseUnit,
      recipeRevision: 1,
      quantityPerUnit: 100,
      totalQuantity: 100 * item.quantity,
    }));
  const consumptions = snapshots.slice(0, 1).map((snapshot) => ({
    id: id(seed, 'consumption:0'),
    tenantId: context.tenantId,
    orderId: orders[4].id,
    orderItemId: orderItems[4].id,
    ingredientSnapshotId: snapshot.id,
    stockBatchId: batches[0].id,
    quantity: snapshot.totalQuantity,
    cost: 9000,
  }));
  return {
    categories,
    menu,
    optionGroups,
    optionChoices,
    tables,
    ingredients,
    purchase,
    purchaseItems,
    batches,
    ledger,
    recipes,
    orders,
    orderItems,
    payments,
    orderHistory,
    paymentHistory,
    snapshots,
    consumptions,
  };
}
