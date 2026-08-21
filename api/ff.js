import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (!['GET', 'POST'].includes(req.method)) {
    return res.status(405).json({
      success: false,
      verified: false,
      error: 'Only GET and POST requests are allowed'
    });
  }

  const playerId =
    req.query?.player_id ||
    req.body?.player_id;

  if (!playerId) {
    return res.status(400).json({
      success: false,
      verified: false,
      error: 'player_id is required'
    });
  }

  const cleanPlayerId = String(playerId).trim();

  if (!/^\d{8,12}$/.test(cleanPlayerId)) {
    return res.status(400).json({
      success: false,
      verified: false,
      error: 'Invalid Free Fire Player ID'
    });
  }

  let browser;

  try {
    browser = await puppeteer.launch({
      args: chromium.args,
      defaultViewport: chromium.defaultViewport,
      executablePath: await chromium.executablePath(),
      headless: true,
      ignoreHTTPSErrors: false
    });

    const page = await browser.newPage();

    await page.setUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ' +
      'AppleWebKit/537.36 (KHTML, like Gecko) ' +
      'Chrome/143.0.0.0 Safari/537.36'
    );

    await page.goto(
      'https://shop.garena.sg/?app_id=100067&channel=202283',
      {
        waitUntil: 'networkidle2',
        timeout: 30000
      }
    );

    const response = await page.evaluate(async (pid) => {
      const apiResponse = await fetch(
        'https://shop.garena.sg/api/auth/player_id_login',
        {
          method: 'POST',

          headers: {
            Accept: 'application/json, text/plain, */*',
            'Content-Type': 'application/json',
            'Accept-Language': 'en-US,en;q=0.9'
          },

          credentials: 'include',

          body: JSON.stringify({
            app_id: 100067,
            login_id: pid
          })
        }
      );

      const contentType =
        apiResponse.headers.get('content-type') || '';

      let data;

      if (contentType.includes('application/json')) {
        data = await apiResponse.json();
      } else {
        data = {
          raw_response: await apiResponse.text()
        };
      }

      return {
        ok: apiResponse.ok,
        status: apiResponse.status,
        data
      };
    }, cleanPlayerId);

    if (!response.ok) {
      return res.status(response.status || 502).json({
        success: false,
        verified: false,
        error: 'Garena API request failed',
        http_code: response.status,
        response: response.data
      });
    }

    return res.status(200).json({
      success: true,
      verified: true,
      player_id: cleanPlayerId,

      data: {
        open_id: response.data?.open_id ?? null,
        region: response.data?.region ?? null,
        nickname: response.data?.nickname ?? null,
        img_url: response.data?.img_url ?? null
      },

      raw_response: response.data
    });

  } catch (error) {
    console.error('FF API Error:', error);

    return res.status(500).json({
      success: false,
      verified: false,
      error: error.message || 'Internal server error'
    });

  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch (closeError) {
        console.error(
          'Browser close error:',
          closeError
        );
      }
    }
  }
}
