const VAULT_ITERATIONS = 300_000;
const VALID_DAYS = 365;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

const el = {
  authView: document.querySelector("#auth-view"), generatorView: document.querySelector("#generator-view"),
  setupWarning: document.querySelector("#setup-warning"), securityState: document.querySelector("#security-state"),
  form: document.querySelector("#login-form"), password: document.querySelector("#admin-password"),
  togglePassword: document.querySelector("#toggle-password"), loginButton: document.querySelector("#login-button"),
  loginMessage: document.querySelector("#login-message"), generateButton: document.querySelector("#generate-button"),
  result: document.querySelector("#result"), newKey: document.querySelector("#new-key"), copyKey: document.querySelector("#copy-key"),
  copyMessage: document.querySelector("#copy-message"), createdDate: document.querySelector("#created-date"),
  expiresDate: document.querySelector("#expires-date"), logoutButton: document.querySelector("#logout-button"),
  loadOnline: document.querySelector("#load-online"), loadFile: document.querySelector("#load-file"),
  updaterMessage: document.querySelector("#updater-message"), updaterWorkspace: document.querySelector("#updater-workspace"),
  editableCount: document.querySelector("#editable-count"), editableList: document.querySelector("#editable-list"),
  addMaterial: document.querySelector("#add-material"), materialForm: document.querySelector("#material-form"),
  formTitle: document.querySelector("#form-title"), cancelEdit: document.querySelector("#cancel-edit"),
  materialTitle: document.querySelector("#material-title"), materialCategory: document.querySelector("#material-category"),
  materialDescription: document.querySelector("#material-description"), materialLink: document.querySelector("#material-link"),
  materialCover: document.querySelector("#material-cover"), formMessage: document.querySelector("#form-message"),
  generateJson: document.querySelector("#generate-json"), jsonResult: document.querySelector("#json-result"),
  jsonOutput: document.querySelector("#json-output"), copyJson: document.querySelector("#copy-json"),
  downloadJson: document.querySelector("#download-json"), openGithubEditor: document.querySelector("#open-github-editor"),
  jsonMessage: document.querySelector("#json-message")
};

let vault = null;
let signingKey = null;
let contentKey = null;
let siteTarget = null;
let editableMaterials = [];
let editingIndex = -1;

function base64ToBytes(value) {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function bytesToBase64Url(bytes) {
  let binary = "";
  bytes.forEach((value) => { binary += String.fromCharCode(value); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function bytesToBase64(bytes) {
  let binary = "";
  bytes.forEach((value) => { binary += String.fromCharCode(value); });
  return btoa(binary);
}

async function deriveVaultKey(password, salt) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), { name: "PBKDF2" }, false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: VAULT_ITERATIONS },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );
}

async function unlockVault(password) {
  const accounts = Array.isArray(vault.accounts) ? vault.accounts : [];
  for (const account of accounts) {
    try {
      const salt = base64ToBytes(account.salt);
      const iv = base64ToBytes(account.iv);
      const key = await deriveVaultKey(password, salt);
      const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, base64ToBytes(account.ciphertext));
      const secrets = JSON.parse(decoder.decode(plaintext));
      if (!secrets.privateKey || !secrets.contentKey) continue;
      signingKey = await crypto.subtle.importKey("jwk", secrets.privateKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
      contentKey = secrets.contentKey;
      return;
    } catch { /* 尝试下一位管理员的加密槽 */ }
  }
  throw new Error("INVALID_PASSWORD");
}

async function initialize() {
  try {
    const [vaultResponse, targetResponse] = await Promise.all([
      fetch("./data/admin-vault.json", { cache: "no-store" }),
      fetch("./data/site-target.json", { cache: "no-store" })
    ]);
    if (!vaultResponse.ok || !targetResponse.ok) throw new Error();
    vault = await vaultResponse.json();
    siteTarget = await targetResponse.json();
    el.openGithubEditor.href = siteTarget.githubEditUrl;
    if (!vault.configured || !Array.isArray(vault.accounts) || vault.accounts.length !== 2) {
      el.authView.hidden = true;
      el.setupWarning.hidden = false;
      el.securityState.innerHTML = "<i></i>需要初始化";
    }
  } catch {
    el.authView.hidden = true;
    el.setupWarning.hidden = false;
    el.securityState.innerHTML = "<i></i>配置缺失";
  }
}

