export const PRODUCTION_SCHEMA_CONTRACT = "production-0024" as const;

export function isProductionSchemaContract(value: string | undefined): boolean {
  return value === PRODUCTION_SCHEMA_CONTRACT;
}
