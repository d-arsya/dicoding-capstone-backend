const { Client } = require('pg');
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');

const PROD_URL = 'postgresql://roja:kar1m4Swaitau761@45.158.126.130:31432/banyubening';
const TENANT_ID = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';
const DATA_FILE = path.join(__dirname, '../src/database/factories/data/master-data.json');

function deterministicUuid(seed, name) {
  const bytes = createHash('sha256').update(`${seed}:${name}`).digest();
  bytes[6] = (bytes.readUInt8(6) & 0x0f) | 0x40;
  bytes[8] = (bytes.readUInt8(8) & 0x3f) | 0x80;
  const hex = bytes.toString('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function run() {
  console.log('Connecting to production database...');
  const client = new Client({ connectionString: PROD_URL });
  await client.connect();
  console.log('Connected to production database!');

  try {
    // 1. Get Admin User
    const adminRes = await client.query(
      "SELECT id FROM users WHERE role = 'admin' AND tenant_id = $1 LIMIT 1",
      [TENANT_ID]
    );
    if (adminRes.rows.length === 0) {
      throw new Error(`Admin user not found for tenant ${TENANT_ID}`);
    }
    const adminUserId = adminRes.rows[0].id;
    console.log(`Using admin user ID: ${adminUserId}`);

    // Verify tenant and tables exist
    const tenantRes = await client.query('SELECT id, name, hostname FROM tenants WHERE id = $1', [TENANT_ID]);
    console.log('Tenant:', tenantRes.rows[0]);
    const tableRes = await client.query('SELECT count(*) FROM restaurant_tables WHERE tenant_id = $1', [TENANT_ID]);
    console.log(`Preserving ${tableRes.rows[0].count} restaurant tables.`);

    // Read master data JSON
    const masterData = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
    console.log(`Loaded master data: ${masterData.categories.length} categories, ${masterData.menu_items.length} menu items, ${masterData.ingredients.length} ingredients, ${masterData.recipes.length} recipe components.`);

    // 2. Clean operational, transactional, and catalog tables
    console.log('\n--- Truncating catalog and transactional tables (CASCADE) ---');
    await client.query(`
      TRUNCATE TABLE 
        stock_ledger_entries,
        stock_consumptions,
        stock_batches,
        purchase_items,
        purchases,
        menu_recipe_option_adjustments,
        menu_recipe_components,
        menu_recipes,
        menu_option_choices,
        menu_option_groups,
        menu_items,
        categories,
        ingredients,
        order_item_ingredient_snapshots,
        order_item_options,
        order_items,
        order_status_history,
        orders,
        payment_proof_attempts,
        payment_status_history,
        payments,
        inventory_shortages,
        stock_opname_lines,
        stock_opnames,
        cashier_shifts,
        idempotency_records,
        auth_sessions,
        audit_logs,
        integration_outbox
      CASCADE;
    `);
    console.log('✓ Truncate completed. Tenants, tables, users, and tax rates preserved.');

    // 3. Insert Categories
    console.log('\n--- Inserting Categories ---');
    const categoryIdMap = {}; // name -> uuid
    for (const cat of masterData.categories) {
      const catUuid = deterministicUuid('bb-category', cat.name);
      categoryIdMap[cat.name] = catUuid;
      await client.query(
        `INSERT INTO categories (id, tenant_id, name, description, sort_order, is_active, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())`,
        [catUuid, TENANT_ID, cat.name, cat.description, cat.sort_order, cat.is_active]
      );
    }
    console.log(`✓ Inserted ${masterData.categories.length} categories.`);

    // 4. Insert Ingredients
    console.log('\n--- Inserting Ingredients ---');
    const ingredientIdMap = {}; // ingredient_id ('ING001') -> uuid
    const ingredientDetails = {}; // ingredient_id -> obj
    for (const ing of masterData.ingredients) {
      const ingUuid = deterministicUuid('bb-ingredient', ing.ingredient_id);
      ingredientIdMap[ing.ingredient_id] = ingUuid;
      ingredientDetails[ing.ingredient_id] = { ...ing, uuid: ingUuid };
      await client.query(
        `INSERT INTO ingredients (id, tenant_id, name, base_unit, requires_expiry, low_stock_threshold, is_active, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())`,
        [
          ingUuid,
          TENANT_ID,
          ing.name,
          ing.base_unit,
          true,
          ing.minimum_stock,
          ing.is_active
        ]
      );
    }
    console.log(`✓ Inserted ${masterData.ingredients.length} ingredients.`);

    // 5. Insert Menu Items
    console.log('\n--- Inserting Menu Items ---');
    const menuIdMap = {}; // menu_id ('M0001') -> uuid
    for (const item of masterData.menu_items) {
      // Extract UUID from S3 storage key so image and ID are 100% matched
      const menuUuid = item.image_storage_key
        ? item.image_storage_key.split('/')[3]
        : deterministicUuid('bb-menu', item.menu_id);
      menuIdMap[item.menu_id] = menuUuid;
      const catUuid = categoryIdMap[item.category_name];

      await client.query(
        `INSERT INTO menu_items (id, tenant_id, category_id, name, description, price, image_storage_key, sort_order, is_active, is_available, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), NOW())`,
        [
          menuUuid,
          TENANT_ID,
          catUuid,
          item.name,
          item.description,
          item.price,
          item.image_storage_key,
          item.sort_order,
          item.is_active,
          item.is_available
        ]
      );
    }
    console.log(`✓ Inserted ${masterData.menu_items.length} menu items.`);

    // 6. Insert Menu Recipes (Header & Components)
    console.log('\n--- Inserting Menu Recipes (BOM) ---');
    // Recipes header for all 199 items
    for (const item of masterData.menu_items) {
      const menuUuid = menuIdMap[item.menu_id];
      await client.query(
        `INSERT INTO menu_recipes (menu_item_id, revision, updated_by, tenant_id, created_at, updated_at)
         VALUES ($1, $2, $3, $4, NOW(), NOW())`,
        [menuUuid, 1, adminUserId, TENANT_ID]
      );
    }

    // Recipe components
    for (const rcp of masterData.recipes) {
      const rcpUuid = deterministicUuid('bb-recipe-comp', rcp.recipe_id);
      const menuUuid = menuIdMap[rcp.menu_id];
      const ingUuid = ingredientIdMap[rcp.ingredient_id];

      const qty = Math.max(1, Math.round(rcp.quantity));
      await client.query(
        `INSERT INTO menu_recipe_components (id, tenant_id, menu_item_id, ingredient_id, quantity)
         VALUES ($1, $2, $3, $4, $5)`,
        [rcpUuid, TENANT_ID, menuUuid, ingUuid, qty]
      );
    }
    console.log(`✓ Inserted 199 recipe headers and ${masterData.recipes.length} recipe components.`);

    // 6b. Insert Menu Options & Recipe Adjustments (if present)
    if (masterData.option_groups && masterData.option_groups.length > 0) {
      console.log('\n--- Inserting Menu Option Groups, Choices & BOM Adjustments ---');
      for (const g of masterData.option_groups) {
        await client.query(
          `INSERT INTO menu_option_groups (id, tenant_id, menu_item_id, name, min_selections, max_selections, sort_order, is_active, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())`,
          [g.id, TENANT_ID, g.menu_item_id, g.name, g.min_selections, g.max_selections, g.sort_order, g.is_active]
        );
      }
      console.log(`✓ Inserted ${masterData.option_groups.length} menu option groups.`);

      for (const c of masterData.option_choices) {
        await client.query(
          `INSERT INTO menu_option_choices (id, tenant_id, group_id, name, price_delta, sort_order, is_active, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())`,
          [c.id, TENANT_ID, c.group_id, c.name, c.price_delta, c.sort_order, c.is_active]
        );
      }
      console.log(`✓ Inserted ${masterData.option_choices.length} menu option choices.`);

      for (const a of masterData.recipe_option_adjustments) {
        await client.query(
          `INSERT INTO menu_recipe_option_adjustments (id, tenant_id, option_choice_id, ingredient_id, quantity_delta)
           VALUES ($1, $2, $3, $4, $5)`,
          [a.id, TENANT_ID, a.option_choice_id, a.ingredient_id, a.quantity_delta]
        );
      }
      console.log(`✓ Inserted ${masterData.recipe_option_adjustments.length} recipe option adjustments.`);
    }

    // 7. Insert Initial Stock Opening Balance (Purchases, Purchase Items, Stock Batches, Ledger)
    console.log('\n--- Inserting Opening Stock Balance (PO & Stock Batches) ---');
    const purchaseId = deterministicUuid('bb-po', 'initial-stock-opening-balance');
    const now = new Date();
    const expiresOn = new Date();
    expiresOn.setFullYear(expiresOn.getFullYear() + 1); // 1 year expiry

    await client.query(
      `INSERT INTO purchases (id, tenant_id, status, purchased_on, supplier_name, reference_number, note, created_by, received_by, received_at, recorded_received_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        purchaseId,
        TENANT_ID,
        'received',
        '2026-11-20',
        'Supplier Utama Pasar Banyu Bening',
        'PO-BB-20261120-001',
        'Stok awal pembukaan master data Banyu Bening',
        adminUserId,
        adminUserId,
        now,
        now,
        now,
        now
      ]
    );

    let batchCount = 0;
    for (const ing of masterData.ingredients) {
      const ingUuid = ingredientIdMap[ing.ingredient_id];
      const poItemId = deterministicUuid('bb-po-item', ing.ingredient_id);
      const batchId = deterministicUuid('bb-batch', ing.ingredient_id);
      const ledgerId = deterministicUuid('bb-ledger', ing.ingredient_id);

      // Generous initial stock quantity based on base unit:
      // gram: 100,000 g (100 kg)
      // milliliter: 100,000 ml (100 L)
      // piece: 1,000 pcs
      let qty = 100000;
      if (ing.base_unit === 'piece') qty = 1000;

      const unitCost = ing.reference_unit_cost || 10;
      const totalCost = qty * unitCost;

      // Purchase item
      await client.query(
        `INSERT INTO purchase_items (id, tenant_id, purchase_id, ingredient_id, ingredient_name_snapshot, base_unit_snapshot, quantity, total_cost, expires_on, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          poItemId,
          TENANT_ID,
          purchaseId,
          ingUuid,
          ing.name,
          ing.base_unit,
          qty,
          totalCost,
          expiresOn,
          now
        ]
      );

      // Stock batch
      await client.query(
        `INSERT INTO stock_batches (id, tenant_id, ingredient_id, purchase_item_id, original_quantity, remaining_quantity, original_cost, remaining_cost, expires_on, received_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          batchId,
          TENANT_ID,
          ingUuid,
          poItemId,
          qty,
          qty,
          totalCost,
          totalCost,
          expiresOn,
          now,
          now
        ]
      );

      // Stock ledger entry
      await client.query(
        `INSERT INTO stock_ledger_entries (id, tenant_id, ingredient_id, batch_id, movement_type, quantity_delta, cost_delta, source_type, source_id, actor_user_id, effective_at, recorded_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          ledgerId,
          TENANT_ID,
          ingUuid,
          batchId,
          'purchase_received',
          qty,
          totalCost,
          'purchase',
          purchaseId,
          adminUserId,
          now,
          now
        ]
      );
      batchCount++;
    }
    console.log(`✓ Inserted 1 purchase order, ${batchCount} purchase items, ${batchCount} stock batches, and ${batchCount} ledger entries.`);

    console.log('\n=== PRODUCTION MASTER SEED COMPLETED SUCCESSFULLY ===');
  } catch (err) {
    console.error('Error during production seeding:', err);
  } finally {
    await client.end();
  }
}

run();
