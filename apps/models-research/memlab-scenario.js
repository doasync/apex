function url() {
  return 'http://localhost:5173/';
}

async function action(page) {
  // Click on 'Game Model (Variants)' button
  const elements = await page.$x(
    "//button[contains(., 'Game Model (Variants)')]",
  );
  if (elements.length > 0) {
    await elements[0].click();
  } else {
    throw new Error('Could not find Game Model button');
  }
}

async function back(page) {
  // Click on 'Home' button
  const elements = await page.$x("//button[contains(., 'Home')]");
  if (elements.length > 0) {
    await elements[0].click();
  } else {
    throw new Error('Could not find Home button');
  }
}

module.exports = { action, back, url };
