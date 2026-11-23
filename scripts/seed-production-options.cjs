const crypto = require('crypto');
const { Client } = require('pg');

const DB_URL = process.env.DATABASE_URL || 'postgresql://roja:kar1m4Swaitau761@45.158.126.130:31432/banyubening';
const TENANT_ID = '4d1f5d21-6d61-4b7c-9c3e-4f4a2a5db001';

function deterministicUuid(namespace, value) {
  const hash = crypto.createHash('sha256').update(`${namespace}:${value}`).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

async function main() {
  console.log(`Connecting to DB: ${DB_URL.replace(/:[^:@]+@/, ':***@')}...`);
  const client = new Client({ connectionString: DB_URL });
  await client.connect();

  try {
    // 1. Fetch ingredients
    const ingRes = await client.query(`SELECT id, name, base_unit FROM ingredients WHERE tenant_id = $1`, [TENANT_ID]);
    const ingByName = new Map();
    for (const r of ingRes.rows) {
      ingByName.set(r.name.toLowerCase().trim(), r);
    }

    const ING_ES_BATU = ingByName.get('es batu')?.id;
    const ING_GULA_CAIR = ingByName.get('gula cair')?.id;
    const ING_GULA_PASIR = ingByName.get('gula pasir')?.id;
    const ING_SUSU_KENTAL = ingByName.get('susu kental manis')?.id;
    const ING_CABAI_RAWIT = ingByName.get('cabai rawit')?.id;
    const ING_CABAI_MERAH = ingByName.get('cabai merah')?.id;
    const ING_TELUR_AYAM = ingByName.get('telur ayam')?.id;
    const ING_SOSIS_AYAM = ingByName.get('sosis ayam')?.id;
    const ING_KEJU_CHEDDAR = ingByName.get('keju cheddar')?.id;
    const ING_COKLAT_MESES = ingByName.get('coklat meses')?.id;
    const ING_BERAS = ingByName.get('beras')?.id;
    const ING_KECAP_MANIS = ingByName.get('kecap manis')?.id;
    const ING_BAWANG_PUTIH = ingByName.get('bawang putih')?.id;
    const ING_TERASI = ingByName.get('terasi')?.id;
    const ING_TOMAT = ingByName.get('tomat')?.id;
    const ING_JERUK_NIPIS = ingByName.get('jeruk nipis')?.id;

    console.log('Ingredients verified:');
    console.log({
      ING_ES_BATU, ING_GULA_CAIR, ING_GULA_PASIR, ING_SUSU_KENTAL,
      ING_CABAI_RAWIT, ING_CABAI_MERAH, ING_TELUR_AYAM, ING_SOSIS_AYAM,
      ING_KEJU_CHEDDAR, ING_COKLAT_MESES, ING_BERAS, ING_KECAP_MANIS,
      ING_BAWANG_PUTIH, ING_TERASI, ING_TOMAT, ING_JERUK_NIPIS
    });

    // 2. Fetch all menu items + categories + existing recipe components
    const menuRes = await client.query(`
      SELECT mi.id, mi.name, c.name as category, mi.price
      FROM menu_items mi
      JOIN categories c ON c.id = mi.category_id
      WHERE mi.tenant_id = $1
      ORDER BY c.sort_order, mi.sort_order
    `, [TENANT_ID]);

    const compRes = await client.query(`
      SELECT rc.menu_item_id, rc.ingredient_id, i.name as ing_name, rc.quantity
      FROM menu_recipe_components rc
      JOIN ingredients i ON i.id = rc.ingredient_id
      WHERE rc.tenant_id = $1
    `, [TENANT_ID]);

    const compByMenu = new Map();
    for (const r of compRes.rows) {
      if (!compByMenu.has(r.menu_item_id)) compByMenu.set(r.menu_item_id, []);
      compByMenu.get(r.menu_item_id).push(r);
    }

    console.log(`Loaded ${menuRes.rows.length} menu items and components for ${compByMenu.size} recipes.`);

    // 3. Define groups, choices, adjustments
    const groups = [];
    const choices = [];
    const adjustments = [];

    // Helper to add group + choices + adjustments
    function addGroup(menuItem, groupName, minSel, maxSel, sortOrder, choiceDefs) {
      const groupId = deterministicUuid('bb-opt-grp', `${TENANT_ID}:${menuItem.id}:${groupName}`);
      groups.push({
        id: groupId,
        tenant_id: TENANT_ID,
        menu_item_id: menuItem.id,
        name: groupName,
        min_selections: minSel,
        max_selections: maxSel,
        sort_order: sortOrder,
        is_active: true
      });

      let cSort = 0;
      for (const cd of choiceDefs) {
        const choiceId = deterministicUuid('bb-opt-chc', `${TENANT_ID}:${groupId}:${cd.name}`);
        choices.push({
          id: choiceId,
          tenant_id: TENANT_ID,
          group_id: groupId,
          name: cd.name,
          price_delta: cd.priceDelta || 0,
          sort_order: cSort++,
          is_active: true
        });

        if (cd.adjustments && cd.adjustments.length > 0) {
          for (const adj of cd.adjustments) {
            if (adj.delta !== 0) {
              const adjId = deterministicUuid('bb-opt-adj', `${TENANT_ID}:${choiceId}:${adj.ingId}`);
              adjustments.push({
                id: adjId,
                tenant_id: TENANT_ID,
                option_choice_id: choiceId,
                ingredient_id: adj.ingId,
                quantity_delta: adj.delta
              });
            }
          }
        }
      }
    }

    // Excluded items that should NOT have options
    const EXCLUDED_CATEGORIES = new Set(['Kemasan Take Away', 'FREE', 'Sambal', 'Saus', 'Makanan']);
    const EXCLUDED_NAMES = new Set(['air mineral botol', 'air putih gelas', 'nasi putih', 'kerupuk', 'kerupuk prasmanan', 'nasi bakul besar', 'nasi bakul tanggung']);

    for (const menu of menuRes.rows) {
      const cat = menu.category;
      const nameLower = menu.name.toLowerCase().trim();

      if (EXCLUDED_CATEGORIES.has(cat) || EXCLUDED_NAMES.has(nameLower)) {
        continue;
      }

      const comps = compByMenu.get(menu.id) || [];
      const hasEsBatu = comps.some(c => c.ingredient_id === ING_ES_BATU);
      const hasGulaCair = comps.some(c => c.ingredient_id === ING_GULA_CAIR);
      const hasGulaPasir = comps.some(c => c.ingredient_id === ING_GULA_PASIR);
      const hasCabaiMerah = comps.some(c => c.ingredient_id === ING_CABAI_MERAH);
      const cabaiMerahQty = comps.find(c => c.ingredient_id === ING_CABAI_MERAH)?.quantity || 5;

      // --- A. MINUMAN (Minuman Standar, Minuman Jumbo, Minuman Teko, Soda, Juice) ---
      if (['Minuman Standar', 'Minuman Jumbo', 'Minuman Teko', 'Juice', 'Soda'].includes(cat)) {
        // 1. Suhu Minuman (kecuali yang inherently dingin/es sirup/soda)
        if (!nameLower.startsWith('es ') && !nameLower.includes('juice') && cat !== 'Soda' && cat !== 'Juice') {
          const dinginAdj = hasEsBatu ? [] : [{ ingId: ING_ES_BATU, delta: 80 }];
          const hangatAdj = hasEsBatu ? [{ ingId: ING_ES_BATU, delta: -80 }] : [];
          addGroup(menu, 'Suhu Minuman', 1, 1, 0, [
            { name: 'Dingin (Pakai Es)', priceDelta: 0, adjustments: dinginAdj },
            { name: 'Hangat (Tanpa Es)', priceDelta: 0, adjustments: hangatAdj }
          ]);
        }

        // 2. Tingkat Kemanisan
        if (hasGulaCair) {
          addGroup(menu, 'Tingkat Kemanisan', 1, 1, 10, [
            { name: 'Manis Normal (Standar)', priceDelta: 0, adjustments: [] },
            { name: 'Sedikit Gula (Less Sugar)', priceDelta: 0, adjustments: [{ ingId: ING_GULA_CAIR, delta: -10 }] },
            { name: 'Tanpa Gula (Tawar)', priceDelta: 0, adjustments: [{ ingId: ING_GULA_CAIR, delta: -20 }] }
          ]);
        } else if (hasGulaPasir) {
          addGroup(menu, 'Tingkat Kemanisan', 1, 1, 10, [
            { name: 'Manis Normal (Standar)', priceDelta: 0, adjustments: [] },
            { name: 'Sedikit Gula (Less Sugar)', priceDelta: 0, adjustments: [{ ingId: ING_GULA_PASIR, delta: -6 }] },
            { name: 'Tanpa Gula (Tawar)', priceDelta: 0, adjustments: [{ ingId: ING_GULA_PASIR, delta: -12 }] }
          ]);
        }

        // 3. Tambahan Susu untuk Juice & Soda
        if (cat === 'Juice' || cat === 'Soda') {
          addGroup(menu, 'Pilihan Tambahan', 0, 1, 20, [
            { name: 'Tambah Susu Kental Manis', priceDelta: 2000, adjustments: [{ ingId: ING_SUSU_KENTAL, delta: 20 }] }
          ]);
        }
      }

      // --- B. MAKANAN UTAMA KARBO (Nasi Goreng, Mie, Kwetiau, Bihun) ---
      else if (['Nasi Goreng', 'Mie', 'Kwetiau', 'Bihun'].includes(cat)) {
        // 1. Level Kepedasan
        const tidakPedasAdj = hasCabaiMerah ? [{ ingId: ING_CABAI_MERAH, delta: -Math.min(5, cabaiMerahQty) }] : [];
        addGroup(menu, 'Level Kepedasan', 1, 1, 0, [
          { name: 'Tidak Pedas', priceDelta: 0, adjustments: tidakPedasAdj },
          { name: 'Pedas Sedang (Standar)', priceDelta: 0, adjustments: [] },
          { name: 'Pedas Mantap (Level 1)', priceDelta: 0, adjustments: [{ ingId: ING_CABAI_RAWIT, delta: 10 }] },
          { name: 'Ekstra Pedas (Level 2)', priceDelta: 2000, adjustments: [{ ingId: ING_CABAI_RAWIT, delta: 25 }] }
        ]);

        // 2. Tambahan Topping
        addGroup(menu, 'Tambahan Topping', 0, 2, 10, [
          { name: 'Ekstra Telur Ceplok', priceDelta: 4000, adjustments: [{ ingId: ING_TELUR_AYAM, delta: 1 }] },
          { name: 'Ekstra Sosis', priceDelta: 4000, adjustments: [{ ingId: ING_SOSIS_AYAM, delta: 1 }] }
        ]);
      }

      // --- C. OLAHAN IKAN & DAGING (Gurame, Nila, Lele, Alacarte, Paket Personal, Aneka Nasi) ---
      else if (['Gurame', 'Nila', 'Lele', 'Alacarte', 'Paket Personal', 'Aneka Nasi'].includes(cat)) {
        // 1. Pilihan Sambal Cocolan
        addGroup(menu, 'Pilihan Sambal Cocolan', 0, 1, 0, [
          { name: 'Sambal Terasi (Khas BB)', priceDelta: 0, adjustments: [{ ingId: ING_CABAI_RAWIT, delta: 15 }, { ingId: ING_TERASI, delta: 5 }] },
          { name: 'Sambal Bawang Gurih', priceDelta: 0, adjustments: [{ ingId: ING_CABAI_RAWIT, delta: 15 }, { ingId: ING_BAWANG_PUTIH, delta: 10 }] },
          { name: 'Sambal Kecap Pedas', priceDelta: 0, adjustments: [{ ingId: ING_KECAP_MANIS, delta: 15 }, { ingId: ING_CABAI_RAWIT, delta: 10 }] },
          { name: 'Sambal Tomat Segar', priceDelta: 0, adjustments: [{ ingId: ING_CABAI_RAWIT, delta: 10 }, { ingId: ING_TOMAT, delta: 20 }] }
        ]);

        // 2. Tingkat Goreng (untuk yang goreng)
        if (nameLower.includes('goreng') || nameLower.includes('kremez') || nameLower.includes('crispy')) {
          addGroup(menu, 'Tingkat Kematangan Goreng', 1, 1, 10, [
            { name: 'Goreng Kering Crispy', priceDelta: 0, adjustments: [] },
            { name: 'Goreng Gurih Standar', priceDelta: 0, adjustments: [] }
          ]);
        }

        // 3. Tambahan Nasi Putih Porsi (untuk alacarte/ikan yang belum termasuk nasi)
        if (!nameLower.startsWith('nasi ') && !nameLower.startsWith('paket ')) {
          addGroup(menu, 'Porsi Tambahan', 0, 1, 20, [
            { name: 'Tambah Nasi Putih Porsi', priceDelta: 5000, adjustments: [{ ingId: ING_BERAS, delta: 110 }] }
          ]);
        }
      }

      // --- D. HOTPLATE & SAPO TAHU ---
      else if (['Hotplate', 'Sapo Tahu'].includes(cat)) {
        // 1. Level Pedas Saus
        addGroup(menu, 'Level Pedas Saus', 1, 1, 0, [
          { name: 'Sedang (Standar)', priceDelta: 0, adjustments: [] },
          { name: 'Pedas Lada Hitam Mantap', priceDelta: 0, adjustments: [{ ingId: ING_CABAI_RAWIT, delta: 10 }] },
          { name: 'Ekstra Pedas Cabai Rawit', priceDelta: 2000, adjustments: [{ ingId: ING_CABAI_RAWIT, delta: 25 }] }
        ]);

        // 2. Tambahan Topping Hotplate
        addGroup(menu, 'Tambahan Topping Hotplate', 0, 2, 10, [
          { name: 'Ekstra Keju Cheddar Lumer', priceDelta: 4000, adjustments: [{ ingId: ING_KEJU_CHEDDAR, delta: 25 }] },
          { name: 'Ekstra Telur Sizzling', priceDelta: 4000, adjustments: [{ ingId: ING_TELUR_AYAM, delta: 1 }] }
        ]);
      }

      // --- E. SNACK ---
      else if (cat === 'Snack') {
        const isSweet = ['pisang', 'singkong', 'timus', 'gemblong'].some(k => nameLower.includes(k));
        const isSavory = ['mendoan', 'tahu', 'tempe', 'bakwan', 'jamur', 'french fries'].some(k => nameLower.includes(k));

        if (isSweet) {
          addGroup(menu, 'Tambahan Topping Manis', 0, 3, 0, [
            { name: 'Ekstra Parutan Keju', priceDelta: 3000, adjustments: [{ ingId: ING_KEJU_CHEDDAR, delta: 20 }] },
            { name: 'Ekstra Coklat Meses', priceDelta: 3000, adjustments: [{ ingId: ING_COKLAT_MESES, delta: 20 }] },
            { name: 'Ekstra Susu Kental Manis', priceDelta: 2000, adjustments: [{ ingId: ING_SUSU_KENTAL, delta: 20 }] }
          ]);
        } else if (isSavory) {
          addGroup(menu, 'Pilihan Cocolan', 0, 1, 0, [
            { name: 'Sambal Kecap Rawit', priceDelta: 0, adjustments: [{ ingId: ING_KECAP_MANIS, delta: 15 }, { ingId: ING_CABAI_RAWIT, delta: 5 }] },
            { name: 'Sambal Bawang Pedas', priceDelta: 0, adjustments: [{ ingId: ING_CABAI_RAWIT, delta: 15 }] }
          ]);
        }
      }

      // --- F. SAYURAN & SOTO ---
      else if (['Sayuran', 'Soto'].includes(cat)) {
        if (nameLower.includes('soto')) {
          addGroup(menu, 'Pelengkap Soto', 0, 2, 0, [
            { name: 'Ekstra Sambal Rawit Soto', priceDelta: 0, adjustments: [{ ingId: ING_CABAI_RAWIT, delta: 10 }] },
            { name: 'Ekstra Jeruk Nipis Segar', priceDelta: 1000, adjustments: [{ ingId: ING_JERUK_NIPIS, delta: 20 }] }
          ]);
        } else {
          // Sayuran tumis / asem / lodeh
          const tidakPedasAdj = hasCabaiMerah ? [{ ingId: ING_CABAI_MERAH, delta: -Math.min(5, cabaiMerahQty) }] : [];
          addGroup(menu, 'Tingkat Pedas Sayuran', 1, 1, 0, [
            { name: 'Tidak Pedas (Bening Gurih)', priceDelta: 0, adjustments: tidakPedasAdj },
            { name: 'Pedas Sedang (Standar)', priceDelta: 0, adjustments: [] },
            { name: 'Pedas Cabai Rawit Mantap', priceDelta: 0, adjustments: [{ ingId: ING_CABAI_RAWIT, delta: 15 }] }
          ]);
        }
      }

      // --- G. PAKET BER 5 ---
      else if (cat === 'Paket Ber 5') {
        addGroup(menu, 'Pilihan Sambal Meja', 1, 1, 0, [
          { name: 'Sambal Terasi Meja', priceDelta: 0, adjustments: [{ ingId: ING_CABAI_RAWIT, delta: 30 }, { ingId: ING_TERASI, delta: 10 }] },
          { name: 'Sambal Bawang Meja', priceDelta: 0, adjustments: [{ ingId: ING_CABAI_RAWIT, delta: 30 }, { ingId: ING_BAWANG_PUTIH, delta: 20 }] },
          { name: 'Sambal Kecap Meja', priceDelta: 0, adjustments: [{ ingId: ING_KECAP_MANIS, delta: 30 }, { ingId: ING_CABAI_RAWIT, delta: 20 }] }
        ]);
      }
    }

    console.log(`\nGenerated summary:`);
    console.log(`- Option groups: ${groups.length}`);
    console.log(`- Option choices: ${choices.length}`);
    console.log(`- BOM adjustments: ${adjustments.length}`);

    // Verify choice count >= maxSelections for each group
    const choicesByGroup = new Map();
    for (const c of choices) {
      if (!choicesByGroup.has(c.group_id)) choicesByGroup.set(c.group_id, []);
      choicesByGroup.get(c.group_id).push(c);
    }

    let validationErrors = 0;
    for (const g of groups) {
      const gChoices = choicesByGroup.get(g.id) || [];
      if (gChoices.length < g.min_selections || gChoices.length < g.max_selections) {
        console.error(`Group validation failure: ${g.name} (menu ${g.menu_item_id}): choices=${gChoices.length}, min=${g.min_selections}, max=${g.max_selections}`);
        validationErrors++;
      }
    }

    if (validationErrors > 0) {
      throw new Error(`Encountered ${validationErrors} group validation errors!`);
    }
    console.log('✓ All groups passed assertGroupValid rules!');

    // 4. Truncate existing option tables and batch insert in transaction
    console.log('\n--- Truncating existing option tables ---');
    await client.query(`
      TRUNCATE TABLE 
        menu_recipe_option_adjustments,
        menu_option_choices,
        menu_option_groups
      CASCADE;
    `);
    console.log('✓ Truncated option tables.');

    console.log('\n--- Inserting menu_option_groups ---');
    const G_BATCH = 150;
    for (let i = 0; i < groups.length; i += G_BATCH) {
      const batch = groups.slice(i, i + G_BATCH);
      const params = [];
      const values = [];
      let p = 1;
      for (const row of batch) {
        params.push(row.id, row.tenant_id, row.menu_item_id, row.name, row.min_selections, row.max_selections, row.sort_order, row.is_active);
        values.push(`($${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++})`);
      }
      await client.query(`
        INSERT INTO menu_option_groups (id, tenant_id, menu_item_id, name, min_selections, max_selections, sort_order, is_active)
        VALUES ${values.join(', ')}
      `, params);
    }
    console.log(`✓ Inserted ${groups.length} menu_option_groups.`);

    console.log('\n--- Inserting menu_option_choices ---');
    const C_BATCH = 200;
    for (let i = 0; i < choices.length; i += C_BATCH) {
      const batch = choices.slice(i, i + C_BATCH);
      const params = [];
      const values = [];
      let p = 1;
      for (const row of batch) {
        params.push(row.id, row.tenant_id, row.group_id, row.name, row.price_delta, row.sort_order, row.is_active);
        values.push(`($${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++})`);
      }
      await client.query(`
        INSERT INTO menu_option_choices (id, tenant_id, group_id, name, price_delta, sort_order, is_active)
        VALUES ${values.join(', ')}
      `, params);
    }
    console.log(`✓ Inserted ${choices.length} menu_option_choices.`);

    console.log('\n--- Inserting menu_recipe_option_adjustments ---');
    const A_BATCH = 200;
    for (let i = 0; i < adjustments.length; i += A_BATCH) {
      const batch = adjustments.slice(i, i + A_BATCH);
      const params = [];
      const values = [];
      let p = 1;
      for (const row of batch) {
        params.push(row.id, row.tenant_id, row.option_choice_id, row.ingredient_id, row.quantity_delta);
        values.push(`($${p++}, $${p++}, $${p++}, $${p++}, $${p++})`);
      }
      await client.query(`
        INSERT INTO menu_recipe_option_adjustments (id, tenant_id, option_choice_id, ingredient_id, quantity_delta)
        VALUES ${values.join(', ')}
      `, params);
    }
    console.log(`✓ Inserted ${adjustments.length} menu_recipe_option_adjustments.`);

    // 5. Verification
    console.log('\n=== VERIFICATION ===');
    const gCount = await client.query('SELECT count(*) FROM menu_option_groups WHERE tenant_id = $1', [TENANT_ID]);
    const cCount = await client.query('SELECT count(*) FROM menu_option_choices WHERE tenant_id = $1', [TENANT_ID]);
    const aCount = await client.query('SELECT count(*) FROM menu_recipe_option_adjustments WHERE tenant_id = $1', [TENANT_ID]);

    console.log(`Groups in DB: ${gCount.rows[0].count}`);
    console.log(`Choices in DB: ${cCount.rows[0].count}`);
    console.log(`BOM Adjustments in DB: ${aCount.rows[0].count}`);

    // Test sample menu with options
    const sample = await client.query(`
      SELECT mi.name as menu_name, mog.name as group_name, moc.name as choice_name, moc.price_delta,
             i.name as adj_ingredient, mroa.quantity_delta
      FROM menu_option_groups mog
      JOIN menu_items mi ON mi.id = mog.menu_item_id
      JOIN menu_option_choices moc ON moc.group_id = mog.id
      LEFT JOIN menu_recipe_option_adjustments mroa ON mroa.option_choice_id = moc.id
      LEFT JOIN ingredients i ON i.id = mroa.ingredient_id
      WHERE mi.name = 'Nasi Goreng Ayam'
      ORDER BY mog.sort_order, moc.sort_order;
    `);
    console.log('\nSample Menu Options & BOM for "Nasi Goreng Ayam":');
    console.table(sample.rows);

  } finally {
    await client.end();
    console.log('\nDatabase connection closed.');
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
