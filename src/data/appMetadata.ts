/**
 * Centralized Application Identity & Version Metadata for FreshFood Rocks IDE.
 *
 * Single source of truth consumed by AboutModal and diagnostic displays so minor
 * version increments (+0.01) update cleanly in one place.
 *
 * Official Documentation:
 * - TypeScript Modules: https://www.typescriptlang.org/docs/handbook/2/modules.html
 */

export const APP_NAME = 'FreshFood Rocks IDE' as const;
export const APP_VERSION = '1.65' as const;
export const APP_TARGET_HOST = 'ide.freshfood.rocks' as const;
export const APP_TARGET_URL = 'https://ide.freshfood.rocks' as const;
