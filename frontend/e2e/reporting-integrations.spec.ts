import { test, expect } from '@playwright/test';
import { randomUUID, randomBytes } from 'node:crypto';
import { admin, adminPassword, login, capture } from "./helpers";
test('Integration and reporting workflow', async ({ page, request }) => {
    test.setTimeout(120000);
    const password = adminPassword();
    const screenshot = (name: string) => capture(page, `analytics-${name}`);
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
    const manager = `analytics-manager-${randomUUID()}@example.com`;
    const managerPassword = randomBytes(24).toString('hex');

    const managerResponse = await request.post('/api/users', {
        headers: {
            Authorization: `Bearer ${accessToken}`
        },
        data: {
            email: manager,
            firstName: 'Portfolio',
            lastName: 'Manager',
            roles: ['Manager'],
            password: managerPassword
        }
    });

    expect(
        managerResponse.status(),
        'Failed to create temporary Manager account'
    ).toBe(201);
    await login(page, admin, password);
    await page.getByRole('button', { name: 'Integration Management', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Integration Overview' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Integration activity' })).toBeVisible();
    await screenshot('02-integration-overview');
    await page.getByRole('button', { name: 'Service Configuration', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Test Connection' })).toBeVisible();
    await screenshot('03-service-configuration');
    await page.getByRole('button', { name: 'Test Connection' }).click();
    await expect(page.getByRole('status')).toContainText('Success');
    await page.getByRole('button', { name: 'Integration History', exact: true }).click();
    await expect(page.getByRole('button', { name: 'View', exact: true }).first()).toBeVisible();
    await screenshot('04-integration-history');
    await page.getByRole('button', { name: 'View', exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Request information' })).toBeVisible();
    await screenshot('05-integration-details');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await login(page, manager, managerPassword);
    await expect(page.getByRole('heading', { name: 'Recent transactions' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Financial Report' })).toBeVisible();
    await screenshot('01-dashboard');
    await page.getByRole('button', { name: 'Reporting', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Open report' }).first()).toBeVisible();
    await screenshot('06-reporting-overview');
    const reportScreens = [
        {
            name: 'Financial Report',
            number: '07',
            headings: [
                'Monthly transaction volume (count)',
                'Monthly cash flow'
            ]
        },
        {
            name: 'Transaction Report',
            number: '08',
            headings: ['Monthly transaction activity']
        },
        {
            name: 'Client Report',
            number: '09',
            headings: ['Monthly client registrations']
        },
        {
            name: 'Risk Report',
            number: '10',
            headings: ['Monthly risk assessments']
        },
        {
            name: 'Approval Report',
            number: '11',
            headings: ['Monthly approval workflows']
        },
        {
            name: 'Integration Report',
            number: '12',
            headings: ['Monthly integration requests']
        }
    ];

    for (const { name, number, headings } of reportScreens) {
        await page.getByRole('button', {
            name,
            exact: true
        }).click();

        await expect(
            page.getByRole('heading', {
                name,
                exact: true
            })
        ).toBeVisible();

        for (const heading of headings) {
            await expect(
                page.getByRole('heading', {
                    name: heading,
                    exact: true
                }),
                `${name}: ${heading} must be visible`
            ).toBeVisible();
        }

        await screenshot(
            `${number}-${name.toLowerCase().replace(/ /g, '-')}`
        );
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

    const [filteredResponse] = await Promise.all([page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname === '/api/reports/financial' &&
            url.searchParams.get('currency') === 'CAD' &&
            response.request().method() === 'GET';
    }, { timeout: 15000 }), filters.getByRole('button', { name: 'Apply filters', exact: true }).click()]);
    expect(filteredResponse.status(), 'Filtered report API').toBe(200);

    await expect(
        page.getByRole('heading', {
            name: 'Monthly transaction volume (count)'
        })
    ).toBeVisible();

    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV', exact: true }).click()]);
    expect(download.suggestedFilename()).toBe('finops-enterprise-financial-report.csv');
    const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export PDF', exact: true }).click()]);
    expect(pdf.suggestedFilename()).toBe('finops-enterprise-financial-report.pdf');
});
