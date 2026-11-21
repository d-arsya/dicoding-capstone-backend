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
    categoryId: id(seed, `category:${Number(category)}`),
    name: String(name),
    description: `${String(name)}`,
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
    qrToken: qrToken(seed, `qr:${index}`),
    sortOrder: index,
    isActive: true,
  }));
  return {
    categories,
    menu,
    optionGroups,
    optionChoices,
    tables,
  };
}
