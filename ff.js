const chromium = require('@sparticuz/chromium');
const puppeteer = require('puppeteer-core');

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({
            success: false,
            message: 'Only POST allowed.'
        });
    }

    const playerId = req.body?.player_id?.toString().trim() || '';

    if (!playerId || !/^[0-9]{8,12}$/.test(playerId)) {
        return res.status(400).json({
            success: false,
            message: 'Invalid Free Fire Player ID.'
        });
    }

    let browser;

    try {
        browser = await puppeteer.launch({
            args: [
                ...chromium.args,
                '--disable-blink-features=AutomationControlled',
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--disable-dev-shm-usage',
                '--disable-accelerated-2d-canvas',
                '--no-first-run',
                '--no-zygote',
                '--disable-gpu'
            ],
            defaultViewport: {
                width: 1366,
                height: 768
            },
            executablePath: await chromium.executablePath(),
            headless: 'new',
            ignoreHTTPSErrors: true
        });

        const page = await browser.newPage();

        await page.setUserAgent(
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ' +
            'AppleWebKit/537.36 (KHTML, like Gecko) ' +
            'Chrome/120.0.0.0 Safari/537.36'
        );

        await page.setExtraHTTPHeaders({
            'Accept-Language': 'en-US,en;q=0.9,en-GB;q=0.8'
        });

        // Remove webdriver detection
        await page.evaluateOnNewDocument(() => {
            Object.defineProperty(navigator, 'webdriver', {
                get: () => undefined
            });

            window.chrome = {
                runtime: {},
                loadTimes: () => {},
                csi: () => {},
                app: {}
            };

            Object.defineProperty(navigator, 'plugins', {
                get: () => [1, 2, 3, 4, 5]
            });

            Object.defineProperty(navigator, 'languages', {
                get: () => ['en-US', 'en']
            });

            const originalQuery = window.navigator.permissions.query;
            window.navigator.permissions.query = (parameters) => (
                parameters.name === 'notifications' ?
                    Promise.resolve({ state: Notification.permission }) :
                    originalQuery(parameters)
            );
        });

        // Step 1: Visit main page to get initial cookies
        await page.goto('https://shop.garena.sg/?app=100067', {
            waitUntil: 'networkidle2',
            timeout: 30000
        });

        // Step 2: Wait for DataDome challenge if present
        await new Promise(r => setTimeout(r, 2000));

        let currentUrl = page.url();

        // If redirected to captcha, wait for auto-solve
        if (currentUrl.includes('captcha') || currentUrl.includes('geo.captcha')) {
            let attempts = 0;
            while (attempts < 6) {
                await new Promise(r => setTimeout(r, 3000));
                currentUrl = page.url();
                if (!currentUrl.includes('captcha')) {
                    break;
                }
                attempts++;
            }
        }

        // Step 3: Check if we got past protection
        const cookies = await page.cookies();
        const hasDataDome = cookies.some(c => c.name === 'datadome');

        if (!hasDataDome) {
            // Try navigating again to trigger cookie set
            await page.goto('https://shop.garena.sg/?app=100067', {
                waitUntil: 'networkidle2',
                timeout: 30000
            });
            await new Promise(r => setTimeout(r, 3000));
        }

        // Step 4: Make the API call from page context
        const result = await page.evaluate(async (pid) => {
            try {
                const res = await fetch('https://shop.garena.sg/api/auth/player_id_login', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json, text/plain, */*'
                    },
                    body: JSON.stringify({
                        app_id: 100067,
                        login_id: pid
                    }),
                    credentials: 'include'
                });

                const data = await res.json();
                return { status: res.status, data: data };
            } catch (e) {
                return { status: 0, data: { error: e.message } };
            }
        }, playerId);

        await browser.close();

        if (result.status === 403 || result.data?.url?.includes('captcha')) {
            return res.status(403).json({
                success: false,
                message: 'Bot protection triggered. Please try again.',
                hint: 'The anti-bot system blocked this request. Retry in a few seconds.'
            });
        }

        if (result.data && result.data.open_id) {
            return res.status(200).json({
                success: true,
                verified: true,
                player_id: playerId,
                data: {
                    open_id: result.data.open_id,
                    region: result.data.region,
                    nickname: result.data.nickname,
                    img_url: result.data.img_url
                }
            });
        }

        return res.status(404).json({
            success: false,
            message: 'Player not found.',
            raw: result.data
        });

    } catch (error) {
        if (browser) {
            try { await browser.close(); } catch (e) {}
        }

        return res.status(500).json({
            success: false,
            message: 'Server error.',
            error: error.message
        });
    }
}
