import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export type SeedContext = {
  tenantId: string;
  ownerId: string;
  adminId: string;
  cashierId: string;
};

type MasterDataCategory = {
  id?: string;
  name: string;
  description: string;
  sort_order: number;
  is_active: boolean;
};

type MasterDataIngredient = {
  ingredient_id: string;
  name: string;
  category?: string;
  base_unit: string;
  minimum_stock: number;
  shelf_life_days?: number;
  reference_unit_cost?: number;
  allergen_tags?: string[];
  is_active: boolean;
};

type MasterDataMenuItem = {
  menu_id: string;
  category_id: string;
  category_name: string;
  name: string;
  description: string;
  price: number;
  selling_unit?: string;
  sort_order: number;
  is_bundle?: boolean;
  is_available: boolean;
  is_active: boolean;
  estimated_hpp?: number;
  image_storage_key?: string | null;
  portion_conversion?: unknown;
};

type MasterDataRecipe = {
  recipe_id: string;
  menu_id: string;
  ingredient_id: string;
  quantity: number;
  unit?: string;
  scaled_for_portion?: boolean;
  verification_status?: string;
};

type MasterDataOptionGroup = {
  id: string;
  menu_item_id: string;
  name: string;
  min_selections: number;
  max_selections: number;
  sort_order: number;
  is_active: boolean;
};

type MasterDataOptionChoice = {
  id: string;
  group_id: string;
  name: string;
  price_delta: string | number;
  sort_order: number;
  is_active: boolean;
};

type MasterDataRecipeOptionAdjustment = {
  id: string;
  option_choice_id: string;
  ingredient_id: string;
  quantity_delta: string | number;
};

type MasterDataTable = {
  id?: string;
  code: string;
  name: string;
  qr_token?: string;
  sort_order: number;
  is_active: boolean;
};

type MasterDataTenant = {
  id?: string;
  code?: string;
  name?: string;
  slug?: string;
  city?: string;
  timezone?: string;
  hostname?: string;
  qr_base_url?: string;
  order_expiry_minutes?: number;
  status?: string;
  chatbot_enabled?: boolean;
  chatbot_knowledge?: string;
};

type MasterData = {
  tenant?: MasterDataTenant;
  categories: MasterDataCategory[];
  ingredients: MasterDataIngredient[];
  menu_items: MasterDataMenuItem[];
  recipes: MasterDataRecipe[];
  option_groups?: MasterDataOptionGroup[];
  option_choices?: MasterDataOptionChoice[];
  recipe_option_adjustments?: MasterDataRecipeOptionAdjustment[];
  tables: MasterDataTable[];
};

let cachedMasterData: MasterData | null = null;

function findDataFile(fileName: string): string | null {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const candidatePaths = [
    join(currentDir, 'data', fileName),
    join(process.cwd(), 'src', 'database', 'factories', 'data', fileName),
    join(process.cwd(), 'dist', 'database', 'factories', 'data', fileName),
  ];
  return candidatePaths.find((p) => existsSync(p)) ?? null;
}

function loadMasterData(): MasterData {
  if (cachedMasterData) return cachedMasterData;
  const path = findDataFile('master-data.json');
  if (path) {
    cachedMasterData = JSON.parse(readFileSync(path, 'utf-8')) as MasterData;
    return cachedMasterData;
  }
  throw new Error('Master data file master-data.json not found');
}

type RecommendationDraft = {
  categoryRoles: Record<string, string>;
  featured: string[];
  companions: Record<string, string[]>;
};

/** Draf kurasi rekomendasi Banyu Bening (rencana-rekomendasi.md Fase R0); opsional. */
function loadRecommendationDraft(): RecommendationDraft | null {
  const path = findDataFile('recommendation-draft.json');
  return path
    ? (JSON.parse(readFileSync(path, 'utf-8')) as RecommendationDraft)
    : null;
}

