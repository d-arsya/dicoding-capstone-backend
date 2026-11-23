const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Client } = require('pg');

const DB_URL = process.env.DATABASE_URL || 'postgresql://roja:kar1m4Swaitau761@45.158.126.130:31432/banyubening';
const DATA_FILE = path.resolve(__dirname, '../src/database/factories/data/master-data.json');
const ORDERS_JSON = '/tmp/orders-data.json';

const TENANT_ID = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';
const CASHIER_USER_ID = 'c5ecb25f-9ad7-4ca9-8d61-ca6fb923bf0d';
const ADMIN_USER_ID = '42561a37-84f4-4445-838d-a45606e6b17b';

function deterministicUuid(namespace, value) {
  const hash = crypto.createHash('sha256').update(`${namespace}:${value}`).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

function deterministicToken(namespace, value) {
  return crypto.createHash('sha256').update(`${namespace}:${value}`).digest('base64url').slice(0, 43);
}

function formatDate(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function main() {
  console.log(`Connecting to database: ${DB_URL.replace(/:[^:@]+@/, ':***@')}...`);
  const client = new Client({ connectionString: DB_URL });
  await client.connect();

  try {
    // 1. Load Master Data & Existing Menu Items from DB
    console.log('\n--- Fetching master data & database IDs ---');
    const masterData = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
    const menuItemsRes = await client.query(
      `SELECT id, name, price FROM menu_items WHERE tenant_id = $1`,
      [TENANT_ID]
    );
    const dbMenuByName = new Map();
    for (const r of menuItemsRes.rows) {
      dbMenuByName.set(r.name.toLowerCase().trim(), r);
    }

    // Map menu_id ('M0001') -> { id, name, price, estimatedHpp }
    const menuMap = new Map();
    for (const item of masterData.menu_items) {
      const dbItem = dbMenuByName.get(item.name.toLowerCase().trim());
      if (dbItem) {
        menuMap.set(item.menu_id, {
          id: dbItem.id,
          name: dbItem.name,
          price: parseInt(dbItem.price, 10),
          estimatedHpp: item.estimated_hpp || Math.round(item.price * 0.35)
        });
      } else {
        console.warn(`Warning: Menu ${item.menu_id} (${item.name}) not found in DB!`);
      }
    }
    console.log(`Mapped ${menuMap.size} menu items from master data to database UUIDs.`);

    // 2. Ensure Restaurant Tables O01..O18 and TA01 exist
    console.log('\n--- Ensuring restaurant tables O01..O18 & TA01 ---');
    const existingTablesRes = await client.query(
      `SELECT id, code, name FROM restaurant_tables WHERE tenant_id = $1`,
      [TENANT_ID]
    );
    const tableByCode = new Map();
    for (const t of existingTablesRes.rows) {
      tableByCode.set(t.code, t);
    }

    const desiredTables = [];
    for (let i = 1; i <= 18; i++) {
      const code = `O${String(i).padStart(2, '0')}`;
      const name = `Meja ${String(i).padStart(2, '0')}`;
      desiredTables.push({ code, name, sortOrder: i - 1 });
    }
    desiredTables.push({ code: 'TA01', name: 'Takeaway / Kasir Bungkus', sortOrder: 99 });

    for (const t of desiredTables) {
      if (!tableByCode.has(t.code)) {
        const id = deterministicUuid('bb-table', `${TENANT_ID}:${t.code}`);
        const qrToken = deterministicToken('bb-table-token', `${TENANT_ID}:${t.code}`);
        await client.query(
          `INSERT INTO restaurant_tables (id, tenant_id, code, name, qr_token, sort_order, is_active, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, true, NOW(), NOW())`,
          [id, TENANT_ID, t.code, t.name, qrToken, t.sortOrder]
        );
        tableByCode.set(t.code, { id, code: t.code, name: t.name });
        console.log(`Created table: ${t.code} (${t.name})`);
      }
    }
    console.log(`All ${tableByCode.size} restaurant tables ready.`);

    // 3. Read Orders JSON
    console.log('\n--- Reading /tmp/orders-data.json ---');
    if (!fs.existsSync(ORDERS_JSON)) {
      throw new Error(`Orders JSON not found at ${ORDERS_JSON}. Run scripts/extract-orders.py first!`);
    }
    const ordersData = JSON.parse(fs.readFileSync(ORDERS_JSON, 'utf-8'));
    console.log(`Loaded ${ordersData.length} orders from JSON.`);

    // 4. Clean existing orders, order_items, payments if any
    console.log('\n--- Truncating existing transactional order tables ---');
    await client.query(`
      TRUNCATE TABLE 
        order_status_history,
        payment_status_history,
        payment_proof_attempts,
        payments,
        order_item_options,
        order_item_ingredient_snapshots,
        order_items,
        orders
      CASCADE;
    `);
    console.log('✓ Truncated orders, order_items, payments.');

    // 5. Prepare Records
    console.log('\n--- Preparing records for insertion ---');
    const orderInserts = [];
    const oiInserts = [];
    const paymentInserts = [];
    const invoiceCounters = new Map(); // YYYY-MM-DD -> count

    let orderIdx = 0;
    for (const order of ordersData) {
      orderIdx++;

      const orderedAt = new Date(order.ordered_at);
      const paidAt = order.paid_at ? new Date(order.paid_at) : null;
      const completedAt = order.completed_at ? new Date(order.completed_at) : null;

      const orderUuid = deterministicUuid('bb-order', `${TENANT_ID}:${order.order_id}`);
      const publicToken = deterministicToken('bb-order-token', `${TENANT_ID}:${order.order_id}`);
      const invoiceDate = formatDate(orderedAt);
      
      const dailySeq = (invoiceCounters.get(invoiceDate) || 0) + 1;
      invoiceCounters.set(invoiceDate, dailySeq);
      const invoiceNumber = `${invoiceDate.replace(/-/g, '')}-${String(dailySeq).padStart(4, '0')}`;
      const customerPhone = `+62812${String(orderIdx).padStart(8, '0')}`;

      // Table mapping
      let tableCode = 'TA01';
      if (order.table_no && order.table_no.trim()) {
        const tNum = parseInt(order.table_no.trim(), 10);
        if (!isNaN(tNum) && tNum >= 1 && tNum <= 18) {
          tableCode = `O${String(tNum).padStart(2, '0')}`;
        }
      }
      const tableRecord = tableByCode.get(tableCode);
      if (!tableRecord) {
        throw new Error(`Table ${tableCode} not found in tableByCode!`);
      }

      // Payment method mapping: only 'cash' or 'qris'
      let paymentMethod = 'qris';
      if (order.payment_method && order.payment_method.toLowerCase() === 'cash') {
        paymentMethod = 'cash';
      }

      // Source: 'customer' (with created_by = null, source_order_id = null to satisfy CK_orders_source_actor)
      const source = 'customer';

      // Status mapping satisfying CK_orders_status_payment_v070 and CK_orders_void_metadata
      let status = 'delivered';
      let paymentStatus = 'paid';
      let voidedAt = null;
      let voidedBy = null;
      let voidAuthorizedBy = null;
      let voidReason = null;

      if (order.order_status === 'placed') {
        status = 'pending_payment';
        paymentStatus = paymentMethod === 'cash' ? 'pending_payment' : 'pending_proof';
      } else if (order.order_status === 'cancelled') {
        status = 'voided';
        paymentStatus = 'voided';
        voidedAt = new Date(orderedAt.getTime() + 15 * 60 * 1000);
        voidedBy = CASHIER_USER_ID;
        voidAuthorizedBy = ADMIN_USER_ID;
        voidReason = 'Pembatalan pesanan otomatis/pelanggan';
      }

      const subtotal = Math.round(order.subtotal);
      const grandTotal = Math.round(order.total_amount);

      // Order items for this order
      let totalHpp = 0;
      for (let sortOrder = 0; sortOrder < order.items.length; sortOrder++) {
        const it = order.items[sortOrder];
        const menuInfo = menuMap.get(it.menu_id);
        if (!menuInfo) {
          throw new Error(`Menu ID ${it.menu_id} in order ${order.order_id} not found in menuMap!`);
        }

        const oiUuid = deterministicUuid('bb-oi', `${TENANT_ID}:${it.order_item_id}`);
        const qty = Math.max(1, Math.min(20, Math.round(it.quantity)));
        const unitPrice = Math.round(it.unit_price);
        const lineTotal = Math.round(it.line_subtotal);
        const itemHpp = menuInfo.estimatedHpp * qty;
        totalHpp += itemHpp;

        oiInserts.push([
          oiUuid,
          TENANT_ID,
          orderUuid,
          menuInfo.id,
          menuInfo.name,
          unitPrice,
          0, // optionPriceDelta
          qty,
          lineTotal,
          null, // note
          sortOrder,
          true, // inventoryTracked
          itemHpp,
          true, // hppComplete
          orderedAt // createdAt
        ]);
      }

      const expiresAt = new Date(orderedAt.getTime() + 30 * 60 * 1000);
      const createdAt = orderedAt;
      const updatedAt = completedAt || paidAt || orderedAt;
      const paidBy = paymentStatus === 'paid' ? CASHIER_USER_ID : null;

      orderInserts.push([
        orderUuid,
        tableRecord.id,
        tableRecord.code,
        tableRecord.name,
        publicToken,
        null, // customerName
        customerPhone,
        source,
        null, // createdBy
        null, // sourceOrderId
        status,
        paymentMethod,
        paymentStatus,
        invoiceDate,
        invoiceNumber,
        subtotal,
        0, // taxRateBps
        0, // taxAmount
        grandTotal,
        totalHpp, // actualHpp
        true, // hppComplete
        paidAt,
        paidBy,
        voidedAt,
        voidedBy,
        voidAuthorizedBy,
        voidReason,
        expiresAt,
        createdAt,
        updatedAt,
        TENANT_ID
      ]);

      // Payment record
      if (paymentStatus === 'paid') {
        const paymentUuid = deterministicUuid('bb-pay', `${TENANT_ID}:${order.order_id}`);
        paymentInserts.push([
          paymentUuid,
          orderUuid,
          null, // shiftId
          paymentMethod,
          'paid',
          grandTotal,
          CASHIER_USER_ID, // verifiedBy
          paidAt || orderedAt, // verifiedAt
          true, // externalVerificationConfirmed
          paymentMethod === 'qris' ? `QRIS-${invoiceNumber}` : null,
          paidAt || orderedAt, // createdAt
          paidAt || orderedAt, // updatedAt
          TENANT_ID
        ]);
      }
    }

    console.log(`Generated: ${orderInserts.length} orders, ${oiInserts.length} order items, ${paymentInserts.length} payments.`);

    // 6. Batch Insert Orders
    console.log('\n--- Batch inserting orders ---');
    const ORDER_BATCH_SIZE = 250;
    for (let i = 0; i < orderInserts.length; i += ORDER_BATCH_SIZE) {
      const batch = orderInserts.slice(i, i + ORDER_BATCH_SIZE);
      const params = [];
      const valueClauses = [];
      let pIdx = 1;

      for (const row of batch) {
        const placeholders = [];
        for (const col of row) {
          params.push(col);
          placeholders.push(`$${pIdx++}`);
        }
        valueClauses.push(`(${placeholders.join(', ')})`);
      }

      await client.query(`
        INSERT INTO orders (
          id, table_id, table_code_snapshot, table_name_snapshot,
          public_token, customer_name, customer_phone, source,
          created_by, source_order_id, status, payment_method,
          payment_status, invoice_date, invoice_number, subtotal,
          tax_rate_bps, tax_amount, grand_total, actual_hpp,
          hpp_complete, paid_at, paid_by, voided_at,
          voided_by, void_authorized_by, void_reason, expires_at,
          created_at, updated_at, tenant_id
        ) VALUES ${valueClauses.join(',\n')}
      `, params);

      process.stdout.write(`\rInserted orders: ${Math.min(i + ORDER_BATCH_SIZE, orderInserts.length)} / ${orderInserts.length}`);
    }
    console.log('\n✓ Finished inserting orders.');

    // 7. Batch Insert Order Items
    console.log('\n--- Batch inserting order items ---');
    const OI_BATCH_SIZE = 300;
    for (let i = 0; i < oiInserts.length; i += OI_BATCH_SIZE) {
      const batch = oiInserts.slice(i, i + OI_BATCH_SIZE);
      const params = [];
      const valueClauses = [];
      let pIdx = 1;

      for (const row of batch) {
        const placeholders = [];
        for (const col of row) {
          params.push(col);
          placeholders.push(`$${pIdx++}`);
        }
        valueClauses.push(`(${placeholders.join(', ')})`);
      }

      await client.query(`
        INSERT INTO order_items (
          id, tenant_id, order_id, menu_item_id,
          menu_name_snapshot, unit_price, option_price_delta,
          quantity, line_total, note, sort_order,
          inventory_tracked, actual_hpp, hpp_complete, created_at
        ) VALUES ${valueClauses.join(',\n')}
      `, params);

      process.stdout.write(`\rInserted order items: ${Math.min(i + OI_BATCH_SIZE, oiInserts.length)} / ${oiInserts.length}`);
    }
    console.log('\n✓ Finished inserting order items.');

    // 8. Batch Insert Payments
    console.log('\n--- Batch inserting payments ---');
    const PAY_BATCH_SIZE = 300;
    for (let i = 0; i < paymentInserts.length; i += PAY_BATCH_SIZE) {
      const batch = paymentInserts.slice(i, i + PAY_BATCH_SIZE);
      const params = [];
      const valueClauses = [];
      let pIdx = 1;

      for (const row of batch) {
        const placeholders = [];
        for (const col of row) {
          params.push(col);
          placeholders.push(`$${pIdx++}`);
        }
        valueClauses.push(`(${placeholders.join(', ')})`);
      }

      await client.query(`
        INSERT INTO payments (
          id, order_id, shift_id, method, status,
          amount, verified_by, verified_at,
          external_verification_confirmed, external_reference,
          created_at, updated_at, tenant_id
        ) VALUES ${valueClauses.join(',\n')}
      `, params);

      process.stdout.write(`\rInserted payments: ${Math.min(i + PAY_BATCH_SIZE, paymentInserts.length)} / ${paymentInserts.length}`);
    }
    console.log('\n✓ Finished inserting payments.');

    // 9. Update invoice_counters table so new orders can continue smoothly
    console.log('\n--- Updating invoice_counters ---');
    for (const [invDate, lastVal] of invoiceCounters.entries()) {
      await client.query(`
        INSERT INTO invoice_counters (tenant_id, invoice_date, last_value)
        VALUES ($1, $2, $3)
        ON CONFLICT (tenant_id, invoice_date)
        DO UPDATE SET last_value = GREATEST(invoice_counters.last_value, EXCLUDED.last_value)
      `, [TENANT_ID, invDate, lastVal]);
    }
    console.log(`✓ Updated ${invoiceCounters.size} invoice counters.`);

    // 10. Verification
    console.log('\n=== VERIFICATION ===');
    const orderCountRes = await client.query('SELECT count(*) FROM orders WHERE tenant_id = $1', [TENANT_ID]);
    const oiCountRes = await client.query('SELECT count(*) FROM order_items WHERE tenant_id = $1', [TENANT_ID]);
    const payCountRes = await client.query('SELECT count(*) FROM payments WHERE tenant_id = $1', [TENANT_ID]);

    console.log(`Orders in DB: ${orderCountRes.rows[0].count} (Expected: 2285)`);
    console.log(`Order Items in DB: ${oiCountRes.rows[0].count} (Expected: 5000)`);
    console.log(`Payments in DB: ${payCountRes.rows[0].count} (Expected: 2017)`);

    // Verify Chatbot best sellers query
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const bestSellerRes = await client.query(`
      SELECT item.menu_item_id, item.menu_name_snapshot, SUM(item.quantity) AS total_sold
      FROM order_items item
      INNER JOIN orders o ON o.id = item.order_id AND o.tenant_id = item.tenant_id
      WHERE item.tenant_id = $1
        AND o.status = ANY(ARRAY['paid', 'processing', 'ready', 'delivered']::order_status[])
        AND o.created_at >= $2
      GROUP BY item.menu_item_id, item.menu_name_snapshot
      ORDER BY total_sold DESC
      LIMIT 10;
    `, [TENANT_ID, thirtyDaysAgo]);

    console.log('\nChatbot Best Sellers (last 30 days):');
    console.table(bestSellerRes.rows);

    // Verify Reporting Overview calculation
    const reportRes = await client.query(`
      SELECT 
        COUNT(*) as total_orders,
        COUNT(*) FILTER (WHERE status = 'delivered') as completed_orders,
        COALESCE(SUM(subtotal) FILTER (WHERE status = 'delivered'), 0) as total_sales,
        COALESCE(SUM(actual_hpp) FILTER (WHERE status = 'delivered'), 0) as total_hpp,
        COALESCE(SUM(subtotal) FILTER (WHERE status = 'delivered'), 0) - COALESCE(SUM(actual_hpp) FILTER (WHERE status = 'delivered'), 0) as gross_profit
      FROM orders
      WHERE tenant_id = $1;
    `, [TENANT_ID]);
    console.log('\nReporting Financial Summary:');
    console.table(reportRes.rows);

  } finally {
    await client.end();
    console.log('\nDatabase connection closed.');
  }
}

main().catch((err) => {
  console.error('Fatal error during seeding:', err);
  process.exit(1);
});
