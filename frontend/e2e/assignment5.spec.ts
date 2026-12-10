import { test, expect, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { randomUUID, randomBytes } from 'node:crypto';
const password = process.env.E2E_ADMIN_PASSWORD ?? process.env.BOOTSTRAP_ADMIN_PASSWORD;
const admin = process.env.E2E_ADMIN_EMAIL || process.env.BOOTSTRAP_ADMIN_EMAIL || 'admin@finops.example';
if (!password?.trim()) {
    throw new Error(
        'E2E_ADMIN_PASSWORD or BOOTSTRAP_ADMIN_PASSWORD is missing. ' +
        'Configure the current administrator password.'
    );
}
async function login(
    page: Page,
    email: string,
    accountPassword: string
) {
    await page.goto('/');

    await page.getByLabel('Email', {
        exact: true
    }).fill(email);

    await page.getByLabel('Password', {
        exact: true
    }).fill(accountPassword);

    await page.getByLabel('Authentication mode')
        .selectOption('session');

    const pending = page.waitForResponse(response =>
        new URL(response.url()).pathname ===
        '/api/auth/session/login' &&
        response.request().method() === 'POST'
    );

    await page.getByRole('button', {
        name: 'Sign in',
        exact: true
    }).click();

    const response = await pending;

    expect(
        response.status(),
        'Browser session authentication failed'
    ).toBe(200);

    await expect(
        page.getByRole('button', {
            name: 'Sign out'
        })
    ).toBeVisible();
}
test('capture required screens - Assignment 5 integration and reports', async ({ page, request }) => {
    test.setTimeout(120000);
    await mkdir('screenshots', { recursive: true });
    const capture = async (name: string) => { await page.screenshot({ path: `screenshots/a5-${name}.png`, fullPage: true, animations: 'disabled' }); };
    const loginResponse = await request.post(
        '/api/auth/jwt/login',
        {
            data: {
                email: admin,
                password
            }
        }
    );

    const loginBody = await loginResponse
        .json()
        .catch(() => ({}));

    if (loginResponse.status() === 202) {
        throw new Error(
            'Administrator requires 2FA. ' +
            'Use a dedicated administrator in an isolated test deployment.'
        );
    }

    const errorCode =
        loginBody.error?.code ||
        loginBody.code ||
        'UNKNOWN_ERROR';

    expect(
        loginResponse.status(),
        `JWT authentication failed: ${errorCode}`
    ).toBe(200);

    const { accessToken } = loginBody;

    expect(
        typeof accessToken === 'string' &&
        accessToken.length > 0,
        'JWT access token was not returned'
    ).toBeTruthy();
    const manager = `a5-manager-${randomUUID()}@example.com`;
    const managerPassword = randomBytes(24).toString('hex');

    const managerResponse = await request.post('/api/users', {
        headers: {
            Authorization: `Bearer ${accessToken}`
        },
        data: {
            email: manager,
            firstName: 'Assignment',
            lastName: 'Manager',
            roles: ['Manager'],
            password: managerPassword
        }
    });

    expect(
        managerResponse.status(),
        'Failed to create temporary Manager account'
    ).toBe(201);
    await login(page, admin, password!);
    await page.getByRole('button', { name: 'Integration Management', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Integration Overview' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Integration activity' })).toBeVisible();
    await capture('02-integration-overview');
    await page.getByRole('button', { name: 'Service Configuration', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Test Connection' })).toBeVisible();
    await capture('03-service-configuration');
    await page.getByRole('button', { name: 'Test Connection' }).click();
    await expect(page.getByRole('status')).toContainText('Success');
    await page.getByRole('button', { name: 'Integration History', exact: true }).click();
    await expect(page.getByRole('button', { name: 'View', exact: true }).first()).toBeVisible();
    await capture('04-integration-history');
    await page.getByRole('button', { name: 'View', exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Request information' })).toBeVisible();
    await capture('05-integration-details');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await login(page, manager, managerPassword);
    await expect(page.getByRole('heading', { name: 'Recent transactions' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Financial Report' })).toBeVisible();
    await capture('01-dashboard');
    await page.getByRole('button', { name: 'Reporting', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Open report' }).first()).toBeVisible();
    await capture('06-reporting-overview');
    for (const [name, n] of [['Financial Report', '07'], ['Transaction Report', '08'], ['Client Report', '09'], ['Risk Report', '10'], ['Approval Report', '11'], ['Integration Report', '12']]) {
        await page.getByRole('button', { name, exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Monthly activity' })).toBeVisible();
        await capture(n + '-' + name.toLowerCase().replace(' ', '-'));
    }
    await page.getByRole('button', {
        name: 'Financial Report',
        exact: true
    }).click();

    await expect(
        page.getByRole('heading', {
            name: 'Financial Report',
            exact: true
        })
    ).toBeVisible();

    const filters = page.getByTestId('report-filters');

    await expect(filters).toBeVisible({
        timeout: 10000
    });

    const currencyFilter = filters.getByTestId(
        'report-filter-currency'
    );

    await expect(currencyFilter).toBeVisible({
        timeout: 10000
    });

    await currencyFilter.selectOption({
        value: 'CAD'
    });

    await expect(currencyFilter).toHaveValue('CAD');

    const filteredResponse = page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname === '/api/reports/financial' &&
            url.searchParams.get('currency') === 'CAD' &&
            response.request().method() === 'GET';
    });
    await filters.getByRole('button', {
        name: 'Apply filters',
        exact: true
    }).click();
    expect((await filteredResponse).status(), 'Filtered report API').toBe(200);

    await expect(
        page.getByRole('heading', {
            name: 'Monthly activity'
        })
    ).toBeVisible();

    const download = page.waitForEvent('download');

    await page.getByRole('button', {
        name: 'Export CSV',
        exact: true
    }).click();

    expect(
        (await download).suggestedFilename()
    ).toBe('financial-report.csv');
});