el.togglePassword.addEventListener("click", () => {
  const visible = el.password.type === "text";
  el.password.type = visible ? "password" : "text";
  el.togglePassword.textContent = visible ? "显示" : "隐藏";
  el.password.focus();
});

el.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const password = el.password.value;
  if (!password) return;
  if (!globalThis.crypto?.subtle) {
    el.loginMessage.textContent = "当前浏览器不支持安全加密，请升级浏览器。";
    return;
  }
  el.loginButton.disabled = true;
  el.loginButton.classList.add("loading");
  el.loginMessage.textContent = "";
  try {
    await unlockVault(password);
    el.password.value = "";
    el.authView.hidden = true;
    el.generatorView.hidden = false;
    el.securityState.classList.add("verified");
    el.securityState.innerHTML = "<i></i>身份已验证";
    el.generateButton.focus();
  } catch {
    signingKey = null;
    contentKey = null;
    el.loginMessage.textContent = "管理员密码错误，请重新输入。";
    el.password.select();
  } finally {
    el.loginButton.disabled = false;
    el.loginButton.classList.remove("loading");
  }
});

function randomId() {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(12)));
}

function formatDate(value) {
  return new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
}

el.generateButton.addEventListener("click", async () => {
  if (!signingKey || !contentKey) return;
  el.generateButton.disabled = true;
  try {
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + VALID_DAYS * 24 * 60 * 60 * 1000);
    const payload = {
      v: 1,
      contentKey,
      createdAt: createdAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
      tokenId: randomId()
    };
    const encodedPayload = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
    const signingInput = `AK1.${encodedPayload}`;
    const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signingKey, encoder.encode(signingInput));
    const token = `${signingInput}.${bytesToBase64Url(new Uint8Array(signature))}`;
    el.newKey.textContent = token;
    el.createdDate.textContent = formatDate(createdAt);
    el.expiresDate.textContent = formatDate(expiresAt);
    el.copyMessage.textContent = "";
    el.result.hidden = false;
    el.result.scrollIntoView({ behavior: "smooth", block: "center" });
  } catch {
    el.copyMessage.textContent = "生成失败，请退出后重新验证。";
  } finally {
    el.generateButton.disabled = false;
  }
});

async function copyText(value) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(value);
  const input = document.createElement("textarea");
  input.value = value; input.style.position = "fixed"; input.style.opacity = "0";
  document.body.append(input); input.select();
  const copied = document.execCommand("copy"); input.remove();
  if (!copied) throw new Error();
}

el.copyKey.addEventListener("click", async () => {
  try { await copyText(el.newKey.textContent); el.copyMessage.textContent = "访问密钥已复制。"; }
  catch { el.copyMessage.textContent = "复制失败，请手动选择上方密钥。"; }
});

async function deriveContentCryptoKey(salt, usage) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(contentKey), { name: "PBKDF2" }, false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 200_000 },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    [usage]
  );
}

async function decryptEditableMaterial(item) {
  const salt = base64ToBytes(item.encrypted.salt);
  const iv = base64ToBytes(item.encrypted.iv);
  const key = await deriveContentCryptoKey(salt, "decrypt");
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, base64ToBytes(item.encrypted.ciphertext));
  const payload = JSON.parse(decoder.decode(plaintext));
  const url = new URL(payload.baiduLink);
  if (url.protocol !== "https:" || !/(^|\.)baidu\.com$/i.test(url.hostname)) throw new Error("INVALID_LINK");
  return {
    id: String(item.id), title: String(item.title), description: String(item.description),
    category: String(item.category), updatedAt: String(item.updatedAt), cover: typeof item.cover === "string" ? item.cover : "",
    baiduLink: url.href
  };
}

