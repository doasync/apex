function url() {
  return 'http://localhost:5173/';
}

async function action(page) {
  console.log('Action: Waiting for buttons...');

  // Wait for button selector
  try {
    await page.waitForSelector('button', { timeout: 10000 });
  } catch (e) {
    console.log('Timeout waiting for button selector');
    throw e;
  }

  const buttons = await page.$$('button');
  console.log(`Found ${buttons.length} buttons.`);

  for (const button of buttons) {
    const text = await page.evaluate((el) => el.textContent, button);
    console.log(`Checking button: "${text}"`);
    if (text.includes('Game Model')) {
      console.log('Clicking Game Model button...');
      await button.click();
      return;
    }
  }

  throw new Error('Game Model button not found');
}

async function back(page) {
  console.log('Back: Waiting for Home button...');
  await page.waitForSelector('button', { timeout: 10000 });
  const buttons = await page.$$('button');
  for (const button of buttons) {
    const text = await page.evaluate((el) => el.textContent, button);
    if (text.includes('Home')) {
      console.log('Clicking Home button...');
      await button.click();
      return;
    }
  }
  throw new Error('Home button not found');
}

module.exports = { action, back, url };
