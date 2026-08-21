import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const playerId = req.query.player_id || req.body?.player_id;

  if (!playerId) {
    return res.status(400).json({
      success: false,
      error: 'player_id is required'
    });
  }

  let browser;

  try {
    browser = await puppeteer.launch({
      args: [...chromium.args, '--no-sandbox', '--disable-setuid-sandbox'],
      defaultViewport: chromium.defaultViewport,
      executablePath: await chromium.executablePath(),
      headless: chromium.headless
    });

    const page = await browser.newPage();

    await page.setUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    );

    // Navigate to the shop page — DataDome challenge executes and resolves here
    await page.goto('https://shop.garena.sg/?app_id=100067&channel=202283', {
      waitUntil: 'networkidle2',
      timeout: 30000
    });

    // Wait for datadome cookie to appear
    let cookies = await page.cookies();
    let datadomeCookie = cookies.find(c => c.name === 'datadome');

    // If challenge is still running, wait for it to complete
    if (!datadomeCookie) {
      await page.waitForFunction(
        () => document.cookie.includes('datadome'),
        { timeout: 15000 }
      ).catch(() => null);

      cookies = await page.cookies();
      datadomeCookie = cookies.find(c => c.name === 'datadome');
    }

    if (!datadomeCookie) {
      throw new Error('Failed to obtain datadome cookie');
    }

    // Now hit the API with the valid cookie
    const response = await page.evaluate(async (pid) => {
      const res = await fetch(
        `https://shop.garena.sg/api/auth/player_id_login?player_id=${pid}&app_id=100067`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          credentials: 'include'
        }
      );
      return res.json();
    }, playerId);

    return res.status(200).json({
      success: true,
      player_id: playerId,
      data: response
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message
    });
  } finally {
    if (browser) {
      await browser.close();
    }
  }
}
