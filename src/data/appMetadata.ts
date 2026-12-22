/**
 * Centralized Application Identity & Version Metadata for Monarch IDE.
 *
 * Single source of truth consumed by AboutModal and diagnostic displays so minor
 * version increments (+0.01) update cleanly in one place.
 *
 * Official Documentation:
 * - TypeScript Modules: https://www.typescriptlang.org/docs/handbook/2/modules.html
 */

export const APP_NAME = 'Monarch IDE' as const;
export const APP_VERSION = '1.64' as const;
export const APP_TARGET_HOST = 'ide.freshfood.rocks' as const;
export const APP_TARGET_URL = 'https://ide.freshfood.rocks' as const;