async function encryptEditableMaterial(item) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveContentCryptoKey(salt, "encrypt");
  const createdAt = new Date();
  const payload = {
    baiduLink: item.baiduLink,
    createdAt: createdAt.toISOString(),
    expiresAt: new Date(createdAt.getTime() + VALID_DAYS * 24 * 60 * 60 * 1000).toISOString()
  };
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(JSON.stringify(payload)));
  return {
    id: item.id, title: item.title, description: item.description, category: item.category,
    updatedAt: item.updatedAt, cover: item.cover,
    encrypted: { salt: bytesToBase64(salt), iv: bytesToBase64(iv), ciphertext: bytesToBase64(new Uint8Array(ciphertext)) }
  };
}

function validateMaterialsFile(value) {
  if (!Array.isArray(value) || !value.length) throw new Error("资料文件为空。");
  const ids = new Set();
  value.forEach((item) => {
    if (!item?.id || !item?.title || !item?.encrypted?.salt || !item?.encrypted?.iv || !item?.encrypted?.ciphertext) throw new Error("资料文件结构不完整。");
    if (ids.has(item.id)) throw new Error(`发现重复资料 ID：${item.id}`);
    ids.add(item.id);
  });
  return value;
}

async function loadMaterials(value) {
  if (!contentKey) return;
  el.loadOnline.disabled = true;
  el.updaterMessage.className = "message";
  el.updaterMessage.textContent = "正在本地解密资料…";
  try {
    const source = validateMaterialsFile(value);
    editableMaterials = await Promise.all(source.map(decryptEditableMaterial));
    editingIndex = -1;
    el.materialForm.hidden = true;
    el.jsonResult.hidden = true;
    el.updaterWorkspace.hidden = false;
    el.updaterMessage.className = "message success";
    el.updaterMessage.textContent = `已安全读取 ${editableMaterials.length} 份资料。明文只保存在当前页面内存中。`;
    renderEditableMaterials();
  } catch {
    editableMaterials = [];
    el.updaterWorkspace.hidden = true;
    el.updaterMessage.textContent = "读取失败。请确认文件来自当前资料站，并且全部资料使用同一个内容密钥。";
  } finally {
    el.loadOnline.disabled = false;
  }
}

