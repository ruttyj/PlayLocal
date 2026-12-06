// Tap helpers shared by the game drivers: finding a card or a glowing place on a table.
import { expect } from '@playwright/test';

/**
 * A glowing place: an element for `zoneId` that is itself targetable (a bank, a discard pile)
 * or holds the targetable control (a build pile's slot).
 */
export function targetIn(page, zoneId) {
    const zone = `[data-zone-id="${zoneId}"]`;
    return page.locator(`${zone}[data-targetable], ${zone} [data-targetable]`).first();
}

/**
 * The card at `index` of a hand drawn by ui-kit's fan (one .pk-hand__slot per card, in hand
 * order). Hand cards carry no card id in the DOM, so the index in the view's hand list stands in
 * for it; the slot count is checked first so a hand still animating can't shift the index.
 */
export async function handCard(page, handZoneId, index, handSize) {
    const slots = page.locator(`[data-zone-id="${handZoneId}"] .pk-hand__slot`);
    await expect(slots).toHaveCount(handSize);
    return slots.nth(index).locator('button.pk-card');
}

/**
 * Taps a card and checks the table took it as the selection. tapOptions go to Playwright's tap
 * (a position for a card partly covered by the next one in a fan).
 */
export async function selectCard(card, tapOptions = {}) {
    await card.tap(tapOptions);
    await expect(card).toHaveAttribute('aria-pressed', 'true');
}