function id(seed: string, name: string): string {
  const bytes = createHash('sha256').update(`${seed}:${name}`).digest();
  bytes[6] = (bytes.readUInt8(6) & 0x0f) | 0x40;
  bytes[8] = (bytes.readUInt8(8) & 0x3f) | 0x80;
  const hex = bytes.toString('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Same shape as TablesService tokens (32 random bytes, base64url), but deterministic. */
function qrToken(seed: string, name: string): string {
  return createHash('sha256').update(`${seed}:${name}`).digest('base64url');
}

export function createDemoUsers(tenantId: string, seed = 'banyu-bening-dev') {
  const passwordHash =
    '$2b$12$dKvAgsCjjOzSZz2.TIP/SuwtxoWWgjKpBYLlTKXNYO1qP2Ta6EHhy';
  const pinHash =
    '$2b$12$iPvNein9RemeHoc4Bf2n3uCln2WpdV3o/bF28Nu4A0ajWYDpb2Sau';

  if (seed === 'banyu-bening-dev') {
    return [
      {
        id: 'a05de22d-9a90-479c-9658-a7b90181e3ff',
        tenantId,
        email: 'banyubening@tumbass.my.id',
        displayName: 'Banyu Bening Owner',
        role: 'owner',
        status: 'active',
        passwordHash,
        pinHash,
        mustChangePassword: false,
      },
      {
        id: '42561a37-84f4-4445-838d-a45606e6b17b',
        tenantId,
        email: 'banyubening.admin@tumbass.my.id',
        displayName: 'Banyu Bening Admin',
        role: 'admin',
        status: 'active',
        passwordHash,
        pinHash,
        mustChangePassword: false,
      },
      {
        id: 'c5ecb25f-9ad7-4ca9-8d61-ca6fb923bf0d',
        tenantId,
        email: 'banyubening.kasir@tumbass.my.id',
        displayName: 'Banyu Bening Kasir',
        role: 'cashier',
        status: 'active',
        passwordHash,
        pinHash,
        mustChangePassword: false,
      },
    ];
  }

  return ['owner', 'admin', 'cashier'].map((role) => ({
    id: id(seed, `user:${role}`),
    tenantId,
    email: `banyubening.${role}@tumbass.my.id`,
    displayName: `Banyu Bening ${role.charAt(0).toUpperCase()}${role.slice(1)}`,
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
  const masterData = loadMasterData();
  const isDefaultSeed = seed === 'banyu-bening-dev';

  const categoryIdMap = new Map<string, string>();
  const categories = masterData.categories.map((cat, index) => {
    const catId = isDefaultSeed
      ? id('bb-category', cat.name)
      : id(seed, `category:${cat.name}`);
    categoryIdMap.set(cat.name, catId);
    return {
      id: catId,
      tenantId: context.tenantId,
      name: cat.name,
      description: cat.description,
      sortOrder: cat.sort_order ?? index,
      isActive: cat.is_active ?? true,
    };
  });

  const ingredientIdMap = new Map<string, string>();
  const originalIngUuidToNewId = new Map<string, string>();
  const ingredients = masterData.ingredients.map((ing) => {
    const prodUuid = id('bb-ingredient', ing.ingredient_id);
    const ingId = isDefaultSeed
      ? prodUuid
      : id(seed, `ingredient:${ing.ingredient_id}`);
    ingredientIdMap.set(ing.ingredient_id, ingId);
    originalIngUuidToNewId.set(prodUuid, ingId);
    return {
      id: ingId,
      tenantId: context.tenantId,
      name: ing.name,
      baseUnit: ing.base_unit,
      requiresExpiry: true,
      lowStockThreshold: ing.minimum_stock ?? 500,
      isActive: ing.is_active ?? true,
    };
  });

  const menuIdMap = new Map<string, string>();
  const originalMenuUuidToNewId = new Map<string, string>();
  const fallbackCategoryId = categories[0]?.id ?? id(seed, 'category:default');
  const menu = masterData.menu_items.map((item, index) => {
    const prodUuid = item.image_storage_key
      ? (item.image_storage_key.split('/')[3] ?? id('bb-menu', item.menu_id))
      : id('bb-menu', item.menu_id);
    const menuId = isDefaultSeed ? prodUuid : id(seed, `menu:${item.menu_id}`);
    menuIdMap.set(item.menu_id, menuId);
    originalMenuUuidToNewId.set(prodUuid, menuId);
    return {
      id: menuId,
      tenantId: context.tenantId,
      categoryId: categoryIdMap.get(item.category_name) ?? fallbackCategoryId,
      name: item.name,
      description: item.description,
      price: item.price,
      imageStorageKey: item.image_storage_key ?? null,
      sortOrder: item.sort_order ?? index,
      isActive: item.is_active ?? true,
      isAvailable: item.is_available ?? true,
    };
  });

  const recipes = menu.map((item) => ({
    menuItemId: item.id,
    revision: 1,
    updatedBy: context.adminId,
    tenantId: context.tenantId,
  }));

  const recipeComponents = masterData.recipes.map((rcp) => {
    const compId = isDefaultSeed
      ? id('bb-recipe-comp', rcp.recipe_id)
      : id(seed, `recipe-comp:${rcp.recipe_id}`);
    const menuItemId = menuIdMap.get(rcp.menu_id);
    const ingredientId = ingredientIdMap.get(rcp.ingredient_id);
    if (!menuItemId || !ingredientId) {
      throw new Error(
        `Komponen resep ${rcp.recipe_id} mereferensikan menu ${rcp.menu_id} atau ingredient ${rcp.ingredient_id} yang tidak ada`,
      );
    }
    return {
      id: compId,
      tenantId: context.tenantId,
      menuItemId,
      ingredientId,
      quantity: Math.max(1, Math.round(rcp.quantity)),
    };
  });

  const optionGroupIdMap = new Map<string, string>();
  const optionGroups = (masterData.option_groups ?? []).map((group, index) => {
    const groupId = isDefaultSeed
      ? group.id
      : id(seed, `option-group:${group.id}`);
    optionGroupIdMap.set(group.id, groupId);
    const menuItemId =
      originalMenuUuidToNewId.get(group.menu_item_id) ?? group.menu_item_id;
    return {
      id: groupId,
      tenantId: context.tenantId,
      menuItemId,
      name: group.name,
      minSelections: group.min_selections,
      maxSelections: group.max_selections,
      sortOrder: group.sort_order ?? index,
      isActive: group.is_active ?? true,
    };
  });

  const optionChoiceIdMap = new Map<string, string>();
  const optionChoices = (masterData.option_choices ?? []).map(
    (choice, index) => {
      const choiceId = isDefaultSeed
        ? choice.id
        : id(seed, `option-choice:${choice.id}`);
      optionChoiceIdMap.set(choice.id, choiceId);
      const groupId = optionGroupIdMap.get(choice.group_id) ?? choice.group_id;
      return {
        id: choiceId,
        tenantId: context.tenantId,
        groupId,
        name: choice.name,
        priceDelta: Number(choice.price_delta),
        sortOrder: choice.sort_order ?? index,
        isActive: choice.is_active ?? true,
      };
    },
  );

  const recipeOptionAdjustments = (
    masterData.recipe_option_adjustments ?? []
  ).map((adj) => {
    const adjId = isDefaultSeed ? adj.id : id(seed, `recipe-adj:${adj.id}`);
    const optionChoiceId =
      optionChoiceIdMap.get(adj.option_choice_id) ?? adj.option_choice_id;
    const ingredientId =
      originalIngUuidToNewId.get(adj.ingredient_id) ?? adj.ingredient_id;
    return {
      id: adjId,
      tenantId: context.tenantId,
      optionChoiceId,
      ingredientId,
      quantityDelta: Number(adj.quantity_delta),
    };
  });

  const tables = masterData.tables.map((table, index) => {
    const tableId =
      isDefaultSeed && table.id ? table.id : id(seed, `table:${table.code}`);
    const token =
      isDefaultSeed && table.qr_token
        ? table.qr_token
        : qrToken(seed, `qr:${table.code}`);
    return {
      id: tableId,
      tenantId: context.tenantId,
      code: table.code,
      name: table.name,
      qrToken: token,
      sortOrder: table.sort_order ?? index,
      isActive: table.is_active ?? true,
    };
  });

  const purchaseId = isDefaultSeed
    ? id('bb-po', 'initial-stock-opening-balance')
    : id(seed, 'purchase:opening');
  const now = new Date('2026-11-20T00:00:00.000Z');
  const expiresOn = new Date('2027-11-20T00:00:00.000Z');

  const purchases = [
    {
      id: purchaseId,
      tenantId: context.tenantId,
      status: 'received',
      purchasedOn: '2026-11-20',
      supplierName: 'Supplier Utama Pasar Banyu Bening',
      referenceNumber: 'PO-BB-20261120-001',
      note: 'Stok awal pembukaan master data Banyu Bening',
      createdBy: context.adminId,
      receivedBy: context.adminId,
      receivedAt: now,
      recordedReceivedAt: now,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const purchaseItems: Array<{
    id: string;
    tenantId: string;
    purchaseId: string;
    ingredientId: string;
    ingredientNameSnapshot: string;
    baseUnitSnapshot: string;
    quantity: number;
    totalCost: number;
    expiresOn: Date;
    createdAt: Date;
  }> = [];

  const stockBatches: Array<{
    id: string;
    tenantId: string;
    ingredientId: string;
    purchaseItemId: string;
    originalQuantity: number;
    remainingQuantity: number;
    originalCost: number;
    remainingCost: number;
    expiresOn: Date;
    receivedAt: Date;
    createdAt: Date;
  }> = [];

  const stockLedgerEntries: Array<{
    id: string;
    tenantId: string;
    ingredientId: string;
    batchId: string;
    movementType: string;
    quantityDelta: number;
    costDelta: number;
    sourceType: string;
    sourceId: string;
    actorUserId: string;
    effectiveAt: Date;
    recordedAt: Date;
  }> = [];

  for (const ing of masterData.ingredients) {
    const ingId = ingredientIdMap.get(ing.ingredient_id);
    if (!ingId) continue;

    const poItemId = isDefaultSeed
      ? id('bb-po-item', ing.ingredient_id)
      : id(seed, `po-item:${ing.ingredient_id}`);
    const batchId = isDefaultSeed
      ? id('bb-batch', ing.ingredient_id)
      : id(seed, `batch:${ing.ingredient_id}`);
    const ledgerId = isDefaultSeed
      ? id('bb-ledger', ing.ingredient_id)
      : id(seed, `ledger:${ing.ingredient_id}`);

    const qty = ing.base_unit === 'piece' ? 1000 : 100000;
    const unitCost = ing.reference_unit_cost || 10;
    const totalCost = qty * unitCost;

    purchaseItems.push({
      id: poItemId,
      tenantId: context.tenantId,
      purchaseId,
      ingredientId: ingId,
      ingredientNameSnapshot: ing.name,
      baseUnitSnapshot: ing.base_unit,
      quantity: qty,
      totalCost,
      expiresOn,
      createdAt: now,
    });

    stockBatches.push({
      id: batchId,
      tenantId: context.tenantId,
      ingredientId: ingId,
      purchaseItemId: poItemId,
      originalQuantity: qty,
      remainingQuantity: qty,
      originalCost: totalCost,
      remainingCost: totalCost,
      expiresOn,
      receivedAt: now,
      createdAt: now,
    });

    stockLedgerEntries.push({
      id: ledgerId,
      tenantId: context.tenantId,
      ingredientId: ingId,
      batchId,
      movementType: 'purchase_received',
      quantityDelta: qty,
      costDelta: totalCost,
      sourceType: 'purchase',
      sourceId: purchaseId,
      actorUserId: context.adminId,
      effectiveAt: now,
      recordedAt: now,
    });
  }

  const taxRates = [
    {
      id: isDefaultSeed
        ? '8a9afbcd-2442-4417-9a66-338ddf1a458a'
        : id(seed, 'tax-rate:1100'),
      tenantId: context.tenantId,
      rateBps: 1100,
      effectiveFrom: new Date('2026-11-16T06:12:00.000Z'),
      cancelledAt: null,
      createdBy: context.ownerId,
      cancelledBy: null,
      createdAt: new Date('2026-11-16T06:11:28.015Z'),
    },
  ];

  const tenant = {
    id: context.tenantId,
    name: masterData.tenant?.name ?? 'Banyu Bening Resto',
    slug: masterData.tenant?.slug ?? 'banyu-bening',
    city: masterData.tenant?.city ?? 'Salatiga',
    timezone: masterData.tenant?.timezone ?? 'Asia/Jakarta',
    chatbotEnabled: masterData.tenant?.chatbot_enabled ?? true,
    chatbotKnowledge: masterData.tenant?.chatbot_knowledge ?? '',
  };
  // Info restoran untuk chatbot (kontrak-chatbot.md 3.4), sesuai contoh di backoffice.
  const weekday = [{ open: '10:00', close: '22:00' }];
  const weekend = [{ open: '09:00', close: '23:00' }];
  const restaurantInfo = {
    tenantId: context.tenantId,
    weeklyHours: JSON.stringify({
      mon: weekday,
      tue: weekday,
      wed: weekday,
      thu: weekday,
      fri: weekday,
      sat: weekend,
      sun: weekend,
    }),
    closures: '[]',
    wifiSsid: 'BanyuBening-Guest',
    wifiPassword: 'banyubening2026',
    wifiPasswordHidden: true,
    reservationAccepted: true,
    reservationContact: null,
    reservationNote:
      'Untuk keluarga atau rombongan lebih dari 10 orang lewat WhatsApp resto; nomornya tanyakan ke kasir.',
    halalStatus: 'yes',
    takeawayAvailable: true,
    outsideFoodAllowed: null,
    policyNote: 'Biaya kemasan bawa pulang dihitung kasir.',
    facilities: JSON.stringify(['parking', 'prayer_room', 'toilet']),
    facilityNote: 'Area makan indoor dan outdoor.',
    updatedBy: context.ownerId,
  };

  // Kurasi rekomendasi dirujuk lewat nama; nama yang tidak ada di katalog membatalkan seed.
  const draft = loadRecommendationDraft();
  const menuIdByName = new Map(menu.map((item) => [item.name, item.id]));
  const menuIdOf = (name: string) => {
    const menuId = menuIdByName.get(name);
    if (!menuId)
      throw new Error(`Draf rekomendasi merujuk menu tidak dikenal: ${name}`);
    return menuId;
  };
  const recommendationCategoryRoles = Object.entries(
    draft?.categoryRoles ?? {},
  ).map(([name, role]) => {
    const categoryId = categoryIdMap.get(name);
    if (!categoryId)
      throw new Error(
        `Draf rekomendasi merujuk kategori tidak dikenal: ${name}`,
      );
    return { tenantId: context.tenantId, categoryId, role };
  });
  const recommendationFeatured = (draft?.featured ?? []).map((name) => ({
    tenantId: context.tenantId,
    menuItemId: menuIdOf(name),
  }));
  const recommendationCompanions = Object.entries(
    draft?.companions ?? {},
  ).flatMap(([name, companions]) =>
    companions.map((companion, index) => ({
      tenantId: context.tenantId,
      menuItemId: menuIdOf(name),
      companionMenuItemId: menuIdOf(companion),
      position: index + 1,
    })),
  );

  return {
    tenant,
    restaurantInfo,
    categories,
    ingredients,
    menu,
    recipes,
    recipeComponents,
    optionGroups,
    optionChoices,
    recipeOptionAdjustments,
    tables,
    purchases,
    purchaseItems,
    stockBatches,
    stockLedgerEntries,
    taxRates,
    recommendationCategoryRoles,
    recommendationFeatured,
    recommendationCompanions,
  };
}

export type SeedDataset = ReturnType<typeof createSeedDataset>;