el.loadOnline.addEventListener("click", async () => {
  try {
    const response = await fetch(`${siteTarget.materialsUrl}?t=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) throw new Error();
    await loadMaterials(await response.json());
  } catch {
    el.updaterMessage.textContent = "无法读取线上资料。可以先从 GitHub 下载 materials.json，再使用旁边的本地文件按钮。";
  }
});

el.loadFile.addEventListener("change", async () => {
  const file = el.loadFile.files[0];
  if (!file) return;
  try { await loadMaterials(JSON.parse(await file.text())); }
  catch { el.updaterMessage.textContent = "所选文件不是有效的 JSON。"; }
  el.loadFile.value = "";
});

function renderEditableMaterials() {
  const fragment = document.createDocumentFragment();
  editableMaterials.forEach((item, index) => {
    const row = document.createElement("div");
    row.className = "editable-item";
    const copy = document.createElement("div");
    copy.className = "editable-item-copy";
    const title = document.createElement("strong"); title.textContent = item.title;
    const meta = document.createElement("span"); meta.textContent = `${item.category} · ${item.id}`;
    copy.append(title, meta);
    const actions = document.createElement("div"); actions.className = "editable-item-actions";
    const edit = document.createElement("button"); edit.type = "button"; edit.textContent = "编辑"; edit.addEventListener("click", () => openMaterialForm(index));
    const remove = document.createElement("button"); remove.type = "button"; remove.className = "delete"; remove.textContent = "删除";
    remove.addEventListener("click", () => {
      if (!confirm(`确认从临时列表删除《${item.title}》？生成并提交 JSON 后才会影响线上网站。`)) return;
      editableMaterials.splice(index, 1); el.jsonResult.hidden = true; renderEditableMaterials();
    });
    actions.append(edit, remove); row.append(copy, actions); fragment.append(row);
  });
  el.editableList.replaceChildren(fragment);
  el.editableCount.textContent = `共 ${editableMaterials.length} 份`;
}

function normalizeId(title) {
  const base = title.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || `material-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}`;
  const ids = new Set(editableMaterials.map((item, index) => index === editingIndex ? null : item.id));
  let id = base; let suffix = 2;
  while (ids.has(id)) id = `${base}-${suffix++}`;
  return id;
}

function openMaterialForm(index = -1) {
  editingIndex = index;
  const item = index >= 0 ? editableMaterials[index] : null;
  el.formTitle.textContent = item ? "编辑资料" : "新增资料";
  el.materialTitle.value = item?.title || "";
  el.materialCategory.value = item?.category || "";
  el.materialDescription.value = item?.description || "";
  el.materialLink.value = item?.baiduLink || "";
  el.materialCover.value = item?.cover || "";
  el.formMessage.textContent = "";
  el.materialForm.hidden = false;
  el.materialForm.scrollIntoView({ behavior: "smooth", block: "center" });
  el.materialTitle.focus();
}

el.addMaterial.addEventListener("click", () => openMaterialForm());
el.cancelEdit.addEventListener("click", () => { el.materialForm.hidden = true; editingIndex = -1; });

el.materialForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const title = el.materialTitle.value.trim();
  const category = el.materialCategory.value.trim();
  const description = el.materialDescription.value.trim();
  const cover = el.materialCover.value.trim();
  let url;
  try { url = new URL(el.materialLink.value.trim()); } catch { el.formMessage.textContent = "百度网盘链接格式无效。"; return; }
  if (!title || !category || !description) { el.formMessage.textContent = "标题、分类和简介都不能为空。"; return; }
  if (url.protocol !== "https:" || !/(^|\.)baidu\.com$/i.test(url.hostname)) { el.formMessage.textContent = "必须填写 baidu.com 域名下的 HTTPS 完整分享链接。"; return; }
  const existing = editingIndex >= 0 ? editableMaterials[editingIndex] : null;
  const item = {
    id: existing?.id || normalizeId(title), title, category, description, cover,
    updatedAt: new Date().toISOString().slice(0, 10), baiduLink: url.href
  };
  if (editingIndex >= 0) editableMaterials[editingIndex] = item; else editableMaterials.push(item);
  el.materialForm.hidden = true; editingIndex = -1; el.jsonResult.hidden = true;
  renderEditableMaterials();
});

el.generateJson.addEventListener("click", async () => {
  if (!editableMaterials.length || !contentKey) { el.updaterMessage.textContent = "至少需要保留一份资料。"; return; }
  el.generateJson.disabled = true;
  el.generateJson.textContent = "正在加密…";
  try {
    const output = await Promise.all(editableMaterials.map(encryptEditableMaterial));
    el.jsonOutput.value = `${JSON.stringify(output, null, 2)}\n`;
    el.jsonResult.hidden = false;
    el.jsonMessage.textContent = "JSON 已生成。请复制后到 GitHub 网页提交。";
    el.jsonResult.scrollIntoView({ behavior: "smooth", block: "center" });
  } catch {
    el.jsonMessage.textContent = "生成失败，请退出后重新登录再试。";
  } finally {
    el.generateJson.disabled = false;
    el.generateJson.textContent = "生成加密 materials.json";
  }
});

el.copyJson.addEventListener("click", async () => {
  try { await copyText(el.jsonOutput.value); el.jsonMessage.textContent = "全部 JSON 已复制。现在可以打开 GitHub 编辑页面。"; }
  catch { el.jsonMessage.textContent = "复制失败，请手动选择上方全部内容。"; }
});

el.downloadJson.addEventListener("click", () => {
  const blob = new Blob([el.jsonOutput.value], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a"); link.href = url; link.download = "materials.json"; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

el.logoutButton.addEventListener("click", () => {
  signingKey = null; contentKey = null;
  editableMaterials = []; editingIndex = -1; el.editableList.replaceChildren(); el.updaterWorkspace.hidden = true;
  el.jsonOutput.value = ""; el.jsonResult.hidden = true; el.updaterMessage.textContent = "";
  el.result.hidden = true; el.generatorView.hidden = true; el.authView.hidden = false;
  el.securityState.classList.remove("verified"); el.securityState.innerHTML = "<i></i>等待验证";
  el.password.focus();
});

initialize();
