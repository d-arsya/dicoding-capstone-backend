import { DataSource, type DataSourceOptions } from 'typeorm';
import { CreateAuthTables20261110120000 } from '../../src/database/migrations/20261110120000-CreateAuthTables.js';
import { CreateRestaurantMasterData20261110150000 } from '../../src/database/migrations/20261110150000-CreateRestaurantMasterData.js';
import { CreateCustomerOrdering20261111120000 } from '../../src/database/migrations/20261111120000-CreateCustomerOrdering.js';
import { CreateInventoryAndBom20261111140000 } from '../../src/database/migrations/20261111140000-CreateInventoryAndBom.js';
import { CreatePaymentAndPos20261112100000 } from '../../src/database/migrations/20261112100000-CreatePaymentAndPos.js';
import { CreateSaasTenantFoundation20261113120000 } from '../../src/database/migrations/20261113120000-CreateSaasTenantFoundation.js';
import { AddPlatformTenantManagementIndexes20261113150000 } from '../../src/database/migrations/20261113150000-AddPlatformTenantManagementIndexes.js';
import { AddTenantChatbotSettings20261116120000 } from '../../src/database/migrations/20261116120000-AddTenantChatbotSettings.js';
import { CreateCashierOperations20261116130000 } from '../../src/database/migrations/20261116130000-CreateCashierOperations.js';
import { AllowShiftIdempotencyRecords20261116150000 } from '../../src/database/migrations/20261116150000-AllowShiftIdempotencyRecords.js';
import { CreateStockOpname20261117100000 } from '../../src/database/migrations/20261117100000-CreateStockOpname.js';
import { AddReportingIndexes20261118100000 } from '../../src/database/migrations/20261118100000-AddReportingIndexes.js';
import { CreateRestaurantInfo20261124100000 } from '../../src/database/migrations/20261124100000-CreateRestaurantInfo.js';
import { AddOrderChatSession20261125100000 } from '../../src/database/migrations/20261125100000-AddOrderChatSession.js';
import { CreateCustomerReviews20261126100000 } from '../../src/database/migrations/20261126100000-CreateCustomerReviews.js';
import { AddTenantMidtransAndPayouts20261127100000 } from '../../src/database/migrations/20261127100000-AddTenantMidtransAndPayouts.js';
import { AllowCustomerQrisPendingPayment20261127133000 } from '../../src/database/migrations/20261127133000-AllowCustomerQrisPendingPayment.js';
import { AddPaymentMdrSnapshots20261127150000 } from '../../src/database/migrations/20261127150000-AddPaymentMdrSnapshots.js';
import { CreateChatComplaints20261201100000 } from '../../src/database/migrations/20261201100000-CreateChatComplaints.js';
import { CreateRecommendationSettings20261202100000 } from '../../src/database/migrations/20261202100000-CreateRecommendationSettings.js';
import { CreateRecommendationTracking20261202110000 } from '../../src/database/migrations/20261202110000-CreateRecommendationTracking.js';

export const authMigrations = [CreateAuthTables20261110120000];
export const masterDataMigrations = [
  ...authMigrations,
  CreateRestaurantMasterData20261110150000,
];
export const customerOrderingMigrations = [
  ...masterDataMigrations,
  CreateCustomerOrdering20261111120000,
];
export const inventoryMigrations = [
  ...customerOrderingMigrations,
  CreateInventoryAndBom20261111140000,
];
export const paymentMigrations = [
  ...inventoryMigrations,
  CreatePaymentAndPos20261112100000,
];
export const saasMigrations = [
  ...paymentMigrations,
  CreateSaasTenantFoundation20261113120000,
  AddPlatformTenantManagementIndexes20261113150000,
];
export const chatbotMigrations = [
  ...saasMigrations,
  AddTenantChatbotSettings20261116120000,
];
export const cashierOperationsMigrations = [
  ...chatbotMigrations,
  CreateCashierOperations20261116130000,
  AllowShiftIdempotencyRecords20261116150000,
];
export const stockOpnameMigrations = [
  ...cashierOperationsMigrations,
  CreateStockOpname20261117100000,
];
export const reportingMigrations = [
  ...stockOpnameMigrations,
  AddReportingIndexes20261118100000,
];
export const restaurantInfoMigrations = [
  ...reportingMigrations,
  CreateRestaurantInfo20261124100000,
];
export const orderChatSessionMigrations = [
  ...restaurantInfoMigrations,
  AddOrderChatSession20261125100000,
];
export const midtransMigrations = [
  ...orderChatSessionMigrations,
  CreateCustomerReviews20261126100000,
  AddTenantMidtransAndPayouts20261127100000,
  AllowCustomerQrisPendingPayment20261127133000,
  AddPaymentMdrSnapshots20261127150000,
];
export const chatComplaintsMigrations = [
  ...midtransMigrations,
  CreateChatComplaints20261201100000,
];
export const recommendationMigrations = [
  ...chatComplaintsMigrations,
  CreateRecommendationSettings20261202100000,
];
export const recommendationTrackingMigrations = [
  ...recommendationMigrations,
  CreateRecommendationTracking20261202110000,
];

export async function createMigrationTestDataSource(
  url: string,
  migrations: NonNullable<DataSourceOptions['migrations']>,
  entities: NonNullable<DataSourceOptions['entities']> = [],
) {
  const dataSource = new DataSource({
    type: 'postgres',
    url,
    migrations,
    entities,
    synchronize: false,
    migrationsRun: false,
  });
  await dataSource.initialize();
  await dataSource.query('DROP SCHEMA public CASCADE');
  await dataSource.query('CREATE SCHEMA public');
  return dataSource;
}
