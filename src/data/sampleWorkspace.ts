/**
 * Default Standalone Demo Workspace for Monarch IDE.
 * Loaded only on explicit user action ("Load Sample Workspace") when running without an active
 * Clockie H2 extension connection. Separated from FileSystemService to keep domain utilities lean.
 *
 * Official Documentation:
 * - TypeScript Modules: https://www.typescriptlang.org/docs/handbook/2/modules.html
 * - SVG Elements (MDN): https://developer.mozilla.org/en-US/docs/Web/SVG
 */

import { CloudFile } from '../types/ide';

export const INITIAL_CLOUD_FILES: CloudFile[] = [
  {
    id: 'file-readme',
    name: 'README.md',
    path: 'README.md',
    cloudProvider: 'Standalone',
    mimeType: 'text/markdown',
    contentLoaded: true,
    lastModified: '2026-12-16 08:00',
    content: `# FreshFood Rocks IDE

Welcome to **FreshFood Rocks IDE**, deployed at [ide.freshfood.rocks](https://ide.freshfood.rocks).

This single-page cloud engineering environment connects to Chrome extensions implementing the **Clockie H2 Bridge Protocol v1.7 (\`H2_CLOUD_BRIDGE\`)**, using clean URLs with per-tab \`sessionStorage\` session binding.

---

### Key Capabilities
- **Monaco & Monarch Engine**: Rich syntax highlighting, custom token lexers, multi-theme engine, and minimap.
- **H2 Bridge Protocol v1.7 (\`H2_CLOUD_BRIDGE\`)**:
  - **Multi-Version Negotiation & Prerender-Safe Startup (\`H2_CONNECT_REQ\`)**: Clean URLs with no hash/query session parameters, full drive-root \`launchedScope\` cold-launch paths, MV3 session persistence across service worker restarts & tab swaps, and automatic direct-mode \`SESSION_EXPIRED\` recovery.
  - **Drive Root & Multi-Drive Switching**: Switch between connected drives (\`pcloud\`, \`gdrive\`, \`dropbox\`, \`local\`, \`all\`) or step out to \`driveRoot: true\` at any time.
  - **Real-Time Observation & Optimistic Concurrency**: Live \`H2_FILE_CHANGED_EVENT\` / \`H2_FOLDER_CHANGED_EVENT\` push updates with echo suppression and \`expectedRevision\` clash protection.
  - **Lazy Depth, Stat & Binary Base64**: Incremental folder expansion (\`H2_LIST_FOLDER_REQ\`), lightweight \`H2_STAT_FILE_REQ\`, and 32 MB guarded binary Base64 transfer (\`H2_READ_FILE_REQ\`).
- **Multi-File Workspace**: Interactive tree hierarchy including empty folders, nested file creation, workspace search, and live Markdown/media viewing.
- **Automated CI/CD**: GitHub Actions workflow (\`.github/workflows/deploy.yml\`) deploying to \`ide.freshfood.rocks\`.

---

### Keyboard Shortcuts
| Shortcut | Action |
| :--- | :--- |
| \`Alt + N T\` / \`Alt + N M\` | New Text / Markdown file |
| \`Alt + T C\` / \`Alt + T U\` | Close tab / Undo close tab |
| \`Alt + S\` (\`Ctrl + S\`) | Save current file via \`H2_SAVE_FILE_REQ\` |
| \`Alt + Down\` / \`Alt + Up\` | Next tab / Previous tab |
| \`Ctrl + Shift + Down / Up\` | Move line down / up in editor |
| \`Alt + G\` / \`Alt + G G\` | Open Go menu / Go to line |
| \`Alt + O O\` / \`Ctrl + P\` | Open cloud file / Quick Open |
| \`Ctrl + Shift + F\` | Global Workspace Search |
| \`Ctrl + B\` | Toggle File Explorer Sidebar |
| \`Alt + V S\` / \`Alt + V C\` | System shortcuts / Custom shortcuts |
`,
  },
  {
    id: 'file-engine-ts',
    name: 'freshfood-engine.ts',
    path: 'src/api/freshfood-engine.ts',
    cloudProvider: 'Standalone',
    mimeType: 'text/typescript',
    contentLoaded: true,
    lastModified: '2026-12-16 08:00',
    content: `/**
 * FreshFood Rocks - Cloud Stream Engine
 * Handles real-time telemetry, cache validation, and data pipelines.
 */

export interface FoodItem {
  id: string;
  name: string;
  category: 'produce' | 'dairy' | 'bakery' | 'beverages';
  freshnessScore: number; // 0 - 100
  harvestDate: string;
  origin: string;
  isOrganic: boolean;
}

export class FreshFoodCloudEngine {
  private readonly provider: string;
  private readonly endpoint: string;

  constructor(provider = 'cloud', endpoint = 'https://ide.freshfood.rocks/api/v1') {
    this.provider = provider;
    this.endpoint = endpoint;
  }

  public evaluateFreshness(item: FoodItem, ambientTempCelsius: number): number {
    const elapsedDays = (Date.now() - new Date(item.harvestDate).getTime()) / (1000 * 60 * 60 * 24);
    const degradationFactor = ambientTempCelsius > 20 ? 1.4 : 0.85;
    const computedScore = Math.max(0, item.freshnessScore - (elapsedDays * 2.5 * degradationFactor));

    return Math.round(computedScore * 10) / 10;
  }

  public async syncWithCloud(items: FoodItem[]): Promise<{ success: boolean; syncedCount: number }> {
    console.log(\`[FreshFoodEngine] Syncing \${items.length} records to \${this.endpoint} via \${this.provider}...\`);
    return {
      success: true,
      syncedCount: items.length,
    };
  }
}
`,
  },
  {
    id: 'file-config-json',
    name: 'settings.json',
    path: 'config/settings.json',
    cloudProvider: 'Standalone',
    mimeType: 'application/json',
    contentLoaded: true,
    lastModified: '2026-12-16 08:00',
    content: `{
  "workspace": "FreshFood Rocks Studio",
  "domain": "ide.freshfood.rocks",
  "editor": {
    "tabSize": 2,
    "minimap": true,
    "wordWrap": "on",
    "fontFamily": "Fira Code, Consolas, monospace",
    "fontSize": 14,
    "cursorBlinking": "smooth"
  },
  "extensionBridge": {
    "protocol": "H2_CLOUD_BRIDGE",
    "protocolVersion": "1.7",
    "supportedVersions": ["1.7"]
  }
}
`,
  },
  {
    id: 'file-python',
    name: 'predict.py',
    path: 'models/predict.py',
    cloudProvider: 'Standalone',
    mimeType: 'text/x-python',
    contentLoaded: true,
    lastModified: '2026-12-16 08:00',
    content: `"""
FreshFood Rocks - Freshness Index AI Regression Model
Predicts shelf-life duration based on spectral and sensor telemetry.
"""

import math
from dataclasses import dataclass

@dataclass
class TelemetryReading:
    batch_id: str
    ethylene_ppm: float
    humidity_percent: float
    temperature_celsius: float

def compute_shelf_life_days(reading: TelemetryReading) -> float:
    base_shelf_life = 14.0
    temp_penalty = max(0.0, (reading.temperature_celsius - 4.0) * 0.85)
    ethylene_acceleration = math.log1p(reading.ethylene_ppm * 3.2)
    humidity_correction = 1.0 - abs(reading.humidity_percent - 85.0) * 0.015

    estimated_days = (base_shelf_life - temp_penalty - ethylene_acceleration) * humidity_correction
    return round(max(0.5, estimated_days), 2)

if __name__ == "__main__":
    test_reading = TelemetryReading(
        batch_id="BATCH-2026-ORANGE-09",
        ethylene_ppm=0.15,
        humidity_percent=88.5,
        temperature_celsius=6.2
    )
    predicted = compute_shelf_life_days(test_reading)
    print(f"Predicted Remaining Shelf Life: {predicted} days")
`,
  },
  {
    id: 'file-logo-svg',
    name: 'freshfood-logo.svg',
    path: 'assets/freshfood-logo.svg',
    cloudProvider: 'Standalone',
    mimeType: 'image/svg+xml',
    contentLoaded: true,
    lastModified: '2026-12-16 08:00',
    content: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 120" width="100%" height="100%">
  <defs>
    <linearGradient id="leafGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#34d399" />
      <stop offset="100%" stop-color="#059669" />
    </linearGradient>
    <linearGradient id="monarchGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38bdf8" />
      <stop offset="100%" stop-color="#2563eb" />
    </linearGradient>
  </defs>

  <rect width="400" height="120" rx="16" fill="#18181b" stroke="#27272a" stroke-width="2"/>

  <g transform="translate(24, 24)">
    <circle cx="36" cy="36" r="34" fill="#064e3b" opacity="0.6"/>
    <path d="M 36 12 C 54 12, 60 30, 60 48 C 60 60, 48 60, 36 60 C 24 60, 12 60, 12 48 C 12 30, 18 12, 36 12 Z" fill="url(#leafGrad)"/>
    <path d="M 36 18 L 36 54" stroke="#ecfdf5" stroke-width="3" stroke-linecap="round"/>
    <path d="M 36 30 L 46 22" stroke="#ecfdf5" stroke-width="2.5" stroke-linecap="round"/>
    <path d="M 36 40 L 26 32" stroke="#ecfdf5" stroke-width="2.5" stroke-linecap="round"/>
  </g>

  <text x="115" y="52" font-family="Inter, sans-serif" font-weight="800" font-size="28" fill="#ffffff" letter-spacing="-0.5">
    FreshFood<tspan fill="#34d399">.rocks</tspan>
  </text>
  <text x="116" y="78" font-family="Fira Code, monospace" font-weight="600" font-size="13" fill="url(#monarchGrad)" letter-spacing="1.5">
    FreshFood Rocks IDE
  </text>

  <rect x="116" y="90" width="8" height="8" rx="4" fill="#10b981"/>
  <text x="130" y="98" font-family="Inter, sans-serif" font-size="10" fill="#9ca3af">
    ide.freshfood.rocks
  </text>
</svg>
`,
  },
];
