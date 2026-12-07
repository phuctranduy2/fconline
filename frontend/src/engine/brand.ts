/*
 * Copyright (c) 2026 Christopher Guindon
 *
 * This program and the accompanying materials are made available
 * under the terms of the Eclipse Public License 2.0,
 * which is available at https://www.eclipse.org/legal/epl-2.0/.
 *
 * SPDX-License-Identifier: EPL-2.0
 */

/**
 * The game's identity, in one place. Nothing else in the code should spell out the name:
 * the UI, the stadium boards, file names of exports and the default HTML metadata (through vite.config.ts
 * and src/siteMeta.ts) all read it from here. Where a particular site is hosted is not part of the brand:
 * hosts set it with the SITE_URL build variable or by replacing the page's metadata block.
 * Renaming the game means editing this file, `package.json`, the logo assets and the
 * docs — not hunting through the source.
 *
 * Deliberately **not** derived from the brand: saved-data keys (src/game/storage.ts) and achievement ids.
 * They must survive a rename, or players would lose their settings and progress.
 *
 * Plain constants only (no browser or Vite globals), because vite.config.ts imports this file in Node.
 */
export const BRAND = {
  name: 'FC Ron Online',
  logoLines: ['FC Ron', 'Online'] as const,
  tagline: 'FC Online Web 3D Football',
  description: '3D 11v11 Football powered by Open Clutch XI + FC Ron Online.',
  maintainer: 'FC Ron Online',
  maintainerUrl: 'https://github.com/phuctranduy2',
  contact: '',
  filePrefix: 'fc-ron-online',
  tournamentName: 'Champions Club Cup',
  boardText: 'FC RON ONLINE',
} as const;
