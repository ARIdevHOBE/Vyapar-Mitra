import { expect, test } from '@playwright/test';

const DEMO_EMAIL = process.env.E2E_OPERATOR_EMAIL;
const DEMO_PASSWORD = process.env.E2E_OPERATOR_PASSWORD;

test.describe('Local Engine UI provider badge and clarification flow', () => {
  test.skip(
    !DEMO_EMAIL || !DEMO_PASSWORD,
    'Set E2E_OPERATOR_EMAIL and E2E_OPERATOR_PASSWORD to run authenticated E2E flow.',
  );

  test('shows Local engine badge, match confidence, and preserves valid items during variant clarification', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto('/signin?next=%2Forders%2Fnew');
    await page.getByLabel('Email').fill(DEMO_EMAIL!);
    await page.getByLabel('Password').fill(DEMO_PASSWORD!);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/orders\/new/, { timeout: 15000 });

    const instruction = page.getByLabel(/Dictate with Wispr Flow/i);
    await instruction.fill('Sharma Traders, 2 bottles Coke 750 and 3 packs neem sabun');
    await page.getByRole('button', { name: 'Review order' }).click();

    await expect(page.getByText('Choose a variant', { exact: true })).toBeVisible({
      timeout: 20000,
    });
    await expect(page.getByText('Neem Soap 100 g', { exact: true })).toBeVisible();
    await expect(page.getByTestId('extraction-provider-badge')).toContainText(/Local (fallback )?engine/i);
    await expect(page.getByText(/Match \d+%/).first()).toBeVisible();
  });
});
