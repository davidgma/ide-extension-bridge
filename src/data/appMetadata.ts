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
export const APP_VERSION = '1.68' as const;
export const APP_AUTHOR = 'David Ma' as const;
export const APP_COPYRIGHT_YEAR = '2026' as const;
export const APP_LICENSE_NAME = 'GNU GPLv3' as const;
export const APP_LICENSE_SPDX = 'GPL-3.0-or-later' as const;
export const APP_LICENSE_URL = 'https://www.gnu.org/licenses/gpl-3.0.en.html' as const;
export const APP_TARGET_HOST = 'ide.freshfood.rocks' as const;
export const APP_TARGET_URL = 'https://ide.freshfood.rocks' as const;
