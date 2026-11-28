import { expect, test } from '@playwright/test';

const DEMO_EMAIL = process.env.E2E_OPERATOR_EMAIL;
const DEMO_PASSWORD = process.env.E2E_OPERATOR_PASSWORD;

test.describe('OrderFlow Stage A browser verification', () => {
  test('unauthenticated protected route redirects to sign-in with next param', async ({
    page,
  }) => {
    await page.goto('/orders/new');
    await expect(page).toHaveURL(/\/signin\?next=%2Forders%2Fnew/);
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  });

  test('invalid credentials show generic error', async ({ page }) => {
    await page.goto('/signin');
    await page.getByLabel('Email').fill('wrong@orderflow.local');
    await page.getByLabel('Password').fill('wrong-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.locator('.alert-danger')).toContainText(/invalid email or password/i);
  });

  test.describe('authenticated workbench & golden journey', () => {
    test.skip(
      !DEMO_EMAIL || !DEMO_PASSWORD,
      'Set E2E_OPERATOR_EMAIL and E2E_OPERATOR_PASSWORD to run authenticated E2E flow.',
    );

    test('golden journey, extraction race protection, timeout recovery, and copy fallback', async ({
      page,
      context,
    }) => {
      test.setTimeout(120_000);
      await page.goto('/signin?next=%2Forders%2Fnew');
      await page.getByLabel('Email').fill(DEMO_EMAIL!);
      await page.getByLabel('Password').fill(DEMO_PASSWORD!);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(/\/orders\/new/, { timeout: 15000 });

      // Check 320px layout reflow without horizontal overflow
      await page.setViewportSize({ width: 320, height: 720 });
      const overflow320 = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow320).toBe(false);
      await page.setViewportSize({ width: 1280, height: 800 });

      // 1. Timeout recovery keeps typed text
      await page.route('**/api/extract', async (route) => {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            error: {
              code: 'EXTRACTION_TIMEOUT',
              message: 'Order extraction timed out. Retry or fill fields manually.',
              requestId: 'req-timeout',
            },
          }),
        });
      });

      const instruction = page.getByLabel(/Dictate with Wispr Flow/i);
      await instruction.fill('Sharma Traders, two bottles of Coke 750');
      await page.getByRole('button', { name: 'Review order' }).click();
      await expect(page.locator('.alert-danger')).toContainText(/timed out/i);
      await expect(instruction).toHaveValue('Sharma Traders, two bottles of Coke 750');
      await page.unroute('**/api/extract');

      // 2. Race two extraction requests where older response resolves last; latest edit must survive
      let extractCall = 0;
      let releaseFirstAfterSecond!: () => void;
      const waitForSecond = new Promise<void>((resolve) => {
        releaseFirstAfterSecond = resolve;
      });
      await page.route('**/api/extract', async (route) => {
        extractCall += 1;
        const body = route.request().postDataJSON() as { text: string };
        if (extractCall === 1) {
          await waitForSecond;
          await new Promise((r) => setTimeout(r, 300));
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              requestId: 'race-1',
              anchorDate: '2026-11-28',
              draft: {
                unsupported: false,
                customerResolution: null,
                lines: [
                  {
                    clientLineId: 'old-1',
                    originalMention: 'old item',
                    productText: 'old item',
                    variantText: null,
                    quantityText: '9',
                    unitText: 'packs',
                    productId: null,
                    sku: null,
                    name: 'STALE OLD ITEM',
                    variantLabel: null,
                    sellUnit: 'pack',
                    unitPricePaise: null,
                    onHand: null,
                    quantity: 9,
                    candidates: [],
                    issues: [{ code: 'UNKNOWN_PRODUCT', message: 'Choose a product.' }],
                  },
                ],
                deliveryDate: null,
                deliveryDateText: null,
                deliveryTimeText: null,
                deliveryAddress: null,
                notes: null,
                discountRequest: 'none',
                basketIssues: [],
              },
            }),
          });
        } else {
          // Let second request hit real server or fulfill cleanly
          expect(body.text).toContain('neem sabun');
          await route.continue();
        }
      });

      await instruction.fill('old item');
      await page.getByRole('button', { name: 'Review order' }).click();
      await instruction.fill(
        'Sharma Traders, two bottles of Coke 750 and three packs of neem sabun. Usual discount. Deliver tomorrow before ten AM.',
      );
      await page.getByRole('button', { name: 'Review order' }).click();

      // Wait for call 2 to resolve, then release call 1 so older response arrives last
      await expect(page.getByText('Choose a variant', { exact: true })).toBeVisible({
        timeout: 25000,
      });
      releaseFirstAfterSecond();
      await page.waitForTimeout(600);
      await expect(page.getByText('STALE OLD ITEM')).toHaveCount(0);

      // Confirm button must be disabled while Coke 750 is ambiguous
      await expect(page.getByRole('button', { name: 'Confirm order' })).toBeDisabled({
        timeout: 15000,
      });

      // Select Classic Cola 750 ml radio
      await page.getByRole('radio', { name: /Classic Cola 750 ml/i }).click();
      await expect(page.getByText('₹161.50', { exact: true })).toBeVisible({ timeout: 25000 });

      const confirmBtn = page.getByRole('button', { name: 'Confirm order' });
      await expect(confirmBtn).toBeEnabled({ timeout: 15000 });
      await confirmBtn.click();

      await expect(page).toHaveURL(/\/orders\/[0-9a-f-]+\?confirmed=1/, { timeout: 25000 });
      await expect(page.getByText('Order confirmed')).toBeVisible({ timeout: 15000 });

      // Reload saved order
      await page.reload();
      await expect(page.getByText('₹161.50', { exact: true })).toBeVisible({ timeout: 20000 });

      // Deny clipboard permission and test fallback selectable textarea
      await context.clearPermissions();
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: () => Promise.reject(new Error('Denied')) },
          configurable: true,
        });
      });
      await page.getByRole('button', { name: 'Copy confirmation' }).click();
      await expect(page.getByLabel('Customer confirmation draft')).toContainText(
        /Sharma Traders, order .* is confirmed: 2 bottles Classic Cola 750 ml and 3 packs Neem Soap 100 g\. Total ₹161\.50 after ₹8\.50 discount\./,
      );
    });
  });
});
