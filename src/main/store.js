const fs = require("fs");
const path = require("path");

function validateMenu(menu) {
  if (!menu || !Array.isArray(menu.items)) {
    throw new Error("menu.json needs an items array");
  }
  menu.items.forEach((item, index) => {
    if (!item.label) throw new Error(`Item ${index + 1} is missing a label`);
    if (!item.launch) throw new Error(`${item.label} is missing a launch action`);
  });
  return menu;
}

function loadMenu(userDir, defaults) {
  fs.mkdirSync(userDir, { recursive: true });
  const file = path.join(userDir, "menu.json");
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, JSON.stringify(defaults, null, 2));
    return { file, menu: structuredClone(defaults), created: true };
  }
  const menu = validateMenu(JSON.parse(fs.readFileSync(file, "utf8")));
  return { file, menu, created: false };
}

function updateSettings(file, patch) {
  const menu = JSON.parse(fs.readFileSync(file, "utf8"));
  Object.assign(menu, patch);
  fs.writeFileSync(file, JSON.stringify(menu, null, 2));
  return menu;
}

function saveMenu(file, menu) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(menu, null, 2));
  return menu;
}

module.exports = { validateMenu, loadMenu, updateSettings, saveMenu };
