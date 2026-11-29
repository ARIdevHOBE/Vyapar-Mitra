import { expect, test } from '@playwright/test';

const DEMO_EMAIL = process.env.E2E_OPERATOR_EMAIL;
const DEMO_PASSWORD = process.env.E2E_OPERATOR_PASSWORD;

test.describe('Expanded Kirana catalogue & dynamic customer creation', () => {
  test.skip(
    !DEMO_EMAIL || !DEMO_PASSWORD,
    'Set E2E_OPERATOR_EMAIL and E2E_OPERATOR_PASSWORD to run authenticated E2E flow.',
  );

  test('detects unfamiliar customer, prevents duplicates, persists new customer, preserves draft, and confirms Kirana order', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto('/signin?next=%2Forders%2Fnew');
    await page.getByLabel('Email').fill(DEMO_EMAIL!);
    await page.getByLabel('Password').fill(DEMO_PASSWORD!);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/orders\/new/, { timeout: 15000 });

    const uniqueAlpha = Array.from(Date.now().toString().slice(-6), (d) =>
      String.fromCharCode(65 + Number(d)),
    ).join('');
    const newShopName = `Shop${uniqueAlpha} Supermart`;

    // 1. Enter spoken/dictated order with unfamiliar customer + expanded Kirana Hinglish aliases
    const instruction = page.getByLabel(/Dictate with Wispr Flow/i);
    await instruction.fill(
      `${newShopName}, 2 packs maggi and 3 packs haldi`,
    );
    await page.getByRole('button', { name: 'Review order' }).click();

    // 2. Verify Kirana items are resolved and preserved while Add New Customer is offered
    await expect(page.getByText('Masala Instant Noodles 280 g', { exact: true })).toBeVisible({
      timeout: 20000,
    });
    await expect(page.getByText('Turmeric Powder 200 g', { exact: true })).toBeVisible();
    const addCustomerBtn = page.getByRole('button', { name: 'Add New Customer' });
    await expect(addCustomerBtn).toBeVisible();
    await expect(page.getByRole('button', { name: 'Confirm order' })).toBeDisabled();

    // 3. Open Add New Customer form and verify extracted name is auto-populated & required fields have red *
    await addCustomerBtn.click();
    const nameInput = page.getByLabel(/Customer name/i);
    await expect(nameInput).toHaveValue(newShopName);
    await expect(page.locator('label[for="new-customer-name"] .required-star')).toBeVisible();
    await expect(page.locator('label[for="new-customer-locality"] .required-star')).toBeVisible();

    // 4a. Test exact duplicate prevention against an existing seeded customer (Sharma Traders / Park Road)
    await nameInput.fill('Sharma Traders');
    await page.getByLabel(/Locality \/ market/i).fill('Park Road');
    await page.getByRole('button', { name: 'Save customer' }).click();
    await expect(page.locator('.alert-danger')).toContainText(/already exists/i, {
      timeout: 10000,
    });

    // 4b. Test potential duplicate check (similar name in different locality)
    await nameInput.fill('Sharma Trader');
    await page.getByLabel(/Locality \/ market/i).fill('Vijay Nagar');
    await page.getByRole('button', { name: 'Save customer' }).click();
    await expect(
      page.getByRole('region', { name: 'Potential duplicate customers' }),
    ).toBeVisible({ timeout: 10000 });

    // 5. Set a pre-existing delivery address, then fill valid new customer details and save
    await page.locator('#delivery-address-input').fill('Old Address Override Check');
    await nameInput.fill(newShopName);
    await page.getByLabel(/Locality \/ market/i).fill('Indrapuri');
    await page.getByLabel(/Default delivery address/i).fill('Shop 11, Indrapuri');
    await page.getByLabel(/Usual discount %/i).fill('2.5');
    await page.getByRole('button', { name: 'Save customer' }).click();
    const confirmDupBtn = page.getByRole('button', { name: 'Confirm & create new customer' });
    if (await confirmDupBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await confirmDupBtn.click();
    }

    // 6. Newly created customer and their given delivery address are auto-selected, and existing order lines are preserved
    await expect(page.getByText(newShopName, { exact: true })).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#delivery-address-input')).toHaveValue('Shop 11, Indrapuri');
    await expect(page.getByText('Masala Instant Noodles 280 g', { exact: true })).toBeVisible();
    await expect(page.getByText('Turmeric Powder 200 g', { exact: true })).toBeVisible();

    // 2 * ₹56.00 + 3 * ₹65.00 = ₹112.00 + ₹195.00 = ₹307.00
    await expect(page.getByText('₹307.00', { exact: true }).last()).toBeVisible({ timeout: 15000 });

    const confirmBtn = page.getByRole('button', { name: 'Confirm order' });
    await expect(confirmBtn).toBeEnabled({ timeout: 15000 });
    await confirmBtn.click();

    await expect(page).toHaveURL(/\/orders\/[0-9a-f-]+\?confirmed=1/, { timeout: 25000 });
    await expect(page.getByText('Order confirmed')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(newShopName)).toBeVisible();

    // 7. Verify new customer appears in Customers directory
    await page.goto('/customers');
    await page.getByPlaceholder(/Search by customer name or locality/i).fill(newShopName);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page.getByText(newShopName)).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Indrapuri').first()).toBeVisible();
  });

  test('auto-converts exact units, resolves incompatible package sizes manually and via voice correction, and confirms order', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto('/signin?next=%2Forders%2Fnew');
    await page.getByLabel('Email').fill(DEMO_EMAIL!);
    await page.getByLabel('Password').fill(DEMO_PASSWORD!);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/orders\/new/, { timeout: 15000 });

    // Order with exact conversions (3 kg dal -> 3 packs, 400 g haldi -> 2 packs, 2 litres mustard oil -> 2 bottles)
    // AND an incompatible package size (3 kg chawal vs Basmati Rice 5 kg bag)
    const instruction = page.getByLabel(/Dictate with Wispr Flow/i);
    await instruction.fill(
      'Sharma Traders, 3 kg toor dal, 400 g haldi, 2 litres mustard oil and 3 kg chawal',
    );
    await page.getByRole('button', { name: 'Review order' }).click();

    await expect(page.getByText('Toor Dal 1 kg', { exact: true })).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('Turmeric Powder 200 g', { exact: true })).toBeVisible();
    await expect(page.getByText('Mustard Oil 1 L', { exact: true })).toBeVisible();
    await expect(page.getByText('Basmati Rice 5 kg', { exact: true })).toBeVisible();

    // Auto-converted quantities
    await expect(page.getByLabel(/Quantity for Toor Dal 1 kg/i)).toHaveValue('3');
    await expect(page.getByLabel(/Quantity for Turmeric Powder 200 g/i)).toHaveValue('2');
    await expect(page.getByLabel(/Quantity for Mustard Oil 1 L/i)).toHaveValue('2');

    // Incompatible unit shown ONCE (no duplicate) for Basmati Rice 5 kg, Confirm disabled
    const riceCard = page.locator('#line-row-3');
    await expect(riceCard.locator('.alert-warning')).toHaveCount(1);
    await expect(riceCard).toContainText(/sold in 5 kg bags/i);
    await expect(page.getByRole('button', { name: 'Confirm order' })).toBeDisabled();

    // Resolve via direct 1-click suggestion "Use 1 bag (5 kg)"
    await riceCard.getByRole('button', { name: /Use 1 bag \(5 kg\)/i }).click();
    await expect(riceCard.locator('.alert-warning')).toHaveCount(0);
    await expect(page.getByLabel(/Quantity for Basmati Rice 5 kg/i)).toHaveValue('1');

    // Also test Voice correction on Basmati Rice ("10 kg" -> 2 bags)
    await riceCard.getByRole('button', { name: 'Voice correction' }).click();
    await riceCard.getByLabel(/Correction for Basmati Rice 5 kg/i).fill('10 kg');
    await riceCard.getByRole('button', { name: 'Apply correction' }).click();
    await expect(page.getByLabel(/Quantity for Basmati Rice 5 kg/i)).toHaveValue('2', {
      timeout: 15000,
    });

    // Total: 3*165 + 2*65 + 2*175 + 2*480 = 495 + 130 + 350 + 960 = ₹1,935.00
    await expect(page.getByText('₹1,935.00', { exact: true }).last()).toBeVisible({
      timeout: 15000,
    });

    const confirmBtn = page.getByRole('button', { name: 'Confirm order' });
    await expect(confirmBtn).toBeEnabled({ timeout: 15000 });
    await confirmBtn.click();

    await expect(page).toHaveURL(/\/orders\/[0-9a-f-]+\?confirmed=1/, { timeout: 25000 });
    await expect(page.getByText('Order confirmed')).toBeVisible({ timeout: 15000 });
  });
});
